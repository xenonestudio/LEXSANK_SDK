// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { LruTtlCache, timingSafeEqualBytes, type HmacKeyDescriptor } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";

export const LXSK_MAGIC = 0x4c58534b; // "LXSK"
export const SUPPORTED_PROTOCOL_VERSION = 1;
export const FRAME_PREFIX_BYTES = 16;
export const HMAC_TAG_BYTES = 32;
export const DEFAULT_MAX_FRAME_BYTES = 1_048_576; // 1 MiB

export const FRAME_FLAG_SIGNED = 0x01;
export const FRAME_FLAG_COMPRESSED = 0x02;
export const FRAME_FLAG_CONTROL = 0x04;

export type CodecId = 0x01 | 0x02;

export interface TransportHeader {
  readonly protocolVersion: number;
  readonly schemaId: string;
  readonly schemaVersion: string;
  readonly keyId: string;
  readonly keyVersion: number;
  readonly timestampMs: number;
  readonly correlationId: string;
  readonly tenantId: string;
  readonly codec: CodecId;
  readonly flags: number;
}

export type TransportErrorCode =
  | "INVALID_MAGIC"
  | "UNSUPPORTED_VERSION"
  | "SCHEMA_MAJOR_MISMATCH"
  | "SIGNATURE_INVALID"
  | "FRAME_TOO_LARGE"
  | "DECODE_FAILED";

export interface TransportError {
  readonly code: TransportErrorCode;
  readonly message: string;
  readonly correlationId?: string;
}

export interface DecodedFrame<T> {
  readonly header: TransportHeader;
  readonly payload: T;
  readonly rawSignedRegion: Uint8Array;
  readonly signature?: Uint8Array;
}

export interface DeterministicCodec<T = unknown> {
  readonly codecId: CodecId;
  encodeValue(value: T): Result<Uint8Array, TransportError>;
  decodeValue(bytes: Uint8Array): Result<T, TransportError>;
}

