// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, compareLex } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { compareHlcStamps, SyncConvergenceError, type HlcStamp } from "./incremental-ops.js";

export type TransportTier = "LOCAL_IPC" | "LAN_WEBRTC" | "CLOUD_RELAY" | "OFFLINE_QUEUE";

export type PeerTopologyRole = "EDGE_GATEWAY" | "MESH_PEER" | "RELAY_NODE" | "ISOLATED";

export interface TopologyPeerMetrics {
  readonly replicaId: string;
  readonly tier: TransportTier;
  readonly rttMs: number;
  readonly packetLossRatio: number;
  readonly isMetered: boolean;
  readonly onExternalPower: boolean;
  readonly lastSeenHlc: HlcStamp;
  readonly leaseExpiresAtMs: number;
}

export interface TopologyRouteDecision {
  readonly targetReplicaId: string;
  readonly tier: TransportTier;
  readonly role: PeerTopologyRole;
  readonly coalescingWindowMs: number;
  readonly maxFrameBytes: number;
  readonly reason: string;
}

export interface CooperativeTopologyConfig {
  readonly localReplicaId: string;
  readonly leaseDurationMs: number;
  readonly maxLanPeers: number;
  readonly relayFallbackThresholdMs: number;
}

export class CooperativeTopologyRouter {
  private readonly peers = new Map<string, TopologyPeerMetrics>();
  private currentGatewayId: string;

  public constructor(private readonly config: CooperativeTopologyConfig) {
    this.currentGatewayId = config.localReplicaId;
  }

  public get gatewayId(): string {
    return this.currentGatewayId;
  }

  public upsertPeerMetrics(metrics: TopologyPeerMetrics, nowMs: number): PeerTopologyRole {
    if (metrics.leaseExpiresAtMs <= nowMs && metrics.replicaId !== this.config.localReplicaId) {
      this.peers.delete(metrics.replicaId);
    } else {
      this.peers.set(metrics.replicaId, metrics);
    }
    return this.electDeterministicGateway(nowMs);
  }

  public evictExpiredPeers(nowMs: number): readonly string[] {
    const evicted: string[] = [];
    for (const [replicaId, peer] of this.peers.entries()) {
      if (replicaId !== this.config.localReplicaId && peer.leaseExpiresAtMs <= nowMs) {
        this.peers.delete(replicaId);
        evicted.push(replicaId);
      }
    }
    if (evicted.length > 0) this.electDeterministicGateway(nowMs);
    return evicted;
  }

  public electDeterministicGateway(nowMs: number): PeerTopologyRole {
    const candidates: TopologyPeerMetrics[] = [];
    for (const peer of this.peers.values()) {
      if (peer.leaseExpiresAtMs > nowMs && peer.tier !== "OFFLINE_QUEUE") {
        candidates.push(peer);
      }
    }

    if (candidates.length === 0) {
      this.currentGatewayId = this.config.localReplicaId;
      return "ISOLATED";
    }

    candidates.sort((a, b) => {
      const scoreDiff = this.computeGatewayScore(b) - this.computeGatewayScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      const hlcCmp = compareHlcStamps(b.lastSeenHlc, a.lastSeenHlc);
      if (hlcCmp !== 0) return hlcCmp;
      return compareLex(a.replicaId, b.replicaId);
    });

    this.currentGatewayId = (candidates[0] as TopologyPeerMetrics).replicaId;
    return this.currentGatewayId === this.config.localReplicaId ? "EDGE_GATEWAY" : "MESH_PEER";
  }

  private computeGatewayScore(peer: TopologyPeerMetrics): number {
    let score = 1000;
    if (peer.onExternalPower) score += 300;
    if (!peer.isMetered) score += 250;
    if (peer.tier === "LOCAL_IPC") score += 150;
    if (peer.tier === "LAN_WEBRTC") score += 100;
    score -= Math.min(400, Math.round(peer.rttMs * 0.5));
    score -= Math.min(500, Math.round(peer.packetLossRatio * 1000));
    return score;
  }

  public resolveOutboundRoutes(
    nowMs: number,
    priority: "REALTIME" | "BACKGROUND"
  ): readonly TopologyRouteDecision[] {
    const role = this.electDeterministicGateway(nowMs);
    const routes: TopologyRouteDecision[] = [];

    for (const peer of this.peers.values()) {
      if (peer.replicaId === this.config.localReplicaId || peer.leaseExpiresAtMs <= nowMs) {
        continue;
      }

      if (peer.tier === "LOCAL_IPC" || peer.tier === "LAN_WEBRTC") {
        routes.push({
          targetReplicaId: peer.replicaId,
          tier: peer.tier,
          role: peer.replicaId === this.currentGatewayId ? "EDGE_GATEWAY" : "MESH_PEER",
          coalescingWindowMs: priority === "REALTIME" ? 4 : 32,
          maxFrameBytes: 64 * 1024,
          reason: "Direct low-latency local mesh dissemination"
        });
      } else if (peer.tier === "CLOUD_RELAY" && role === "EDGE_GATEWAY") {
        routes.push({
          targetReplicaId: peer.replicaId,
          tier: "CLOUD_RELAY",
          role: "RELAY_NODE",
          coalescingWindowMs: peer.isMetered ? 250 : priority === "REALTIME" ? 16 : 120,
          maxFrameBytes: peer.isMetered ? 32 * 1024 : 256 * 1024,
          reason: "Elected Edge Gateway uplink to Cloud Relay"
        });
      }
    }

    return routes;
  }

  public async computeTopologyDigest(): Promise<Result<string, SyncConvergenceError>> {
    const snapshot = [...this.peers.values()]
      .map((p) => ({
        replicaId: p.replicaId,
        tier: p.tier,
        isMetered: p.isMetered,
        onExternalPower: p.onExternalPower
      }))
      .sort((a, b) => compareLex(a.replicaId, b.replicaId));

    try {
      return ok(
        await digestHex(
          "SHA-256",
          canonicalJson({
            localReplicaId: this.config.localReplicaId,
            gatewayId: this.currentGatewayId,
            peers: snapshot
          })
        )
      );
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "TOPOLOGY_DIGEST_FAILED",
          `Failed computing canonical topology digest: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }
  }
}
