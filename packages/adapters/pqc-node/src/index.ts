// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import crypto from "node:crypto";
import {
  LruTtlCache,
  timingSafeEqualHex,
  zeroize,
  type HybridKemEncapsulation,
  type HybridKemKeyPair,
  type HybridKemProvider,
  type HybridSignatureBundle,
  type HybridSignatureKeyPair,
  type HybridSignatureProvider,
  type KeyCustodyProvider
} from "@lexsank/core-crypto";
import {
  type HardwareSignatureAlgorithm,
  type HardwareSignatureVerifier
} from "@lexsank/core-auth";
import { assertActiveContext, err, KernelError, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

const DEFAULT_HKDF_INFO = new TextEncoder().encode("LEXSANK_SDK_PQC_HYBRID_V1");
const DEFAULT_HKDF_SALT = new Uint8Array(32);
const STRICT_HEX_RE = /^[0-9a-fA-F]+$/;

function parseHexStrict(hex: string): Buffer | null {
  const clean = hex.trim();
  if (clean.length === 0 || clean.length % 2 !== 0 || !STRICT_HEX_RE.test(clean)) return null;
  return Buffer.from(clean, "hex");
}

let cachedPqcSupport: boolean | undefined;

/** Feature detection for OpenSSL 3.5+ / Node 24+ native ML-KEM-768 and ML-DSA-65 support. */
export function isNodePqcSupported(): boolean {
  if (cachedPqcSupport !== undefined) return cachedPqcSupport;
  try {
    const ext = crypto as unknown as Partial<NodeCryptoPqcExt>;
    if (typeof ext.encapsulate !== "function" || typeof ext.decapsulate !== "function") {
      cachedPqcSupport = false;
      return false;
    }
    ext.generateKeyPairSync?.("ml-kem-768");
    cachedPqcSupport = true;
    return true;
  } catch {
    cachedPqcSupport = false;
    return false;
  }
}

export interface NodePqcSignatureProvider extends HybridSignatureProvider {
  invalidateKey(der?: Uint8Array): number;
}

interface NodeCryptoPqcExt {
  generateKeyPairSync(type: "ml-kem-768" | "ml-dsa-65"): {
    publicKey: crypto.KeyObject;
    privateKey: crypto.KeyObject;
  };
  encapsulate(publicKey: crypto.KeyObject): {
    ciphertext: Buffer;
    sharedKey: Buffer;
  };
  decapsulate(privateKey: crypto.KeyObject, ciphertext: Buffer): Buffer;
}

const cryptoPqc = crypto as unknown as NodeCryptoPqcExt;

function derPubKey(key: crypto.KeyObject): Uint8Array {
  return new Uint8Array(key.export({ format: "der", type: "spki" }));
}

function derPrivKey(key: crypto.KeyObject): Uint8Array {
  return new Uint8Array(key.export({ format: "der", type: "pkcs8" }));
}

function importDerPub(der: Uint8Array): crypto.KeyObject {
  return crypto.createPublicKey({ key: Buffer.from(der), format: "der", type: "spki" });
}

function importDerPriv(der: Uint8Array): crypto.KeyObject {
  return crypto.createPrivateKey({ key: Buffer.from(der), format: "der", type: "pkcs8" });
}

function toDataBuffer(payload: string | Uint8Array): Buffer {
  return typeof payload === "string" ? Buffer.from(payload, "utf8") : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
}

export function createNodePqcKemProvider(): HybridKemProvider {
  return {
    algorithm: "X25519+ML-KEM-768",

    async generateKeyPair(): Promise<Result<HybridKemKeyPair, KernelError>> {
      if (!isNodePqcSupported()) {
        return err(
          new KernelError({
            code: "PQC_UNSUPPORTED_RUNTIME",
            message: "Native ML-KEM-768 requires Node.js >= 24 (OpenSSL 3.5+)",
            statusCode: 501
          })
        );
      }
      try {
        const x25519 = crypto.generateKeyPairSync("x25519");
        const mlkem = cryptoPqc.generateKeyPairSync("ml-kem-768");
        return ok({
          algorithm: "X25519+ML-KEM-768",
          publicKeyClassical: derPubKey(x25519.publicKey),
          privateKeyClassical: derPrivKey(x25519.privateKey),
          publicKeyPqc: derPubKey(mlkem.publicKey),
          privateKeyPqc: derPrivKey(mlkem.privateKey)
        });
      } catch (e) {
        return err(new KernelError({ code: "PQC_KEM_KEYGEN_FAILED", message: e instanceof Error ? e.message : "KEM keygen failed", statusCode: 500 }));
      }
    },

    async encapsulate(
      peerPublicClassical: Uint8Array,
      peerPublicPqc: Uint8Array,
      info: Uint8Array = DEFAULT_HKDF_INFO
    ): Promise<Result<HybridKemEncapsulation, KernelError>> {
      try {
      if (!isNodePqcSupported()) {
        return err(
          new KernelError({
            code: "PQC_UNSUPPORTED_RUNTIME",
            message: "Native ML-KEM-768 requires Node.js >= 24 (OpenSSL 3.5+)",
            statusCode: 501
          })
        );
      }
        const eph = crypto.generateKeyPairSync("x25519");
        const peerX25519 = importDerPub(peerPublicClassical);
        const sharedX25519 = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: peerX25519 });

        const peerMlKem = importDerPub(peerPublicPqc);
        const mlkemRes = cryptoPqc.encapsulate(peerMlKem);

        const combined = Buffer.concat([sharedX25519, mlkemRes.sharedKey]);
        const derived = new Uint8Array(
          crypto.hkdfSync("sha256", combined, DEFAULT_HKDF_SALT, info, 32)
        );
        zeroize(sharedX25519);
        zeroize(mlkemRes.sharedKey);
        zeroize(combined);

        return ok({
          ciphertextClassical: derPubKey(eph.publicKey),
          ciphertextPqc: new Uint8Array(mlkemRes.ciphertext),
          sharedSecret32: derived
        });
      } catch (e) {
        return err(new KernelError({ code: "PQC_KEM_ENCAPS_FAILED", message: e instanceof Error ? e.message : "KEM encapsulate failed", statusCode: 500 }));
      }
    },

    async decapsulate(
      localKeyPair: HybridKemKeyPair,
      ciphertextClassical: Uint8Array,
      ciphertextPqc: Uint8Array,
      info: Uint8Array = DEFAULT_HKDF_INFO
    ): Promise<Result<Uint8Array, KernelError>> {
      try {
      if (!isNodePqcSupported()) {
        return err(
          new KernelError({
            code: "PQC_UNSUPPORTED_RUNTIME",
            message: "Native ML-KEM-768 requires Node.js >= 24 (OpenSSL 3.5+)",
            statusCode: 501
          })
        );
      }
        const privX25519 = importDerPriv(localKeyPair.privateKeyClassical);
        const ephPub = importDerPub(ciphertextClassical);
        const sharedX25519 = crypto.diffieHellman({ privateKey: privX25519, publicKey: ephPub });

        const privMlKem = importDerPriv(localKeyPair.privateKeyPqc);
        const sharedMlKem = cryptoPqc.decapsulate(privMlKem, Buffer.from(ciphertextPqc));

        const combined = Buffer.concat([sharedX25519, sharedMlKem]);
        const derived = new Uint8Array(
          crypto.hkdfSync("sha256", combined, DEFAULT_HKDF_SALT, info, 32)
        );
        zeroize(sharedX25519);
        zeroize(sharedMlKem);
        zeroize(combined);

        return ok(derived);
      } catch {
        return err(new KernelError({ code: "PQC_KEM_DECAPS_FAILED", message: "KEM decapsulation failed", statusCode: 400 }));
      }
    }
  };
}

