// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { SignedSecurityAuditTrace } from "../audit/audit-trace-types.js";
import { SecurityError } from "../policy-types.js";
import type { TenantId } from "../tenant-partition.js";

export interface OcsfSecurityEvent {
  readonly class_uid: number;
  readonly category_uid: number;
  readonly severity_id: number;
  readonly time: number;
  readonly tenant_id: TenantId;
  readonly action: string;
  readonly outcome: string;
  readonly trace_event_id: string;
  readonly signature_hex: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface CoffSecurityEnvelope {
  readonly format: "LEXSANK-COFF-v0.2.0";
  readonly tenantId: TenantId;
  readonly batchId: string;
  readonly count: number;
  readonly events: readonly OcsfSecurityEvent[];
  readonly digestSha256Hex: string;
  readonly createdAtMs: number;
}

const SEVERITY_TO_OCSF: Record<string, number> = {
  INFO: 1,
  WARN: 3,
  HIGH: 4,
  CRITICAL: 5,
};

export class CoffSecurityEnvelopePackager {
  readonly #clock: ClockProvider;

  constructor(clock?: ClockProvider) {
    this.#clock = clock ?? new SystemClock();
  }

  public async packageBatch(
    batchId: string,
    tenantId: TenantId,
    traces: readonly SignedSecurityAuditTrace[],
    nowMs = this.#clock.nowMs()
  ): Promise<Result<CoffSecurityEnvelope, SecurityError>> {
    for (const t of traces) {
      if (t.tenantId !== tenantId) {
        return err(
          new SecurityError(
            "TENANT_MISMATCH",
            `Traza ${t.traceEventId} pertenece a otro tenant y no puede empaquetarse para ${tenantId}.`,
            403
          )
        );
      }
    }

    const events: OcsfSecurityEvent[] = traces.map((t) => ({
      class_uid: 3001,
      category_uid: 3,
      severity_id: SEVERITY_TO_OCSF[t.severity] ?? 1,
      time: t.hlc.physicalMs,
      tenant_id: t.tenantId,
      action: t.action,
      outcome: t.outcome,
      trace_event_id: t.traceEventId,
      signature_hex: t.signatureHex,
      details: t.payload,
    }));

    try {
      const digestSha256Hex = await digestHex("SHA-256", canonicalJson(events));
      return ok({
        format: "LEXSANK-COFF-v0.2.0",
        tenantId,
        batchId,
        count: events.length,
        events,
        digestSha256Hex,
        createdAtMs: nowMs,
      });
    } catch (e) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", `Error empaquetando lote COFF: ${String(e)}`, 500)
      );
    }
  }
}
