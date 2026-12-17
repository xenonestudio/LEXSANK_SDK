// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type KernelError,
  type Result,
} from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import {
  compareHlcStamps,
  IntelligenceWorkflowError,
  type MultimodalChannelKind,
} from "./workflow-contracts.js";

export interface MultimodalPacket {
  readonly packetId: string;
  readonly tenantId: string;
  readonly runId: string;
  readonly channel: MultimodalChannelKind;
  readonly generationEpoch: number;
  readonly hlc: HlcStamp;
  readonly ptsMicros: number;
  readonly durationMicros: number;
  readonly mimeType: string;
  readonly byteLength: number;
  readonly payloadDigestHex: string;
  readonly payloadRef: string | Uint8Array | Readonly<Record<string, unknown>>;
  readonly isKeyframe?: boolean;
}

export interface MultimodalLanePolicy {
  readonly channel: MultimodalChannelKind;
  readonly maxBufferedPackets: number;
  readonly maxBufferedBytes: number;
  readonly alignmentWindowMicros: number;
  readonly dropOldestOnOverflow: boolean;
}

export interface AlignedMultimodalBundle {
  readonly bundleId: string;
  readonly tenantId: string;
  readonly runId: string;
  readonly generationEpoch: number;
  readonly anchorHlc: HlcStamp;
  readonly windowStartMicros: number;
  readonly windowEndMicros: number;
  readonly packetsByChannel: Readonly<Partial<Record<MultimodalChannelKind, readonly MultimodalPacket[]>>>;
  readonly totalBytes: number;
  readonly droppedPacketCount: number;
  readonly bundleDigestHex: string;
}

export interface MultimodalControllerMetrics {
  readonly generationEpoch: number;
  readonly totalEnqueued: number;
  readonly totalDropped: number;
  readonly totalDeduplicated: number;
  readonly activeBufferedBytes: number;
}

export const DEFAULT_MULTIMODAL_LANE_POLICIES: Readonly<Record<MultimodalChannelKind, MultimodalLanePolicy>> = Object.freeze({
  TEXT: { channel: "TEXT", maxBufferedPackets: 256, maxBufferedBytes: 512 * 1024, alignmentWindowMicros: 500_000, dropOldestOnOverflow: false },
  AUDIO: { channel: "AUDIO", maxBufferedPackets: 128, maxBufferedBytes: 2 * 1024 * 1024, alignmentWindowMicros: 300_000, dropOldestOnOverflow: true },
  VIDEO: { channel: "VIDEO", maxBufferedPackets: 16, maxBufferedBytes: 8 * 1024 * 1024, alignmentWindowMicros: 300_000, dropOldestOnOverflow: true },
  IMAGE: { channel: "IMAGE", maxBufferedPackets: 12, maxBufferedBytes: 12 * 1024 * 1024, alignmentWindowMicros: 1_000_000, dropOldestOnOverflow: false },
  EMBEDDING: { channel: "EMBEDDING", maxBufferedPackets: 64, maxBufferedBytes: 1024 * 1024, alignmentWindowMicros: 250_000, dropOldestOnOverflow: false },
});

export class MultimodalExecutionController {
  readonly #lanes = new Map<MultimodalChannelKind, MultimodalPacket[]>();
  readonly #seenImageDigests = new Set<string>();
  readonly #hlc: BoundedHlcClock;
  readonly #policies: Readonly<Record<MultimodalChannelKind, MultimodalLanePolicy>>;
  #generationEpoch = 1;
  #totalEnqueued = 0;
  #totalDropped = 0;
  #totalDeduplicated = 0;

  constructor(
    public readonly tenantId: string,
    public readonly runId: string,
    nodeId: string,
    clock?: ClockProvider,
    policies: Readonly<Record<MultimodalChannelKind, MultimodalLanePolicy>> = DEFAULT_MULTIMODAL_LANE_POLICIES
  ) {
    this.#hlc = new BoundedHlcClock(nodeId, clock);
    this.#policies = policies;
    for (const ch of Object.keys(policies) as MultimodalChannelKind[]) {
      this.#lanes.set(ch, []);
    }
  }

  public getCurrentEpoch(): number {
    return this.#generationEpoch;
  }

