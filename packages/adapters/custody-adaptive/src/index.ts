// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import {
  zeroizeBytes,
  type CustodyCapabilities,
  type HostingProfile,
  type SecureCustodyProvider
} from "@lexsank/core-crypto";
import { SoftwareHsmCustodyAdapter } from "@lexsank/adapter-pqc-node";
import { TeeEnclaveCustodyAdapter } from "./tee-client.js";

export { TeeEnclaveCustodyAdapter, type TeeEnclaveClientOptions } from "./tee-client.js";

interface NativeCustodyBindings {
  configure_vault(strictMlock: boolean): boolean;
  register_managed_secret(keyId: string, keyVersion: number, secret: Buffer): boolean;
  rotate_managed_key(keyId: string, oldVersion: number): boolean;
  sign_with_managed_key(keyId: string, keyVersion: number, payload: Buffer): string;
  verify_with_managed_key(keyId: string, keyVersion: number, payload: Buffer, expectedHex: string): boolean;
  zeroize_all(): number;
  is_memory_locked(): boolean;
}

export interface AdaptiveCustodyOptions {
  readonly enclaveEndpoint?: string;
  readonly enclaveTimeoutMs?: number;
  readonly expectedEnclaveMeasurement?: string;
  readonly enclaveAuthToken?: string;
  readonly requireTee?: boolean;
  readonly requireNative?: boolean;
  readonly strictMlock?: boolean;
  readonly nativeBinaryPath?: string;
  readonly hostingProfile?: HostingProfile;
  readonly zeroizeCallerSecrets?: boolean;
  readonly env?: Record<string, string | undefined>;
}

function assertActiveContext(context: ExecutionContext): Result<void, KernelError> {
  if (context.signal?.aborted) {
    return err(new KernelError({ code: "CONTEXT_ABORTED", message: "Custody operation aborted", statusCode: 499 }));
  }
  return ok(undefined);
}

function toNodeBuffer(payload: string | Uint8Array): Buffer {
  if (typeof payload === "string") {
    return Buffer.from(payload, "utf8");
  }
  return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
}

export function detectHostingProfile(env: Record<string, string | undefined> = process.env): HostingProfile {
  const override = env.LEXSANK_HOSTING_PROFILE as HostingProfile | undefined;
  if (
    override === "confidential-cloud" ||
    override === "vps-container" ||
    override === "shared-hosting" ||
    override === "serverless" ||
    override === "local-dev"
  ) {
    return override;
  }

  if (
    env.LEXSANK_TEE_ENDPOINT ||
    env.AWS_NITRO_ENCLAVE ||
    env.CONFIDENTIAL_VM ||
    env.AMD_SEV ||
    env.INTEL_TDX
  ) {
    return "confidential-cloud";
  }

  if (
    env.AWS_LAMBDA_FUNCTION_NAME ||
    env.VERCEL ||
    env.CF_PAGES ||
    env.K_SERVICE ||
    env.FUNCTIONS_WORKER_RUNTIME
  ) {
    return "serverless";
  }

  if (env.CPANEL || env.CLOUDLINUX || env.PASSENGER_APP_ENV || env.LVE_ID) {
    return "shared-hosting";
  }

  if (env.KUBERNETES_SERVICE_HOST || env.DOCKER_CONTAINER || env.CONTAINER) {
    return "vps-container";
  }

  return "local-dev";
}

export class RustMlockCustodyAdapter implements SecureCustodyProvider {
  public readonly providerName = "rust-mlock-v1";
  private readonly native: NativeCustodyBindings;
  private readonly hostingProfile: HostingProfile;
  private readonly zeroizeCallerSecrets: boolean;

  public constructor(
    native: NativeCustodyBindings,
    hostingProfile: HostingProfile,
    strictMlock: boolean,
    zeroizeCallerSecrets = false
  ) {
    this.native = native;
    this.hostingProfile = hostingProfile;
    this.zeroizeCallerSecrets = zeroizeCallerSecrets;
    this.native.configure_vault(strictMlock);
  }

  public async registerManagedSecret(
    keyId: string,
    keyVersion: number,
    secret: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    if (secret.byteLength === 0) {
      return err(new KernelError({ code: "CUSTODY_EMPTY_SECRET", message: "Secret must not be empty", statusCode: 400 }));
    }
    try {
      this.native.register_managed_secret(keyId, keyVersion, toNodeBuffer(secret));
      if (this.zeroizeCallerSecrets) {
        zeroizeBytes(secret);
      }
      return ok(undefined);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Native register failed";
      return err(new KernelError({ code: "CUSTODY_NATIVE_REGISTER_FAILED", message: msg, statusCode: 500 }));
    }
  }

