// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface X509CertificateDescriptor {
  readonly fingerprintSha256Hex: string;
  readonly issuerId: string;
  readonly subjectDn: string;
  readonly sanUris: readonly string[];
  readonly notBeforeMs: number;
  readonly notAfterMs: number;
}

export interface TenantTrustAnchor {
  readonly tenantId: TenantId;
  readonly trustedIssuerIds: readonly string[];
  readonly spiffeTrustDomain: string;
}

export interface VerifiedMtlsPeerIdentity {
  readonly tenantId: TenantId;
  readonly spiffeId: string;
  readonly workloadId: string;
  readonly fingerprintSha256Hex: string;
  readonly verifiedAtMs: number;
}

const SPIFFE_REGEX = /^spiffe:\/\/([^/]+)\/tenant\/([a-z0-9][a-z0-9_-]{2,62})\/workload\/([a-z0-9._-]+)$/;

export class MutualTlsTenantVerifier {
  readonly #clock: ClockProvider;

  constructor(clock?: ClockProvider) {
    this.#clock = clock ?? {
      nowMs: () => Date.now(),
      nowIso: () => new Date().toISOString(),
    };
  }

  public verifyPeer(
    cert: X509CertificateDescriptor,
    anchor: TenantTrustAnchor
  ): Result<VerifiedMtlsPeerIdentity, SecurityError> {
    const nowMs = this.#clock.nowMs();
    if (nowMs < cert.notBeforeMs || nowMs >= cert.notAfterMs) {
      return err(
        new SecurityError(
          "MTLS_VERIFICATION_FAILED",
          "Certificado de cliente fuera de su ventana de validez.",
          401
        )
      );
    }

    if (!anchor.trustedIssuerIds.includes(cert.issuerId)) {
      return err(
        new SecurityError(
          "MTLS_VERIFICATION_FAILED",
          `Issuer ${cert.issuerId} no confiado para tenant ${anchor.tenantId}.`,
          403
        )
      );
    }

    for (const uri of cert.sanUris) {
      const match = SPIFFE_REGEX.exec(uri);
      if (!match) continue;
      const [, trustDomain, certTenant, workloadId] = match;
      if (trustDomain === anchor.spiffeTrustDomain && certTenant === anchor.tenantId) {
        return ok({
          tenantId: anchor.tenantId,
          spiffeId: uri,
          workloadId,
          fingerprintSha256Hex: cert.fingerprintSha256Hex,
          verifiedAtMs: nowMs,
        });
      }
    }

    return err(
      new SecurityError(
        "MTLS_VERIFICATION_FAILED",
        `Ninguna SPIFFE SAN URI valida coincide con tenant ${anchor.tenantId}.`,
        403
      )
    );
  }
}
