// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { assertActiveContext, err, KernelError, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ImmutableAuditLedger } from "@lexsank/core-audit";
import type { AuditRecordSink, TelemetryBatch } from "@lexsank/core-telemetry";

export interface AuditCommitReport {
  readonly committedEntries: number;
  readonly headHash: string;
}

export class TelemetryAuditBridge implements AuditRecordSink {
  public constructor(
    private readonly ledger: ImmutableAuditLedger,
    private readonly onAuditError?: (error: KernelError) => void
  ) {}

  public async emitAuditRecord(record: {
    readonly tenantId: string;
    readonly correlationId: string;
    readonly traceId?: string;
    readonly spanId?: string;
    readonly action: string;
    readonly payload: Readonly<Record<string, unknown>>;
  }): Promise<void> {
    const ctx: ExecutionContext = {
      tenantId: record.tenantId,
      correlationId: record.correlationId
    };
    const res = await this.ledger.append(
      {
        action: record.action,
        payload: record.payload,
        ...(record.traceId ? { traceId: record.traceId } : {}),
        ...(record.spanId ? { spanId: record.spanId } : {})
      },
      ctx
    );
    if (!res.ok) {
      this.onAuditError?.(res.error);
    }
  }

  public async commitTelemetryBatch(
    batch: TelemetryBatch,
    context: ExecutionContext
  ): Promise<Result<AuditCommitReport, KernelError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) return err(ctxCheck.error);

    let committed = 0;

    for (const span of batch.spans) {
      if (span.tenantId !== context.tenantId) {
        return err(
          new KernelError({
            code: "TENANT_MISMATCH",
            message: `Telemetry span tenantId (${span.tenantId}) does not match authorized context tenantId`,
            statusCode: 403
          })
        );
      }
      if (span.attributes["audit.immutable"] === true || span.status.code === "ERROR") {
        const res = await this.ledger.append(
          {
            action: `span:${span.name}`,
            traceId: span.traceId,
            spanId: span.spanId,
            payload: {
              kind: span.kind,
              status: span.status,
              startTimeMs: span.startTimeMs,
              endTimeMs: span.endTimeMs,
              attributes: span.attributes
            }
          },
          { ...context, correlationId: span.correlationId }
        );
        if (!res.ok) return err(res.error);
        committed += 1;
      }
    }

    for (const log of batch.logs) {
      if (log.tenantId !== context.tenantId) {
        return err(
          new KernelError({
            code: "TENANT_MISMATCH",
            message: `Telemetry log tenantId (${log.tenantId}) does not match authorized context tenantId`,
            statusCode: 403
          })
        );
      }
      if (log.severity === "ERROR" || log.severity === "FATAL" || log.attributes["audit.immutable"] === true) {
        const res = await this.ledger.append(
          {
            action: `log:${log.severity.toLowerCase()}`,
            ...(log.traceId ? { traceId: log.traceId } : {}),
            ...(log.spanId ? { spanId: log.spanId } : {}),
            payload: {
              severity: log.severity,
              body: log.body,
              attributes: log.attributes
            }
          },
          { ...context, correlationId: log.correlationId }
        );
        if (!res.ok) return err(res.error);
        committed += 1;
      }
    }

    return ok({ committedEntries: committed, headHash: this.ledger.headHash });
  }
}