  public async rotateManagedKey(
    keyId: string,
    oldVersion: number,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    try {
      this.native.rotate_managed_key(keyId, oldVersion);
      return ok(undefined);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Native rotate failed";
      return err(new KernelError({ code: "CUSTODY_NATIVE_ROTATE_FAILED", message: msg, statusCode: 500 }));
    }
  }

  public async signWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    context: ExecutionContext
  ): Promise<Result<string, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    try {
      return ok(this.native.sign_with_managed_key(keyId, keyVersion, toNodeBuffer(payload)));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Native sign failed";
      const code = msg.includes("CUSTODY_KEY_NOT_FOUND") ? "CUSTODY_KEY_NOT_FOUND" : "CUSTODY_NATIVE_SIGN_FAILED";
      return err(new KernelError({ code, message: msg, statusCode: code === "CUSTODY_KEY_NOT_FOUND" ? 404 : 500 }));
    }
  }

  public async verifyWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    try {
      return ok(this.native.verify_with_managed_key(keyId, keyVersion, toNodeBuffer(payload), signatureHex));
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Native verify failed";
      const code = msg.includes("CUSTODY_KEY_NOT_FOUND") ? "CUSTODY_KEY_NOT_FOUND" : "CUSTODY_NATIVE_VERIFY_FAILED";
      return err(new KernelError({ code, message: msg, statusCode: code === "CUSTODY_KEY_NOT_FOUND" ? 404 : 500 }));
    }
  }

  public async zeroizeAll(): Promise<Result<void, KernelError>> {
    try {
      this.native.zeroize_all();
      return ok(undefined);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Native zeroize failed";
      return err(new KernelError({ code: "CUSTODY_NATIVE_ZEROIZE_FAILED", message: msg, statusCode: 500 }));
    }
  }

  public async getCapabilities(): Promise<Result<CustodyCapabilities, KernelError>> {
    return ok({
      tier: "rust-mlock",
      hostingProfile: this.hostingProfile,
      memoryLocked: this.native.is_memory_locked(),
      hardwareAttestation: false,
      pqcSupported: true
    });
  }
}

export class SoftwareFallbackCustodyAdapter implements SecureCustodyProvider {
  public readonly providerName = "software-node-fallback-v1";
  private readonly inner = new SoftwareHsmCustodyAdapter();
  private readonly hostingProfile: HostingProfile;
  private readonly fallbackReason: string | undefined;
  private readonly zeroizeCallerSecrets: boolean;
  private readonly trackedSlots = new Set<string>();

  public constructor(
    hostingProfile: HostingProfile,
    fallbackReason?: string,
    zeroizeCallerSecrets = false
  ) {
    this.hostingProfile = hostingProfile;
    this.fallbackReason = fallbackReason;
    this.zeroizeCallerSecrets = zeroizeCallerSecrets;
  }

  public async registerManagedSecret(
    keyId: string,
    keyVersion: number,
    secret: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    if (secret.byteLength === 0) {
      return err(new KernelError({ code: "CUSTODY_EMPTY_SECRET", message: "Secret must not be empty", statusCode: 400 }));
    }
    this.inner.registerSecret(keyId, keyVersion, secret);
    this.trackedSlots.add(`${keyId}@v${keyVersion}`);
    if (this.zeroizeCallerSecrets) {
      zeroizeBytes(secret);
    }
    return ok(undefined);
  }

  public async rotateManagedKey(
    keyId: string,
    oldVersion: number,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return ctx;
    this.inner.rotateKey(keyId, oldVersion);
    this.trackedSlots.delete(`${keyId}@v${oldVersion}`);
    return ok(undefined);
  }

