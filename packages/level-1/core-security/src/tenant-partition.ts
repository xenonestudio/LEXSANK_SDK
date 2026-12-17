// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "./policy-types.js";

export type TenantId = string & { readonly __brand: "LexSankTenantId" };

const TENANT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{2,62}$/;
const TEXT_ENCODER = new TextEncoder();

export function parseTenantId(raw: string): Result<TenantId, SecurityError> {
  const normalized = raw.trim().toLowerCase();
  if (!TENANT_ID_PATTERN.test(normalized)) {
    return err(
      new SecurityError(
        "INVALID_TENANT_ID",
        `TenantId invalido: "${raw}". Debe cumplir /^[a-z0-9][a-z0-9_-]{2,62}$/.`,
        400
      )
    );
  }
  return ok(normalized as TenantId);
}

/**
 * Construye una clave de almacenamiento particionada con prefijos de longitud explicitos
 * para impedir colisiones por concatenacion ambigua entre tenants o namespaces.
 */
export function buildPartitionedStorageKey(
  tenantId: TenantId,
  namespace: string,
  resourceKey: string
): Result<string, SecurityError> {
  if (!namespace || !resourceKey) {
    return err(
      new SecurityError(
        "INVALID_INPUT",
        "namespace y resourceKey son obligatorios para particionado.",
        400
      )
    );
  }
  return ok(
    `t${tenantId.length}:${tenantId}|n${namespace.length}:${namespace}|k${resourceKey.length}:${resourceKey}`
  );
}

export type DerivedWebCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.deriveKey>>;

/**
 * Deriva una subclave HMAC-SHA256 no extraible aislada por tenant mediante HKDF-SHA256.
 */
export async function deriveTenantSubkey(
  masterKeyBytes: Uint8Array,
  tenantId: TenantId,
  purpose: string
): Promise<Result<DerivedWebCryptoKey, SecurityError>> {
  if (masterKeyBytes.byteLength < 32) {
    return err(
      new SecurityError("INVALID_INPUT", "masterKeyBytes debe tener al menos 32 bytes de entropia.", 400)
    );
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return err(
      new SecurityError("CRYPTO_UNAVAILABLE", "WebCrypto SubtleCrypto no disponible.", 500)
    );
  }
  const ikmCopy = Uint8Array.from(masterKeyBytes);
  try {
    const ikm = await subtle.importKey(
      "raw",
      ikmCopy,
      "HKDF",
      false,
      ["deriveKey"]
    );
    const salt = TEXT_ENCODER.encode(`lexsank:v0.2.0:tenant-salt:${tenantId}`);
    const info = TEXT_ENCODER.encode(`lexsank:v0.2.0:purpose:${purpose}:tenant:${tenantId}`);
    const derived = await subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info,
      },
      ikm,
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign", "verify"]
    );
    return ok(derived);
  } catch (e) {
    return err(
      new SecurityError("CRYPTO_UNAVAILABLE", `Error derivando subclave HKDF: ${String(e)}`, 500)
    );
  } finally {
    zeroize(ikmCopy);
  }
}
