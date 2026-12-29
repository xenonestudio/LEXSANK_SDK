// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { hashBounded, safeRandomBytes, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { SignatureError } from "./errors.js";
import type { KeyMetadataPort, NonceStorePort, SignerPort, VerifierPort } from "./ports.js";
import {
  DEFAULT_SIGNATURE_BOUNDS,
  type KeyPurpose,
  type SignatureAlgorithmId,
  type SignatureBounds,
  type SignatureEnvelope,
  type SignatureHeader,
  type SigningKeyRef
} from "./types.js";

const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildSignedBytes(header: SignatureHeader): Result<Uint8Array, SignatureError> {
  if (!header.domainSeparator.trim()) {
    return err(new SignatureError("DOMAIN_SEPARATOR_MISSING", "domainSeparator must not be empty"));
  }
  try {
    const headerJson = canonicalJson({
      schemaVersion: header.schemaVersion,
      purpose: header.purpose,
      issuedAtMs: header.issuedAtMs,
      expiresAtMs: header.expiresAtMs,
      hlcTimestamp: header.hlcTimestamp,
      nonceHex: header.nonceHex,
      payloadDigestHex: header.payloadDigestHex,
      tenantId: header.tenantId
    });
    return ok(textEncoder.encode(`LEXSANK-SIG-V1\n${header.domainSeparator}\n${headerJson}`));
  } catch (cause) {
    return err(new SignatureError("CANONICALIZATION_FAILED", "Failed to canonicalize signature header", undefined, cause));
  }
}

export async function computePayloadDigestHex(
  payload: unknown,
  bounds: SignatureBounds = DEFAULT_SIGNATURE_BOUNDS
): Promise<Result<string, SignatureError>> {
  let raw: string;
  try {
    raw = canonicalJson(payload);
  } catch (cause) {
    return err(new SignatureError("CANONICALIZATION_FAILED", "Failed to canonicalize payload", undefined, cause));
  }
  const encoded = textEncoder.encode(raw);
  if (encoded.byteLength > bounds.maxPayloadBytes) {
    return err(new SignatureError("PAYLOAD_TOO_LARGE", `Payload exceeds maxPayloadBytes (${bounds.maxPayloadBytes})`));
  }
  const hashed = await hashBounded(encoded, "SHA-256", "hex", {
    limits: { maxPayloadBytes: bounds.maxPayloadBytes }
  });
  if (!hashed.ok || typeof hashed.value !== "string") {
    return err(new SignatureError("PAYLOAD_TOO_LARGE", hashed.ok ? "Unexpected binary digest" : hashed.error.message));
  }
  return ok(hashed.value);
}

export interface SignatureEngineOptions {
  readonly signer?: SignerPort;
  readonly verifier: VerifierPort;
  readonly keyMetadata: KeyMetadataPort;
  readonly nonceStore?: NonceStorePort;
  readonly allowedAlgorithms: readonly SignatureAlgorithmId[];
  readonly bounds?: SignatureBounds;
  readonly clock?: ClockProvider;
}

export class SignatureEngine {
  private readonly signer?: SignerPort;
  private readonly verifier: VerifierPort;
  private readonly keyMetadata: KeyMetadataPort;
  private readonly nonceStore?: NonceStorePort;
  private readonly allowedAlgorithms: ReadonlySet<SignatureAlgorithmId>;
  private readonly bounds: SignatureBounds;
  private readonly clock: ClockProvider;

  public constructor(options: SignatureEngineOptions) {
    if (options.signer) this.signer = options.signer;
    this.verifier = options.verifier;
    this.keyMetadata = options.keyMetadata;
    if (options.nonceStore) this.nonceStore = options.nonceStore;
    this.allowedAlgorithms = new Set(options.allowedAlgorithms);
    this.bounds = options.bounds ?? DEFAULT_SIGNATURE_BOUNDS;
    this.clock = options.clock ?? new SystemClock();
  }

