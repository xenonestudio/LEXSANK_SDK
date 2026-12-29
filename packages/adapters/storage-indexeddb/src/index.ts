// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class IndexedDbStorageError extends KernelError {
  public constructor(
    code: "IDB_UNAVAILABLE" | "IDB_ABORTED" | "IDB_INVALID_KEY" | "IDB_IO_ERROR",
    message: string,
    statusCode = 500
  ) {
    super({ code, message, statusCode });
  }
}

export interface StoredEnvelope<T = unknown> {
  readonly tenantId: string;
  readonly namespace: string;
  readonly key: string;
  readonly updatedAtIso: string;
  readonly payloadJson: string;
  readonly value: T;
}

export interface IndexedDbKvBackend {
  get(compositeKey: string): Promise<string | undefined>;
  put(compositeKey: string, valueJson: string): Promise<void>;
  delete(compositeKey: string): Promise<void>;
  listByPrefix(prefix: string): Promise<readonly string[]>;
}

export function isIndexedDbAvailable(): boolean {
  return typeof (globalThis as unknown as { readonly indexedDB?: unknown }).indexedDB !== "undefined";
}

export class InMemoryIndexedDbBackend implements IndexedDbKvBackend {
  private readonly store = new Map<string, string>();

  public async get(compositeKey: string): Promise<string | undefined> {
    return this.store.get(compositeKey);
  }

  public async put(compositeKey: string, valueJson: string): Promise<void> {
    this.store.set(compositeKey, valueJson);
  }

  public async delete(compositeKey: string): Promise<void> {
    this.store.delete(compositeKey);
  }

  public async listByPrefix(prefix: string): Promise<readonly string[]> {
    const out: string[] = [];
    for (const [k, v] of this.store.entries()) {
      if (k.startsWith(prefix)) out.push(v);
    }
    return out;
  }
}

export class IndexedDbStorageAdapter {
  private readonly backend: IndexedDbKvBackend;
  private readonly clock: ClockProvider;

  public constructor(backend: IndexedDbKvBackend, clock: ClockProvider = new SystemClock()) {
    this.backend = backend;
    this.clock = clock;
  }

  private buildKey(tenantId: string, namespace: string, key: string): Result<string, IndexedDbStorageError> {
    if (!tenantId.trim() || !namespace.trim() || !key.trim()) {
      return err(new IndexedDbStorageError("IDB_INVALID_KEY", "tenantId, namespace and key must be non-empty", 400));
    }
    if (tenantId.includes(":") || namespace.includes(":")) {
      return err(new IndexedDbStorageError("IDB_INVALID_KEY", "tenantId and namespace must not contain ':'", 400));
    }
    return ok(`${tenantId}:${namespace}:${key}`);
  }

  public async put<T>(
    namespace: string,
    key: string,
    value: T,
    ctx: ExecutionContext
  ): Promise<Result<StoredEnvelope<T>, IndexedDbStorageError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new IndexedDbStorageError(ctx.signal?.aborted ? "IDB_ABORTED" : "IDB_INVALID_KEY", active.error.message, active.error.statusCode));
    }
    const compKey = this.buildKey(ctx.tenantId, namespace, key);
    if (!compKey.ok) return compKey;

    try {
      const payloadJson = canonicalJson(value);
      const env = {
        tenantId: ctx.tenantId,
        namespace,
        key,
        updatedAtIso: this.clock.nowIso(),
        payloadJson
      };
      await this.backend.put(compKey.value, canonicalJson(env));
      return ok({ ...env, value: JSON.parse(payloadJson, safeJsonReviver) as T });
    } catch (cause) {
      return err(new IndexedDbStorageError("IDB_IO_ERROR", cause instanceof Error ? cause.message : "IndexedDB put failed"));
    }
  }

  public async get<T>(
    namespace: string,
    key: string,
    ctx: ExecutionContext
  ): Promise<Result<StoredEnvelope<T> | null, IndexedDbStorageError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new IndexedDbStorageError(ctx.signal?.aborted ? "IDB_ABORTED" : "IDB_INVALID_KEY", active.error.message, active.error.statusCode));
    }
    const compKey = this.buildKey(ctx.tenantId, namespace, key);
    if (!compKey.ok) return compKey;

    try {
      const raw = await this.backend.get(compKey.value);
      if (raw === undefined) return ok(null);
      const env = JSON.parse(raw, safeJsonReviver) as Omit<StoredEnvelope<T>, "value">;
      if (env.tenantId !== ctx.tenantId) {
        return ok(null);
      }
      return ok({ ...env, value: JSON.parse(env.payloadJson, safeJsonReviver) as T });
    } catch (cause) {
      return err(new IndexedDbStorageError("IDB_IO_ERROR", cause instanceof Error ? cause.message : "IndexedDB get failed"));
    }
  }

  public async delete(
    namespace: string,
    key: string,
    ctx: ExecutionContext
  ): Promise<Result<void, IndexedDbStorageError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new IndexedDbStorageError(ctx.signal?.aborted ? "IDB_ABORTED" : "IDB_INVALID_KEY", active.error.message, active.error.statusCode));
    }
    const compKey = this.buildKey(ctx.tenantId, namespace, key);
    if (!compKey.ok) return compKey;

    try {
      await this.backend.delete(compKey.value);
      return ok(undefined);
    } catch (cause) {
      return err(new IndexedDbStorageError("IDB_IO_ERROR", cause instanceof Error ? cause.message : "IndexedDB delete failed"));
    }
  }

  public async list<T>(
    namespace: string,
    ctx: ExecutionContext
  ): Promise<Result<readonly StoredEnvelope<T>[], IndexedDbStorageError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new IndexedDbStorageError(ctx.signal?.aborted ? "IDB_ABORTED" : "IDB_INVALID_KEY", active.error.message, active.error.statusCode));
    }
    if (!namespace.trim() || namespace.includes(":") || ctx.tenantId.includes(":")) {
      return err(new IndexedDbStorageError("IDB_INVALID_KEY", "Invalid tenantId or namespace", 400));
    }
    try {
      const raws = await this.backend.listByPrefix(`${ctx.tenantId}:${namespace}:`);
      const out: StoredEnvelope<T>[] = [];
      for (const raw of raws) {
        const env = JSON.parse(raw, safeJsonReviver) as Omit<StoredEnvelope<T>, "value">;
        out.push({ ...env, value: JSON.parse(env.payloadJson, safeJsonReviver) as T });
      }
      return ok(out);
    } catch (cause) {
      return err(new IndexedDbStorageError("IDB_IO_ERROR", cause instanceof Error ? cause.message : "IndexedDB list failed"));
    }
  }
}
