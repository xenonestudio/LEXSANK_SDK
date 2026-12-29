// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { LruTtlCache, safeRandomBytes, zeroize } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { ChannelError, ProtocolId } from "./ports.js";

const textEncoder = new TextEncoder();
const IV_BYTES = 12;

type SubtleCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
type SubtleBufferSource = Parameters<typeof globalThis.crypto.subtle.digest>[1];

export interface ChannelAadMeta {
  readonly version: number;
  readonly protocol: ProtocolId;
  readonly topic: string;
  readonly tenantId: string;
  readonly messageId: string;
  readonly sequence: bigint;
  readonly keyId: string;
}

export interface EncryptedEnvelope {
  readonly iv: Uint8Array;
  readonly ciphertext: Uint8Array;
  readonly aad: ChannelAadMeta;
}

function buildAadBytes(meta: ChannelAadMeta): Uint8Array {
  return textEncoder.encode(
    `${meta.version}|${meta.protocol}|${meta.topic}|${meta.tenantId}|${meta.messageId}|${meta.sequence.toString()}|${meta.keyId}`
  );
}

export class EncryptedChannel {
  private readonly rawKey: Uint8Array;
  private cryptoKey: SubtleCryptoKey | undefined;
  private readonly seenMessageIds: LruTtlCache<true>;
  private closed = false;

  public constructor(
    keyBytes: Uint8Array,
    options?: { readonly replayMaxEntries?: number; readonly replayTtlMs?: number; readonly clock?: ClockProvider }
  ) {
    this.rawKey = new Uint8Array(keyBytes);
    this.seenMessageIds = new LruTtlCache<true>({
      maxEntries: options?.replayMaxEntries ?? 4096,
      defaultTtlMs: options?.replayTtlMs ?? 300_000,
      clock: options?.clock ?? new SystemClock()
    });
  }

  private async ensureKey(): Promise<Result<SubtleCryptoKey, ChannelError>> {
    if (this.closed) {
      return err({ code: "CRYPTO_ERROR", message: "EncryptedChannel is closed", retryable: false });
    }
    if (this.rawKey.byteLength !== 32) {
      return err({ code: "CRYPTO_ERROR", message: "AES-256-GCM requires a 32-byte key", retryable: false });
    }
    if (!this.cryptoKey) {
      this.cryptoKey = await globalThis.crypto.subtle.importKey(
        "raw",
        this.rawKey as unknown as SubtleBufferSource,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"]
      );
    }
    return ok(this.cryptoKey);
  }

  public async seal(
    plaintext: Uint8Array,
    aad: ChannelAadMeta
  ): Promise<Result<EncryptedEnvelope, ChannelError>> {
    const keyRes = await this.ensureKey();
    if (!keyRes.ok) return keyRes;

    const ivRes = safeRandomBytes(IV_BYTES);
    if (!ivRes.ok) {
      return err({ code: "CRYPTO_ERROR", message: "Failed to generate AES-GCM IV", retryable: false });
    }
    const iv = ivRes.value;
    const aadBytes = buildAadBytes(aad);

    try {
      const ct = await globalThis.crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv as unknown as SubtleBufferSource, additionalData: aadBytes as unknown as SubtleBufferSource },
        keyRes.value,
        plaintext as unknown as SubtleBufferSource
      );
      return ok({ iv, ciphertext: new Uint8Array(ct), aad });
    } catch {
      return err({ code: "CRYPTO_ERROR", message: "AES-256-GCM seal failed", retryable: false });
    }
  }

  public async open(
    envelope: EncryptedEnvelope
  ): Promise<Result<Uint8Array, ChannelError>> {
    const keyRes = await this.ensureKey();
    if (!keyRes.ok) return keyRes;

    const replayKey = `${envelope.aad.tenantId}:${envelope.aad.messageId}`;
    if (this.seenMessageIds.get(replayKey) !== undefined) {
      return err({
        code: "REPLAY_DETECTED",
        message: `Replay detected for messageId ${envelope.aad.messageId}`,
        retryable: false
      });
    }

    const aadBytes = buildAadBytes(envelope.aad);
    try {
      const pt = await globalThis.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: envelope.iv as unknown as SubtleBufferSource, additionalData: aadBytes as unknown as SubtleBufferSource },
        keyRes.value,
        envelope.ciphertext as unknown as SubtleBufferSource
      );
      this.seenMessageIds.set(replayKey, true);
      return ok(new Uint8Array(pt));
    } catch {
      return err({ code: "CRYPTO_ERROR", message: "AES-256-GCM authentication failed", retryable: false });
    }
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    zeroize(this.rawKey);
    this.cryptoKey = undefined;
  }
}
