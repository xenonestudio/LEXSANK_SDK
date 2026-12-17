// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";
import type { MultiplexedSyncTransportBus, QoSLane } from "./transport-bus.js";

export type NamespaceSyncMode =
  | "LIVE_PUSH_SUBSCRIPTION"
  | "ON_DEMAND_HYDRATION"
  | "BUDGETED_BACKGROUND_DRIP"
  | "SUSPENDED";

export interface ResourceBudgetProfile {
  readonly isMeteredNetwork: boolean;
  readonly batteryLevelRatio: number;
  readonly isCharging: boolean;
  readonly maxBytesPerMinute: number;
}

export interface OnDemandPullRequest {
  readonly requestId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly targetReplicaId: string;
  readonly keyPrefixes?: readonly string[];
  readonly sinceHlc?: HlcStamp;
  readonly maxDeltaCount: number;
  readonly allowSnapshotChunkFallback: boolean;
}

export interface NamespaceSyncPolicy {
  readonly tenantId: string;
  readonly namespace: string;
  readonly mode: NamespaceSyncMode;
  readonly lastActivatedAtMs: number;
  readonly bytesConsumedInWindow: number;
}

export class OnDemandHybridSyncEngine {
  private readonly policies = new Map<string, NamespaceSyncPolicy>();

  public constructor(
    private readonly localReplicaId: string,
    private readonly transportBus: MultiplexedSyncTransportBus
  ) {}

  private static scopeKey(tenantId: string, namespace: string): string {
    return `t${tenantId.length}:${tenantId}|n${namespace.length}:${namespace}`;
  }

  public setNamespaceMode(
    tenantId: string,
    namespace: string,
    mode: NamespaceSyncMode,
    nowMs: number
  ): NamespaceSyncPolicy {
    const key = OnDemandHybridSyncEngine.scopeKey(tenantId, namespace);
    const prev = this.policies.get(key);
    const updated: NamespaceSyncPolicy = {
      tenantId,
      namespace,
      mode,
      lastActivatedAtMs: nowMs,
      bytesConsumedInWindow: prev?.bytesConsumedInWindow ?? 0
    };
    this.policies.set(key, updated);
    return updated;
  }

  public evaluateAdmission(
    tenantId: string,
    namespace: string,
    estimatedBytes: number,
    budget: ResourceBudgetProfile
  ): { readonly allowed: boolean; readonly lane: QoSLane; readonly reason: string } {
    const policy = this.policies.get(OnDemandHybridSyncEngine.scopeKey(tenantId, namespace));
    const mode = policy?.mode ?? "BUDGETED_BACKGROUND_DRIP";

    if (mode === "SUSPENDED") {
      return { allowed: false, lane: "P3_SNAPSHOT_CHUNK", reason: "Namespace is in SUSPENDED mode." };
    }
    if (mode === "LIVE_PUSH_SUBSCRIPTION") {
      return { allowed: true, lane: "P1_REALTIME_DELTA", reason: "Active foreground subscription." };
    }
    if (mode === "ON_DEMAND_HYDRATION") {
      return { allowed: true, lane: "P2_ANTI_ENTROPY", reason: "User-triggered on-demand hydration." };
    }

    if (!budget.isCharging && budget.batteryLevelRatio < 0.15) {
      return { allowed: false, lane: "P3_SNAPSHOT_CHUNK", reason: "Critical battery (<15%) without charging." };
    }
    if (budget.isMeteredNetwork && estimatedBytes > 64 * 1024) {
      return { allowed: false, lane: "P3_SNAPSHOT_CHUNK", reason: "Metered network blocks large background transfer." };
    }
    if ((policy?.bytesConsumedInWindow ?? 0) + estimatedBytes > budget.maxBytesPerMinute) {
      return { allowed: false, lane: "P3_SNAPSHOT_CHUNK", reason: "Per-minute bandwidth budget exhausted." };
    }

    return { allowed: true, lane: "P2_ANTI_ENTROPY", reason: "Within background sync budget." };
  }

  public async triggerOnDemandHydration(
    req: OnDemandPullRequest,
    emittedHlc: HlcStamp,
    budget: ResourceBudgetProfile,
    context: ExecutionContext,
    w3cBinaryTrace?: Uint8Array
  ): Promise<Result<{ readonly frameId: string; readonly lane: QoSLane }, SyncConvergenceError>> {
    if (context.tenantId !== req.tenantId) {
      return err(
        new SyncConvergenceError("SYNC_TENANT_MISMATCH", "ExecutionContext tenantId does not match OnDemandPullRequest tenantId.")
      );
    }

    const currentPolicy = this.policies.get(OnDemandHybridSyncEngine.scopeKey(req.tenantId, req.namespace));
    if (currentPolicy?.mode === "SUSPENDED") {
      return err(
        new SyncConvergenceError("ONDEMAND_SYNC_ADMISSION_DENIED", "Namespace is in SUSPENDED mode.", {
          tenantId: req.tenantId,
          namespace: req.namespace
        })
      );
    }

    this.setNamespaceMode(req.tenantId, req.namespace, "ON_DEMAND_HYDRATION", emittedHlc.physicalMs);

    const admission = this.evaluateAdmission(req.tenantId, req.namespace, 4096, budget);
    if (!admission.allowed) {
      return err(
        new SyncConvergenceError("ONDEMAND_SYNC_ADMISSION_DENIED", admission.reason, {
          tenantId: req.tenantId,
          namespace: req.namespace
        })
      );
    }

    const enqueueRes = await this.transportBus.sealAndEnqueue(
      {
        frameId: req.requestId,
        tenantId: req.tenantId,
        namespace: req.namespace,
        sourceReplicaId: this.localReplicaId,
        targetReplicaId: req.targetReplicaId,
        lane: admission.lane,
        kind: "DELTA_RANGE_PULL_REQ",
        emittedHlc,
        payload: {
          keyPrefixes: req.keyPrefixes ?? [],
          sinceHlc: req.sinceHlc ?? null,
          maxDeltaCount: req.maxDeltaCount,
          allowSnapshotChunkFallback: req.allowSnapshotChunkFallback
        },
        ...(w3cBinaryTrace ? { w3cBinaryTrace } : {})
      },
      context
    );

    if (!enqueueRes.ok) {
      return err(
        new SyncConvergenceError(
          "ONDEMAND_HYDRATION_ENQUEUE_FAILED",
          `Failed enqueueing on-demand hydration request: ${enqueueRes.error.message}`
        )
      );
    }

    return ok({ frameId: enqueueRes.value.frameId, lane: admission.lane });
  }
}
