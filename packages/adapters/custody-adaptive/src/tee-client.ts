// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import {
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import {
  safeRandomBytes,
  timingSafeEqualHex,
  type AttestationQuote,
  type CustodyCapabilities,
  type HostingProfile,
  type SecureCustodyProvider
} from "@lexsank/core-crypto";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface TeeEnclaveClientOptions {
  readonly endpoint: string;
  readonly hostingProfile: HostingProfile;
  readonly timeoutMs?: number;
  readonly expectedMeasurement?: string;
  readonly authToken?: string;
  /** Only honored outside NODE_ENV=production; loopback HTTP is always allowed. */
  readonly allowInsecureHttp?: boolean;
  readonly quoteTtlMs?: number;
  readonly maxQuoteAgeMs?: number;
  readonly verifyQuote?: (quote: AttestationQuote) => Promise<boolean> | boolean;
  readonly clock?: ClockProvider;
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]";
}

function validateEnclaveEndpoint(endpoint: string, allowInsecureHttp: boolean): Result<string, KernelError> {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return err(new KernelError({ code: "TEE_INVALID_ENDPOINT", message: "Invalid TEE enclave URL", statusCode: 400 }));
  }
  const isHttps = parsed.protocol === "https:";
  const isProduction = typeof process !== "undefined" && process.env?.["NODE_ENV"] === "production";
  const allowNonLoopbackHttp = allowInsecureHttp && !isProduction;
  const isLocalHttp = parsed.protocol === "http:" && (isLoopbackHost(parsed.hostname) || allowNonLoopbackHttp);
  if (!isHttps && !isLocalHttp) {
    return err(
      new KernelError({
        code: "TEE_INSECURE_ENDPOINT",
        message: "TEE enclave endpoint must use HTTPS or loopback HTTP",
        statusCode: 400
      })
    );
  }
  return ok(endpoint.replace(/\/+$/, ""));
}

function toHexNonce(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface TeeResponseEnvelope<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
  };
}

function toPayloadBase64(payload: string | Uint8Array): string {
  if (typeof payload === "string") {
    return Buffer.from(payload, "utf8").toString("base64");
  }
  return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength).toString("base64");
}

function mergeAbortSignals(timeoutMs: number, external?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = (): void => {
    controller.abort();
  };

  if (external) {
    if (external.aborted) {
      controller.abort();
    } else {
      external.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (external) {
        external.removeEventListener("abort", onExternalAbort);
      }
    }
  };
}

export class TeeEnclaveCustodyAdapter implements SecureCustodyProvider {
  public readonly providerName = "tee-enclave-v1";
  private readonly baseUrl: string;
  private readonly endpointError: KernelError | undefined;
  private readonly timeoutMs: number;
  private readonly expectedMeasurement: string | undefined;
  private readonly authToken: string | undefined;
  private readonly hostingProfile: HostingProfile;
  private readonly quoteTtlMs: number;
  private readonly maxQuoteAgeMs: number;
  private readonly verifyQuoteFn: ((quote: AttestationQuote) => Promise<boolean> | boolean) | undefined;
  private readonly clock: ClockProvider;
  private cachedQuote: AttestationQuote | undefined;
  private cachedQuoteAtMs = 0;

  public constructor(options: TeeEnclaveClientOptions, initialQuote?: AttestationQuote) {
    const validated = validateEnclaveEndpoint(options.endpoint, options.allowInsecureHttp ?? false);
    this.baseUrl = validated.ok ? validated.value : "";
    this.endpointError = validated.ok ? undefined : validated.error;
    this.timeoutMs = options.timeoutMs ?? 1500;
    this.expectedMeasurement = options.expectedMeasurement;
    this.authToken = options.authToken;
    this.hostingProfile = options.hostingProfile;
    this.quoteTtlMs = Math.max(5_000, options.quoteTtlMs ?? 60_000);
    this.maxQuoteAgeMs = Math.max(5_000, options.maxQuoteAgeMs ?? this.quoteTtlMs);
    this.verifyQuoteFn = options.verifyQuote;
    this.clock = options.clock ?? new SystemClock();
    this.cachedQuote = initialQuote;
    if (initialQuote) this.cachedQuoteAtMs = this.clock.nowMs();
  }

  private async requestJson<T>(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
    externalSignal?: AbortSignal
  ): Promise<Result<T, KernelError>> {
    if (this.endpointError) {
      return err(this.endpointError);
    }
    if (externalSignal?.aborted) {
      return err(new KernelError({ code: "CONTEXT_ABORTED", message: "TEE enclave call aborted", statusCode: 499 }));
    }

    const { signal, cleanup } = mergeAbortSignals(this.timeoutMs, externalSignal);
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json"
      };
      if (this.authToken) {
        headers.Authorization = `Bearer ${this.authToken}`;
      }

      const init: RequestInit = {
        method,
        headers,
        signal,
        ...(body !== undefined ? { body: canonicalJson(body) } : {})
      };
      const response = await globalThis.fetch(`${this.baseUrl}${path}`, init);

      if (!response.ok) {
        return err(
          new KernelError({
            code: "TEE_HTTP_ERROR",
            message: `TEE enclave responded with HTTP ${response.status}`,
            statusCode: response.status >= 500 ? 502 : response.status
          })
        );
      }

      const parsed = (await response.json()) as TeeResponseEnvelope<T>;
      if (!parsed.ok || parsed.data === undefined) {
        return err(
          new KernelError({
            code: parsed.error?.code ?? "TEE_RPC_ERROR",
            message: parsed.error?.message ?? "TEE enclave returned unsuccessful envelope",
            statusCode: 502
          })
        );
      }

