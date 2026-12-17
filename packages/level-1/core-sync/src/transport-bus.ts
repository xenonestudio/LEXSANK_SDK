// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, KernelError, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { TransportTier } from "./cooperative-topology.js";
import type { HlcStamp } from "./incremental-ops.js";

export type QoSLane =
  | "P0_CONTROL"
  | "P1_REALTIME_DELTA"
  | "P2_ANTI_ENTROPY"
  | "P3_SNAPSHOT_CHUNK";

export type TransportFrameKind =
  | "HELLO_HANDSHAKE"
  | "HEARTBEAT_LEASE"
  | "VECTOR_DIGEST_SUMMARY"
  | "DELTA_BATCH_PUSH"
  | "DELTA_RANGE_PULL_REQ"
  | "SNAPSHOT_CHUNK_FRAME"
  | "ACK_RECEIPT";

export interface TransportEnvelope<TPayload = unknown> {
  readonly protocolVersion: 2;
  readonly frameId: string;
  readonly tenantId: string;
  readonly namespace: string;
  readonly sourceReplicaId: string;
  readonly targetReplicaId: string;
  readonly lane: QoSLane;
  readonly kind: TransportFrameKind;
  readonly emittedHlc: HlcStamp;
  readonly payload: TPayload;
  readonly payloadDigestHex: string;
  readonly w3cBinaryTrace?: Uint8Array;
}

export interface TransportChannelAdapter {
  readonly channelId: string;
  readonly tier: TransportTier;
  readonly isOpen: boolean;
  readonly bufferedBytes: number;
  readonly maxBufferedBytes: number;
  sendFrame(envelope: TransportEnvelope): Promise<Result<void, TransportBusError>>;
  onFrame(handler: (envelope: TransportEnvelope) => void): () => void;
  onStateChange(handler: (open: boolean, reason?: string) => void): () => void;
}

export class TransportBusError extends KernelError {
  public constructor(code: string, message: string, details?: Record<string, unknown>) {
    super({ code, message, statusCode: 503, ...(details ? { details } : {}) });
    this.name = "TransportBusError";
  }
}

const LANE_PRIORITY_ORDER: readonly QoSLane[] = [
  "P0_CONTROL",
  "P1_REALTIME_DELTA",
  "P2_ANTI_ENTROPY",
  "P3_SNAPSHOT_CHUNK"
];

export class MultiplexedSyncTransportBus {
  private readonly adapters = new Map<string, TransportChannelAdapter>();
  private readonly queues = new Map<QoSLane, TransportEnvelope[]>();
  private readonly inboundHandlers = new Set<(env: TransportEnvelope) => Promise<void>>();
  private readonly seenFrameIds = new Set<string>();
  private readonly maxSeenCacheSize: number;
  private flushing = false;

  public constructor(options?: { readonly maxSeenCacheSize?: number }) {
    this.maxSeenCacheSize = Math.max(100, options?.maxSeenCacheSize ?? 8192);
    for (const lane of LANE_PRIORITY_ORDER) {
      this.queues.set(lane, []);
    }
  }

  public registerAdapter(targetReplicaId: string, adapter: TransportChannelAdapter): () => void {
    this.adapters.set(targetReplicaId, adapter);
    const unsubFrame = adapter.onFrame((env) => {
      void this.handleInboundEnvelope(env);
    });
    return () => {
      unsubFrame();
      if (this.adapters.get(targetReplicaId) === adapter) {
        this.adapters.delete(targetReplicaId);
      }
    };
  }

  public subscribeInbound(handler: (env: TransportEnvelope) => Promise<void>): () => void {
    this.inboundHandlers.add(handler);
    return () => {
      this.inboundHandlers.delete(handler);
    };
  }

