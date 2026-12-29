// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import { StoreError } from "./errors.js";
import {
  DEFAULT_STORE_BOUNDS,
  type OutboxRecord,
  type StoreIndexProjector,
  type StoreOptions,
  type StorePerformanceBounds,
  type StoreRecord,
  type StoreTransaction,
  type WalEntry
} from "./types.js";

const textEncoder = new TextEncoder();

function mergeBounds(partial?: Partial<StorePerformanceBounds>): StorePerformanceBounds {
  return {
    maxRecordBytes: partial?.maxRecordBytes ?? DEFAULT_STORE_BOUNDS.maxRecordBytes,
    maxBatchOps: partial?.maxBatchOps ?? DEFAULT_STORE_BOUNDS.maxBatchOps,
    maxQueryLimit: partial?.maxQueryLimit ?? DEFAULT_STORE_BOUNDS.maxQueryLimit,
    walFlushIntervalMs: partial?.walFlushIntervalMs ?? DEFAULT_STORE_BOUNDS.walFlushIntervalMs,
    queryTimeoutMs: partial?.queryTimeoutMs ?? DEFAULT_STORE_BOUNDS.queryTimeoutMs
  };
}

export class InMemoryCoreStore {
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly bounds: StorePerformanceBounds;
  private readonly collections = new Map<string, Map<string, StoreRecord>>();
  private readonly indexes = new Map<string, Map<string, StoreIndexProjector>>();
  private readonly wal: WalEntry[] = [];
  private readonly outbox: OutboxRecord[] = [];
  private walSeq = 0;

  public constructor(options?: StoreOptions) {
    this.clock = options?.clock ?? new SystemClock();
    this.idGenerator = createIdGenerator(this.clock);
    this.bounds = mergeBounds(options?.limits);
  }

  public registerIndex<T = unknown>(
    collection: string,
    indexName: string,
    projector: StoreIndexProjector<T>
  ): void {
    let idxMap = this.indexes.get(collection);
    if (!idxMap) {
      idxMap = new Map();
      this.indexes.set(collection, idxMap);
    }
    idxMap.set(indexName, projector as StoreIndexProjector);
  }

  public getWalEntries(): readonly WalEntry[] {
    return this.wal.slice();
  }

  public getOutboxEntries(): readonly OutboxRecord[] {
    return this.outbox.slice();
  }

  public markOutboxDelivered(outboxId: string): boolean {
    const idx = this.outbox.findIndex((o) => o.outboxId === outboxId);
    if (idx < 0) return false;
    const item = this.outbox[idx];
    if (!item) return false;
    this.outbox[idx] = { ...item, delivered: true };
    return true;
  }

  public async get<T>(
    collection: string,
    id: string,
    options?: { readonly signal?: AbortSignal }
  ): Promise<Result<StoreRecord<T> | null, StoreError>> {
    if (options?.signal?.aborted) {
      return err(new StoreError("ABORTED", "Store get aborted", 499));
    }
    const rec = this.collections.get(collection)?.get(id);
    return ok((rec as StoreRecord<T> | undefined) ?? null);
  }

  public async query<T>(
    collection: string,
    indexName: string,
    queryValue: string | number | boolean | null,
    options?: { readonly limit?: number; readonly signal?: AbortSignal }
  ): Promise<Result<readonly StoreRecord<T>[], StoreError>> {
    if (options?.signal?.aborted) {
      return err(new StoreError("ABORTED", "Store query aborted", 499));
    }
    const projector = this.indexes.get(collection)?.get(indexName);
    if (!projector) {
      return err(new StoreError("INDEX_NOT_FOUND", `Index not found: ${collection}.${indexName}`, 404));
    }
    const col = this.collections.get(collection);
    if (!col) return ok([]);

    const limit = Math.min(this.bounds.maxQueryLimit, Math.max(1, options?.limit ?? this.bounds.maxQueryLimit));
    const matches: StoreRecord<T>[] = [];
    for (const rec of col.values()) {
      if (projector(rec.data) === queryValue) {
        matches.push(rec as StoreRecord<T>);
      }
    }
    matches.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return ok(matches.slice(0, limit));
  }