export function createNodePqcSignatureProvider(options?: {
  readonly maxCachedKeys?: number;
  readonly ttlMs?: number;
  readonly clock?: ClockProvider;
}): NodePqcSignatureProvider {
  const keyCache = new LruTtlCache<crypto.KeyObject>({
    maxEntries: options?.maxCachedKeys ?? 128,
    defaultTtlMs: options?.ttlMs ?? 300_000,
    clock: options?.clock ?? new SystemClock()
  });

  const hashDer = (der: Uint8Array): string =>
    crypto.createHash("sha256").update(der).digest("hex").slice(0, 24);

  const getCachedKey = (prefix: string, der: Uint8Array, isPriv: boolean): crypto.KeyObject => {
    const cacheKey = `${prefix}:${hashDer(der)}`;
    const hit = keyCache.get(cacheKey);
    if (hit) return hit;
    const obj = isPriv ? importDerPriv(der) : importDerPub(der);
    keyCache.set(cacheKey, obj);
    return obj;
  };

  return {
    algorithm: "Ed25519+ML-DSA-65",

    invalidateKey(der?: Uint8Array): number {
      if (!der) {
        const before = keyCache.size;
        keyCache.clear();
        return before;
      }
      const h = hashDer(der);
      let removed = 0;
      for (const prefix of ["ed_priv", "dsa_priv", "ed_pub", "dsa_pub"]) {
        if (keyCache.delete(`${prefix}:${h}`)) removed += 1;
      }
      return removed;
    },

    async generateKeyPair(): Promise<Result<HybridSignatureKeyPair, KernelError>> {
      if (!isNodePqcSupported()) {
        return err(
          new KernelError({
            code: "PQC_UNSUPPORTED_RUNTIME",
            message: "Native ML-DSA-65 requires Node.js >= 24 (OpenSSL 3.5+)",
            statusCode: 501
          })
        );
      }
      try {
        const ed = crypto.generateKeyPairSync("ed25519");
        const dsa = cryptoPqc.generateKeyPairSync("ml-dsa-65");
        return ok({
          algorithm: "Ed25519+ML-DSA-65",
          publicKeyClassical: derPubKey(ed.publicKey),
          privateKeyClassical: derPrivKey(ed.privateKey),
          publicKeyPqc: derPubKey(dsa.publicKey),
          privateKeyPqc: derPrivKey(dsa.privateKey)
        });
      } catch (e) {
        return err(new KernelError({ code: "PQC_SIG_KEYGEN_FAILED", message: e instanceof Error ? e.message : "PQC signature keygen failed", statusCode: 500 }));
      }
    },

    async sign(
      privateKeyClassical: Uint8Array,
      privateKeyPqc: Uint8Array,
      payload: string | Uint8Array,
      context?: ExecutionContext
    ): Promise<Result<HybridSignatureBundle, KernelError>> {
      if (context) {
        const ctx = assertActiveContext(context);
        if (!ctx.ok) return err(ctx.error);
      }
      try {
        const data = toDataBuffer(payload);
        const kEd = getCachedKey("ed_priv", privateKeyClassical, true);
        const kDsa = getCachedKey("dsa_priv", privateKeyPqc, true);
        const sigEd = crypto.sign(null, data, kEd);
        const sigDsa = crypto.sign(null, data, kDsa);
        return ok({
          classicalHex: sigEd.toString("hex"),
          pqcHex: sigDsa.toString("hex")
        });
      } catch {
        return err(new KernelError({ code: "PQC_SIGN_FAILED", message: "Hybrid PQC signing failed", statusCode: 500 }));
      }
    },

    async verify(
      publicKeyClassical: Uint8Array,
      publicKeyPqc: Uint8Array,
      payload: string | Uint8Array,
      bundle: HybridSignatureBundle,
      context?: ExecutionContext
    ): Promise<Result<boolean, KernelError>> {
      if (context) {
        const ctx = assertActiveContext(context);
        if (!ctx.ok) return err(ctx.error);
      }
      try {
        const sigEd = parseHexStrict(bundle.classicalHex);
        const sigDsa = parseHexStrict(bundle.pqcHex);
        if (!sigEd || !sigDsa) return ok(false);
        const data = toDataBuffer(payload);
        const kEd = getCachedKey("ed_pub", publicKeyClassical, false);
        const kDsa = getCachedKey("dsa_pub", publicKeyPqc, false);
        const okEd = crypto.verify(null, data, kEd, sigEd);
        if (!okEd) return ok(false);
        const okDsa = crypto.verify(null, data, kDsa, sigDsa);
        return ok(okDsa);
      } catch {
        return ok(false);
      }
    }
  };
}