  public async signEnvelope<TPayload>(options: {
    readonly keyRef: SigningKeyRef;
    readonly domainSeparator: string;
    readonly purpose: KeyPurpose;
    readonly payload: TPayload;
    readonly ttlMs?: number;
    readonly hlcTimestamp?: string;
    readonly ctx: ExecutionContext;
  }): Promise<Result<SignatureEnvelope<TPayload>, SignatureError>> {
    const active = assertActiveContext(options.ctx);
    if (!active.ok) return err(new SignatureError("SIGNATURE_ABORTED", active.error.message));
    if (!this.signer) return err(new SignatureError("ADAPTER_FAILURE", "No SignerPort configured"));
    if (!this.allowedAlgorithms.has(options.keyRef.algorithm)) {
      return err(new SignatureError("ALGORITHM_NOT_ALLOWED", `Algorithm not allowed: ${options.keyRef.algorithm}`));
    }
    const digestRes = await computePayloadDigestHex(options.payload, this.bounds);
    if (!digestRes.ok) return digestRes;

    const nowMs = this.clock.nowMs();
    const nonceRes = safeRandomBytes(16);
    if (!nonceRes.ok) {
      return err(new SignatureError("ADAPTER_FAILURE", nonceRes.error.message));
    }
    const nonceHex = bytesToHex(nonceRes.value);
    nonceRes.value.fill(0);

    const header: SignatureHeader = {
      schemaVersion: 1,
      domainSeparator: options.domainSeparator,
      purpose: options.purpose,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + Math.max(1_000, options.ttlMs ?? this.bounds.defaultTtlMs),
      ...(options.hlcTimestamp !== undefined ? { hlcTimestamp: options.hlcTimestamp } : {}),
      nonceHex,
      payloadDigestHex: digestRes.value,
      ...(options.keyRef.tenantId !== undefined ? { tenantId: options.keyRef.tenantId } : {})
    };

    const bytesRes = buildSignedBytes(header);
    if (!bytesRes.ok) return bytesRes;

    const sigRes = await this.signer.sign(options.keyRef, bytesRes.value, options.ctx);
    if (!sigRes.ok) return sigRes;

    return ok({
      header,
      payload: options.payload,
      signatures: [
        {
          algorithm: options.keyRef.algorithm,
          keyId: options.keyRef.keyId,
          keyVersion: options.keyRef.keyVersion,
          signatureBytes: sigRes.value
        }
      ]
    });
  }

  public async verifyEnvelope<TPayload>(
    envelope: SignatureEnvelope<TPayload>,
    ctx: ExecutionContext
  ): Promise<Result<boolean, SignatureError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new SignatureError("SIGNATURE_ABORTED", active.error.message));

    const { header, payload, signatures } = envelope;
    if (header.schemaVersion !== 1 || !header.domainSeparator.trim()) {
      return err(new SignatureError("SIGNATURE_MALFORMED", "Invalid signature header"));
    }
    if (signatures.length === 0 || signatures.length > this.bounds.maxSignaturesPerEnvelope) {
      return err(new SignatureError("SIGNATURE_MALFORMED", "Invalid number of signatures"));
    }

    const nowMs = this.clock.nowMs();
    if (header.issuedAtMs > nowMs + this.bounds.maxClockSkewMs) {
      return err(new SignatureError("SIGNATURE_FUTURE_SKEW", "Signature issued in the future"));
    }
    if (header.expiresAtMs !== undefined && nowMs > header.expiresAtMs) {
      return err(new SignatureError("SIGNATURE_EXPIRED", "Signature envelope expired"));
    }

    const digestRes = await computePayloadDigestHex(payload, this.bounds);
    if (!digestRes.ok) return digestRes;
    if (!timingSafeEqualHex(digestRes.value, header.payloadDigestHex)) {
      return err(new SignatureError("SIGNATURE_INVALID", "Payload digest mismatch"));
    }

    const bytesRes = buildSignedBytes(header);
    if (!bytesRes.ok) return bytesRes;

    for (const sig of signatures) {
      if (!this.allowedAlgorithms.has(sig.algorithm)) {
        return err(new SignatureError("ALGORITHM_NOT_ALLOWED", `Algorithm not allowed: ${sig.algorithm}`));
      }
      const metaRes = await this.keyMetadata.getKeyMetadata(sig.keyId, sig.keyVersion, ctx);
      if (!metaRes.ok) return metaRes;
      const meta = metaRes.value;
      if (meta.status === "REVOKED") return err(new SignatureError("KEY_REVOKED", `Key revoked: ${sig.keyId}`));
      if (meta.status === "EXPIRED" || (meta.notAfterMs !== undefined && nowMs > meta.notAfterMs)) {
        return err(new SignatureError("KEY_EXPIRED", `Key expired: ${sig.keyId}`));
      }
      if (!meta.allowedPurposes.includes(header.purpose)) {
        return err(new SignatureError("KEY_PURPOSE_MISMATCH", `Key not allowed for purpose ${header.purpose}`));
      }
      if (meta.keyRef.tenantId !== undefined && meta.keyRef.tenantId !== ctx.tenantId) {
        return err(new SignatureError("TENANT_MISMATCH", "Key tenant mismatch"));
      }
      const vRes = await this.verifier.verify(meta.keyRef, bytesRes.value, sig.signatureBytes, ctx);
      if (!vRes.ok) return vRes;
      if (!vRes.value) {
        return err(new SignatureError("SIGNATURE_INVALID", "Cryptographic verification failed"));
      }
    }

    if (this.nonceStore) {
      const expiresAtMs = header.expiresAtMs ?? nowMs + this.bounds.defaultTtlMs;
      const consumed = await this.nonceStore.consumeIfUnused(header.domainSeparator, header.nonceHex, expiresAtMs, ctx);
      if (!consumed.ok) return consumed;
      if (!consumed.value) {
        return err(new SignatureError("REPLAY_DETECTED", "Signature nonce already consumed"));
      }
    }

    return ok(true);
  }
}
