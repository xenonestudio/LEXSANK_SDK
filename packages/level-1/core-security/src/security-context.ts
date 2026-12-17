// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { timingSafeEqualBytes, zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, SystemClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";
import {
  type AccessEvaluationRequest,
  type CapabilityGrant,
  type RevocationOracle,
  SecurityError,
} from "./policy-types.js";
import { deriveTenantSubkey, type TenantId } from "./tenant-partition.js";

export type TenantIsolationTier = "SHARED_LOGICAL" | "DEDICATED_KEY" | "ENCLAVE_HARDWARE";

export interface EnclaveAttestationClaim {
  readonly quoteHashHex: string;
  readonly measurementHex: string;
  readonly issuedAtMs: number;
  readonly verifierId: string;
}

export interface SecurityContextClaims {
  readonly contextId: string;
  readonly tenantId: TenantId;
  readonly actorId: string;
  readonly isolationTier: TenantIsolationTier;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly hlc: HlcStamp;
  readonly grants: readonly CapabilityGrant[];
  readonly attestation?: EnclaveAttestationClaim;
}

export interface SealedSecurityContext {
  readonly claims: SecurityContextClaims;
  readonly mac: Uint8Array;
}

const TEXT_ENCODER = new TextEncoder();

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  return timingSafeEqualBytes(a, b);
}

function hasTraversalSegment(resource: string): boolean {
  return resource.split("/").some((seg) => seg === ".." || seg === ".");
}

function matchResourcePattern(pattern: string, resource: string): boolean {
  if (hasTraversalSegment(resource)) return false;
  if (pattern === "*" || pattern === resource) return true;
  if (pattern.endsWith("/*")) {
    const prefix = pattern.slice(0, -1);
    return resource.startsWith(prefix);
  }
  return false;
}

export interface SecurityContextEngineOptions {
  readonly masterKeyBytes: Uint8Array;
  readonly nodeId: string;
  readonly clock?: ClockProvider;
  readonly revocationOracle?: RevocationOracle;
  readonly defaultTtlMs?: number;
}

export class SecurityContextEngine {
  readonly #masterKey: Uint8Array;
  readonly #clock: ClockProvider;
  readonly #hlc: BoundedHlcClock;
  readonly #revocationOracle: RevocationOracle | undefined;
  readonly #defaultTtlMs: number;

  constructor(options: SecurityContextEngineOptions) {
    this.#masterKey = Uint8Array.from(options.masterKeyBytes);
    this.#clock = options.clock ?? new SystemClock();
    this.#hlc = new BoundedHlcClock(options.nodeId, this.#clock);
    this.#revocationOracle = options.revocationOracle;
    this.#defaultTtlMs = options.defaultTtlMs ?? 5 * 60_000;
  }

  public dispose(): void {
    zeroize(this.#masterKey);
  }

  public async issueContext(params: {
    contextId: string;
    tenantId: TenantId;
    actorId: string;
    isolationTier: TenantIsolationTier;
    grants: readonly CapabilityGrant[];
    ttlMs?: number;
    attestation?: EnclaveAttestationClaim;
  }): Promise<Result<SealedSecurityContext, SecurityError>> {
    if (params.isolationTier === "ENCLAVE_HARDWARE") {
      const att = params.attestation;
      if (
        !att ||
        !att.quoteHashHex ||
        !att.measurementHex ||
        !att.verifierId ||
        !Number.isFinite(att.issuedAtMs)
      ) {
        return err(
          new SecurityError(
            "ATTESTATION_REQUIRED",
            "ENCLAVE_HARDWARE exige EnclaveAttestationClaim valido.",
            403
          )
        );
      }
    }

    const nowMs = this.#clock.nowMs();
    const ttlMs = params.ttlMs ?? this.#defaultTtlMs;
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      return err(
        new SecurityError("INVALID_INPUT", "ttlMs debe ser un numero finito positivo.", 400)
      );
    }
    const claims: SecurityContextClaims = Object.freeze({
      contextId: params.contextId,
      tenantId: params.tenantId,
      actorId: params.actorId,
      isolationTier: params.isolationTier,
      issuedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
      hlc: this.#hlc.now(),
      grants: Object.freeze(params.grants.map((g) => Object.freeze({ ...g }))),
      ...(params.attestation ? { attestation: Object.freeze({ ...params.attestation }) } : {}),
    });

    const macRes = await this.#signClaims(claims);
    if (!macRes.ok) return macRes;
    return ok(Object.freeze({ claims, mac: macRes.value }));
  }

  public async authorize(
    sealed: SealedSecurityContext,
    request: AccessEvaluationRequest
  ): Promise<Result<CapabilityGrant, SecurityError>> {
    const { claims, mac } = sealed;
    if (claims.tenantId !== request.tenantId) {
      return err(
        new SecurityError("TENANT_MISMATCH", "El contexto no pertenece al tenant solicitado.", 403)
      );
    }

    const expectedMacRes = await this.#signClaims(claims);
    if (!expectedMacRes.ok) return expectedMacRes;
    if (!constantTimeEqualBytes(expectedMacRes.value, mac)) {
      return err(
        new SecurityError("SIGNATURE_INVALID", "Firma HMAC del SecurityContext invalida.", 403)
      );
    }

    const nowMs = this.#clock.nowMs();
    if (!Number.isFinite(claims.expiresAtMs) || nowMs >= claims.expiresAtMs) {
      return err(
        new SecurityError("CONTEXT_EXPIRED", "El SecurityContext ha expirado.", 401)
      );
    }

    if (this.#revocationOracle) {
      const revoked = await this.#revocationOracle.isRevoked(claims.contextId, claims.tenantId);
      if (revoked) {
        return err(
          new SecurityError("CONTEXT_REVOKED", "El SecurityContext fue revocado.", 401)
        );
      }
    }

    const matched = claims.grants.find(
      (grant) =>
        grant.tenantId === request.tenantId &&
        Number.isFinite(grant.expiresAtMs) &&
        grant.expiresAtMs > nowMs &&
        grant.actions.includes(request.action) &&
        matchResourcePattern(grant.resourcePattern, request.resource) &&
        (!grant.conditions || Object.keys(grant.conditions).length === 0)
    );

    if (!matched) {
      return err(
        new SecurityError(
          "CAPABILITY_DENIED",
          `Acceso denegado para accion ${request.action} sobre ${request.resource}.`,
          403
        )
      );
    }

    return ok(matched);
  }

  async #signClaims(claims: SecurityContextClaims): Promise<Result<Uint8Array, SecurityError>> {
    const keyRes = await deriveTenantSubkey(this.#masterKey, claims.tenantId, "security-context");
    if (!keyRes.ok) return keyRes;
    try {
      const payload = TEXT_ENCODER.encode(canonicalJson(claims));
      const sig = await globalThis.crypto.subtle.sign("HMAC", keyRes.value, payload);
      return ok(new Uint8Array(sig));
    } catch (e) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", `Error firmando SecurityContext: ${String(e)}`, 500)
      );
    }
  }
}
