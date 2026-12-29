// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { hashBounded, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock, type ClockProvider } from "@lexsank/core-time";
import {
  ControlPlaneError,
  type ConfigResourceKind,
  type ConfigSnapshotPort,
  type ControlAuditPort,
  type DeviceControlPort,
  type MutationIntent,
  type MutationPlan,
  type MutationReceipt,
  type MutationStep
} from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const HIGH_RISK_KINDS = new Set<ConfigResourceKind>([
  "firewall_rule",
  "nat_rule",
  "route",
  "interface",
  "management_access"
]);

function hasForbiddenKey(obj: unknown, seen = new WeakSet<object>()): boolean {
  if (obj === null || typeof obj !== "object") return false;
  if (seen.has(obj)) return true;
  seen.add(obj);
  for (const k of Object.keys(obj as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) return true;
    if (hasForbiddenKey((obj as Record<string, unknown>)[k], seen)) return true;
  }
  return false;
}

export type IntentSignatureVerifier = (intent: MutationIntent, canonicalDigestHex: string) => boolean | Promise<boolean>;

export class ControlPlaneEngine {
  private readonly device: DeviceControlPort;
  private readonly snapshots: ConfigSnapshotPort;
  private readonly audit: ControlAuditPort;
  private readonly verifySignature: IntentSignatureVerifier;
  private readonly clock: ClockProvider;
  private readonly idGen: ReturnType<typeof createIdGenerator>;
  private readonly lastFencingToken = new Map<string, number>();

  public constructor(options: {
    readonly device: DeviceControlPort;
    readonly snapshots: ConfigSnapshotPort;
    readonly audit: ControlAuditPort;
    readonly verifySignature: IntentSignatureVerifier;
    readonly clock?: ClockProvider;
  }) {
    this.device = options.device;
    this.snapshots = options.snapshots;
    this.audit = options.audit;
    this.verifySignature = options.verifySignature;
    this.clock = options.clock ?? new SystemClock();
    this.idGen = createIdGenerator(this.clock);
  }

  public async executeMutation(
    intent: MutationIntent,
    ctx: ExecutionContext
  ): Promise<Result<MutationReceipt, ControlPlaneError>> {
    // Gate 1: Context & Expiration
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new ControlPlaneError("EXECUTION_ABORTED", active.error.message, 499));
    if (this.clock.nowMs() > intent.expiresAtMs) {
      return err(new ControlPlaneError("FENCING_TOKEN_EXPIRED", "Mutation intent expired", 408));
    }

    // Gate 2: Anti-prototype pollution
    if (intent.desiredPayload && hasForbiddenKey(intent.desiredPayload)) {
      return err(new ControlPlaneError("UNKNOWN_FIELD_REJECTED", "Forbidden prototype key in desiredPayload", 400));
    }

    // Gate 3: Vendor guardrails & lockout prevention
    if (intent.kind === "vlan" && intent.desiredPayload) {
      const vid = Number(intent.desiredPayload.vlanId);
      if (!Number.isInteger(vid) || vid < 1 || vid > 4094) {
        return err(new ControlPlaneError("VENDOR_GUARDRAIL_VIOLATION", "VLAN ID must be in 1..4094", 400));
      }
    }
    if (intent.kind === "management_access" && intent.operation === "delete") {
      return err(new ControlPlaneError("LOCKOUT_RISK_DETECTED", "Cannot delete active management_access rule", 409));
    }
    if (intent.target.capabilities.length > 0 && !intent.target.capabilities.includes(intent.kind)) {
      return err(new ControlPlaneError("UNSUPPORTED_CAPABILITY", `Capability not supported: ${intent.kind}`, 400));
    }

