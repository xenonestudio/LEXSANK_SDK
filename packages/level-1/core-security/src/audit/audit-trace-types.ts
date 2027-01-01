// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export { compareHlcStamps } from "@lexsank/core-time";
import type { HlcStamp } from "@lexsank/core-time";
import type { TenantId } from "../tenant-partition.js";

export type SecurityTraceSeverity = "INFO" | "WARN" | "HIGH" | "CRITICAL";

export interface UnsignedSecurityAuditTrace {
  readonly traceEventId: string;
  readonly tenantId: TenantId;
  readonly sequence: number;
  readonly previousHashHex: string;
  readonly hlc: HlcStamp;
  readonly actorId?: string;
  readonly action: string;
  readonly severity: SecurityTraceSeverity;
  readonly outcome: "ALLOW" | "DENY" | "ERROR" | "KILL";
  readonly traceId?: string;
  readonly spanId?: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface SignedSecurityAuditTrace extends UnsignedSecurityAuditTrace {
  readonly traceHashHex: string;
  readonly signerKeyId: string;
  readonly signatureHex: string;
}


