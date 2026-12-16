// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, KernelError, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export type HashAlgorithm = "SHA-256" | "SHA-384" | "SHA-512";

const textEncoder = new TextEncoder();

function toUint8Array(data: string | Uint8Array): Uint8Array {
  return typeof data === "string" ? textEncoder.encode(data) : data;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

type SubtleCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
type SubtleBufferSource = Parameters<typeof globalThis.crypto.subtle.digest>[1];

export async function digestHex(algorithm: HashAlgorithm, data: string | Uint8Array): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest(algorithm, toUint8Array(data) as unknown as SubtleBufferSource);
  return bytesToHex(new Uint8Array(buf));
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < a.length ? (a[i] ?? 0) : 0;
    const bb = i < b.length ? (b[i] ?? 0) : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  return timingSafeEqualBytes(textEncoder.encode(a.toLowerCase()), textEncoder.encode(b.toLowerCase()));
}

export function zeroize(bytes: Uint8Array): void {
  bytes.fill(0);
}

export function safeRandomBytes(
  length: number,
  rng: (buf: Uint8Array) => Uint8Array = (buf) => globalThis.crypto.getRandomValues(buf)
): Result<Uint8Array, KernelError> {
  if (!Number.isInteger(length) || length <= 0 || length > 65_536) {
    return err(new KernelError({ code: "INVALID_ENTROPY_LENGTH", message: "Invalid random byte length", statusCode: 400 }));
  }
  const buf = new Uint8Array(length);
  rng(buf);

  if (length >= 8) {
    const first = buf[0] ?? 0;
    let allSame = true;
    for (let i = 1; i < buf.length; i++) {
      if (buf[i] !== first) {
        allSame = false;
        break;
      }
    }
    if (allSame) {
      zeroize(buf);
      return err(
        new KernelError({
          code: "ENTROPY_FAILURE",
          message: "Hardware RNG produced degenerate constant bytes (possible RDSEED silent failure)",
          statusCode: 500
        })
      );
    }
  }
  return ok(buf);
}

interface CacheEntry<V> {
  readonly value: V;
  readonly expiresAtMs: number;
}

export class LruTtlCache<V> {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly clock: ClockProvider;
  private readonly store = new Map<string, CacheEntry<V>>();

  public constructor(options: { maxEntries: number; defaultTtlMs: number; clock?: ClockProvider }) {
    this.maxEntries = Math.max(1, options.maxEntries);
    this.defaultTtlMs = Math.max(1, options.defaultTtlMs);
    this.clock = options.clock ?? new SystemClock();
  }

  public get size(): number {
    return this.store.size;
  }

  public get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.clock.nowMs() >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  public set(key: string, value: V, ttlMs?: number): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    const expiresAtMs = this.clock.nowMs() + (ttlMs ?? this.defaultTtlMs);
    this.store.set(key, { value, expiresAtMs });
  }

  public delete(key: string): boolean {
    return this.store.delete(key);
  }

  public deleteByPrefix(prefix: string): number {
    let removed = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  public clear(): void {
    this.store.clear();
  }

  public pruneExpired(): number {
    const now = this.clock.nowMs();
    let removed = 0;
    for (const [k, entry] of this.store.entries()) {
      if (now >= entry.expiresAtMs) {
        this.store.delete(k);
        removed++;
      }
    }
    return removed;
  }
}

export interface HmacKeyDescriptor {
  readonly keyId: string;
  readonly version: number;
  readonly secret: Uint8Array;
}

export class WebCryptoHmacService {
  private readonly keyCache: LruTtlCache<SubtleCryptoKey>;

