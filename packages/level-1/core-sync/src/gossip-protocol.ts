// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SyncConvergenceError, type IncrementalOperation } from "./incremental-ops.js";
import type {
  CausalRelation,
  CausalVectorClock,
  DivergenceDeltaRange,
  VectorClockState
} from "./vector-clock.js";

export type GossipMessageKind = "GOSSIP_DIGEST" | "GOSSIP_PULL_REQ" | "GOSSIP_DELTA_PUSH";

export interface GossipEnvelope<T = unknown> {
  readonly gossipId: string;
  readonly kind: GossipMessageKind;
  readonly tenantId: string;
  readonly namespace: string;
  readonly originReplicaId: string;
  readonly senderReplicaId: string;
  readonly hopCount: number;
  readonly maxHops: number;
  readonly vectorClock: VectorClockState;
  readonly vectorClockDigestHex: string;
  readonly missingRanges?: readonly DivergenceDeltaRange[];
  readonly operations?: readonly IncrementalOperation<T>[];
  readonly seenTraceReplicas: readonly string[];
}

export interface GossipConfig {
  readonly fanout: number;
  readonly maxHops: number;
  readonly maxSeenCacheSize: number;
  readonly hotDeltaLimit: number;
}

export const DEFAULT_GOSSIP_CONFIG: GossipConfig = {
  fanout: 3,
  maxHops: 6,
  maxSeenCacheSize: 4096,
  hotDeltaLimit: 32
};

export interface GossipDispatchPlan<T = unknown> {
  readonly targetPeerIds: readonly string[];
  readonly envelope: GossipEnvelope<T>;
}

export interface GossipEvaluationResult<T = unknown> {
  readonly duplicate: boolean;
  readonly relation: CausalRelation;
  readonly operationsToApply: readonly IncrementalOperation<T>[];
  readonly replyPullEnvelope?: GossipEnvelope<T>;
  readonly replyPushEnvelope?: GossipEnvelope<T>;
  readonly forwardPlan?: GossipDispatchPlan<T>;
}

export class EpidemicGossipEngine<T = unknown> {
  private readonly seenGossipIds = new Set<string>();
  private readonly seenOrder: string[] = [];

  public constructor(
    private readonly tenantId: string,
    private readonly namespace: string,
    private readonly replicaId: string,
    private readonly vectorClock: CausalVectorClock,
    private readonly config: GossipConfig = DEFAULT_GOSSIP_CONFIG
  ) {}

  public selectFanoutPeers(
    candidatePeerIds: readonly string[],
    excludePeerIds: ReadonlySet<string> = new Set(),
    rng: () => number = Math.random
  ): readonly string[] {
    const eligible = candidatePeerIds.filter((id) => id !== this.replicaId && !excludePeerIds.has(id));
    if (eligible.length <= this.config.fanout) {
      return [...eligible].sort((a, b) => a.localeCompare(b));
    }

    const pool = [...eligible];
    for (let i = 0; i < this.config.fanout; i++) {
      const j = i + Math.floor(rng() * (pool.length - i));
      const tmp = pool[i];
      pool[i] = pool[j] as string;
      pool[j] = tmp as string;
    }
    return pool.slice(0, this.config.fanout);
  }