  public async sealAndEnqueue<TPayload>(
    draft: Omit<TransportEnvelope<TPayload>, "protocolVersion" | "payloadDigestHex">,
    context: ExecutionContext
  ): Promise<Result<TransportEnvelope<TPayload>, TransportBusError>> {
    if (context.signal?.aborted) {
      return err(new TransportBusError("BUS_ENQUEUE_ABORTED", "Operation canceled by AbortSignal."));
    }

    if (draft.w3cBinaryTrace && draft.w3cBinaryTrace.byteLength !== 26) {
      return err(
        new TransportBusError(
          "INVALID_W3C_BINARY_TRACE",
          "W3C binary trace context must be exactly 26 bytes.",
          { actualLength: draft.w3cBinaryTrace.byteLength }
        )
      );
    }

    let payloadDigestHex: string;
    try {
      payloadDigestHex = await digestHex("SHA-256", canonicalJson(draft.payload ?? null));
    } catch (cause) {
      return err(
        new TransportBusError(
          "BUS_PAYLOAD_DIGEST_FAILED",
          `Failed computing payload SHA-256 checksum: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }

    const envelope: TransportEnvelope<TPayload> = {
      ...draft,
      protocolVersion: 2,
      payloadDigestHex
    };

    const laneQueue = this.queues.get(envelope.lane);
    if (!laneQueue) {
      return err(new TransportBusError("UNKNOWN_QOS_LANE", `Unknown QoS lane: ${envelope.lane}`));
    }

    laneQueue.push(envelope);
    void this.drainQueues(context);
    return ok(envelope);
  }

  public async drainQueues(context: ExecutionContext): Promise<Result<number, TransportBusError>> {
    if (this.flushing) return ok(0);
    this.flushing = true;
    let sentCount = 0;

    try {
      while (!context.signal?.aborted) {
        const nextEnvelope = this.dequeueHighestPriority();
        if (!nextEnvelope) break;

        const adapter = this.adapters.get(nextEnvelope.targetReplicaId);
        if (!adapter || !adapter.isOpen) {
          if (nextEnvelope.lane === "P0_CONTROL" || nextEnvelope.lane === "P1_REALTIME_DELTA") {
            this.queues.get(nextEnvelope.lane)?.unshift(nextEnvelope);
          }
          break;
        }

        if (
          adapter.bufferedBytes >= adapter.maxBufferedBytes &&
          nextEnvelope.lane !== "P0_CONTROL"
        ) {
          this.queues.get(nextEnvelope.lane)?.unshift(nextEnvelope);
          break;
        }

        const sendRes = await adapter.sendFrame(nextEnvelope);
        if (!sendRes.ok) {
          return err(
            new TransportBusError(
              "BUS_FRAME_TRANSMIT_FAILED",
              `Failed transmitting frame ${nextEnvelope.frameId} to ${nextEnvelope.targetReplicaId}: ${sendRes.error.message}`,
              { lane: nextEnvelope.lane, kind: nextEnvelope.kind }
            )
          );
        }
        sentCount += 1;
      }
      return ok(sentCount);
    } finally {
      this.flushing = false;
    }
  }

  private dequeueHighestPriority(): TransportEnvelope | undefined {
    for (const lane of LANE_PRIORITY_ORDER) {
      const q = this.queues.get(lane);
      if (q && q.length > 0) return q.shift();
    }
    return undefined;
  }

  private async handleInboundEnvelope(envelope: TransportEnvelope): Promise<void> {
    if (envelope.protocolVersion !== 2) return;
    if (this.seenFrameIds.has(envelope.frameId)) return;

    try {
      const computed = await digestHex("SHA-256", canonicalJson(envelope.payload ?? null));
      if (computed !== envelope.payloadDigestHex) return;
    } catch {
      return;
    }

    this.recordSeenFrame(envelope.frameId);
    for (const handler of this.inboundHandlers) {
      await handler(envelope);
    }
  }

  private recordSeenFrame(frameId: string): void {
    if (this.seenFrameIds.size >= this.maxSeenCacheSize) {
      const oldest = this.seenFrameIds.values().next().value;
      if (oldest !== undefined) this.seenFrameIds.delete(oldest);
    }
    this.seenFrameIds.add(frameId);
  }
}
