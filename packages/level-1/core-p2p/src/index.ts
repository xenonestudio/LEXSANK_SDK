// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { WebCryptoHmacService, type HmacKeyDescriptor } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import { BoundedHlcClock, SystemClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";

export type P2pErrorCode =
  | "P2P_ABORTED"
  | "SEQUENCE_REPLAY_DETECTED"
  | "HLC_DRIFT_EXCEEDED"
  | "TENANT_MISMATCH"
  | "INVALID_SIGNATURE"
  | "INCOMPLETE_SIGNATURES"
  | "DOUBLE_SPEND_DETECTED"
  | "OWNERSHIP_INVALID";

export class P2pError extends KernelError {
  public constructor(code: P2pErrorCode, message: string, statusCode = 400, details?: Record<string, unknown>) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
    this.name = "P2pError";
  }
}

/* ============================================================================
 * 1. Hybrid Logical Clock (HLC) — Causal Ordering for 1-to-1 and 1-to-N Mesh
 * ============================================================================ */
export type HlcTimestamp = HlcStamp;

export function compareHlc(a: HlcTimestamp, b: HlcTimestamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs - b.physicalMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

export class HybridLogicalClock {
  private readonly inner: BoundedHlcClock;

  public constructor(
    nodeId: string,
    clock: ClockProvider = new SystemClock(),
    options?: { readonly maxDriftMs?: number }
  ) {
    this.inner = new BoundedHlcClock(nodeId, clock, options);
  }

  public tick(): HlcTimestamp {
    return this.inner.now();
  }

  public receiveBounded(remote: HlcTimestamp): Result<HlcTimestamp, P2pError> {
    const res = this.inner.receive(remote);
    if (!res.ok) {
      return err(new P2pError("HLC_DRIFT_EXCEEDED", "Remote peer HLC drift exceeds allowed window", 400));
    }
    return ok(res.value);
  }

  public receive(remote: HlcTimestamp): HlcTimestamp {
    const res = this.inner.receive(remote);
    return res.ok ? res.value : this.inner.now();
  }
}

/* ============================================================================
 * 2. Signed P2P Channel Session (Anti-Replay Sequence + Tenant Isolation)
 * ============================================================================ */
export interface P2pPacket<TPayload = unknown> {
  readonly tenantId: string;
  readonly correlationId: string;
  readonly senderId: string;
  readonly sequenceNumber: number;
  readonly hlc: HlcTimestamp;
  readonly payload: TPayload;
  readonly signatureHex: string;
}

export class P2pChannelSession {
  private outboundSeq = 0;
  private readonly lastInboundByPeer = new Map<string, { readonly seq: number; readonly hlcMs: number }>();
  private evictedWatermarkMs = 0;
  private readonly maxPeers: number;

  public constructor(
    private readonly localNodeId: string,
    private readonly tenantId: string,
    private readonly hlc: HybridLogicalClock,
    private readonly hmac: WebCryptoHmacService = new WebCryptoHmacService(),
    options?: { readonly maxPeers?: number }
  ) {
    this.maxPeers = Math.max(1, options?.maxPeers ?? 1024);
  }

  public async createPacket<TPayload>(
    payload: TPayload,
    signingKey: HmacKeyDescriptor,
    context: ExecutionContext
  ): Promise<Result<P2pPacket<TPayload>, P2pError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new P2pError("P2P_ABORTED", ctx.error.message, 499));
    if (context.tenantId !== this.tenantId) {
      return err(new P2pError("TENANT_MISMATCH", "Context tenantId does not match session tenant", 403));
    }

    const sequenceNumber = ++this.outboundSeq;
    const timestamp = this.hlc.tick();
    const unsigned = {
      tenantId: this.tenantId,
      correlationId: context.correlationId,
      senderId: this.localNodeId,
      sequenceNumber,
      hlc: timestamp,
      payload
    };
    const sigRes = await this.hmac.signHex(signingKey, canonicalJson(unsigned), context);
    if (!sigRes.ok) {
      return err(new P2pError("INVALID_SIGNATURE", sigRes.error.message, 500));
    }
    return ok({ ...unsigned, signatureHex: sigRes.value });
  }

  public async verifyPacket<TPayload>(
    packet: P2pPacket<TPayload>,
    peerKey: HmacKeyDescriptor,
    context: ExecutionContext
  ): Promise<Result<P2pPacket<TPayload>, P2pError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new P2pError("P2P_ABORTED", ctx.error.message, 499));
    if (packet.tenantId !== this.tenantId) {
      return err(new P2pError("TENANT_MISMATCH", "Packet tenantId mismatch", 403));
    }

    const peerState = this.lastInboundByPeer.get(packet.senderId);
    const lastSeq = peerState?.seq ?? 0;
    if (peerState === undefined && this.evictedWatermarkMs > 0 && packet.hlc.physicalMs <= this.evictedWatermarkMs) {
      return err(
        new P2pError(
          "SEQUENCE_REPLAY_DETECTED",
          `Packet from evicted/unknown peer hlc=${packet.hlc.physicalMs} <= watermark=${this.evictedWatermarkMs}`,
          409
        )
      );
    }
    if (packet.sequenceNumber <= lastSeq) {
      return err(
        new P2pError(
          "SEQUENCE_REPLAY_DETECTED",
          `Replay or out-of-order packet seq=${packet.sequenceNumber} <= last=${lastSeq}`,
          409
        )
      );
    }

    const unsigned = {
      tenantId: packet.tenantId,
      correlationId: packet.correlationId,
      senderId: packet.senderId,
      sequenceNumber: packet.sequenceNumber,
      hlc: packet.hlc,
      payload: packet.payload
    };
    const verRes = await this.hmac.verifyHex(peerKey, canonicalJson(unsigned), packet.signatureHex, context);
    if (!verRes.ok || !verRes.value) {
      return err(new P2pError("INVALID_SIGNATURE", "P2P packet signature invalid", 401));
    }

    const hlcRes = this.hlc.receiveBounded(packet.hlc);
    if (!hlcRes.ok) return hlcRes;

    if (this.lastInboundByPeer.has(packet.senderId)) {
      this.lastInboundByPeer.delete(packet.senderId);
    } else if (this.lastInboundByPeer.size >= this.maxPeers) {
      const oldest = this.lastInboundByPeer.entries().next().value as
        | [string, { readonly seq: number; readonly hlcMs: number }]
        | undefined;
      if (oldest !== undefined) {
        if (oldest[1].hlcMs > this.evictedWatermarkMs) {
          this.evictedWatermarkMs = oldest[1].hlcMs;
        }
        this.lastInboundByPeer.delete(oldest[0]);
      }
    }
    this.lastInboundByPeer.set(packet.senderId, { seq: packet.sequenceNumber, hlcMs: packet.hlc.physicalMs });
    return ok(packet);
  }
}