  public triggerBargeIn(context: ExecutionContext): Result<{ generationEpoch: number; hlc: HlcStamp }, KernelError> {
    const active = assertActiveContext(context);
    if (!active.ok) return active;
    if (context.tenantId !== this.tenantId) {
      return err(new IntelligenceWorkflowError("MULTIMODAL_TENANT_MISMATCH", "Tenant no autorizado para barge-in.", 403));
    }
    this.#generationEpoch++;
    for (const q of this.#lanes.values()) q.length = 0;
    this.#seenImageDigests.clear();
    return ok({ generationEpoch: this.#generationEpoch, hlc: this.#hlc.now() });
  }

  public ingestPacket(
    packet: Omit<MultimodalPacket, "hlc" | "generationEpoch"> & { readonly generationEpoch?: number },
    context: ExecutionContext
  ): Result<{ accepted: boolean; reason?: string; packet?: MultimodalPacket }, KernelError> {
    const active = assertActiveContext(context);
    if (!active.ok) return active;
    if (packet.tenantId !== this.tenantId || context.tenantId !== this.tenantId) {
      return err(new IntelligenceWorkflowError("MULTIMODAL_TENANT_ISOLATION_VIOLATION", "Paquete de otro tenant.", 403));
    }
    if (packet.runId !== this.runId) {
      return err(new IntelligenceWorkflowError("MULTIMODAL_RUN_MISMATCH", "runId invalido.", 400));
    }

    const epoch = packet.generationEpoch ?? this.#generationEpoch;
    if (epoch < this.#generationEpoch) {
      this.#totalDropped++;
      return ok({ accepted: false, reason: "STALE_GENERATION_EPOCH" });
    }

    const policy = this.#policies[packet.channel];
    const queue = this.#lanes.get(packet.channel)!;

    if (packet.channel === "IMAGE") {
      if (this.#seenImageDigests.has(packet.payloadDigestHex)) {
        this.#totalDeduplicated++;
        return ok({ accepted: false, reason: "DUPLICATE_IMAGE_DIGEST" });
      }
      this.#seenImageDigests.add(packet.payloadDigestHex);
    }

    let currentBytes = queue.reduce((acc, item) => acc + item.byteLength, 0);
    while (queue.length >= policy.maxBufferedPackets || currentBytes + packet.byteLength > policy.maxBufferedBytes) {
      if (!policy.dropOldestOnOverflow) {
        return err(
          new IntelligenceWorkflowError(
            "MULTIMODAL_LANE_BACKPRESSURE",
            `Carril ${packet.channel} lleno sin descarte automatico.`,
            429
          )
        );
      }
      const evicted = queue.shift();
      if (!evicted) break;
      currentBytes -= evicted.byteLength;
      this.#totalDropped++;
    }

    const stamped: MultimodalPacket = {
      ...packet,
      generationEpoch: epoch,
      hlc: this.#hlc.now(),
    };
    queue.push(stamped);
    queue.sort((a, b) => (a.ptsMicros !== b.ptsMicros ? a.ptsMicros - b.ptsMicros : compareHlcStamps(a.hlc, b.hlc)));
    this.#totalEnqueued++;
    return ok({ accepted: true, packet: stamped });
  }

  public async drainAlignedBundle(
    anchorPtsMicros: number,
    requiredChannels: readonly MultimodalChannelKind[],
    context: ExecutionContext
  ): Promise<Result<AlignedMultimodalBundle, KernelError>> {
    const active = assertActiveContext(context);
    if (!active.ok) return active;
    if (context.tenantId !== this.tenantId) {
      return err(new IntelligenceWorkflowError("MULTIMODAL_TENANT_MISMATCH", "Tenant no autorizado.", 403));
    }

    const packetsByChannel: Partial<Record<MultimodalChannelKind, MultimodalPacket[]>> = {};
    let totalBytes = 0;
    let minPts = anchorPtsMicros;
    let maxPts = anchorPtsMicros;

    for (const channel of Object.keys(this.#policies) as MultimodalChannelKind[]) {
      const policy = this.#policies[channel];
      const queue = this.#lanes.get(channel)!;
      const half = Math.floor(policy.alignmentWindowMicros / 2);
      const low = anchorPtsMicros - half;
      const high = anchorPtsMicros + half;

      const selected: MultimodalPacket[] = [];
      const remaining: MultimodalPacket[] = [];
      for (const pkt of queue) {
        if (pkt.ptsMicros < low) {
          this.#totalDropped++;
        } else if (pkt.ptsMicros <= high) {
          selected.push(pkt);
        } else {
          remaining.push(pkt);
        }
      }

      let finalSelected = selected;
      if (channel === "VIDEO" && selected.length > 1) {
        const keyframes = selected.filter((p) => p.isKeyframe);
        const winner = keyframes.length > 0 ? keyframes[keyframes.length - 1]! : selected[selected.length - 1]!;
        this.#totalDropped += selected.length - 1;
        finalSelected = [winner];
      }

      queue.length = 0;
      queue.push(...remaining);

      if (finalSelected.length > 0) {
        packetsByChannel[channel] = finalSelected;
        for (const p of finalSelected) {
          totalBytes += p.byteLength;
          if (p.ptsMicros < minPts) minPts = p.ptsMicros;
          if (p.ptsMicros + p.durationMicros > maxPts) maxPts = p.ptsMicros + p.durationMicros;
        }
      }
    }

    for (const reqCh of requiredChannels) {
      if (!packetsByChannel[reqCh] || packetsByChannel[reqCh]!.length === 0) {
        return err(
          new IntelligenceWorkflowError(
            "MULTIMODAL_MISSING_REQUIRED_CHANNEL",
            `Falta la modalidad obligatoria ${reqCh} en la ventana de alineacion.`,
            422
          )
        );
      }
    }

    const anchorHlc = this.#hlc.now();
    const payloadDigest = await digestHex(
      "SHA-256",
      canonicalJson({
        tenantId: this.tenantId,
        runId: this.runId,
        generationEpoch: this.#generationEpoch,
        anchorHlc,
        packetsByChannel: Object.fromEntries(
          Object.entries(packetsByChannel).map(([ch, list]) => [
            ch,
            (list ?? []).map((p) => ({ packetId: p.packetId, digest: p.payloadDigestHex, pts: p.ptsMicros })),
          ])
        ),
      })
    );

    return ok({
      bundleId: `mmb_${payloadDigest.slice(0, 24)}`,
      tenantId: this.tenantId,
      runId: this.runId,
      generationEpoch: this.#generationEpoch,
      anchorHlc,
      windowStartMicros: minPts,
      windowEndMicros: maxPts,
      packetsByChannel,
      totalBytes,
      droppedPacketCount: this.#totalDropped,
      bundleDigestHex: payloadDigest,
    });
  }

  public getMetrics(): MultimodalControllerMetrics {
    let activeBufferedBytes = 0;
    for (const q of this.#lanes.values()) {
      for (const p of q) activeBufferedBytes += p.byteLength;
    }
    return {
      generationEpoch: this.#generationEpoch,
      totalEnqueued: this.#totalEnqueued,
      totalDropped: this.#totalDropped,
      totalDeduplicated: this.#totalDeduplicated,
      activeBufferedBytes,
    };
  }
}
