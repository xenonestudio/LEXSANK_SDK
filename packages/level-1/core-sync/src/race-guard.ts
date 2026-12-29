// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, LruTtlCache, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { SyncMutation } from "./contracts.js";
import { SyncError } from "./errors.js";

export class FencingTokenGuard {
  private readonly highestByStream = new Map<string, bigint>();

  public checkAndAdvance(streamId: string, token: bigint): Result<bigint, SyncError> {
    if (token < 0n) {
      return err(
        new SyncError("SYNC_STALE_FENCING_TOKEN", "Fencing token must be non-negative", 409)
      );
    }
    const current = this.highestByStream.get(streamId) ?? -1n;
    if (token < current) {
      return err(
        new SyncError(
          "SYNC_STALE_FENCING_TOKEN",
          `Stale fencing token for stream ${streamId}`,
          409
        )
      );
    }
    if (token > current) {
      this.highestByStream.set(streamId, token);
    }
    return ok(token);
  }

  public getCurrent(streamId: string): bigint | undefined {
    return this.highestByStream.get(streamId);
  }
}

export function checkExpectedRevision(
  currentRevision: number,
  expectedRevision: number,
  entityKey: string
): Result<number, SyncError> {
  if (currentRevision !== expectedRevision) {
    return err(
      new SyncError(
        "SYNC_CONFLICT_VERSION",
        `OCC conflict on ${entityKey}: expected ${expectedRevision}, actual ${currentRevision}`,
        409
      )
    );
  }
  return ok(currentRevision);
}

export class MutationDeduplicator {
  private readonly seen: LruTtlCache<string>;

  public constructor(options: { readonly maxEntries: number; readonly ttlMs: number; readonly clock?: ClockProvider }) {
    this.seen = new LruTtlCache<string>({
      maxEntries: options.maxEntries,
      defaultTtlMs: options.ttlMs,
      ...(options.clock !== undefined ? { clock: options.clock } : {})
    });
  }

  public checkAndRecord(tenantId: string, idempotencyKey: string, mutationId: string): Result<void, SyncError> {
    const key = canonicalJson({ idempotencyKey, tenantId });
    if (this.seen.get(key) !== undefined) {
      return err(
        new SyncError(
          "SYNC_DUPLICATE_MUTATION",
          `Duplicate mutation for idempotencyKey ${idempotencyKey}`,
          409
        )
      );
    }
    this.seen.set(key, mutationId);
    return ok(undefined);
  }
}

export async function computeMutationPayloadHash(payload: unknown): Promise<string> {
  return digestHex("SHA-256", canonicalJson(payload));
}

export async function verifyMutationPayloadHash(
  mutation: Pick<SyncMutation, "payload" | "payloadHashHex">
): Promise<Result<void, SyncError>> {
  const expected = await computeMutationPayloadHash(mutation.payload);
  if (!timingSafeEqualHex(expected, mutation.payloadHashHex)) {
    return err(
      new SyncError(
        "SYNC_PAYLOAD_HASH_MISMATCH",
        "Mutation payload hash does not match canonical SHA-256 digest",
        400
      )
    );
  }
  return ok(undefined);
}