  public async signWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    context: ExecutionContext
  ): Promise<Result<string, KernelError>> {
    return this.inner.signWithManagedKey(keyId, keyVersion, payload, context);
  }

  public async verifyWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    return this.inner.verifyWithManagedKey(keyId, keyVersion, payload, signatureHex, context);
  }

  public async zeroizeAll(): Promise<Result<void, KernelError>> {
    for (const slot of this.trackedSlots) {
      const idx = slot.lastIndexOf("@v");
      if (idx > 0) {
        const keyId = slot.slice(0, idx);
        const version = Number.parseInt(slot.slice(idx + 2), 10);
        if (Number.isFinite(version)) {
          this.inner.rotateKey(keyId, version);
        }
      }
    }
    this.trackedSlots.clear();
    return ok(undefined);
  }

  public async getCapabilities(): Promise<Result<CustodyCapabilities, KernelError>> {
    return ok({
      tier: "software-node",
      hostingProfile: this.hostingProfile,
      memoryLocked: false,
      hardwareAttestation: false,
      pqcSupported: true,
      ...(this.fallbackReason !== undefined ? { fallbackReason: this.fallbackReason } : {})
    });
  }
}

function tryLoadNativeBindings(customPath?: string): { bindings?: NativeCustodyBindings; reason?: string } {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    customPath,
    path.resolve(currentDir, "../native/target/release/lexsank_custody_native.node"),
    path.resolve(currentDir, `../prebuilds/${process.platform}-${process.arch}/lexsank_custody_native.node`)
  ].filter((item): item is string => typeof item === "string" && item.length > 0);

  const existing = candidates.find((p) => existsSync(p));
  if (!existing) {
    return { reason: `Native Rust custody binary not found for ${process.platform}-${process.arch}` };
  }

  try {
    const req = createRequire(import.meta.url);
    const loaded = req(existing) as NativeCustodyBindings;
    if (typeof loaded.sign_with_managed_key !== "function") {
      return { reason: "Native custody binary missing required N-API exports" };
    }
    return { bindings: loaded };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "unknown error";
    return { reason: `Native Rust custody load failed: ${msg}` };
  }
}

export async function createAdaptiveCustodyProvider(
  options: AdaptiveCustodyOptions = {}
): Promise<Result<SecureCustodyProvider, KernelError>> {
  const env = options.env ?? process.env;
  const hostingProfile = options.hostingProfile ?? detectHostingProfile(env);
  const enclaveEndpoint = options.enclaveEndpoint ?? env.LEXSANK_TEE_ENDPOINT;
  const reasons: string[] = [];

  if (enclaveEndpoint) {
    const expectedMeasurement = options.expectedEnclaveMeasurement ?? env.LEXSANK_TEE_MEASUREMENT;
    const authToken = options.enclaveAuthToken ?? env.LEXSANK_TEE_TOKEN;
    const teeAdapter = new TeeEnclaveCustodyAdapter({
      endpoint: enclaveEndpoint,
      hostingProfile,
      timeoutMs: options.enclaveTimeoutMs ?? 1500,
      ...(expectedMeasurement !== undefined ? { expectedMeasurement } : {}),
      ...(authToken !== undefined ? { authToken } : {})
    });
    const att = await teeAdapter.fetchAttestation();
    if (att.ok) {
      return ok(teeAdapter);
    }
    if (options.requireTee) {
      return err(att.error);
    }
    reasons.push(`TEE unavailable (${att.error.code})`);
  } else if (options.requireTee) {
    return err(
      new KernelError({
        code: "TEE_ENDPOINT_MISSING",
        message: "TEE required but enclaveEndpoint / LEXSANK_TEE_ENDPOINT is not configured",
        statusCode: 500
      })
    );
  }

  const nativeProbe = tryLoadNativeBindings(options.nativeBinaryPath);
  if (nativeProbe.bindings) {
    const strictMlock =
      options.strictMlock ?? (hostingProfile === "vps-container" || hostingProfile === "confidential-cloud");
    return ok(
      new RustMlockCustodyAdapter(
        nativeProbe.bindings,
        hostingProfile,
        strictMlock,
        options.zeroizeCallerSecrets ?? false
      )
    );
  }

  if (options.requireNative) {
    return err(
      new KernelError({
        code: "NATIVE_CUSTODY_REQUIRED",
        message: nativeProbe.reason ?? "Native Rust custody binary is required",
        statusCode: 500
      })
    );
  }

  if (nativeProbe.reason) {
    reasons.push(nativeProbe.reason);
  }

  return ok(
    new SoftwareFallbackCustodyAdapter(
      hostingProfile,
      reasons.length > 0 ? reasons.join("; ") : undefined,
      options.zeroizeCallerSecrets ?? false
    )
  );
}
