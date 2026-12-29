// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, KernelError, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { digestHex, safeRandomBytes, zeroizeBytes, type HashAlgorithm } from "./index.js";

const textEncoder = new TextEncoder();
const IV_LENGTH_BYTES = 12;
const GCM_TAG_BYTES = 16;

type SubtleBufferSource = Parameters<typeof globalThis.crypto.subtle.digest>[1];

export interface CryptoPerformanceBounds {
  readonly maxPayloadBytes: number;
  readonly maxKdfMemoryKiB: number;
  readonly maxKdfIterations: number;
  readonly timeoutMs: number;
}

export const DEFAULT_CRYPTO_BOUNDS: CryptoPerformanceBounds = {
  maxPayloadBytes: 10_485_760,
  maxKdfMemoryKiB: 65_536,
  maxKdfIterations: 10,
  timeoutMs: 500
};

export interface CryptoOperationContext {
  readonly clock?: ClockProvider;
  readonly limits?: Partial<CryptoPerformanceBounds>;
  readonly signal?: AbortSignal;
}

export interface CipherPayload {
  readonly ciphertext: Uint8Array;
  readonly iv: Uint8Array;
  readonly tag: Uint8Array;
}

export interface HkdfOptions {
  readonly salt?: Uint8Array;
  readonly info?: Uint8Array;
  readonly keyLength?: number;
}

function toBytes(data: string | Uint8Array): Uint8Array {
  return typeof data === "string" ? textEncoder.encode(data) : data;
}

function maxBytesOf(ctx?: CryptoOperationContext): number {
  return ctx?.limits?.maxPayloadBytes ?? DEFAULT_CRYPTO_BOUNDS.maxPayloadBytes;
}

export async function hashBounded(
  data: string | Uint8Array,
  algorithm: HashAlgorithm = "SHA-256",
  encoding: "hex" | "buffer" = "hex",
  ctx?: CryptoOperationContext
): Promise<Result<string | Uint8Array, KernelError>> {
  if (ctx?.signal?.aborted) {
    return err(new KernelError({ code: "CRYPTO_ABORTED", message: "Hash operation aborted", statusCode: 499 }));
  }
  const bytes = toBytes(data);
  const limit = maxBytesOf(ctx);
  if (bytes.byteLength > limit) {
    return err(
      new KernelError({
        code: "CRYPTO_PAYLOAD_TOO_LARGE",
        message: `Payload (${bytes.byteLength}B) exceeds maxPayloadBytes (${limit}B)`,
        statusCode: 413
      })
    );
  }
  if (encoding === "hex") {
    return ok(await digestHex(algorithm, bytes));
  }
  const buf = await globalThis.crypto.subtle.digest(algorithm, bytes as unknown as SubtleBufferSource);
  return ok(new Uint8Array(buf));
}

export async function encryptAesGcm(
  plaintext: Uint8Array,
  key: Uint8Array,
  options?: { readonly iv?: Uint8Array; readonly aad?: Uint8Array; readonly ctx?: CryptoOperationContext }
): Promise<Result<CipherPayload, KernelError>> {
  if (options?.ctx?.signal?.aborted) {
    return err(new KernelError({ code: "CRYPTO_ABORTED", message: "Encrypt aborted", statusCode: 499 }));
  }
  if (key.byteLength !== 32) {
    return err(new KernelError({ code: "INVALID_KEY_LENGTH", message: "AES-256-GCM requires a 32-byte key", statusCode: 400 }));
  }
  const limit = maxBytesOf(options?.ctx);
  if (plaintext.byteLength > limit) {
    return err(new KernelError({ code: "CRYPTO_PAYLOAD_TOO_LARGE", message: "Plaintext exceeds maxPayloadBytes", statusCode: 413 }));
  }

  let iv: Uint8Array;
  if (options?.iv) {
    if (options.iv.byteLength !== IV_LENGTH_BYTES) {
      return err(new KernelError({ code: "INVALID_IV_LENGTH", message: "AES-GCM IV must be 12 bytes", statusCode: 400 }));
    }
    iv = new Uint8Array(options.iv);
  } else {
    const ivRes = safeRandomBytes(IV_LENGTH_BYTES);
    if (!ivRes.ok) return ivRes;
    iv = ivRes.value;
  }

  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      key as unknown as SubtleBufferSource,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );
    const params = {
      name: "AES-GCM",
      iv: iv as unknown as SubtleBufferSource,
      ...(options?.aad ? { additionalData: options.aad as unknown as SubtleBufferSource } : {})
    };
    const sealed = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(params, cryptoKey, plaintext as unknown as SubtleBufferSource)
    );
    const ciphertext = sealed.subarray(0, sealed.byteLength - GCM_TAG_BYTES);
    const tag = sealed.subarray(sealed.byteLength - GCM_TAG_BYTES);
    return ok({
      ciphertext: new Uint8Array(ciphertext),
      iv,
      tag: new Uint8Array(tag)
    });
  } catch {
    return err(new KernelError({ code: "AES_GCM_ENCRYPT_FAILED", message: "AES-256-GCM encryption failed", statusCode: 500 }));
  }
}

