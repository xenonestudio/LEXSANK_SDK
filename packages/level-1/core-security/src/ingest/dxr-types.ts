// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { SignedSecurityAuditTrace } from "../audit/audit-trace-types.js";
import type { TenantId } from "../tenant-partition.js";

export type DxrWatermarkState = "NORMAL" | "HIGH_WATER" | "CRITICAL_HEADROOM";

export interface DxrBackpressureConfig {
  readonly capacity: number;
  readonly highWatermarkRatio: number;
  readonly lowWatermarkRatio: number;
  readonly criticalReserveRatio: number;
  readonly maxQueuedPerTenant: number;
}

export const DEFAULT_DXR_CONFIG: DxrBackpressureConfig = Object.freeze({
  capacity: 4096,
  highWatermarkRatio: 0.75,
  lowWatermarkRatio: 0.5,
  criticalReserveRatio: 0.9,
  maxQueuedPerTenant: 512,
});

export interface DxrIngestStats {
  readonly enqueued: number;
  readonly dropped: number;
  readonly drained: number;
  readonly currentDepth: number;
  readonly watermarkState: DxrWatermarkState;
}

export interface DxrEnvelopeItem {
  readonly tenantId: TenantId;
  readonly isCritical: boolean;
  readonly trace: SignedSecurityAuditTrace;
}
