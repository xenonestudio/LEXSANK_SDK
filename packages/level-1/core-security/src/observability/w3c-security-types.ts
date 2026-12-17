// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { TenantId } from "../tenant-partition.js";

export interface W3CInboundHeaders {
  readonly traceparent?: string;
  readonly tracestate?: string;
  readonly baggage?: string;
}

export interface NormalizedW3CSecurityContext {
  readonly traceId: string;
  readonly parentSpanId: string;
  readonly traceFlags: string;
  readonly tenantId: TenantId;
  readonly lexsankState: Readonly<Record<string, string>>;
  readonly baggage: Readonly<Record<string, string>>;
}
