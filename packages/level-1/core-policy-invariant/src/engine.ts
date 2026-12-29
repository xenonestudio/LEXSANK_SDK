// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, compareLex } from "@lexsank/core-canonical";
import { hashBounded, LruTtlCache, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import {
  DEFAULT_SANDBOX_LIMITS,
  InvariantPolicyError,
  type AccessRequest,
  type InvariantRule,
  type PolicyDecision,
  type SandboxLimits,
  type SignedPolicyBundle,
  type TrustAnchor
} from "./types.js";

export type OfflineSignatureVerifier = (
  anchor: TrustAnchor,
  payloadDigestHex: string,
  signatureHex: string
) => Promise<boolean> | boolean;

export class TrustAnchorStore {
  private readonly anchors = new Map<string, TrustAnchor>();

  public register(anchor: TrustAnchor): void {
    this.anchors.set(anchor.keyId, anchor);
  }

  public get(keyId: string): TrustAnchor | undefined {
    return this.anchors.get(keyId);
  }
}

export class InvariantPolicyEngine {
  private readonly anchors: TrustAnchorStore;
  private readonly verifier: OfflineSignatureVerifier;
  private readonly clock: ClockProvider;
  private readonly limits: SandboxLimits;
  private readonly replayCache: LruTtlCache<boolean>;
  private activeBundle: {
    readonly digestHex: string;
    readonly expiresAtMs: number;
    readonly invariants: readonly InvariantRule[];
    readonly rules: readonly InvariantRule[];
  } | null = null;

  public constructor(options: {
    readonly anchors: TrustAnchorStore;
    readonly verifier: OfflineSignatureVerifier;
    readonly clock?: ClockProvider;
    readonly limits?: SandboxLimits;
    readonly replayMaxEntries?: number;
    readonly replayTtlMs?: number;
  }) {
    this.anchors = options.anchors;
    this.verifier = options.verifier;
    this.clock = options.clock ?? new SystemClock();
    this.limits = options.limits ?? DEFAULT_SANDBOX_LIMITS;
    this.replayCache = new LruTtlCache<boolean>({
      maxEntries: options.replayMaxEntries ?? 512,
      defaultTtlMs: options.replayTtlMs ?? 300_000,
      clock: this.clock
    });
  }

  public async verifyAndLoad(
    bundle: SignedPolicyBundle,
    context: ExecutionContext
  ): Promise<Result<string, InvariantPolicyError>> {
    const active = assertActiveContext(context);
    if (!active.ok) return err(new InvariantPolicyError("EVALUATION_ABORTED", active.error.message, 499));

    const now = this.clock.nowMs();
    if (now < bundle.issuedAtMs) {
      return err(new InvariantPolicyError("BUNDLE_NOT_YET_VALID", "Policy bundle not yet valid"));
    }
    if (now > bundle.expiresAtMs) {
      return err(new InvariantPolicyError("BUNDLE_EXPIRED", "Policy bundle expired"));
    }
    if (this.replayCache.get(`${bundle.bundleId}:${bundle.nonce}`) === true) {
      return err(new InvariantPolicyError("REPLAY_DETECTED", "Policy bundle nonce already consumed"));
    }

    const anchor = this.anchors.get(bundle.keyId);
    if (!anchor || anchor.revoked || now < anchor.notBeforeMs || now > anchor.expiresAtMs) {
      return err(new InvariantPolicyError("TRUST_ANCHOR_MISSING", "Valid trust anchor not found"));
    }

    if (bundle.policies.length > this.limits.maxRulesEvaluated) {
      return err(new InvariantPolicyError("SANDBOX_LIMIT_EXCEEDED", "Policy count exceeds sandbox limit"));
    }

    const sorted = [...bundle.policies].sort((a, b) => {
      if (a.priority !== b.priority) return b.priority - a.priority;
      return compareLex(a.id, b.id);
    });

    const digestRes = await hashBounded(canonicalJson(sorted), "SHA-256", "hex");
    if (!digestRes.ok || typeof digestRes.value !== "string") {
      return err(new InvariantPolicyError("DIGEST_MISMATCH", "Failed to hash policies"));
    }
    if (!timingSafeEqualHex(digestRes.value, bundle.payloadDigestHex)) {
      return err(new InvariantPolicyError("DIGEST_MISMATCH", "Policy bundle digest mismatch"));
    }

    const sigOk = await this.verifier(anchor, digestRes.value, bundle.signatureHex);
    if (!sigOk) {
      return err(new InvariantPolicyError("INVALID_SIGNATURE", "Policy bundle signature invalid", 401));
    }

    this.replayCache.set(`${bundle.bundleId}:${bundle.nonce}`, true);
    this.activeBundle = {
      digestHex: digestRes.value,
      expiresAtMs: bundle.expiresAtMs,
      invariants: sorted.filter((r) => r.invariant),
      rules: sorted.filter((r) => !r.invariant)
    };
    return ok(digestRes.value);
  }

  public async evaluate(
    request: AccessRequest,
    context: ExecutionContext
  ): Promise<Result<PolicyDecision, InvariantPolicyError>> {
    const active = assertActiveContext(context);
    if (!active.ok) return err(new InvariantPolicyError("EVALUATION_ABORTED", active.error.message, 499));

    const now = this.clock.nowMs();
    if (!this.activeBundle) {
      return ok({
        effect: "deny",
        reasonCode: "TRUST_ANCHOR_MISSING",
        matchedRuleIds: [],
        violatedInvariantIds: [],
        obligations: [],
        bundleDigestHex: "",
        evaluatedAtMs: now
      });
    }
    if (now > this.activeBundle.expiresAtMs) {
      return ok({
        effect: "deny",
        reasonCode: "BUNDLE_EXPIRED",
        matchedRuleIds: [],
        violatedInvariantIds: [],
        obligations: [],
        bundleDigestHex: this.activeBundle.digestHex,
        evaluatedAtMs: now
      });
    }

    const matchesRule = (rule: InvariantRule): boolean => {
      if (!matchesPattern(rule.resourcePattern, request.resource, "/")) return false;
      if (!matchesPattern(rule.actionPattern, request.action, ":")) return false;
      if (rule.rolePattern !== undefined) {
        return request.roles.some((role) => matchesPattern(rule.rolePattern!, role, ":"));
      }
      return true;
    };

    const violatedInvariantIds: string[] = [];
    let steps = 0;

    // Step 1: Hard invariants first (deny is final)
    for (const inv of this.activeBundle.invariants) {
      if (context.signal?.aborted) {
        return err(new InvariantPolicyError("EVALUATION_ABORTED", "Evaluation aborted", 499));
      }
      if (++steps > this.limits.maxSteps) {
        return err(new InvariantPolicyError("SANDBOX_LIMIT_EXCEEDED", "Exceeded maxSteps"));
      }
      if (matchesRule(inv) && inv.effect === "deny") {
        violatedInvariantIds.push(inv.id);
      }
    }
    if (violatedInvariantIds.length > 0) {
      return ok({
        effect: "deny",
        reasonCode: "INVARIANT_VIOLATION",
        matchedRuleIds: violatedInvariantIds,
        violatedInvariantIds,
        obligations: [],
        bundleDigestHex: this.activeBundle.digestHex,
        evaluatedAtMs: now
      });
    }

    // Step 2: Regular RBAC/ABAC rules with strict deny-overrides
    const matchedRuleIds: string[] = [];
    const obligations = new Set<string>();
    let hasAllow = false;
    let hasDeny = false;

    for (const rule of this.activeBundle.rules) {
      if (context.signal?.aborted) {
        return err(new InvariantPolicyError("EVALUATION_ABORTED", "Evaluation aborted", 499));
      }
      if (++steps > this.limits.maxSteps) {
        return err(new InvariantPolicyError("SANDBOX_LIMIT_EXCEEDED", "Exceeded maxSteps"));
      }
      if (!matchesRule(rule)) continue;
      matchedRuleIds.push(rule.id);
      if (rule.obligations) {
        for (const o of rule.obligations) obligations.add(o);
      }
      if (rule.effect === "deny") hasDeny = true;
      else hasAllow = true;
    }

    const effect = hasDeny ? "deny" : hasAllow ? "allow" : "deny";
    return ok({
      effect,
      reasonCode: hasDeny ? "DENY_OVERRIDES" : hasAllow ? "ALLOW_MATCHED" : "DEFAULT_DENY",
      matchedRuleIds,
      violatedInvariantIds: [],
      obligations: [...obligations].sort(compareLex),
      bundleDigestHex: this.activeBundle.digestHex,
      evaluatedAtMs: now
    });
  }
}