/* ============================================================================
 * 3. Optimistic Consensus: Atomic Multisig Receipt & Async Server Auditor
 * ============================================================================ */
export interface AssetTransferItem {
  readonly assetId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly stateVersion: number;
}

export interface TradeAgreement {
  readonly tenantId: string;
  readonly correlationId: string;
  readonly participants: readonly string[];
  readonly transfers: readonly AssetTransferItem[];
  readonly startedAtMs: number;
  readonly completedAtMs: number;
  readonly durationMs: number;
  readonly hlc: HlcTimestamp;
}

export interface AtomicMultisigReceipt {
  readonly agreement: TradeAgreement;
  readonly signaturesByNodeId: Readonly<Record<string, string>>;
}

export class MultisigReceiptBuilder {
  private readonly signatures = new Map<string, string>();

  public constructor(
    private readonly agreement: TradeAgreement,
    private readonly hmac: WebCryptoHmacService = new WebCryptoHmacService()
  ) {}

  public async signAs(
    nodeId: string,
    key: HmacKeyDescriptor,
    context: ExecutionContext
  ): Promise<Result<string, P2pError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new P2pError("P2P_ABORTED", ctx.error.message, 499));
    const sigRes = await this.hmac.signHex(key, canonicalJson(this.agreement), context);
    if (!sigRes.ok) return err(new P2pError("INVALID_SIGNATURE", sigRes.error.message, 500));
    this.signatures.set(nodeId, sigRes.value);
    return ok(sigRes.value);
  }

  public addSignature(nodeId: string, signatureHex: string): void {
    this.signatures.set(nodeId, signatureHex);
  }

  public build(): Result<AtomicMultisigReceipt, P2pError> {
    const record: Record<string, string> = {};
    for (const participant of this.agreement.participants) {
      const sig = this.signatures.get(participant);
      if (!sig) {
        return err(
          new P2pError("INCOMPLETE_SIGNATURES", `Missing signature from participant ${participant}`, 400)
        );
      }
      record[participant] = sig;
    }
    return ok({ agreement: this.agreement, signaturesByNodeId: record });
  }
}