      return ok(parsed.data);
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      return err(
        new KernelError({
          code: isAbort ? "TEE_TIMEOUT_OR_ABORTED" : "TEE_UNREACHABLE",
          message: isAbort ? "TEE enclave request timed out or aborted" : "Failed to reach TEE enclave endpoint",
          statusCode: isAbort ? 504 : 503
        })
      );
    } finally {
      cleanup();
    }
  }

  public async fetchAttestation(signal?: AbortSignal): Promise<Result<AttestationQuote, KernelError>> {
    const nonceRes = safeRandomBytes(16);
    if (!nonceRes.ok) return err(nonceRes.error);
    const nonceHex = toHexNonce(nonceRes.value);

    const res = await this.requestJson<AttestationQuote>(
      "GET",
      `/v1/attestation?nonce=${encodeURIComponent(nonceHex)}`,
      undefined,
      signal
    );
    if (!res.ok) return res;

    if (!timingSafeEqualHex(res.value.nonce.trim().toLowerCase(), nonceHex)) {
      return err(
        new KernelError({
          code: "TEE_ATTESTATION_NONCE_MISMATCH",
          message: "TEE attestation quote nonce did not match challenge nonce",
          statusCode: 403
        })
      );
    }

    if (this.expectedMeasurement) {
      const expected = this.expectedMeasurement.trim().toLowerCase();
      const actual = res.value.enclaveMeasurement.trim().toLowerCase();
      if (!timingSafeEqualHex(actual, expected)) {
        return err(
          new KernelError({
            code: "TEE_ATTESTATION_MISMATCH",
            message: "TEE enclave measurement does not match expected PCR/MRENCLAVE",
            statusCode: 403
          })
        );
      }
    }

    if (!res.value.signatureHex || !/^[0-9a-f]+$/i.test(res.value.signatureHex.trim())) {
      return err(
        new KernelError({
          code: "TEE_ATTESTATION_INVALID_QUOTE",
          message: "TEE attestation quote signatureHex is missing or malformed",
          statusCode: 403
        })
      );
    }

    const issuedMs = Date.parse(res.value.issuedAtIso);
    const nowMs = this.clock.nowMs();
    if (!Number.isFinite(issuedMs) || nowMs - issuedMs > this.maxQuoteAgeMs || issuedMs - nowMs > 30_000) {
      return err(
        new KernelError({
          code: "TEE_ATTESTATION_EXPIRED",
          message: "TEE attestation quote timestamp is expired or outside skew window",
          statusCode: 403
        })
      );
    }

    if (this.verifyQuoteFn) {
      let verified = false;
      try {
        verified = await this.verifyQuoteFn(res.value);
      } catch {
        verified = false;
      }
      if (!verified) {
        return err(
          new KernelError({
            code: "TEE_ATTESTATION_SIGNATURE_INVALID",
            message: "TEE attestation quote cryptographic signature verification failed",
            statusCode: 403
          })
        );
      }
    }

    this.cachedQuote = res.value;
    this.cachedQuoteAtMs = nowMs;
    return ok(res.value);
  }

  public async registerManagedSecret(
    keyId: string,
    keyVersion: number,
    secret: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    if (secret.byteLength === 0) {
      return err(new KernelError({ code: "CUSTODY_EMPTY_SECRET", message: "Secret must not be empty", statusCode: 400 }));
    }
    const res = await this.requestJson<{ registered: boolean }>(
      "POST",
      "/v1/keys/register",
      {
        keyId,
        keyVersion,
        secretBase64: toPayloadBase64(secret),
        correlationId: context.correlationId
      },
      context.signal
    );
    if (!res.ok) return res;
    return ok(undefined);
  }

  public async rotateManagedKey(
    keyId: string,
    oldVersion: number,
    context: ExecutionContext
  ): Promise<Result<void, KernelError>> {
    const res = await this.requestJson<{ rotated: boolean }>(
      "POST",
      "/v1/keys/rotate",
      { keyId, oldVersion, correlationId: context.correlationId },
      context.signal
    );
    if (!res.ok) return res;
    return ok(undefined);
  }

  public async signWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    context: ExecutionContext
  ): Promise<Result<string, KernelError>> {
    const res = await this.requestJson<{ signatureHex: string }>(
      "POST",
      "/v1/keys/sign",
      {
        keyId,
        keyVersion,
        payloadBase64: toPayloadBase64(payload),
        correlationId: context.correlationId
      },
      context.signal
    );
    if (!res.ok) return res;
    return ok(res.value.signatureHex);
  }

  public async verifyWithManagedKey(
    keyId: string,
    keyVersion: number,
    payload: string | Uint8Array,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, KernelError>> {
    const res = await this.requestJson<{ valid: boolean }>(
      "POST",
      "/v1/keys/verify",
      {
        keyId,
        keyVersion,
        payloadBase64: toPayloadBase64(payload),
        signatureHex,
        correlationId: context.correlationId
      },
      context.signal
    );
    if (!res.ok) return res;
    return ok(res.value.valid);
  }

  public async zeroizeAll(): Promise<Result<void, KernelError>> {
    const res = await this.requestJson<{ cleared: number }>("POST", "/v1/keys/zeroize", {});
    if (!res.ok) return res;
    return ok(undefined);
  }

  public async getCapabilities(): Promise<Result<CustodyCapabilities, KernelError>> {
    const quoteFresh =
      this.cachedQuote !== undefined && this.clock.nowMs() - this.cachedQuoteAtMs < this.quoteTtlMs;
    const quoteRes = quoteFresh && this.cachedQuote ? ok(this.cachedQuote) : await this.fetchAttestation();
    if (!quoteRes.ok) return quoteRes;
    return ok({
      tier: "tee-enclave",
      hostingProfile: this.hostingProfile,
      memoryLocked: true,
      hardwareAttestation: true,
      pqcSupported: true,
      attestationQuote: quoteRes.value
    });
  }
}
