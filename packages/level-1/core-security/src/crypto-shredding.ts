// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { KmsProviderPort } from "./kms-port.js";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface DestroyedKekAttestation {
  readonly kekId: string;
  readonly destroyedAtMs: number;
  readonly kmsAttestationHex: string;
}

export interface CryptoShreddingCertificate {
  readonly certificateId: string;
  readonly tenantId: TenantId;
  readonly reason: string;
  readonly destroyedKeks: readonly DestroyedKekAttestation[];
  readonly zeroizedEntriesCount: number;
  readonly issuedAtMs: number;
  readonly certificateHashHex: string;
}

export interface TenantMemoryZeroizerPort {
  evictAndZeroizeCompartment(tenantId: TenantId): number;
}

export class CryptoShreddingService {
  readonly #kms: KmsProviderPort;
  readonly #memoryZeroizer: TenantMemoryZeroizerPort;
  readonly #clock: ClockProvider;

  constructor(
    kms: KmsProviderPort,
    memoryZeroizer: TenantMemoryZeroizerPort,
    clock?: ClockProvider
  ) {
    this.#kms = kms;
    this.#memoryZeroizer = memoryZeroizer;
    this.#clock = clock ?? {
      nowMs: () => Date.now(),
      nowIso: () => new Date().toISOString(),
    };
  }

  public async shredTenant(
    certificateId: string,
    tenantId: TenantId,
    kekIds: readonly string[],
    reason: string
  ): Promise<Result<CryptoShreddingCertificate, SecurityError>> {
    if (kekIds.length === 0) {
      return err(
        new SecurityError("INVALID_INPUT", "Se requiere al menos una kekId para shredding.", 400)
      );
    }

    const destroyedKeks: DestroyedKekAttestation[] = [];
    for (const kekId of kekIds) {
      const destroyRes = await this.#kms.destroyKek(tenantId, kekId, reason);
      if (!destroyRes.ok) return destroyRes;
      destroyedKeks.push({
        kekId,
        destroyedAtMs: destroyRes.value.destroyedAtMs,
        kmsAttestationHex: destroyRes.value.attestationHex,
      });
    }

    const zeroizedEntriesCount = this.#memoryZeroizer.evictAndZeroizeCompartment(tenantId);
    const issuedAtMs = this.#clock.nowMs();
    const unsigned = {
      certificateId,
      tenantId,
      reason,
      destroyedKeks,
      zeroizedEntriesCount,
      issuedAtMs,
    };
    const certificateHashHex = await digestHex("SHA-256", canonicalJson(unsigned));

    return ok({
      ...unsigned,
      certificateHashHex,
    });
  }
}