export interface AuditVerdict {
  readonly status: "COMMITTED" | "REJECTED";
  readonly correlationId: string;
  readonly replayed: boolean;
  readonly auditedAtMs: number;
  readonly reason?: string;
}

export type OwnershipCheckFn = (
  transfer: AssetTransferItem,
  context: ExecutionContext
) => Promise<boolean>;

export class OptimisticAuditVerifier {
  private readonly idempotency: InMemoryIdempotencyStore<AuditVerdict>;
  private readonly spentAssetKeys: InMemoryIdempotencyStore<boolean>;

  public constructor(
    private readonly resolvePeerKey: (nodeId: string) => HmacKeyDescriptor | undefined,
    private readonly checkOwnership: OwnershipCheckFn,
    private readonly clock: ClockProvider = new SystemClock(),
    private readonly hmac: WebCryptoHmacService = new WebCryptoHmacService()
  ) {
    this.idempotency = new InMemoryIdempotencyStore<AuditVerdict>({
      maxEntries: 2048,
      defaultTtlMs: 300_000,
      clock: this.clock
    });
    this.spentAssetKeys = new InMemoryIdempotencyStore<boolean>({
      maxEntries: 4096,
      defaultTtlMs: 300_000,
      clock: this.clock
    });
  }

  public async auditReceipt(
    receipt: AtomicMultisigReceipt,
    context: ExecutionContext
  ): Promise<Result<AuditVerdict, P2pError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new P2pError("P2P_ABORTED", ctx.error.message, 499));

    const idemKey = `${receipt.agreement.tenantId}:${receipt.agreement.correlationId}`;
    const cached = this.idempotency.get(idemKey);
    if (cached) {
      return ok({ ...cached, replayed: true });
    }

    const canonicalAgreement = canonicalJson(receipt.agreement);

    // 1. Verify all participant signatures
    for (const participant of receipt.agreement.participants) {
      const sig = receipt.signaturesByNodeId[participant];
      const key = this.resolvePeerKey(participant);
      if (!sig || !key) {
        return err(new P2pError("INCOMPLETE_SIGNATURES", `Missing key or signature for ${participant}`, 401));
      }
      const verRes = await this.hmac.verifyHex(key, canonicalAgreement, sig, context);
      if (!verRes.ok || !verRes.value) {
        return err(new P2pError("INVALID_SIGNATURE", `Invalid signature from ${participant}`, 401));
      }
    }

    // 2. Ownership & double-spend verification
    const spendTokens: string[] = [];
    for (const transfer of receipt.agreement.transfers) {
      const spendKey = `${receipt.agreement.tenantId}:${transfer.assetId}:v${transfer.stateVersion}`;
      if (this.spentAssetKeys.get(spendKey)) {
        return err(
          new P2pError("DOUBLE_SPEND_DETECTED", `Asset ${transfer.assetId} v${transfer.stateVersion} already spent`, 409)
        );
      }
      const owns = await this.checkOwnership(transfer, context);
      if (!owns) {
        return err(new P2pError("OWNERSHIP_INVALID", `Ownership check failed for ${transfer.assetId}`, 403));
      }
      spendTokens.push(spendKey);
    }

    for (const tok of spendTokens) {
      this.spentAssetKeys.set(tok, true);
    }

    const verdict: AuditVerdict = {
      status: "COMMITTED",
      correlationId: receipt.agreement.correlationId,
      replayed: false,
      auditedAtMs: this.clock.nowMs()
    };
    this.idempotency.set(idemKey, verdict);
    return ok(verdict);
  }
}

export * from "./tactical.js";
