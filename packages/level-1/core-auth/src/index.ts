// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import { LruTtlCache, safeRandomBytes, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "SESSION_EXPIRED"
  | "TOKEN_SIGNATURE_INVALID"
  | "VAULT_ENCRYPT_FAILED"
  | "VAULT_DECRYPT_FAILED"
  | "AUTH_ABORTED";

export class AuthError extends KernelError {
  public constructor(code: AuthErrorCode, message: string, statusCode = 401, details?: Record<string, unknown>) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
    this.name = "AuthError";
  }
}

type SubtleCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
type SubtleBufferSource = Parameters<typeof globalThis.crypto.subtle.digest>[1];

export interface EncryptedCredential {
  readonly keyId: string;
  readonly ivHex: string;
  readonly ciphertextHex: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const HEX_RE = /^[0-9a-fA-F]+$/;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHexStrict(hex: string): Uint8Array | null {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !HEX_RE.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export class AesGcmCredentialVault {
  private readonly keyCache: LruTtlCache<SubtleCryptoKey>;

  public constructor(options?: { maxCachedKeys?: number; ttlMs?: number; clock?: ClockProvider }) {
    this.keyCache = new LruTtlCache<SubtleCryptoKey>({
      maxEntries: options?.maxCachedKeys ?? 32,
      defaultTtlMs: options?.ttlMs ?? 300_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public invalidateKey(keyId: string): void {
    this.keyCache.delete(keyId);
  }

  private async getKey(keyId: string, rawKey: Uint8Array): Promise<SubtleCryptoKey> {
    const cached = this.keyCache.get(keyId);
    if (cached) return cached;
    const imported = await globalThis.crypto.subtle.importKey(
      "raw",
      rawKey as unknown as SubtleBufferSource,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
    this.keyCache.set(keyId, imported);
    return imported;
  }

  public async encrypt(
    keyId: string,
    rawKey: Uint8Array,
    plaintext: string,
    context: ExecutionContext,
    rng?: (buf: Uint8Array) => Uint8Array
  ): Promise<Result<EncryptedCredential, AuthError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    const ivRes = safeRandomBytes(12, rng);
    if (!ivRes.ok) {
      return err(new AuthError("VAULT_ENCRYPT_FAILED", ivRes.error.message, 500));
    }
    const iv = ivRes.value;

    try {
      const aad = textEncoder.encode(`${context.tenantId}:${keyId}`);
      const key = await this.getKey(keyId, rawKey);
      const encrypted = await globalThis.crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: iv as unknown as SubtleBufferSource,
          additionalData: aad as unknown as SubtleBufferSource
        },
        key,
        textEncoder.encode(plaintext) as unknown as SubtleBufferSource
      );
      return ok({
        keyId,
        ivHex: toHex(iv),
        ciphertextHex: toHex(new Uint8Array(encrypted))
      });
    } catch {
      return err(new AuthError("VAULT_ENCRYPT_FAILED", "Failed to encrypt credential", 500));
    }
  }

  public async decrypt(
    rawKey: Uint8Array,
    credential: EncryptedCredential,
    context: ExecutionContext
  ): Promise<Result<string, AuthError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    const iv = fromHexStrict(credential.ivHex);
    const ciphertext = fromHexStrict(credential.ciphertextHex);
    if (!iv || iv.byteLength !== 12 || !ciphertext) {
      return err(new AuthError("VAULT_DECRYPT_FAILED", "Invalid encrypted credential format", 400));
    }

    try {
      const aad = textEncoder.encode(`${context.tenantId}:${credential.keyId}`);
      const key = await this.getKey(credential.keyId, rawKey);
      const decrypted = await globalThis.crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: iv as unknown as SubtleBufferSource,
          additionalData: aad as unknown as SubtleBufferSource
        },
        key,
        ciphertext as unknown as SubtleBufferSource
      );
      return ok(textDecoder.decode(decrypted));
    } catch {
      return err(new AuthError("VAULT_DECRYPT_FAILED", "Failed to decrypt credential", 401));
    }
  }
}

export interface SessionRecord {
  readonly sessionId: string;
  readonly fingerprintHex: string;
  readonly expiresAtMs: number;
}

export class SessionVerifier {
  private readonly clock: ClockProvider;

  public constructor(clock: ClockProvider = new SystemClock()) {
    this.clock = clock;
  }

  public verify(
    session: SessionRecord,
    presentedFingerprintHex: string,
    context: ExecutionContext
  ): Result<SessionRecord, AuthError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    if (this.clock.nowMs() >= session.expiresAtMs) {
      return err(new AuthError("SESSION_EXPIRED", "Session has expired", 401));
    }
    if (!timingSafeEqualHex(session.fingerprintHex, presentedFingerprintHex)) {
      return err(new AuthError("TOKEN_SIGNATURE_INVALID", "Session fingerprint mismatch", 401));
    }
    return ok(session);
  }
}

export interface TrustSignals {
  readonly sessionId: string;
  readonly ipSubnetDrift?: boolean;
  readonly deviceFingerprintShift?: boolean;
  readonly impossibleTravel?: boolean;
  readonly burstRequestsPerMin?: number;
  readonly failedActionRatio?: number;
}

export type TrustDecision = "allow" | "step_up" | "revoke";

export interface TrustAssessment {
  readonly riskScore: number;
  readonly decision: TrustDecision;
  readonly reasons: readonly string[];
}

export class AdaptiveTrustEvaluator {
  private readonly revokedSessions: LruTtlCache<boolean>;

  public constructor(options?: { maxRevokedEntries?: number; revocationTtlMs?: number; clock?: ClockProvider }) {
    this.revokedSessions = new LruTtlCache<boolean>({
      maxEntries: options?.maxRevokedEntries ?? 2048,
      defaultTtlMs: options?.revocationTtlMs ?? 3_600_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public isRevoked(sessionId: string): boolean {
    return this.revokedSessions.get(sessionId) === true;
  }

  public evaluateTrustScore(signals: TrustSignals, context: ExecutionContext): Result<TrustAssessment, AuthError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    if (this.isRevoked(signals.sessionId)) {
      return ok({ riskScore: 100, decision: "revoke", reasons: ["session_already_revoked"] });
    }

    let score = 0;
    const reasons: string[] = [];

    if (signals.ipSubnetDrift) {
      score += 20;
      reasons.push("ip_subnet_drift");
    }
    if (signals.deviceFingerprintShift) {
      score += 35;
      reasons.push("device_fingerprint_shift");
    }
    if (signals.impossibleTravel) {
      score += 60;
      reasons.push("impossible_travel");
    }
    if ((signals.burstRequestsPerMin ?? 0) > 120) {
      score += 30;
      reasons.push("anomalous_request_burst");
    }
    if ((signals.failedActionRatio ?? 0) > 0.4) {
      score += 25;
      reasons.push("high_failed_action_ratio");
    }

    const boundedScore = Math.min(100, score);
    const decision: TrustDecision = boundedScore > 70 ? "revoke" : boundedScore > 30 ? "step_up" : "allow";

    if (decision === "revoke") {
      this.revokedSessions.set(signals.sessionId, true);
    }

    return ok({ riskScore: boundedScore, decision, reasons });
  }
}