  public async createDigestEnvelope(
    hotOperations: readonly IncrementalOperation<T>[],
    context: ExecutionContext
  ): Promise<Result<GossipEnvelope<T>, SyncConvergenceError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SyncConvergenceError(active.error.code, active.error.message));
    }

    const vcSnapshot = this.vectorClock.snapshot();
    const vcDigestRes = await this.vectorClock.computeDigestHex();
    if (!vcDigestRes.ok) return vcDigestRes;

    const boundedOps = hotOperations.slice(0, this.config.hotDeltaLimit);
    let gossipDigest: string;
    try {
      gossipDigest = await digestHex(
        "SHA-256",
        canonicalJson({
          kind: "GOSSIP_DIGEST",
          tenantId: this.tenantId,
          namespace: this.namespace,
          originReplicaId: this.replicaId,
          vcDigest: vcDigestRes.value,
          opIds: boundedOps.map((o) => o.opId)
        })
      );
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "SYNC_GOSSIP_ID_FAILED",
          `Failed generating Gossip envelope ID: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }

    const gossipId = `gsp:${gossipDigest.slice(0, 20)}`;
    this.recordSeenGossip(gossipId);

    return ok({
      gossipId,
      kind: "GOSSIP_DIGEST",
      tenantId: this.tenantId,
      namespace: this.namespace,
      originReplicaId: this.replicaId,
      senderReplicaId: this.replicaId,
      hopCount: 0,
      maxHops: this.config.maxHops,
      vectorClock: vcSnapshot,
      vectorClockDigestHex: vcDigestRes.value,
      operations: boundedOps,
      seenTraceReplicas: [this.replicaId]
    });
  }

  public async evaluateIncomingEnvelope(
    envelope: GossipEnvelope<T>,
    availablePeerIds: readonly string[],
    resolveLocalOperations: (ranges: readonly DivergenceDeltaRange[]) => readonly IncrementalOperation<T>[],
    rng: () => number = Math.random
  ): Promise<Result<GossipEvaluationResult<T>, SyncConvergenceError>> {
    if (envelope.tenantId !== this.tenantId || envelope.namespace !== this.namespace) {
      return err(
        new SyncConvergenceError(
          "SYNC_GOSSIP_SCOPE_MISMATCH",
          "Incoming Gossip envelope belongs to a different tenant or namespace."
        )
      );
    }

    if (this.seenGossipIds.has(envelope.gossipId)) {
      return ok({ duplicate: true, relation: "EQUAL", operationsToApply: [] });
    }
    this.recordSeenGossip(envelope.gossipId);

    const relation = this.vectorClock.compare(envelope.vectorClock);
    const localVcSnapshot = this.vectorClock.snapshot();
    const localVcDigestRes = await this.vectorClock.computeDigestHex();
    if (!localVcDigestRes.ok) return localVcDigestRes;

    let replyPullEnvelope: GossipEnvelope<T> | undefined;
    let replyPushEnvelope: GossipEnvelope<T> | undefined;

    if (envelope.kind === "GOSSIP_DIGEST" && (relation === "BEFORE" || relation === "CONCURRENT")) {
      const missingRanges = this.vectorClock.computeMissingRanges(envelope.vectorClock);
      if (missingRanges.length > 0) {
        replyPullEnvelope = {
          gossipId: `pull:${this.replicaId}:${envelope.gossipId.slice(4, 16)}`,
          kind: "GOSSIP_PULL_REQ",
          tenantId: this.tenantId,
          namespace: this.namespace,
          originReplicaId: this.replicaId,
          senderReplicaId: this.replicaId,
          hopCount: 0,
          maxHops: 1,
          vectorClock: localVcSnapshot,
          vectorClockDigestHex: localVcDigestRes.value,
          missingRanges,
          seenTraceReplicas: [this.replicaId]
        };
      }
    } else if (envelope.kind === "GOSSIP_PULL_REQ" && envelope.missingRanges) {
      const requestedOps = resolveLocalOperations(envelope.missingRanges);
      if (requestedOps.length > 0) {
        replyPushEnvelope = {
          gossipId: `push:${this.replicaId}:${envelope.gossipId.slice(5, 17)}`,
          kind: "GOSSIP_DELTA_PUSH",
          tenantId: this.tenantId,
          namespace: this.namespace,
          originReplicaId: this.replicaId,
          senderReplicaId: this.replicaId,
          hopCount: 0,
          maxHops: 1,
          vectorClock: localVcSnapshot,
          vectorClockDigestHex: localVcDigestRes.value,
          operations: requestedOps,
          seenTraceReplicas: [this.replicaId]
        };
      }
    }

    let forwardPlan: GossipDispatchPlan<T> | undefined;
    if (
      envelope.kind === "GOSSIP_DIGEST" &&
      envelope.hopCount + 1 < envelope.maxHops &&
      (relation === "BEFORE" || relation === "CONCURRENT")
    ) {
      const exclude = new Set<string>([
        ...envelope.seenTraceReplicas,
        envelope.senderReplicaId,
        this.replicaId
      ]);
      const targets = this.selectFanoutPeers(availablePeerIds, exclude, rng);
      if (targets.length > 0) {
        forwardPlan = {
          targetPeerIds: targets,
          envelope: {
            ...envelope,
            senderReplicaId: this.replicaId,
            hopCount: envelope.hopCount + 1,
            seenTraceReplicas: [...envelope.seenTraceReplicas, this.replicaId]
          }
        };
      }
    }

    return ok({
      duplicate: false,
      relation,
      operationsToApply: envelope.operations ?? [],
      ...(replyPullEnvelope ? { replyPullEnvelope } : {}),
      ...(replyPushEnvelope ? { replyPushEnvelope } : {}),
      ...(forwardPlan ? { forwardPlan } : {})
    });
  }

  private recordSeenGossip(gossipId: string): void {
    if (this.seenGossipIds.has(gossipId)) return;
    this.seenGossipIds.add(gossipId);
    this.seenOrder.push(gossipId);
    if (this.seenOrder.length > this.config.maxSeenCacheSize) {
      const oldest = this.seenOrder.shift();
      if (oldest) this.seenGossipIds.delete(oldest);
    }
  }
}