export interface FrameSigner {
  sign(data: Uint8Array, keyId: string, keyVersion: number): Promise<Uint8Array>;
  verify(
    data: Uint8Array,
    signature: Uint8Array,
    keyId: string,
    keyVersion: number
  ): Promise<boolean>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function prepareJsonValue(val: unknown): unknown {
  if (val instanceof Uint8Array) return toBase64Url(val);
  if (typeof val === "bigint") return val.toString();
  if (Array.isArray(val)) return val.map(prepareJsonValue);
  if (val !== null && typeof val === "object" && !(val instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (v === undefined) continue;
      out[k] = prepareJsonValue(v);
    }
    return out;
  }
  return val;
}

const safeJsonReviver = (k: string, v: unknown): unknown =>
  k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v;

export function createCanonicalJsonCodec<T = unknown>(): DeterministicCodec<T> {
  return {
    codecId: 0x01,
    encodeValue(value: T): Result<Uint8Array, TransportError> {
      try {
        const json = canonicalJson(prepareJsonValue(value));
        return ok(textEncoder.encode(json));
      } catch (e) {
        return err({ code: "DECODE_FAILED", message: e instanceof Error ? e.message : "Canonical JSON encode failed" });
      }
    },
    decodeValue(bytes: Uint8Array): Result<T, TransportError> {
      try {
        const parsed = JSON.parse(textDecoder.decode(bytes), safeJsonReviver) as T;
        return ok(parsed);
      } catch {
        return err({ code: "DECODE_FAILED", message: "Invalid canonical JSON payload" });
      }
    }
  };
}

// Codec 0x02: Deterministic Binary TLV
// Tags: 0x00=null, 0x01=false, 0x02=true, 0x03=f64 BE, 0x04=i64 BE, 0x05=utf8 string, 0x06=bytes, 0x07=array, 0x08=map(sorted keys)
function writeUint32BE(out: number[], n: number): void {
  out.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

const MAX_TLV_DEPTH = 64;

function encodeTlvInto(val: unknown, out: number[], depth: number, seen: WeakSet<object>): void {
  if (depth > MAX_TLV_DEPTH) throw new Error("TLV max depth exceeded");
  if (val === null || val === undefined) {
    out.push(0x00);
    return;
  }
  if (typeof val === "boolean") {
    out.push(val ? 0x02 : 0x01);
    return;
  }
  if (typeof val === "number") {
    out.push(0x03);
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, Object.is(val, -0) ? 0 : val, false);
    for (const b of new Uint8Array(buf)) out.push(b);
    return;
  }
  if (typeof val === "bigint") {
    out.push(0x04);
    const buf = new ArrayBuffer(8);
    new DataView(buf).setBigInt64(0, val, false);
    for (const b of new Uint8Array(buf)) out.push(b);
    return;
  }
  if (typeof val === "string") {
    const bytes = textEncoder.encode(val);
    out.push(0x05);
    writeUint32BE(out, bytes.length);
    for (const b of bytes) out.push(b);
    return;
  }
  if (val instanceof Uint8Array) {
    out.push(0x06);
    writeUint32BE(out, val.length);
    for (const b of val) out.push(b);
    return;
  }
  if (typeof val === "object") {
    if (seen.has(val)) throw new Error("Circular reference in TLV");
    seen.add(val);
    try {
      if (Array.isArray(val)) {
        out.push(0x07);
        writeUint32BE(out, val.length);
        for (const item of val) encodeTlvInto(item, out, depth + 1, seen);
        return;
      }
      const rec = val as Record<string, unknown>;
      const keys = Object.keys(rec)
        .filter((k) => rec[k] !== undefined && k !== "__proto__" && k !== "constructor" && k !== "prototype")
        .sort();
      out.push(0x08);
      writeUint32BE(out, keys.length);
      for (const k of keys) {
        encodeTlvInto(k, out, depth + 1, seen);
        encodeTlvInto(rec[k], out, depth + 1, seen);
      }
      return;
    } finally {
      seen.delete(val);
    }
  }
  out.push(0x00);
}

function decodeTlvAt(view: DataView, bytes: Uint8Array, state: { offset: number }, depth: number): unknown {
  if (depth > MAX_TLV_DEPTH) throw new Error("TLV max depth exceeded");
  if (state.offset >= bytes.length) throw new Error("Unexpected EOF in TLV");
  const tag = bytes[state.offset++]!;
  switch (tag) {
    case 0x00:
      return null;
    case 0x01:
      return false;
    case 0x02:
      return true;
    case 0x03: {
      if (state.offset + 8 > bytes.length) throw new Error("Truncated f64");
      const v = view.getFloat64(state.offset, false);
      state.offset += 8;
      return v;
    }
    case 0x04: {
      if (state.offset + 8 > bytes.length) throw new Error("Truncated i64");
      const v = view.getBigInt64(state.offset, false);
      state.offset += 8;
      return v;
    }
    case 0x05: {
      if (state.offset + 4 > bytes.length) throw new Error("Truncated string len");
      const len = view.getUint32(state.offset, false);
      state.offset += 4;
      if (state.offset + len > bytes.length) throw new Error("Truncated string");
      const s = textDecoder.decode(bytes.subarray(state.offset, state.offset + len));
      state.offset += len;
      return s;
    }
    case 0x06: {
      if (state.offset + 4 > bytes.length) throw new Error("Truncated bytes len");
      const len = view.getUint32(state.offset, false);
      state.offset += 4;
      if (state.offset + len > bytes.length) throw new Error("Truncated bytes");
      const b = new Uint8Array(bytes.subarray(state.offset, state.offset + len));
      state.offset += len;
      return b;
    }
    case 0x07: {
      if (state.offset + 4 > bytes.length) throw new Error("Truncated array len");
      const len = view.getUint32(state.offset, false);
      state.offset += 4;
      const arr: unknown[] = [];
      for (let i = 0; i < len; i++) arr.push(decodeTlvAt(view, bytes, state, depth + 1));
      return arr;
    }
    case 0x08: {
      if (state.offset + 4 > bytes.length) throw new Error("Truncated map len");
      const len = view.getUint32(state.offset, false);
      state.offset += 4;
      const obj: Record<string, unknown> = {};
      for (let i = 0; i < len; i++) {
        const k = String(decodeTlvAt(view, bytes, state, depth + 1));
        const v = decodeTlvAt(view, bytes, state, depth + 1);
        if (k !== "__proto__" && k !== "constructor" && k !== "prototype") {
          obj[k] = v;
        }
      }
      return obj;
    }
    default:
      throw new Error(`Unknown TLV tag 0x${tag.toString(16)}`);
  }
}

export function createBinaryTlvCodec<T = unknown>(): DeterministicCodec<T> {
  return {
    codecId: 0x02,
    encodeValue(value: T): Result<Uint8Array, TransportError> {
      try {
        const out: number[] = [];
        encodeTlvInto(value, out, 0, new WeakSet<object>());
        return ok(new Uint8Array(out));
      } catch {
        return err({ code: "DECODE_FAILED", message: "Binary TLV encode failed" });
      }
    },
    decodeValue(bytes: Uint8Array): Result<T, TransportError> {
      try {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const state = { offset: 0 };
        const value = decodeTlvAt(view, bytes, state, 0) as T;
        return ok(value);
      } catch {
        return err({ code: "DECODE_FAILED", message: "Binary TLV decode failed" });
      }
    }
  };
}

export function checkSchemaCompatibility(expectedSemVer: string, receivedSemVer: string): boolean {
  const expMajor = Number.parseInt(expectedSemVer.split(".")[0] ?? "", 10);
  const recMajor = Number.parseInt(receivedSemVer.split(".")[0] ?? "", 10);
  return Number.isFinite(expMajor) && Number.isFinite(recMajor) && expMajor === recMajor;
}

export async function encodeFrame<T>(
  header: TransportHeader,
  payload: T,
  options?: {
    signer?: FrameSigner;
    maxFrameBytes?: number;
  }
): Promise<Result<Uint8Array, TransportError>> {
  const maxBytes = options?.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES;
  const headerCodec = createCanonicalJsonCodec<TransportHeader>();
  const payloadCodec: DeterministicCodec<T> =
    header.codec === 0x02 ? createBinaryTlvCodec<T>() : createCanonicalJsonCodec<T>();

  const isSigned = Boolean(options?.signer) || (header.flags & FRAME_FLAG_SIGNED) !== 0;
  const effectiveFlags = isSigned ? header.flags | FRAME_FLAG_SIGNED : header.flags;
  const normalizedHeader: TransportHeader = { ...header, flags: effectiveFlags };

  const headerEnc = headerCodec.encodeValue(normalizedHeader);
  if (!headerEnc.ok) return headerEnc;
  const payloadEnc = payloadCodec.encodeValue(payload);
  if (!payloadEnc.ok) return payloadEnc;

  const bodyLen = FRAME_PREFIX_BYTES + headerEnc.value.length + payloadEnc.value.length;
  const totalLen = bodyLen + (isSigned ? HMAC_TAG_BYTES : 0);
  if (totalLen > maxBytes) {
    return err({
      code: "FRAME_TOO_LARGE",
      message: `Frame size ${totalLen} exceeds max ${maxBytes}`,
      correlationId: header.correlationId
    });
  }

  const frame = new Uint8Array(totalLen);
  const view = new DataView(frame.buffer);
  view.setUint32(0, LXSK_MAGIC, false);
  view.setUint16(4, normalizedHeader.protocolVersion, false);
  view.setUint8(6, effectiveFlags);
  view.setUint8(7, normalizedHeader.codec);
  view.setUint32(8, headerEnc.value.length, false);
  view.setUint32(12, payloadEnc.value.length, false);

  frame.set(headerEnc.value, FRAME_PREFIX_BYTES);
  frame.set(payloadEnc.value, FRAME_PREFIX_BYTES + headerEnc.value.length);

  if (isSigned) {
    if (!options?.signer) {
      return err({
        code: "SIGNATURE_INVALID",
        message: "Signed flag set but no FrameSigner provided",
        correlationId: header.correlationId
      });
    }
    const sig = await options.signer.sign(frame.subarray(0, bodyLen), header.keyId, header.keyVersion);
    if (sig.byteLength !== HMAC_TAG_BYTES) {
      return err({
        code: "SIGNATURE_INVALID",
        message: `Expected ${HMAC_TAG_BYTES}-byte signature`,
        correlationId: header.correlationId
      });
    }
    frame.set(sig, bodyLen);
  }

  return ok(frame);
}

export async function decodeFrame<T = unknown>(
  bytes: Uint8Array,
  options?: {
    signer?: FrameSigner;
    expectedSchemaVersion?: string;
    requireSigned?: boolean;
    maxFrameBytes?: number;
  }
): Promise<Result<DecodedFrame<T>, TransportError>> {
  const maxBytes = options?.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES;
  if (bytes.byteLength > maxBytes) {
    return err({ code: "FRAME_TOO_LARGE", message: `Frame size ${bytes.byteLength} exceeds max ${maxBytes}` });
  }
  if (bytes.byteLength < FRAME_PREFIX_BYTES) {
    return err({ code: "DECODE_FAILED", message: "Frame shorter than 16-byte prefix" });
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);
  if (magic !== LXSK_MAGIC) {
    return err({ code: "INVALID_MAGIC", message: "Invalid LXSK magic bytes" });
  }

  const protocolVersion = view.getUint16(4, false);
  if (protocolVersion !== SUPPORTED_PROTOCOL_VERSION) {
    return err({ code: "UNSUPPORTED_VERSION", message: `Unsupported protocol version ${protocolVersion}` });
  }

  const flags = view.getUint8(6);
  const codecId = view.getUint8(7);
  if (codecId !== 0x01 && codecId !== 0x02) {
    return err({ code: "DECODE_FAILED", message: `Unsupported codec 0x${codecId.toString(16)}` });
  }

  const headerLen = view.getUint32(8, false);
  const payloadLen = view.getUint32(12, false);
  const hasSig = (flags & FRAME_FLAG_SIGNED) !== 0;
  const expectedTotal = FRAME_PREFIX_BYTES + headerLen + payloadLen + (hasSig ? HMAC_TAG_BYTES : 0);

  if (bytes.byteLength !== expectedTotal) {
    return err({ code: "DECODE_FAILED", message: `Frame length mismatch: expected ${expectedTotal}, got ${bytes.byteLength}` });
  }

  const headerBytes = bytes.subarray(FRAME_PREFIX_BYTES, FRAME_PREFIX_BYTES + headerLen);
  const payloadStart = FRAME_PREFIX_BYTES + headerLen;
  const payloadBytes = bytes.subarray(payloadStart, payloadStart + payloadLen);
  const signedRegion = bytes.subarray(0, payloadStart + payloadLen);

  const headerCodec = createCanonicalJsonCodec<TransportHeader>();
  const headerDec = headerCodec.decodeValue(headerBytes);
  if (!headerDec.ok) return headerDec;
  const header = headerDec.value;

  if (options?.requireSigned && !hasSig) {
    return err({
      code: "SIGNATURE_INVALID",
      message: "Frame is missing required HMAC signature",
      correlationId: header.correlationId
    });
  }

  let signature: Uint8Array | undefined;
  if (hasSig) {
    signature = bytes.subarray(payloadStart + payloadLen);
    if (options?.signer) {
      const valid = await options.signer.verify(signedRegion, signature, header.keyId, header.keyVersion);
      if (!valid) {
        return err({
          code: "SIGNATURE_INVALID",
          message: "Frame HMAC-SHA256 signature verification failed",
          correlationId: header.correlationId
        });
      }
    }
  }

  if (options?.expectedSchemaVersion && !checkSchemaCompatibility(options.expectedSchemaVersion, header.schemaVersion)) {
    return err({
      code: "SCHEMA_MAJOR_MISMATCH",
      message: `Schema major mismatch: expected ${options.expectedSchemaVersion}, got ${header.schemaVersion}`,
      correlationId: header.correlationId
    });
  }

  const payloadCodec: DeterministicCodec<T> =
    codecId === 0x02 ? createBinaryTlvCodec<T>() : createCanonicalJsonCodec<T>();
  const payloadDec = payloadCodec.decodeValue(payloadBytes);
  if (!payloadDec.ok) return payloadDec;

  return ok({
    header,
    payload: payloadDec.value,
    rawSignedRegion: signedRegion,
    ...(signature ? { signature } : {})
  });
}

type SubtleCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
type SubtleBufferSource = Parameters<typeof globalThis.crypto.subtle.digest>[1];

export class WebCryptoFrameSigner implements FrameSigner {
  private readonly resolveKey: (keyId: string, keyVersion: number) => HmacKeyDescriptor | undefined;
  private readonly keyCache: LruTtlCache<SubtleCryptoKey>;

