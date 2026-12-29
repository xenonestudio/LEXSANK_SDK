// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject, safeJsonReviver } from "@lexsank/core-canonical";
import { digestHex, LruTtlCache, safeRandomBytes, timingSafeEqualBytes, timingSafeEqualHex } from "@lexsank/core-crypto";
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
  | "AUTH_ABORTED"
  | "HARDWARE_AUTH_REQUIRED"
  | "HARDWARE_CHALLENGE_INVALID"
  | "HARDWARE_ASSERTION_INVALID"
  | "HARDWARE_CLONE_DETECTED";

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
    this.keyCache.deleteByPrefix(`${keyId}:`);
  }

  private async getKey(keyId: string, rawKey: Uint8Array): Promise<SubtleCryptoKey> {
    const rawKeyHash = (await digestHex("SHA-256", rawKey)).slice(0, 16);
    const cacheKey = `${keyId}:${rawKeyHash}`;
    const cached = this.keyCache.get(cacheKey);
    if (cached) return cached;
    const imported = await globalThis.crypto.subtle.importKey(
      "raw",
      rawKey as unknown as SubtleBufferSource,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
    this.keyCache.set(cacheKey, imported);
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

export type HardwareAuthFactor = "passkey" | "tpm" | "yubikey";
export type UserHardwarePolicy = "optional" | "preferred" | "required";
export type HardwareSignatureAlgorithm = "ES256" | "EdDSA" | "RS256";

export interface HardwareCredentialRecord {
  readonly credentialId: string;
  readonly userId: string;
  readonly factor: HardwareAuthFactor;
  readonly algorithm: HardwareSignatureAlgorithm;
  readonly publicKeySpkiBase64: string;
  readonly signCount: number;
  readonly requireUserVerification?: boolean;
  readonly aaguid?: string;
}

export interface HardwareAuthChallenge {
  readonly challengeId: string;
  readonly challengeBase64Url: string;
  readonly userId: string;
  readonly rpId: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

export interface HardwareAssertionInput {
  readonly challengeId: string;
  readonly credentialId: string;
  readonly rpId: string;
  readonly flags: number;
  readonly signCount: number;
  readonly signedData: Uint8Array;
  readonly signature: Uint8Array;
  /** Standard WebAuthn/FIDO2 mode: authenticatorData (first 32B = sha256(rpId)) + clientDataJson */
  readonly authenticatorData?: Uint8Array;
  readonly clientDataJson?: Uint8Array | string;
}

export interface HardwareSignatureVerifier {
  verify(
    algorithm: HardwareSignatureAlgorithm,
    publicKeySpkiBase64: string,
    signedData: Uint8Array,
    signature: Uint8Array
  ): Promise<boolean>;
}

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function containsBytes(haystack: Uint8Array, needle: Uint8Array): boolean {
  if (needle.byteLength === 0 || needle.byteLength > haystack.byteLength) return false;
  const limit = haystack.byteLength - needle.byteLength;
  for (let i = 0; i <= limit; i++) {
    let matched = true;
    for (let j = 0; j < needle.byteLength; j++) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export class HardwareAuthService {
  private readonly verifier: HardwareSignatureVerifier;
  private readonly clock: ClockProvider;
  private readonly challengeTtlMs: number;
  private readonly maxCredentials: number;
  private readonly credentials = new Map<string, HardwareCredentialRecord>();
  private readonly userIndex = new Map<string, Set<string>>();
  private readonly userPolicies = new Map<string, UserHardwarePolicy>();
  private readonly challenges: LruTtlCache<HardwareAuthChallenge>;

  public constructor(
    verifier: HardwareSignatureVerifier,
    options?: {
      clock?: ClockProvider;
      challengeTtlMs?: number;
      maxChallenges?: number;
      maxCredentials?: number;
    }
  ) {
    this.verifier = verifier;
    this.clock = options?.clock ?? new SystemClock();
    this.challengeTtlMs = Math.max(5_000, options?.challengeTtlMs ?? 120_000);
    this.maxCredentials = Math.max(1, options?.maxCredentials ?? 10_000);
    this.challenges = new LruTtlCache<HardwareAuthChallenge>({
      maxEntries: options?.maxChallenges ?? 4096,
      defaultTtlMs: this.challengeTtlMs,
      clock: this.clock
    });
  }

  public setUserPolicy(userId: string, policy: UserHardwarePolicy): void {
    this.userPolicies.set(userId, policy);
  }

  public getUserPolicy(userId: string): UserHardwarePolicy {
    return this.userPolicies.get(userId) ?? "optional";
  }

  public shouldRequireHardwareAuth(userId: string, trustDecision?: TrustDecision): boolean {
    const policy = this.getUserPolicy(userId);
    const hasCreds = (this.userIndex.get(userId)?.size ?? 0) > 0;
    if (policy === "required") return true;
    if (trustDecision === "step_up" && hasCreds) return true;
    return false;
  }

  public registerCredential(
    record: HardwareCredentialRecord,
    context: ExecutionContext
  ): Result<HardwareCredentialRecord, AuthError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));
    if (!record.credentialId.trim() || !record.userId.trim() || !record.publicKeySpkiBase64.trim()) {
      return err(new AuthError("INVALID_CREDENTIALS", "Invalid hardware credential metadata", 400));
    }
    if (!this.credentials.has(record.credentialId) && this.credentials.size >= this.maxCredentials) {
      return err(new AuthError("INVALID_CREDENTIALS", "Hardware credential store capacity exceeded", 429));
    }
    this.credentials.set(record.credentialId, record);
    let set = this.userIndex.get(record.userId);
    if (!set) {
      set = new Set<string>();
      this.userIndex.set(record.userId, set);
    }
    set.add(record.credentialId);
    return ok(record);
  }

  public listUserCredentials(userId: string): readonly HardwareCredentialRecord[] {
    const ids = this.userIndex.get(userId);
    if (!ids || ids.size === 0) return [];
    const out: HardwareCredentialRecord[] = [];
    for (const id of ids) {
      const rec = this.credentials.get(id);
      if (rec) out.push(rec);
    }
    return out;
  }

  public removeCredential(credentialId: string, userId: string): boolean {
    const rec = this.credentials.get(credentialId);
    if (!rec || rec.userId !== userId) return false;
    this.credentials.delete(credentialId);
    this.userIndex.get(userId)?.delete(credentialId);
    return true;
  }

  public issueChallenge(
    userId: string,
    rpId: string,
    context: ExecutionContext,
    rng?: (buf: Uint8Array) => Uint8Array
  ): Result<HardwareAuthChallenge, AuthError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    const bytesRes = safeRandomBytes(32, rng);
    if (!bytesRes.ok) {
      return err(new AuthError("HARDWARE_CHALLENGE_INVALID", bytesRes.error.message, 500));
    }
    const idRes = safeRandomBytes(16, rng);
    if (!idRes.ok) {
      return err(new AuthError("HARDWARE_CHALLENGE_INVALID", idRes.error.message, 500));
    }

    const now = this.clock.nowMs();
    const challenge: HardwareAuthChallenge = {
      challengeId: toHex(idRes.value),
      challengeBase64Url: toBase64Url(bytesRes.value),
      userId,
      rpId,
      issuedAtMs: now,
      expiresAtMs: now + this.challengeTtlMs
    };
    this.challenges.set(challenge.challengeId, challenge);
    return ok(challenge);
  }

  public async verifyAssertion(
    input: HardwareAssertionInput,
    context: ExecutionContext
  ): Promise<Result<{ readonly credential: HardwareCredentialRecord; readonly verifiedUser: boolean }, AuthError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new AuthError("AUTH_ABORTED", ctx.error.message, 499));

    const challenge = this.challenges.get(input.challengeId);
    if (!challenge) {
      return err(new AuthError("HARDWARE_CHALLENGE_INVALID", "Challenge expired, unknown, or already used", 401));
    }
    // Single-use consumption (anti-replay)
    this.challenges.delete(input.challengeId);

    if (this.clock.nowMs() > challenge.expiresAtMs || challenge.rpId !== input.rpId) {
      return err(new AuthError("HARDWARE_CHALLENGE_INVALID", "Challenge expired or rpId mismatch", 401));
    }

    let dataToVerify = input.signedData;
    if (input.authenticatorData !== undefined && input.clientDataJson !== undefined) {
      // Standard WebAuthn/FIDO2 verification: rpIdHash === sha256(rpId) & signedData = authData || sha256(clientDataJSON)
      if (input.authenticatorData.byteLength < 37) {
        return err(new AuthError("HARDWARE_ASSERTION_INVALID", "Invalid WebAuthn authenticatorData length", 401));
      }
      const expectedRpHashBuf = await globalThis.crypto.subtle.digest(
        "SHA-256",
        textEncoder.encode(challenge.rpId) as unknown as SubtleBufferSource
      );
      const actualRpHash = input.authenticatorData.subarray(0, 32);
      if (!timingSafeEqualBytes(actualRpHash, new Uint8Array(expectedRpHashBuf))) {
        return err(new AuthError("HARDWARE_ASSERTION_INVALID", "WebAuthn rpIdHash mismatch", 401));
      }

      const clientDataBytes =
        typeof input.clientDataJson === "string"
          ? textEncoder.encode(input.clientDataJson)
          : input.clientDataJson;
      let parsedClientData: { type?: unknown; challenge?: unknown };
      try {
        parsedClientData = JSON.parse(textDecoder.decode(clientDataBytes), safeJsonReviver) as { type?: unknown; challenge?: unknown };
      } catch {
        return err(new AuthError("HARDWARE_ASSERTION_INVALID", "Malformed WebAuthn clientDataJSON", 401));
      }
      if (parsedClientData.type !== "webauthn.get" || parsedClientData.challenge !== challenge.challengeBase64Url) {
        return err(new AuthError("HARDWARE_ASSERTION_INVALID", "WebAuthn clientDataJSON challenge/type mismatch", 401));
      }

      const clientHashBuf = await globalThis.crypto.subtle.digest(
        "SHA-256",
        clientDataBytes as unknown as SubtleBufferSource
      );
      const clientHash = new Uint8Array(clientHashBuf);
      const combined = new Uint8Array(input.authenticatorData.byteLength + clientHash.byteLength);
      combined.set(input.authenticatorData, 0);
      combined.set(clientHash, input.authenticatorData.byteLength);
      dataToVerify = combined;
    } else {
      // Direct mode cryptographic challenge binding: signedData MUST include the issued challenge
      const expectedChallengeBytes = textEncoder.encode(challenge.challengeBase64Url);
      if (!containsBytes(input.signedData, expectedChallengeBytes)) {
        return err(
          new AuthError("HARDWARE_ASSERTION_INVALID", "Signed assertion payload does not bind issued challenge", 401)
        );
      }
    }

    const cred = this.credentials.get(input.credentialId);
    if (!cred || cred.userId !== challenge.userId) {
      return err(new AuthError("HARDWARE_ASSERTION_INVALID", "Unknown hardware credential for user", 401));
    }

    if ((input.flags & FLAG_USER_PRESENT) === 0) {
      return err(new AuthError("HARDWARE_ASSERTION_INVALID", "User Presence (UP) flag missing", 401));
    }

    const userVerified = (input.flags & FLAG_USER_VERIFIED) !== 0;
    if (cred.requireUserVerification && !userVerified) {
      return err(new AuthError("HARDWARE_ASSERTION_INVALID", "User Verification (UV) required by credential", 401));
    }

    // Strict monotonic counter check for physical tokens (YubiKey / TPM)
    if ((cred.signCount > 0 || input.signCount > 0) && input.signCount <= cred.signCount) {
      return err(
        new AuthError("HARDWARE_CLONE_DETECTED", "Hardware authenticator signCount did not advance", 403, {
          credentialId: cred.credentialId
        })
      );
    }

    const valid = await this.verifier.verify(
      cred.algorithm,
      cred.publicKeySpkiBase64,
      dataToVerify,
      input.signature
    );
    if (!valid) {
      return err(new AuthError("HARDWARE_ASSERTION_INVALID", "Hardware assertion signature verification failed", 401));
    }

    const updated: HardwareCredentialRecord = { ...cred, signCount: input.signCount };
    this.credentials.set(cred.credentialId, updated);
    return ok({ credential: updated, verifiedUser: userVerified });
  }
}
