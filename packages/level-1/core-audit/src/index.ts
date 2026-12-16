// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import {
  digestHex,
  signEd25519Hex,
  timingSafeEqualHex,
  verifyEd25519Hex,
  WebCryptoHmacService,
  type Ed25519KeyPair,
  type HmacKeyDescriptor,
  type HybridSignatureKeyPair,
  type HybridSignatureProvider
} from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { BoundedHlcClock, formatHlcStamp, SystemClock, type ClockProvider } from "@lexsank/core-time";

export const GENESIS_PREV_HASH = "0".repeat(64);

export interface AuditSignatureProof {
  readonly algorithm: "HMAC-SHA256" | "Ed25519" | "ML-DSA-65";
  readonly keyId: string;
  readonly keyVersion: number;
  readonly signatureHex: string;
}

export interface ImmutableAuditEntry {
  readonly sequence: number;
  readonly prevHash: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly causationId?: string;
  readonly actorId?: string;
  readonly traceId?: string;
  readonly spanId?: string;
  readonly hlcTimestamp: string;
  readonly recordedAtMs: number;
  readonly action: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly entryHash: string;
  readonly signatures: readonly AuditSignatureProof[];
}

export interface AppendAuditInput {
  readonly action: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly traceId?: string;
  readonly spanId?: string;
}

export interface ChainVerificationReport {
  readonly valid: boolean;
  readonly verifiedCount: number;
  readonly brokenAtSequence?: number;
  readonly reason?: string;
}

export function buildCanonicalAuditBody(
  entry: Omit<ImmutableAuditEntry, "entryHash" | "signatures">
): string {
  return canonicalJson({
    sequence: entry.sequence,
    prevHash: entry.prevHash,
    tenantId: entry.tenantId,
    correlationId: entry.correlationId,
    ...(entry.causationId !== undefined ? { causationId: entry.causationId } : {}),
    ...(entry.actorId !== undefined ? { actorId: entry.actorId } : {}),
    ...(entry.traceId !== undefined ? { traceId: entry.traceId } : {}),
    ...(entry.spanId !== undefined ? { spanId: entry.spanId } : {}),
    hlcTimestamp: entry.hlcTimestamp,
    recordedAtMs: entry.recordedAtMs,
    action: entry.action,
    payload: entry.payload
  });
}

export interface AuditDualSignerOptions {
  readonly hmacKey?: HmacKeyDescriptor;
  readonly ed25519?: { readonly keyId: string; readonly version: number; readonly keyPair: Ed25519KeyPair };
  readonly pqc?: {
    readonly keyId: string;
    readonly version: number;
    readonly provider: HybridSignatureProvider;
    readonly keyPair: HybridSignatureKeyPair;
  };
  readonly hmacService?: WebCryptoHmacService;
}

export class AuditDualSigner {
  private readonly hmac: WebCryptoHmacService;

  public constructor(private readonly options: AuditDualSignerOptions) {
    this.hmac = options.hmacService ?? new WebCryptoHmacService();
  }

  public async signHash(
    entryHash: string,
    context: ExecutionContext
  ): Promise<Result<readonly AuditSignatureProof[], KernelError>> {
    const proofs: AuditSignatureProof[] = [];

    if (this.options.hmacKey) {
      const hRes = await this.hmac.signHex(this.options.hmacKey, entryHash, context);
      if (!hRes.ok) return hRes;
      proofs.push({
        algorithm: "HMAC-SHA256",
        keyId: this.options.hmacKey.keyId,
        keyVersion: this.options.hmacKey.version,
        signatureHex: hRes.value
      });
    }

    if (this.options.ed25519) {
      const eRes = await signEd25519Hex(this.options.ed25519.keyPair.privateKey, entryHash, context);
      if (!eRes.ok) return eRes;
      proofs.push({
        algorithm: "Ed25519",
        keyId: this.options.ed25519.keyId,
        keyVersion: this.options.ed25519.version,
        signatureHex: eRes.value
      });
    }

    if (this.options.pqc) {
      const pRes = await this.options.pqc.provider.sign(
        this.options.pqc.keyPair.privateKeyClassical,
        this.options.pqc.keyPair.privateKeyPqc,
        entryHash,
        context
      );
      if (!pRes.ok) return pRes;
      proofs.push({
        algorithm: "ML-DSA-65",
        keyId: this.options.pqc.keyId,
        keyVersion: this.options.pqc.version,
        signatureHex: `${pRes.value.classicalHex}.${pRes.value.pqcHex}`
      });
    }

    if (proofs.length === 0) {
      return err(new KernelError({ code: "NO_AUDIT_SIGNER_CONFIGURED", message: "At least one signer required", statusCode: 500 }));
    }
    return ok(proofs);
  }

