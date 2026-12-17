// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "../policy-types.js";
import type { TenantId } from "../tenant-partition.js";
import type {
  NormalizedW3CSecurityContext,
  W3CInboundHeaders,
} from "./w3c-security-types.js";

const TRACEPARENT_REGEX = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ALLOWED_BAGGAGE_KEYS = new Set(["region", "tier", "workflow", "client_version"]);

export class W3CSecurityContextNormalizer {
  /**
   * Normaliza traceparent/tracestate/baggage aplicando allowlist y proteccion anti-spoofing de tenantId.
   */
  public normalize(
    headers: W3CInboundHeaders,
    authenticatedTenantId: TenantId
  ): Result<NormalizedW3CSecurityContext, SecurityError> {
    if (!headers.traceparent) {
      return err(new SecurityError("INVALID_INPUT", "Falta cabecera W3C traceparent.", 400));
    }
    const match = TRACEPARENT_REGEX.exec(headers.traceparent.trim().toLowerCase());
    if (!match) {
      return err(new SecurityError("INVALID_INPUT", "Formato W3C traceparent invalido.", 400));
    }
    const [, traceId, parentSpanId, traceFlags] = match;
    if (traceId === "0".repeat(32) || parentSpanId === "0".repeat(16)) {
      return err(new SecurityError("INVALID_INPUT", "traceparent contiene IDs nulos.", 400));
    }

    const ALLOWED_STATE_KEYS = new Set(["t", "tier", "r", "s", "v"]);
    const lexsankState: Record<string, string> = Object.create(null) as Record<string, string>;
    let lexsankEntries = 0;
    if (headers.tracestate) {
      for (const part of headers.tracestate.split(",")) {
        const trimmed = part.trim();
        if (!trimmed.startsWith("lexsank-sec=")) continue;
        lexsankEntries++;
        if (lexsankEntries > 1) {
          return err(
            new SecurityError("TENANT_MISMATCH", "Multiples entradas lexsank-sec en tracestate no permitidas.", 403)
          );
        }
        const val = trimmed.slice("lexsank-sec=".length);
        for (const kv of val.split(";")) {
          const sep = kv.indexOf(":");
          if (sep <= 0) continue;
          const k = kv.slice(0, sep).trim();
          const v = kv.slice(sep + 1).trim();
          if (k && v && ALLOWED_STATE_KEYS.has(k)) {
            if (k === "t" && v !== authenticatedTenantId) {
              return err(
                new SecurityError(
                  "TENANT_MISMATCH",
                  "Intento de spoofing de tenantId detectado en tracestate lexsank-sec.",
                  403
                )
              );
            }
            lexsankState[k] = v;
          }
        }
      }
    }

    // Anti-spoofing: rechazar si tracestate declara un tenant distinto al autenticado
    if (lexsankState["t"] && lexsankState["t"] !== authenticatedTenantId) {
      return err(
        new SecurityError(
          "TENANT_MISMATCH",
          "Intento de spoofing de tenantId detectado en tracestate lexsank-sec.",
          403
        )
      );
    }

    const baggage: Record<string, string> = Object.create(null) as Record<string, string>;
    if (headers.baggage) {
      for (const pair of headers.baggage.split(",")) {
        const sep = pair.indexOf("=");
        if (sep <= 0) continue;
        const k = pair.slice(0, sep).trim().toLowerCase();
        if (!ALLOWED_BAGGAGE_KEYS.has(k)) continue;
        const rawVal = pair.slice(sep + 1).trim();
        try {
          baggage[k] = decodeURIComponent(rawVal);
        } catch {
          return err(new SecurityError("INVALID_INPUT", `Valor baggage malformado para clave ${k}.`, 400));
        }
      }
    }

    return ok({
      traceId: traceId!,
      parentSpanId: parentSpanId!,
      traceFlags: traceFlags!,
      tenantId: authenticatedTenantId,
      lexsankState: Object.freeze({ ...lexsankState, t: authenticatedTenantId }),
      baggage: Object.freeze(baggage),
    });
  }
}
