// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, safeRandomBytes, zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { DataEncryptionAlgorithm, KmsProviderPort, WrappedDekPayload } from "./kms-port.js";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface EnvelopeAadContext {
  readonly tenantId: TenantId;
  readonly resourceId: string;
  readonly contentType: string;
  readonly schemaVersion: string;
}

export interface EncryptedEnvelope {
  readonly envelopeId: string;
  readonly algorithm: DataEncryptionAlgorithm;
  readonly tenantId: TenantId;
  readonly aad: EnvelopeAadContext;
  readonly ivBytes: Uint8Array;
  readonly ciphertextWithTagBytes: Uint8Array;
  readonly wrappedDek: WrappedDekPayload;
  readonly createdAtMs: number;
}

export interface KekResolverPort {
  getActiveKekId(tenantId: TenantId): Promise<Result<string, SecurityError>>;
}

const TEXT_ENCODER = new TextEncoder();

export class EnvelopeEncryptionEngine {
  readonly #kms: KmsProviderPort;
  readonly #kekResolver: KekResolverPort;
  readonly #clock: ClockProvider;

  constructor(kms: KmsProviderPort, kekResolver: KekResolverPort, clock?: ClockProvider) {
    this.#kms = kms;
    this.#kekResolver = kekResolver;
    this.#clock = clock ?? new SystemClock();
  }

  public async encrypt(
    envelopeId: string,
    plaintext: Uint8Array,
    aad: EnvelopeAadContext,
    nowMs = this.#clock.nowMs()
  ): Promise<Result<EncryptedEnvelope, SecurityError>> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", "SubtleCrypto no disponible.", 500)
      );
    }

    const kekIdRes = await this.#kekResolver.getActiveKekId(aad.tenantId);
    if (!kekIdRes.ok) return kekIdRes;

    const dekRes = safeRandomBytes(32);
    const ivRes = safeRandomBytes(12);
    if (!dekRes.ok || !ivRes.ok) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", "No se pudo generar entropia CSPRNG.", 500)
      );
    }

    const dekBytes = dekRes.value;
    const ivBytes = ivRes.value;
    try {
      const aadBytes = TEXT_ENCODER.encode(canonicalJson(aad));
      const dekKey = await subtle.importKey(
        "raw",
        Uint8Array.from(dekBytes),
        { name: "AES-GCM" },
        false,
        ["encrypt"]
      );
      const ciphertext = await subtle.encrypt(
        { name: "AES-GCM", iv: Uint8Array.from(ivBytes), additionalData: aadBytes, tagLength: 128 },
        dekKey,
        Uint8Array.from(plaintext)
      );

      const wrappedRes = await this.#kms.wrapDek(aad.tenantId, kekIdRes.value, dekBytes, aadBytes);
      if (!wrappedRes.ok) return wrappedRes;

      return ok({
        envelopeId,
        algorithm: "AES-256-GCM",
        tenantId: aad.tenantId,
        aad,
        ivBytes,
        ciphertextWithTagBytes: new Uint8Array(ciphertext),
        wrappedDek: wrappedRes.value,
        createdAtMs: nowMs,
      });
    } catch (e) {
      return err(
        new SecurityError("ENVELOPE_INTEGRITY_FAILED", `Error cifrando envelope: ${String(e)}`, 500)
      );
    } finally {
      zeroize(dekBytes);
    }
  }

  public async decrypt(
    envelope: EncryptedEnvelope,
    expectedTenantId: TenantId
  ): Promise<Result<Uint8Array, SecurityError>> {
    if (envelope.tenantId !== expectedTenantId || envelope.aad.tenantId !== expectedTenantId) {
      return err(
        new SecurityError("TENANT_MISMATCH", "Envelope no pertenece al tenant esperado.", 403)
      );
    }
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", "SubtleCrypto no disponible.", 500)
      );
    }

    const aadBytes = TEXT_ENCODER.encode(canonicalJson(envelope.aad));
    const expectedAadHash = await digestHex("SHA-256", aadBytes);
    if (expectedAadHash !== envelope.wrappedDek.aadHashHex) {
      return err(
        new SecurityError("ENVELOPE_INTEGRITY_FAILED", "Hash de AAD no coincide con WrappedDEK.", 403)
      );
    }

    const dekRes = await this.#kms.unwrapDek(expectedTenantId, envelope.wrappedDek, aadBytes);
    if (!dekRes.ok) return dekRes;

    const dekBytes = dekRes.value;
    try {
      const dekKey = await subtle.importKey(
        "raw",
        Uint8Array.from(dekBytes),
        { name: "AES-GCM" },
        false,
        ["decrypt"]
      );
      const plaintext = await subtle.decrypt(
        {
          name: "AES-GCM",
          iv: Uint8Array.from(envelope.ivBytes),
          additionalData: aadBytes,
          tagLength: 128,
        },
        dekKey,
        Uint8Array.from(envelope.ciphertextWithTagBytes)
      );
      return ok(new Uint8Array(plaintext));
    } catch {
      return err(
        new SecurityError(
          "ENVELOPE_INTEGRITY_FAILED",
          "Fallo de autenticacion GCM al descifrar el envelope.",
          403
        )
      );
    } finally {
      zeroize(dekBytes);
    }
  }
}