  public async verifyProofs(
    entryHash: string,
    proofs: readonly AuditSignatureProof[],
    context: ExecutionContext
  ): Promise<boolean> {
    if (proofs.length === 0) return false;

    let verifiedHmac = false;
    let verifiedEd25519 = false;
    let verifiedPqc = false;

    for (const proof of proofs) {
      if (proof.algorithm === "HMAC-SHA256") {
        if (
          !this.options.hmacKey ||
          this.options.hmacKey.keyId !== proof.keyId ||
          this.options.hmacKey.version !== proof.keyVersion
        ) {
          return false;
        }
        const ver = await this.hmac.verifyHex(this.options.hmacKey, entryHash, proof.signatureHex, context);
        if (!ver.ok || !ver.value) return false;
        verifiedHmac = true;
      } else if (proof.algorithm === "Ed25519") {
        if (
          !this.options.ed25519 ||
          this.options.ed25519.keyId !== proof.keyId ||
          this.options.ed25519.version !== proof.keyVersion
        ) {
          return false;
        }
        const ver = await verifyEd25519Hex(
          this.options.ed25519.keyPair.publicKey,
          entryHash,
          proof.signatureHex,
          context
        );
        if (!ver.ok || !ver.value) return false;
        verifiedEd25519 = true;
      } else if (proof.algorithm === "ML-DSA-65") {
        if (
          !this.options.pqc ||
          this.options.pqc.keyId !== proof.keyId ||
          this.options.pqc.version !== proof.keyVersion
        ) {
          return false;
        }
        const parts = proof.signatureHex.split(".");
        if (parts.length !== 2) return false;
        const ver = await this.options.pqc.provider.verify(
          this.options.pqc.keyPair.publicKeyClassical,
          this.options.pqc.keyPair.publicKeyPqc,
          entryHash,
          { classicalHex: parts[0] ?? "", pqcHex: parts[1] ?? "" },
          context
        );
        if (!ver.ok || !ver.value) return false;
        verifiedPqc = true;
      } else {
        return false;
      }
    }

    if (this.options.hmacKey && !verifiedHmac) return false;
    if (this.options.ed25519 && !verifiedEd25519) return false;
    if (this.options.pqc && !verifiedPqc) return false;
    return true;
  }
}

export class ImmutableAuditLedger {
  private readonly entries: ImmutableAuditEntry[] = [];
  private readonly clock: ClockProvider;
  private readonly hlc: BoundedHlcClock;
  private readonly maxInMemoryEntries: number;
  private retainedGenesisHash: string = GENESIS_PREV_HASH;
  private currentHeadHash: string = GENESIS_PREV_HASH;
  private currentSequence = 0;

  public constructor(
    private readonly signer: AuditDualSigner,
    options?: {
      readonly nodeId?: string;
      readonly clock?: ClockProvider;
      readonly hlc?: BoundedHlcClock;
      readonly maxInMemoryEntries?: number;
    }
  ) {
    this.clock = options?.clock ?? new SystemClock();
    this.hlc = options?.hlc ?? new BoundedHlcClock(options?.nodeId ?? "audit-node", this.clock);
    this.maxInMemoryEntries = Math.max(1, options?.maxInMemoryEntries ?? 10_000);
  }

  public get headHash(): string {
    return this.currentHeadHash;
  }

  public get genesisHash(): string {
    return this.retainedGenesisHash;
  }

  public get length(): number {
    return this.entries.length;
  }

  public getEntries(): readonly ImmutableAuditEntry[] {
    return this.entries;
  }

  public async append(
    input: AppendAuditInput,
    context: ExecutionContext
  ): Promise<Result<ImmutableAuditEntry, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const sequence = this.currentSequence + 1;
    const prevHash = this.currentHeadHash;
    const sanitizedPayload = redactObject(input.payload);
    const unsigned: Omit<ImmutableAuditEntry, "entryHash" | "signatures"> = {
      sequence,
      prevHash,
      tenantId: context.tenantId,
      correlationId: context.correlationId,
      ...(context.causationId !== undefined ? { causationId: context.causationId } : {}),
      ...(context.actorId !== undefined ? { actorId: context.actorId } : {}),
      ...(input.traceId !== undefined ? { traceId: input.traceId } : {}),
      ...(input.spanId !== undefined ? { spanId: input.spanId } : {}),
      hlcTimestamp: formatHlcStamp(this.hlc.now()),
      recordedAtMs: this.clock.nowMs(),
      action: input.action,
      payload: sanitizedPayload
    };

    const entryHash = await digestHex("SHA-256", buildCanonicalAuditBody(unsigned));
    const sigRes = await this.signer.signHash(entryHash, context);
    if (!sigRes.ok) return sigRes;

    const entry: ImmutableAuditEntry = {
      ...unsigned,
      entryHash,
      signatures: sigRes.value
    };

    if (this.entries.length >= this.maxInMemoryEntries) {
      const evicted = this.entries.shift();
      if (evicted) this.retainedGenesisHash = evicted.entryHash;
    }
    this.entries.push(entry);
    this.currentSequence = sequence;
    this.currentHeadHash = entryHash;
    return ok(entry);
  }

  public async verifyChain(
    context: ExecutionContext,
    expectedGenesisHash: string = this.retainedGenesisHash,
    externalEntries?: readonly ImmutableAuditEntry[]
  ): Promise<ChainVerificationReport> {
    const list = externalEntries ?? this.entries;
    let expectedPrev = expectedGenesisHash;
    let verifiedCount = 0;

    for (const entry of list) {
      if (!timingSafeEqualHex(entry.prevHash, expectedPrev)) {
        return {
          valid: false,
          verifiedCount,
          brokenAtSequence: entry.sequence,
          reason: "PREV_HASH_MISMATCH"
        };
      }

      const recomputedHash = await digestHex("SHA-256", buildCanonicalAuditBody(entry));
      if (!timingSafeEqualHex(recomputedHash, entry.entryHash)) {
        return {
          valid: false,
          verifiedCount,
          brokenAtSequence: entry.sequence,
          reason: "ENTRY_HASH_TAMPERED"
        };
      }

      const sigValid = await this.signer.verifyProofs(entry.entryHash, entry.signatures, context);
      if (!sigValid) {
        return {
          valid: false,
          verifiedCount,
          brokenAtSequence: entry.sequence,
          reason: "SIGNATURE_VERIFICATION_FAILED"
        };
      }

      expectedPrev = entry.entryHash;
      verifiedCount += 1;
    }

    return { valid: true, verifiedCount };
  }
}