export async function decryptAesGcm(
  payload: CipherPayload,
  key: Uint8Array,
  options?: { readonly aad?: Uint8Array; readonly ctx?: CryptoOperationContext }
): Promise<Result<Uint8Array, KernelError>> {
  if (options?.ctx?.signal?.aborted) {
    return err(new KernelError({ code: "CRYPTO_ABORTED", message: "Decrypt aborted", statusCode: 499 }));
  }
  if (key.byteLength !== 32) {
    return err(new KernelError({ code: "INVALID_KEY_LENGTH", message: "AES-256-GCM requires a 32-byte key", statusCode: 400 }));
  }
  if (payload.iv.byteLength !== IV_LENGTH_BYTES || payload.tag.byteLength !== GCM_TAG_BYTES) {
    return err(new KernelError({ code: "INVALID_CIPHER_PAYLOAD", message: "Invalid IV or GCM tag length", statusCode: 400 }));
  }

  const combined = new Uint8Array(payload.ciphertext.byteLength + payload.tag.byteLength);
  combined.set(payload.ciphertext, 0);
  combined.set(payload.tag, payload.ciphertext.byteLength);

  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      key as unknown as SubtleBufferSource,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const params = {
      name: "AES-GCM",
      iv: payload.iv as unknown as SubtleBufferSource,
      ...(options?.aad ? { additionalData: options.aad as unknown as SubtleBufferSource } : {})
    };
    const pt = await globalThis.crypto.subtle.decrypt(
      params,
      cryptoKey,
      combined as unknown as SubtleBufferSource
    );
    return ok(new Uint8Array(pt));
  } catch {
    return err(new KernelError({ code: "AES_GCM_DECRYPT_FAILED", message: "AES-256-GCM authentication failed", statusCode: 400 }));
  } finally {
    zeroizeBytes(combined);
  }
}

export async function deriveHkdfSha256(
  secret: string | Uint8Array,
  options?: HkdfOptions,
  ctx?: CryptoOperationContext
): Promise<Result<Uint8Array, KernelError>> {
  if (ctx?.signal?.aborted) {
    return err(new KernelError({ code: "CRYPTO_ABORTED", message: "HKDF operation aborted", statusCode: 499 }));
  }
  const keyLength = options?.keyLength ?? 32;
  if (!Number.isInteger(keyLength) || keyLength < 1 || keyLength > 255 * 32) {
    return err(new KernelError({ code: "INVALID_KEY_LENGTH", message: "Invalid HKDF output key length", statusCode: 400 }));
  }

  const ikm = toBytes(secret);
  const salt = options?.salt ?? new Uint8Array(32);
  const info = options?.info ?? new Uint8Array(0);

  try {
    const baseKey = await globalThis.crypto.subtle.importKey(
      "raw",
      ikm as unknown as SubtleBufferSource,
      "HKDF",
      false,
      ["deriveBits"]
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt as unknown as SubtleBufferSource,
        info: info as unknown as SubtleBufferSource
      },
      baseKey,
      keyLength * 8
    );
    return ok(new Uint8Array(bits));
  } catch {
    return err(new KernelError({ code: "HKDF_DERIVE_FAILED", message: "HKDF-SHA256 derivation failed", statusCode: 500 }));
  }
}