  public async transact(
    fn: (tx: StoreTransaction) => Promise<Result<void, StoreError>>,
    options?: { readonly signal?: AbortSignal }
  ): Promise<Result<void, StoreError>> {
    if (options?.signal?.aborted) {
      return err(new StoreError("ABORTED", "Transaction aborted", 499));
    }

    const stagedPuts: Array<{ collection: string; record: StoreRecord }> = [];
    const stagedDeletes: Array<{ collection: string; id: string; version: number }> = [];
    const stagedOutbox: OutboxRecord[] = [];
    let opsCount = 0;

    const checkOpLimit = (): Result<void, StoreError> => {
      opsCount += 1;
      if (opsCount > this.bounds.maxBatchOps) {
        return err(
          new StoreError("BATCH_LIMIT_EXCEEDED", `Transaction exceeded maxBatchOps (${this.bounds.maxBatchOps})`, 413)
        );
      }
      return ok(undefined);
    };

    const tx: StoreTransaction = {
      put: async <T>(
        collection: string,
        id: string,
        data: T,
        expectedVersion?: number
      ): Promise<Result<StoreRecord<T>, StoreError>> => {
        const lim = checkOpLimit();
        if (!lim.ok) return lim;

        const existing = this.collections.get(collection)?.get(id);
        const currentVersion = existing?.version ?? 0;
        if (expectedVersion !== undefined && currentVersion !== expectedVersion) {
          return err(
            new StoreError(
              "VERSION_CONFLICT",
              `OCC conflict on ${collection}/${id}: expected ${expectedVersion}, actual ${currentVersion}`,
              409
            )
          );
        }

        const serialized = canonicalJson(data);
        const byteLen = textEncoder.encode(serialized).byteLength;
        if (byteLen > this.bounds.maxRecordBytes) {
          return err(
            new StoreError("RECORD_TOO_LARGE", `Record (${byteLen}B) exceeds maxRecordBytes (${this.bounds.maxRecordBytes}B)`, 413)
          );
        }

        const nextVersion = currentVersion + 1;
        const etag = await digestHex("SHA-256", `${collection}:${id}:v${nextVersion}:${serialized}`);
        const record: StoreRecord<T> = {
          id,
          version: nextVersion,
          updatedAt: this.clock.nowIso(),
          etag,
          data
        };
        stagedPuts.push({ collection, record: record as StoreRecord });
        return ok(record);
      },

      delete: async (
        collection: string,
        id: string,
        expectedVersion: number
      ): Promise<Result<void, StoreError>> => {
        const lim = checkOpLimit();
        if (!lim.ok) return lim;

        const existing = this.collections.get(collection)?.get(id);
        if (!existing) {
          return err(new StoreError("RECORD_NOT_FOUND", `Record not found: ${collection}/${id}`, 404));
        }
        if (existing.version !== expectedVersion) {
          return err(
            new StoreError(
              "VERSION_CONFLICT",
              `OCC delete conflict on ${collection}/${id}: expected ${expectedVersion}, actual ${existing.version}`,
              409
            )
          );
        }
        stagedDeletes.push({ collection, id, version: expectedVersion });
        return ok(undefined);
      },

      emitOutbox: <TPayload>(topic: string, payload: TPayload): Result<OutboxRecord<TPayload>, StoreError> => {
        const lim = checkOpLimit();
        if (!lim.ok) return lim;
        const rec: OutboxRecord<TPayload> = {
          outboxId: this.idGenerator.nextId("obx"),
          topic,
          payload,
          createdAt: this.clock.nowIso(),
          delivered: false
        };
        stagedOutbox.push(rec as OutboxRecord);
        return ok(rec);
      }
    };

    const res = await fn(tx);
    if (!res.ok) {
      // Atomic rollback: nothing committed to collections, WAL or outbox
      return res;
    }

    const nowIso = this.clock.nowIso();
    for (const p of stagedPuts) {
      let col = this.collections.get(p.collection);
      if (!col) {
        col = new Map();
        this.collections.set(p.collection, col);
      }
      col.set(p.record.id, p.record);
      this.wal.push({
        seq: ++this.walSeq,
        op: "PUT",
        collection: p.collection,
        recordId: p.record.id,
        version: p.record.version,
        atIso: nowIso
      });
    }
    for (const d of stagedDeletes) {
      this.collections.get(d.collection)?.delete(d.id);
      this.wal.push({
        seq: ++this.walSeq,
        op: "DELETE",
        collection: d.collection,
        recordId: d.id,
        version: d.version,
        atIso: nowIso
      });
    }
    for (const ob of stagedOutbox) {
      this.outbox.push(ob);
    }

    return ok(undefined);
  }
}