export class SoftwareHsmCustodyAdapter implements KeyCustodyProvider {
  public readonly providerName = "node-software-hsm-v1";
  private readonly keys = new Map<string, Uint8Array>();

  public registerSecret(keyId: string, keyVersion: number, secret: Uint8Array): void {
    this.keys.set(`${keyId}@v${keyVersion}`, new Uint8Array(secret));
  }

  public rotateKey(keyId: string, oldVersion: number): void {
    const old = this.keys.get(`${keyId}@v${oldVersion}`);
    if (old) {
      zeroize(old);
      this.keys.delete(`${keyId}@v${oldVersion}`);
    }
  }

  public async signWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    context: ExecutionContext
  ): Promise<Result<string, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);
    const secret = this.keys.get(`${keyId}@v${keyVersion}`);
    if (!secret) {
      return err(new KernelError({ code: "CUSTODY_KEY_NOT_FOUND", message: `Managed key ${keyId}@v${keyVersion} not found`, statusCode: 404 }));
    }
    const sig = crypto.createHmac("sha256", secret).update(toDataBuffer(payload)).digest("hex");
    return ok(sig);
  }

  public async verifyWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    const sigRes = await this.signWithManagedKey(keyId, keyVersion, payload, context);
    if (!sigRes.ok) return sigRes;
    return ok(timingSafeEqualHex(sigRes.value, signatureHex));
  }
}

export function createNodeHardwareSignatureVerifier(
  cacheSize = 256,
  clock: ClockProvider = new SystemClock()
): HardwareSignatureVerifier {
  const keyCache = new LruTtlCache<crypto.KeyObject>({
    maxEntries: cacheSize,
    defaultTtlMs: 300_000,
    clock
  });

  function getCachedSpkiKey(publicKeySpkiBase64: string): crypto.KeyObject {
    const cached = keyCache.get(publicKeySpkiBase64);
    if (cached) return cached;
    const key = crypto.createPublicKey({
      key: Buffer.from(publicKeySpkiBase64, "base64"),
      format: "der",
      type: "spki"
    });
    keyCache.set(publicKeySpkiBase64, key);
    return key;
  }

  return {
    async verify(
      algorithm: HardwareSignatureAlgorithm,
      publicKeySpkiBase64: string,
      signedData: Uint8Array,
      signature: Uint8Array
    ): Promise<boolean> {
      try {
        const key = getCachedSpkiKey(publicKeySpkiBase64);
        const dataBuf = Buffer.from(signedData.buffer, signedData.byteOffset, signedData.byteLength);
        const sigBuf = Buffer.from(signature.buffer, signature.byteOffset, signature.byteLength);
        if (algorithm === "EdDSA") {
          return crypto.verify(null, dataBuf, key, sigBuf);
        }
        return crypto.verify("sha256", dataBuf, key, sigBuf);
      } catch {
        return false;
      }
    }
  };
}
