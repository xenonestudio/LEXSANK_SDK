// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type KernelError,
  type Result
} from "@lexsank/core-kernel";
import type { GossipEnvelope } from "./gossip-protocol.js";

export type PeerLinkKind = "DIRECT_MESH" | "RELAY_SERVER";

export interface PeerLinkMetrics {
  readonly peerId: string;
  readonly linkKind: PeerLinkKind;
  readonly connected: boolean;
  readonly rttMs: number;
  readonly packetLossRatio: number;
  readonly lastSeenAtMs: number;
}

export interface HybridRouterConfig {
  readonly maxDirectRttMs: number;
  readonly maxDirectPacketLoss: number;
  readonly peerStaleTimeoutMs: number;
  readonly relayNodeId: string;
}

export const DEFAULT_HYBRID_ROUTER_CONFIG: HybridRouterConfig = {
  maxDirectRttMs: 180,
  maxDirectPacketLoss: 0.08,
  peerStaleTimeoutMs: 15_000,
  relayNodeId: "relay:edge-primary"
};

export interface HybridTransportAdapter {
  sendDirectMesh<T>(
    peerId: string,
    envelope: GossipEnvelope<T>,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
  sendViaRelay<T>(
    relayNodeId: string,
    targetPeerIds: readonly string[],
    envelope: GossipEnvelope<T>,
    persistStoreAndForward: boolean,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
}

export interface HybridDispatchOutcome {
  readonly directDeliveredPeers: readonly string[];
  readonly relayedPeers: readonly string[];
  readonly storedInRelayMailbox: boolean;
}

export class HybridTopologyRouter {
  private readonly linkMetrics = new Map<string, PeerLinkMetrics>();

  public constructor(
    private readonly adapter: HybridTransportAdapter,
    private readonly config: HybridRouterConfig = DEFAULT_HYBRID_ROUTER_CONFIG
  ) {}

  public updatePeerMetrics(metrics: PeerLinkMetrics): void {
    this.linkMetrics.set(`${metrics.peerId}:${metrics.linkKind}`, metrics);
  }

  public isDirectMeshHealthy(peerId: string, nowMs: number): boolean {
    const direct = this.linkMetrics.get(`${peerId}:DIRECT_MESH`);
    if (!direct || !direct.connected) return false;
    if (nowMs - direct.lastSeenAtMs > this.config.peerStaleTimeoutMs) return false;
    return (
      direct.rttMs <= this.config.maxDirectRttMs &&
      direct.packetLossRatio <= this.config.maxDirectPacketLoss
    );
  }

  public async dispatchEnvelope<T>(
    targetPeerIds: readonly string[],
    envelope: GossipEnvelope<T>,
    options: { readonly nowMs: number; readonly persistOfflineMailbox: boolean },
    context: ExecutionContext
  ): Promise<Result<HybridDispatchOutcome, KernelError>> {
    const active = assertActiveContext(context);
    if (!active.ok) return err(active.error);

    const directTargets: string[] = [];
    const relayTargets: string[] = [];

    for (const peerId of targetPeerIds) {
      if (this.isDirectMeshHealthy(peerId, options.nowMs)) directTargets.push(peerId);
      else relayTargets.push(peerId);
    }

    const directDeliveredPeers: string[] = [];
    const fallbackToRelayPeers: string[] = [...relayTargets];

    for (const peerId of directTargets) {
      const directRes = await this.adapter.sendDirectMesh(peerId, envelope, context);
      if (directRes.ok) directDeliveredPeers.push(peerId);
      else fallbackToRelayPeers.push(peerId);
    }

    let storedInRelayMailbox = false;
    if (fallbackToRelayPeers.length > 0 || options.persistOfflineMailbox) {
      const relayRes = await this.adapter.sendViaRelay(
        this.config.relayNodeId,
        fallbackToRelayPeers,
        envelope,
        options.persistOfflineMailbox,
        context
      );
      if (!relayRes.ok) {
        if (directDeliveredPeers.length === 0) return relayRes;
      } else {
        storedInRelayMailbox = options.persistOfflineMailbox;
      }
    }

    return ok({
      directDeliveredPeers,
      relayedPeers: fallbackToRelayPeers,
      storedInRelayMailbox
    });
  }
}