    // Gate 4: Integrity & Signature
    const digestRes = await hashBounded(
      canonicalJson({
        intentId: intent.intentId,
        target: intent.target.deviceId,
        operation: intent.operation,
        kind: intent.kind,
        resourceKey: intent.resourceKey,
        desiredPayload: intent.desiredPayload ?? null,
        fencingToken: intent.fencingToken
      }),
      "SHA-256",
      "hex"
    );
    if (!digestRes.ok || typeof digestRes.value !== "string") {
      return err(new ControlPlaneError("INTEGRITY_MISMATCH", "Failed to hash mutation intent", 500));
    }
    const sigOk = await this.verifySignature(intent, digestRes.value);
    if (!sigOk) {
      return err(new ControlPlaneError("SIGNATURE_INVALID", "Mutation intent signature invalid", 401));
    }

    // Gate 5: Read current snapshot & OCC / Fencing check
    const snapRes = await this.device.readConfigSnapshot(intent.target, ctx);
    if (!snapRes.ok) return snapRes;
    const current = snapRes.value;
    if (!timingSafeEqualHex(current.etag, intent.expectedEtag)) {
      return err(new ControlPlaneError("STALE_ETAG", "Expected ETag does not match current snapshot", 409));
    }
    const prevToken = this.lastFencingToken.get(intent.target.deviceId) ?? 0;
    if (intent.fencingToken <= prevToken) {
      return err(new ControlPlaneError("IDEMPOTENCY_CONFLICT", "Fencing token must be strictly monotonic", 409));
    }

    const highRisk = HIGH_RISK_KINDS.has(intent.kind);
    const step: MutationStep = {
      stepId: this.idGen.nextId("step"),
      order: 1,
      operation: intent.operation,
      kind: intent.kind,
      resourceKey: intent.resourceKey,
      beforeDigestHex: current.digestSha256Hex,
      afterDigestHex: digestRes.value,
      requiresSafeMode: highRisk,
      rollbackSupported: true
    };
    const plan: MutationPlan = {
      planId: this.idGen.nextId("plan"),
      intentId: intent.intentId,
      deviceId: intent.target.deviceId,
      planDigestHex: digestRes.value,
      steps: [step],
      estimatedRisk: highRisk ? "high" : "low",
      requiresTwoPhaseCommit: highRisk
    };

    if (intent.dryRun) {
      const receipt: MutationReceipt = {
        receiptId: this.idGen.nextId("rcpt"),
        intentId: intent.intentId,
        planId: plan.planId,
        idempotencyKey: intent.idempotencyKey,
        status: "dry_run_ok",
        previousEtag: current.etag,
        completedAtHlc: this.clock.nowIso()
      };
      await this.audit.record(receipt, ctx);
      return ok(receipt);
    }

    // Persist rollback snapshot before applying mutation
    const savedSnap = await this.snapshots.saveSnapshot(current, ctx);
    if (!savedSnap.ok) return savedSnap;

    const applyRes = await this.device.applyPlan(intent.target, plan, ctx);
    if (!applyRes.ok) return applyRes;

    // Post-mutation reachability gate; auto-rollback if unreachable
    const reachRes = await this.device.verifyReachability(intent.target, ctx);
    if (!reachRes.ok) {
      const rb = await this.device.rollbackToSnapshot(intent.target, savedSnap.value, ctx);
      const receipt: MutationReceipt = {
        receiptId: this.idGen.nextId("rcpt"),
        intentId: intent.intentId,
        planId: plan.planId,
        idempotencyKey: intent.idempotencyKey,
        status: rb.ok ? "rolled_back" : "failed_partial",
        previousEtag: current.etag,
        completedAtHlc: this.clock.nowIso(),
        snapshotId: savedSnap.value,
        error: rb.ok ? reachRes.error : rb.error
      };
      await this.audit.record(receipt, ctx);
      return ok(receipt);
    }

    this.lastFencingToken.set(intent.target.deviceId, intent.fencingToken);
    const receipt: MutationReceipt = {
      receiptId: this.idGen.nextId("rcpt"),
      intentId: intent.intentId,
      planId: plan.planId,
      idempotencyKey: intent.idempotencyKey,
      status: "applied",
      previousEtag: current.etag,
      newEtag: applyRes.value.newEtag,
      completedAtHlc: this.clock.nowIso(),
      snapshotId: savedSnap.value
    };
    await this.audit.record(receipt, ctx);
    return ok(receipt);
  }
}
