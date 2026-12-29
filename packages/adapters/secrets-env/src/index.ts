// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, KernelError, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class SecretsError extends KernelError {
  public constructor(
    code: "SECRET_NOT_FOUND" | "SECRET_EXPIRED" | "SECRET_CLOSED",
    message: string,
    statusCode = 404
  ) {
    super({ code, message, statusCode });
  }
}

export interface SecretLease {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly expiresAtMs: number;
  readUtf8(): string;
  dispose(): void;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class EnvSecretsProvider {
  private readonly envSource: Readonly<Record<string, string | undefined>>;
  private readonly clock: ClockProvider;
  private readonly defaultTtlMs: number;
  private readonly activeLeases: SecretLease[] = [];
  private closed = false;

  public constructor(options: {
    readonly envSource?: Readonly<Record<string, string | undefined>>;
    readonly clock?: ClockProvider;
    readonly defaultTtlMs?: number;
  } = {}) {
    this.envSource = options.envSource ?? {};
    this.clock = options.clock ?? new SystemClock();
    this.defaultTtlMs = Math.max(1_000, options.defaultTtlMs ?? 60_000);
  }

  public acquire(key: string, ttlMs?: number): Result<SecretLease, SecretsError> {
    if (this.closed) {
      return err(new SecretsError("SECRET_CLOSED", "Secrets provider is closed", 503));
    }
    const raw = this.envSource[key];
    if (typeof raw !== "string" || raw.length === 0) {
      return err(new SecretsError("SECRET_NOT_FOUND", `Secret key not configured: ${key}`, 404));
    }
    const bytes = textEncoder.encode(raw);
    const expiresAtMs = this.clock.nowMs() + (ttlMs ?? this.defaultTtlMs);
    let disposed = false;

    const lease: SecretLease = {
      key,
      bytes,
      expiresAtMs,
      readUtf8: (): string => {
        if (disposed) throw new SecretsError("SECRET_CLOSED", "Secret lease already disposed", 410);
        if (this.clock.nowMs() >= expiresAtMs) {
          lease.dispose();
          throw new SecretsError("SECRET_EXPIRED", "Secret lease expired", 410);
        }
        return textDecoder.decode(bytes);
      },
      dispose: (): void => {
        if (disposed) return;
        disposed = true;
        bytes.fill(0);
      }
    };
    this.activeLeases.push(lease);
    return ok(lease);
  }

  public close(): void {
    this.closed = true;
    for (const l of this.activeLeases) l.dispose();
    this.activeLeases.length = 0;
  }
}
