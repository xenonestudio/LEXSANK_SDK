// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { EncryptedEnvelope } from "./envelope-engine.js";
import type { KmsProviderPort } from "./kms-port.js";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface ReencryptionCheckpoint {
  readonly tenantId: TenantId;
  readonly sourceKekId: string;
  readonly targetKekId: string;
  readonly cursor?: string;
  readonly processedCount: number;
  readonly updatedAtMs: number;
}

export interface EnvelopeBatchRepositoryPort {
  listByKek(
    tenantId: TenantId,
    kekId: string,
    limit: number,
    cursor?: string
  ): Promise<Result<{ items: readonly EncryptedEnvelope[]; nextCursor?: string }, SecurityError>>;
  compareAndSwapEnvelope(
    envelopeId: string,
    expectedKekId: string,
    updated: EncryptedEnvelope
  ): Promise<Result<boolean, SecurityError>>;
}

const TEXT_ENCODER = new TextEncoder();

export class ZeroDowntimeReencryptor {
  readonly #kms: KmsProviderPort;
  readonly #repo: EnvelopeBatchRepositoryPort;
  readonly #clock: ClockProvider;

  constructor(kms: KmsProviderPort, repo: EnvelopeBatchRepositoryPort, clock?: ClockProvider) {
    this.#kms = kms;
    this.#repo = repo;
    this.#clock = clock ?? new SystemClock();
  }

  public async rewrapBatch(
    checkpoint: ReencryptionCheckpoint,
    batchSize = 100
  ): Promise<Result<ReencryptionCheckpoint, SecurityError>> {
    const page = await this.#repo.listByKek(
      checkpoint.tenantId,
      checkpoint.sourceKekId,
      batchSize,
      checkpoint.cursor
    );
    if (!page.ok) return page;

    let processed = checkpoint.processedCount;
    for (const env of page.value.items) {
      if (env.tenantId !== checkpoint.tenantId) {
        return err(
          new SecurityError("TENANT_MISMATCH", "Fallo de aislamiento durante re-wrapping.", 403)
        );
      }
      const aadBytes = TEXT_ENCODER.encode(canonicalJson(env.aad));
      const dekRes = await this.#kms.unwrapDek(checkpoint.tenantId, env.wrappedDek, aadBytes);
      if (!dekRes.ok) return dekRes;

      try {
        const rewrappedRes = await this.#kms.wrapDek(
          checkpoint.tenantId,
          checkpoint.targetKekId,
          dekRes.value,
          aadBytes
        );
        if (!rewrappedRes.ok) return rewrappedRes;

        const updated: EncryptedEnvelope = {
          ...env,
          wrappedDek: rewrappedRes.value,
        };
        const casRes = await this.#repo.compareAndSwapEnvelope(
          env.envelopeId,
          checkpoint.sourceKekId,
          updated
        );
        if (!casRes.ok) return casRes;
        if (casRes.value) processed++;
      } finally {
        zeroize(dekRes.value);
      }
    }

    return ok({
      tenantId: checkpoint.tenantId,
      sourceKekId: checkpoint.sourceKekId,
      targetKekId: checkpoint.targetKekId,
      ...(page.value.nextCursor !== undefined ? { cursor: page.value.nextCursor } : {}),
      processedCount: processed,
      updatedAtMs: this.#clock.nowMs(),
    });
  }
}
