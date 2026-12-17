// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "../policy-types.js";

export interface SecurityTraceSignerPort {
  readonly keyId: string;
  sign(payloadBytes: Uint8Array): Promise<Result<Uint8Array, SecurityError>>;
  verify(payloadBytes: Uint8Array, signatureBytes: Uint8Array): Promise<Result<boolean, SecurityError>>;
}

export type WebCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

interface WebCryptoKeyPair {
  readonly privateKey: WebCryptoKey;
  readonly publicKey: WebCryptoKey;
}

/**
 * Implementacion Ed25519 usando WebCrypto API nativa (sin dependencias externas).
 */
export class WebCryptoEd25519TraceSigner implements SecurityTraceSignerPort {
  public readonly keyId: string;
  readonly #privateKey: WebCryptoKey;
  readonly #publicKey: WebCryptoKey;

  constructor(keyId: string, privateKey: WebCryptoKey, publicKey: WebCryptoKey) {
    this.keyId = keyId;
    this.#privateKey = privateKey;
    this.#publicKey = publicKey;
  }

  public static async generate(keyId: string): Promise<Result<WebCryptoEd25519TraceSigner, SecurityError>> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
      return err(new SecurityError("CRYPTO_UNAVAILABLE", "SubtleCrypto no disponible.", 500));
    }
    try {
      const pair = (await subtle.generateKey({ name: "Ed25519" }, false, [
        "sign",
        "verify",
      ])) as WebCryptoKeyPair;
      return ok(new WebCryptoEd25519TraceSigner(keyId, pair.privateKey, pair.publicKey));
    } catch (e) {
      return err(
        new SecurityError("CRYPTO_UNAVAILABLE", `Ed25519 no soportado en este runtime: ${String(e)}`, 500)
      );
    }
  }

  public async sign(payloadBytes: Uint8Array): Promise<Result<Uint8Array, SecurityError>> {
    try {
      const sig = await globalThis.crypto.subtle.sign(
        { name: "Ed25519" },
        this.#privateKey,
        Uint8Array.from(payloadBytes)
      );
      return ok(new Uint8Array(sig));
    } catch (e) {
      return err(new SecurityError("SIGNATURE_INVALID", `Error firmando Ed25519: ${String(e)}`, 500));
    }
  }

  public async verify(
    payloadBytes: Uint8Array,
    signatureBytes: Uint8Array
  ): Promise<Result<boolean, SecurityError>> {
    try {
      const valid = await globalThis.crypto.subtle.verify(
        { name: "Ed25519" },
        this.#publicKey,
        Uint8Array.from(signatureBytes),
        Uint8Array.from(payloadBytes)
      );
      return ok(valid);
    } catch (e) {
      return err(new SecurityError("SIGNATURE_INVALID", `Error verificando Ed25519: ${String(e)}`, 403));
    }
  }
}