  public constructor(
    resolveKey: (keyId: string, keyVersion: number) => HmacKeyDescriptor | undefined,
    options?: { maxCachedKeys?: number; ttlMs?: number; clock?: ClockProvider }
  ) {
    this.resolveKey = resolveKey;
    this.keyCache = new LruTtlCache<SubtleCryptoKey>({
      maxEntries: options?.maxCachedKeys ?? 64,
      defaultTtlMs: options?.ttlMs ?? 300_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public invalidateKey(keyId: string): number {
    return this.keyCache.deleteByPrefix(`${keyId}@v`);
  }

  private async getImportedKey(keyId: string, keyVersion: number): Promise<SubtleCryptoKey> {
    const cacheKey = `${keyId}@v${keyVersion}`;
    const cached = this.keyCache.get(cacheKey);
    if (cached) return cached;

    const desc = this.resolveKey(keyId, keyVersion);
    if (!desc) throw new Error(`Unknown HMAC key ${cacheKey}`);
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      desc.secret as unknown as SubtleBufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    this.keyCache.set(cacheKey, cryptoKey);
    return cryptoKey;
  }

  private async computeRaw(data: Uint8Array, keyId: string, keyVersion: number): Promise<Uint8Array> {
    const cryptoKey = await this.getImportedKey(keyId, keyVersion);
    const sigBuf = await globalThis.crypto.subtle.sign("HMAC", cryptoKey, data as unknown as SubtleBufferSource);
    return new Uint8Array(sigBuf);
  }

  public async sign(data: Uint8Array, keyId: string, keyVersion: number): Promise<Uint8Array> {
    return this.computeRaw(data, keyId, keyVersion);
  }

  public async verify(
    data: Uint8Array,
    signature: Uint8Array,
    keyId: string,
    keyVersion: number
  ): Promise<boolean> {
    try {
      const expected = await this.computeRaw(data, keyId, keyVersion);
      return timingSafeEqualBytes(expected, signature);
    } catch {
      return false;
    }
  }
}

export * from "./mux-frame.js";
export * from "./scheduler.js";
export * from "./reassembler.js";
export * from "./stream-accumulator.js";
export * from "./session-driver.js";
export * from "./traffic-shaper.js";
export * from "./ports.js";
export * from "./router.js";
export * from "./crypto-channel.js";
export * from "./transport-engine.js";
