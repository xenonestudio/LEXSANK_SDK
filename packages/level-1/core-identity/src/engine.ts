// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { hashBounded, safeRandomBytes, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock, type ClockProvider } from "@lexsank/core-time";
import { IdentityError } from "./errors.js";
import type { CryptoKeyStorePort, HardwareAttestorPort, IdentityStoragePort } from "./ports.js";
import type {
  DidDocument,
  IdentitySession,
  NodeIdentity,
  VerifiableCredential
} from "./types.js";

const DID_RE = /^did:lexsank:[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+$/;
const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateDid(did: string): Result<string, IdentityError> {
  const clean = did.trim();
  if (!DID_RE.test(clean)) {
    return err(new IdentityError("DID_INVALID_FORMAT", `Invalid LexSank DID format: ${did}`, 400));
  }
  return ok(clean);
}

export function buildDidDocument(
  identity: NodeIdentity,
  clock: ClockProvider = new SystemClock()
): Result<DidDocument, IdentityError> {
  const didOk = validateDid(identity.did);
  if (!didOk.ok) return didOk;
  return ok({
    id: didOk.value,
    controller: didOk.value,
    tenantId: identity.tenantId,
    trustLevel: identity.trustLevel,
    verificationMethod: identity.activeKeys.map((k) => ({
      id: `${didOk.value}#${k.keyId}`,
      algorithm: k.algorithm,
      publicKeyHex: bytesToHex(k.publicKeyBytes),
      ...(k.expiresAtMs !== undefined ? { expiresAtMs: k.expiresAtMs } : {})
    })),
    updatedAtIso: clock.nowIso()
  });
}

export async function computeDidDocumentHash(doc: DidDocument): Promise<Result<string, IdentityError>> {
  const h = await hashBounded(canonicalJson(doc), "SHA-256", "hex");
  if (!h.ok || typeof h.value !== "string") {
    return err(new IdentityError("DID_RESOLUTION_FAILED", h.ok ? "Unexpected binary digest" : h.error.message, 500));
  }
  return ok(h.value);
}

export class ChallengeRegistry {
  private readonly issued = new Map<string, { readonly nonceHex: string; readonly expiresAtMs: number; used: boolean }>();
  private readonly clock: ClockProvider;

  public constructor(clock: ClockProvider = new SystemClock()) {
    this.clock = clock;
  }

  public issue(subjectDid: string, ttlMs = 60_000): Result<{ readonly nonceHex: string; readonly expiresAtMs: number }, IdentityError> {
    const didOk = validateDid(subjectDid);
    if (!didOk.ok) return didOk;
    const nonceRes = safeRandomBytes(16);
    if (!nonceRes.ok) {
      return err(new IdentityError("DID_RESOLUTION_FAILED", nonceRes.error.message, 500));
    }
    const nonceHex = bytesToHex(nonceRes.value);
    nonceRes.value.fill(0);
    const expiresAtMs = this.clock.nowMs() + Math.max(1_000, ttlMs);
    this.issued.set(didOk.value, { nonceHex, expiresAtMs, used: false });
    return ok({ nonceHex, expiresAtMs });
  }

  public consume(subjectDid: string, candidateNonceHex: string): Result<void, IdentityError> {
    const entry = this.issued.get(subjectDid);
    if (!entry || entry.used) {
      return err(new IdentityError("CHALLENGE_MISMATCH", "No active challenge for DID", 401));
    }
    if (this.clock.nowMs() > entry.expiresAtMs) {
      this.issued.delete(subjectDid);
      return err(new IdentityError("CHALLENGE_EXPIRED", "Challenge expired", 401));
    }
    if (!timingSafeEqualHex(entry.nonceHex, candidateNonceHex.toLowerCase())) {
      return err(new IdentityError("CHALLENGE_MISMATCH", "Challenge nonce mismatch", 401));
    }
    entry.used = true;
    this.issued.delete(subjectDid);
    return ok(undefined);
  }
}

export class SessionManager {
  private readonly sessions = new Map<string, IdentitySession>();
  private readonly clock: ClockProvider;
  private readonly idGen: ReturnType<typeof createIdGenerator>;

  public constructor(clock: ClockProvider = new SystemClock()) {
    this.clock = clock;
    this.idGen = createIdGenerator(this.clock);
  }

  public issue(subjectDid: string, tenantId: string, keyId: string, ttlMs = 3_600_000): Result<IdentitySession, IdentityError> {
    const didOk = validateDid(subjectDid);
    if (!didOk.ok) return didOk;
    const now = this.clock.nowMs();
    const session: IdentitySession = {
      sessionId: this.idGen.nextId("sess"),
      subjectDid: didOk.value,
      tenantId,
      issuedAtMs: now,
      expiresAtMs: now + Math.max(1_000, ttlMs),
      keyId,
      revoked: false
    };
    this.sessions.set(session.sessionId, session);
    return ok(session);
  }

  public verify(sessionId: string): Result<IdentitySession, IdentityError> {
    const session = this.sessions.get(sessionId);
    if (!session) return err(new IdentityError("SESSION_REVOKED", "Session not found", 401));
    if (session.revoked) return err(new IdentityError("SESSION_REVOKED", "Session revoked", 401));
    if (this.clock.nowMs() > session.expiresAtMs) {
      return err(new IdentityError("SESSION_EXPIRED", "Session expired", 401));
    }
    return ok(session);
  }

  public revoke(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    this.sessions.set(sessionId, { ...session, revoked: true });
    return true;
  }

  public rotate(sessionId: string, newKeyId: string, ttlMs = 3_600_000): Result<IdentitySession, IdentityError> {
    const current = this.verify(sessionId);
    if (!current.ok) return current;
    this.revoke(sessionId);
    return this.issue(current.value.subjectDid, current.value.tenantId, newKeyId, ttlMs);
  }
}

export async function verifyAttestationWithChallenge(options: {
  readonly subjectDid: string;
  readonly challengeNonceHex: string;
  readonly report: Uint8Array;
  readonly challenges: ChallengeRegistry;
  readonly attestor: HardwareAttestorPort;
  readonly ctx: ExecutionContext;
}): Promise<Result<boolean, IdentityError>> {
  const active = assertActiveContext(options.ctx);
  if (!active.ok) {
    return err(new IdentityError("ABORTED", active.error.message, 499));
  }
  const nonceOk = options.challenges.consume(options.subjectDid, options.challengeNonceHex);
  if (!nonceOk.ok) return nonceOk;

  const nonceBytes = textEncoder.encode(options.challengeNonceHex);
  const verified = await options.attestor.verifyReport(options.report, nonceBytes, options.ctx);
  if (!verified.ok) return verified;
  if (!verified.value) {
    return err(new IdentityError("ATTESTATION_VERIFICATION_FAILED", "Hardware attestation rejected", 401));
  }
  return ok(true);
}

export async function verifyVerifiableCredential(options: {
  readonly credential: VerifiableCredential;
  readonly storage: IdentityStoragePort;
  readonly keyStore: CryptoKeyStorePort;
  readonly clock: ClockProvider;
  readonly ctx: ExecutionContext;
}): Promise<Result<boolean, IdentityError>> {
  const active = assertActiveContext(options.ctx);
  if (!active.ok) {
    return err(new IdentityError("ABORTED", active.error.message, 499));
  }
  const now = options.clock.nowMs();
  if (now > options.credential.expiresAtMs) {
    return err(new IdentityError("SESSION_EXPIRED", "Credential expired", 401));
  }
  const revoked = await options.storage.isRevoked(options.credential.id, options.ctx);
  if (!revoked.ok) return revoked;
  if (revoked.value) {
    return err(new IdentityError("CREDENTIAL_REVOKED", "Credential revoked", 401));
  }
  const issuerRes = await options.storage.getIdentity(options.credential.issuerDid, options.ctx);
  if (!issuerRes.ok) return issuerRes;
  if (!issuerRes.value) {
    return err(new IdentityError("DID_RESOLUTION_FAILED", "Issuer DID not found", 404));
  }
  const key = issuerRes.value.activeKeys.find((k) => k.keyId === options.credential.keyId);
  if (!key) {
    return err(new IdentityError("INVALID_SIGNATURE", "Issuer signing key not found", 401));
  }
  if (key.expiresAtMs !== undefined && now > key.expiresAtMs) {
    return err(new IdentityError("KEY_EXPIRED", "Issuer signing key expired", 401));
  }
  const payloadBytes = textEncoder.encode(
    canonicalJson({
      id: options.credential.id,
      issuerDid: options.credential.issuerDid,
      subjectDid: options.credential.subjectDid,
      issuedAtMs: options.credential.issuedAtMs,
      expiresAtMs: options.credential.expiresAtMs,
      claims: redactObject(options.credential.claims)
    })
  );
  const sigRes = await options.keyStore.verifySignature(key, payloadBytes, options.credential.signatureBytes, options.ctx);
  if (!sigRes.ok) return sigRes;
  if (!sigRes.value) {
    return err(new IdentityError("INVALID_SIGNATURE", "Credential signature invalid", 401));
  }
  return ok(true);
}
