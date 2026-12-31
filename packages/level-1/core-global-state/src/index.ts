// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { BoundedHlcClock } from "@lexsank/core-time";
import { formatHlcStamp } from "@lexsank/core-time";

export const GLOBAL_STATE_SCHEMA_VERSION = 1 as const;

export interface StateKey {
  readonly namespace: string;
  readonly partitionId: string;
}

export interface GlobalStateEnvelope<TPayload = unknown> {
  readonly schemaVersion: typeof GLOBAL_STATE_SCHEMA_VERSION;
  readonly key: StateKey;
  readonly version: number;
  readonly hlc: string;
  readonly etag: string;
  readonly payloadSchemaVersion: number;
  readonly payload: TPayload;
  readonly idempotencyKey?: string;
  readonly createdByNodeId: string;
}

export type GlobalStateErrorCode =
  | "STATE_ABORTED"
  | "STATE_NOT_FOUND"
  | "STATE_VERSION_CONFLICT"
  | "STATE_IDEMPOTENCY_CONFLICT"
  | "STATE_INTEGRITY_MISMATCH"
  | "STATE_SCHEMA_UNSUPPORTED";

export interface GlobalStateError {
  readonly code: GlobalStateErrorCode;
  readonly message: string;
}

export interface MigrationStep<T = unknown> {
  readonly fromVersion: number;
  readonly toVersion: number;
  migrate(payload: T): T;
}

export class SchemaMigrationRegistry {
  private readonly steps = new Map<number, MigrationStep>();

  public register(step: MigrationStep): void {
    this.steps.set(step.fromVersion, step);
  }

  public migrateTo<T>(payload: T, fromVersion: number, targetVersion: number): Result<T, GlobalStateError> {
    let current = payload;
    let ver = fromVersion;
    while (ver < targetVersion) {
      const step = this.steps.get(ver);
      if (!step) {
        return err({ code: "STATE_SCHEMA_UNSUPPORTED", message: `No migration registered from schema v${ver}.` });
      }
      current = step.migrate(current) as T;
      ver = step.toVersion;
    }
    return ok(current);
  }
}

export class GlobalStateEngine {
  private readonly nodeId: string;
  private readonly hlcClock: BoundedHlcClock;
  private readonly store = new Map<string, GlobalStateEnvelope>();
  private readonly idempotencyKeys = new Set<string>();

  public constructor(nodeId: string, hlcClock: BoundedHlcClock) {
    this.nodeId = nodeId;
    this.hlcClock = hlcClock;
  }

  private keyStr(key: StateKey): string {
    return `${key.namespace}|${key.partitionId}`;
  }

  public read<T>(key: StateKey): Result<GlobalStateEnvelope<T>, GlobalStateError> {
    const found = this.store.get(this.keyStr(key));
    if (!found) return err({ code: "STATE_NOT_FOUND", message: "Global state partition not found." });
    return ok(found as GlobalStateEnvelope<T>);
  }

  public async commit<T>(input: {
    readonly key: StateKey;
    readonly expectedVersion: number;
    readonly payloadSchemaVersion: number;
    readonly payload: T;
    readonly idempotencyKey?: string;
  }): Promise<Result<GlobalStateEnvelope<T>, GlobalStateError>> {
    if (input.idempotencyKey !== undefined && this.idempotencyKeys.has(input.idempotencyKey)) {
      return err({ code: "STATE_IDEMPOTENCY_CONFLICT", message: "Duplicate idempotencyKey rejected." });
    }
    const k = this.keyStr(input.key);
    const existing = this.store.get(k);
    const currentVersion = existing?.version ?? 0;
    if (input.expectedVersion !== currentVersion) {
      return err({
        code: "STATE_VERSION_CONFLICT",
        message: `Expected version ${input.expectedVersion}, actual ${currentVersion}.`
      });
    }
    const nextVersion = currentVersion + 1;
    const hlc = formatHlcStamp(this.hlcClock.now());
    const etag = await digestHex("SHA-256", canonicalJson({
      key: input.key,
      version: nextVersion,
      payloadSchemaVersion: input.payloadSchemaVersion,
      payload: input.payload
    }));
    const envelope: GlobalStateEnvelope<T> = {
      schemaVersion: GLOBAL_STATE_SCHEMA_VERSION,
      key: input.key,
      version: nextVersion,
      hlc,
      etag,
      payloadSchemaVersion: input.payloadSchemaVersion,
      payload: input.payload,
      ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
      createdByNodeId: this.nodeId
    };
    this.store.set(k, envelope);
    if (input.idempotencyKey !== undefined) this.idempotencyKeys.add(input.idempotencyKey);
    return ok(envelope);
  }
}