  public constructor(options?: { maxCachedKeys?: number; ttlMs?: number; clock?: ClockProvider }) {
    this.keyCache = new LruTtlCache<SubtleCryptoKey>({
      maxEntries: options?.maxCachedKeys ?? 64,
      defaultTtlMs: options?.ttlMs ?? 300_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public invalidateKey(keyId: string, version?: number, usage?: "sign" | "verify"): number {
    if (version !== undefined && usage !== undefined) {
      return this.keyCache.delete(`${keyId}@v${version}:${usage}`) ? 1 : 0;
    }
    if (version !== undefined) {
      return this.keyCache.deleteByPrefix(`${keyId}@v${version}:`);
    }
    return this.keyCache.deleteByPrefix(`${keyId}@v`);
  }

  private async getSigningKey(descriptor: HmacKeyDescriptor, usageLabel: "sign" | "verify"): Promise<SubtleCryptoKey> {
    const cacheKey = `${descriptor.keyId}@v${descriptor.version}:${usageLabel}`;
    const cached = this.keyCache.get(cacheKey);
    if (cached) return cached;

    const imported = await globalThis.crypto.subtle.importKey(
      "raw",
      descriptor.secret as unknown as SubtleBufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    this.keyCache.set(cacheKey, imported);
    return imported;
  }

  public async signHex(
    descriptor: HmacKeyDescriptor,
    payload: string | Uint8Array,
    context?: ExecutionContext
  ): Promise<Result<string, KernelError>> {
    if (context?.signal?.aborted) {
      return err(new KernelError({ code: "CONTEXT_ABORTED", message: "HMAC sign aborted", statusCode: 499 }));
    }
    if (descriptor.secret.byteLength === 0) {
      return err(new KernelError({ code: "INVALID_HMAC_KEY", message: "HMAC secret must not be empty", statusCode: 400 }));
    }
    try {
      const key = await this.getSigningKey(descriptor, "sign");
      const sig = await globalThis.crypto.subtle.sign("HMAC", key, toUint8Array(payload) as unknown as SubtleBufferSource);
      return ok(bytesToHex(new Uint8Array(sig)));
    } catch {
      return err(new KernelError({ code: "HMAC_SIGN_FAILED", message: "Failed to compute HMAC signature", statusCode: 500 }));
    }
  }

  public async verifyHex(
    descriptor: HmacKeyDescriptor,
    payload: string | Uint8Array,
    expectedHex: string,
    context?: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    if (context?.signal?.aborted) {
      return err(new KernelError({ code: "CONTEXT_ABORTED", message: "HMAC verify aborted", statusCode: 499 }));
    }
    if (descriptor.secret.byteLength === 0) {
      return err(new KernelError({ code: "INVALID_HMAC_KEY", message: "HMAC secret must not be empty", statusCode: 400 }));
    }
    try {
      const key = await this.getSigningKey(descriptor, "verify");
      const sig = await globalThis.crypto.subtle.sign("HMAC", key, toUint8Array(payload) as unknown as SubtleBufferSource);
      const actualHex = bytesToHex(new Uint8Array(sig));
      return ok(timingSafeEqualHex(actualHex, expectedHex));
    } catch {
      return err(new KernelError({ code: "HMAC_VERIFY_FAILED", message: "Failed to verify HMAC signature", statusCode: 500 }));
    }
  }
}

export class CachedHmacSigner extends WebCryptoHmacService {}

export interface Ed25519KeyPair {
  readonly publicKey: SubtleCryptoKey;
  readonly privateKey: SubtleCryptoKey;
}

function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function generateEd25519KeyPair(): Promise<Result<Ed25519KeyPair, KernelError>> {
  try {
    const pair = (await globalThis.crypto.subtle.generateKey(
      { name: "Ed25519" },
      true,
      ["sign", "verify"]
    )) as { publicKey: SubtleCryptoKey; privateKey: SubtleCryptoKey };
    return ok({ publicKey: pair.publicKey, privateKey: pair.privateKey });
  } catch {
    return err(new KernelError({ code: "ED25519_KEYGEN_FAILED", message: "Ed25519 key generation failed", statusCode: 500 }));
  }
}

export async function signEd25519Hex(
  privateKey: SubtleCryptoKey,
  payload: string | Uint8Array,
  context?: ExecutionContext
): Promise<Result<string, KernelError>> {
  if (context?.signal?.aborted) {
    return err(new KernelError({ code: "CONTEXT_ABORTED", message: "Ed25519 sign aborted", statusCode: 499 }));
  }
  try {
    const sig = await globalThis.crypto.subtle.sign(
      { name: "Ed25519" },
      privateKey,
      toUint8Array(payload) as unknown as SubtleBufferSource
    );
    return ok(bytesToHex(new Uint8Array(sig)));
  } catch {
    return err(new KernelError({ code: "ED25519_SIGN_FAILED", message: "Ed25519 signing failed", statusCode: 500 }));
  }
}

export async function verifyEd25519Hex(
  publicKey: SubtleCryptoKey,
  payload: string | Uint8Array,
  signatureHex: string,
  context?: ExecutionContext
): Promise<Result<boolean, KernelError>> {
  if (context?.signal?.aborted) {
    return err(new KernelError({ code: "CONTEXT_ABORTED", message: "Ed25519 verify aborted", statusCode: 499 }));
  }
  const sigBytes = hexToBytes(signatureHex);
  if (!sigBytes) return ok(false);
  try {
    const valid = await globalThis.crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      sigBytes as unknown as SubtleBufferSource,
      toUint8Array(payload) as unknown as SubtleBufferSource
    );
    return ok(valid);
  } catch {
    return ok(false);
  }
}

/* ============================================================================
 * Post-Quantum Cryptography (PQC) & Hardware Key Custody Ports (Level 0 Pure)
 * ============================================================================ */
export interface HybridKemKeyPair {
  readonly algorithm: "X25519+ML-KEM-768";
  readonly publicKeyClassical: Uint8Array;
  readonly privateKeyClassical: Uint8Array;
  readonly publicKeyPqc: Uint8Array;
  readonly privateKeyPqc: Uint8Array;
}

export interface HybridKemEncapsulation {
  readonly ciphertextClassical: Uint8Array;
  readonly ciphertextPqc: Uint8Array;
  readonly sharedSecret32: Uint8Array;
}

export interface HybridKemProvider {
  readonly algorithm: "X25519+ML-KEM-768";
  generateKeyPair(): Promise<Result<HybridKemKeyPair, KernelError>>;
  encapsulate(
    peerPublicClassical: Uint8Array,
    peerPublicPqc: Uint8Array,
    info?: Uint8Array
  ): Promise<Result<HybridKemEncapsulation, KernelError>>;
  decapsulate(
    localKeyPair: HybridKemKeyPair,
    ciphertextClassical: Uint8Array,
    ciphertextPqc: Uint8Array,
    info?: Uint8Array
  ): Promise<Result<Uint8Array, KernelError>>;
}

export interface HybridSignatureKeyPair {
  readonly algorithm: "Ed25519+ML-DSA-65";
  readonly publicKeyClassical: Uint8Array;
  readonly privateKeyClassical: Uint8Array;
  readonly publicKeyPqc: Uint8Array;
  readonly privateKeyPqc: Uint8Array;
}

export interface HybridSignatureBundle {
  readonly classicalHex: string;
  readonly pqcHex: string;
}

export interface HybridSignatureProvider {
  readonly algorithm: "Ed25519+ML-DSA-65";
  generateKeyPair(): Promise<Result<HybridSignatureKeyPair, KernelError>>;
  sign(
    privateKeyClassical: Uint8Array,
    privateKeyPqc: Uint8Array,
    payload: string | Uint8Array,
    context?: ExecutionContext
  ): Promise<Result<HybridSignatureBundle, KernelError>>;
  verify(
    publicKeyClassical: Uint8Array,
    publicKeyPqc: Uint8Array,
    payload: string | Uint8Array,
    bundle: HybridSignatureBundle,
    context?: ExecutionContext
  ): Promise<Result<boolean, KernelError>>;
}

export interface KeyCustodyProvider {
  readonly providerName: string;
  signWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    context: ExecutionContext
  ): Promise<Result<string, KernelError>>;
  verifyWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>>;
}

export type CustodyTier = "tee-enclave" | "rust-mlock" | "software-node";

export type HostingProfile =
  | "confidential-cloud"
  | "vps-container"
  | "shared-hosting"
  | "serverless"
  | "local-dev";

export interface AttestationQuote {
  readonly provider: string;
  readonly enclaveMeasurement: string;
  readonly nonce: string;
  readonly signatureHex: string;
  readonly issuedAtIso: string;
}

export interface CustodyCapabilities {
  readonly tier: CustodyTier;
  readonly hostingProfile: HostingProfile;
  readonly memoryLocked: boolean;
  readonly hardwareAttestation: boolean;
  readonly pqcSupported: boolean;
  readonly fallbackReason?: string;
  readonly attestationQuote?: AttestationQuote;
}

export interface SecureCustodyProvider extends KeyCustodyProvider {
  registerManagedSecret(
    keyId: string,
    keyVersion: number,
    secret: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
  rotateManagedKey(
    keyId: string,
    oldVersion: number,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>>;
  getCapabilities(): Promise<Result<CustodyCapabilities, KernelError>>;
  zeroizeAll(): Promise<Result<void, KernelError>>;
}

export function zeroizeBytes(buffer: Uint8Array): void {
  for (let i = 0; i < buffer.length; i++) {
    buffer[i] = 0;
  }
}
