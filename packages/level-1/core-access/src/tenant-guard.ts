// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { AccessRequest } from "./contracts.js";
import { AccessError } from "./errors.js";

export function assertTenantIsolation(
  request: AccessRequest,
  context: ExecutionContext
): Result<string, AccessError> {
  const ctxTenant = context.tenantId.trim();
  const subTenant = request.subject.tenantId.trim();
  const resTenant = request.resource.tenantId.trim();

  if (!ctxTenant || !subTenant || !resTenant) {
    return err(new AccessError("INVALID_INPUT", "tenantId is required on context, subject, and resource", 400));
  }
  if (ctxTenant !== subTenant || ctxTenant !== resTenant) {
    return err(
      new AccessError("TENANT_MISMATCH", "Cross-tenant access attempt blocked", 403)
    );
  }
  return ok(ctxTenant);
}
