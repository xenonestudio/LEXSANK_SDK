// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, compareLex } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import type { BoundedHlcClock, HlcStamp } from "@lexsank/core-time";
import {
  compareHlcStamps,
  computeOperationDigest,
  SyncConvergenceError,
  type IncrementalOperation
} from "./incremental-ops.js";

export interface LwwAddRecord<T> {
  readonly value: T;
  readonly hlc: HlcStamp;
  readonly opId: string;
}

export interface LwwRemoveRecord {
  readonly hlc: HlcStamp;
  readonly opId: string;
}

export interface LwwElementSnapshot<T> {
  readonly adds: Readonly<Record<string, LwwAddRecord<T>>>;
  readonly removes: Readonly<Record<string, LwwRemoveRecord>>;
  readonly frontierClock: Readonly<Record<string, HlcStamp>>;
}

export interface LwwApplyOutcome {
  readonly applied: boolean;
  readonly duplicate: boolean;
  readonly superseded: boolean;
  readonly activeAfterOp: boolean;
}

export interface LwwSetOptions {
  readonly maxOutboxSize?: number;
  readonly maxSeenOpIds?: number;
}

export class LwwElementSet<T> {
  private readonly adds = new Map<string, LwwAddRecord<T>>();
  private readonly removes = new Map<string, LwwRemoveRecord>();
  private readonly frontierClock = new Map<string, HlcStamp>();
  private readonly seenOpIds = new Set<string>();
  private readonly pendingOutbox: IncrementalOperation<T>[] = [];
  private readonly maxOutboxSize: number;
  private readonly maxSeenOpIds: number;

  public constructor(
    private readonly tenantId: string,
    private readonly namespace: string,
    private readonly replicaId: string,
    private readonly hlc: BoundedHlcClock,
    options?: LwwSetOptions
  ) {
    this.maxOutboxSize = Math.max(1, options?.maxOutboxSize ?? 10_000);
    this.maxSeenOpIds = Math.max(100, options?.maxSeenOpIds ?? 50_000);
  }

  public async add(
    elementKey: string,
    value: T,
    context: ExecutionContext,
    traceParent?: string
  ): Promise<Result<IncrementalOperation<T>, SyncConvergenceError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SyncConvergenceError(active.error.code, active.error.message));
    }
    if (context.tenantId !== this.tenantId) {
      return err(new SyncConvergenceError("SYNC_TENANT_MISMATCH", "ExecutionContext tenantId does not match LwwElementSet tenantId."));
    }

    const stamp = this.hlc.now();
    const causalParents = this.collectCausalParents(elementKey);
    const unsignedOp: Omit<IncrementalOperation<T>, "opId"> = {
      tenantId: this.tenantId,
      namespace: this.namespace,
      replicaId: this.replicaId,
      kind: "ADD",
      elementKey,
      payload: value,
      hlc: stamp,
      causalParents,
      ...(traceParent ? { traceParent } : {})
    };

    const digestRes = await computeOperationDigest(unsignedOp);
    if (!digestRes.ok) return digestRes;

    const op: IncrementalOperation<T> = { ...unsignedOp, opId: digestRes.value };
    const applyRes = this.applyOperation(op, true);
    if (!applyRes.ok) return applyRes;

    this.enqueueOutbox(op);
    return ok(op);
  }

  public async remove(
    elementKey: string,
    context: ExecutionContext,
    traceParent?: string
  ): Promise<Result<IncrementalOperation<T>, SyncConvergenceError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new SyncConvergenceError(active.error.code, active.error.message));
    }
    if (context.tenantId !== this.tenantId) {
      return err(new SyncConvergenceError("SYNC_TENANT_MISMATCH", "ExecutionContext tenantId does not match LwwElementSet tenantId."));
    }

    const stamp = this.hlc.now();
    const causalParents = this.collectCausalParents(elementKey);
    const unsignedOp: Omit<IncrementalOperation<T>, "opId"> = {
      tenantId: this.tenantId,
      namespace: this.namespace,
      replicaId: this.replicaId,
      kind: "REMOVE",
      elementKey,
      hlc: stamp,
      causalParents,
      ...(traceParent ? { traceParent } : {})
    };

    const digestRes = await computeOperationDigest(unsignedOp);
    if (!digestRes.ok) return digestRes;

    const op: IncrementalOperation<T> = { ...unsignedOp, opId: digestRes.value };
    const applyRes = this.applyOperation(op, true);
    if (!applyRes.ok) return applyRes;

    this.enqueueOutbox(op);
    return ok(op);
  }

  public applyOperation(
    op: IncrementalOperation<T>,
    isLocalOrigin = false
  ): Result<LwwApplyOutcome, SyncConvergenceError> {
    if (op.tenantId !== this.tenantId || op.namespace !== this.namespace) {
      return err(
        new SyncConvergenceError(
          "SYNC_TENANT_NAMESPACE_MISMATCH",
          "Operation belongs to a different tenant or namespace.",
          {
            expectedTenant: this.tenantId,
            receivedTenant: op.tenantId,
            expectedNamespace: this.namespace,
            receivedNamespace: op.namespace
          }
        )
      );
    }

    if (
      !op.opId ||
      !Number.isSafeInteger(op.hlc.physicalMs) ||
      op.hlc.physicalMs < 0 ||
      !Number.isSafeInteger(op.hlc.logical) ||
      op.hlc.logical < 0
    ) {
      return err(
        new SyncConvergenceError("SYNC_INVALID_OPERATION", "Operation contains invalid opId or non-finite HLC stamp.")
      );
    }

    if (this.seenOpIds.has(op.opId)) {
      return ok({
        applied: false,
        duplicate: true,
        superseded: false,
        activeAfterOp: this.has(op.elementKey)
      });
    }

    if (!isLocalOrigin) {
      const rx = this.hlc.receive(op.hlc);
      if (!rx.ok) {
        return err(
          new SyncConvergenceError(
            rx.code,
            "Remote HLC clock drift exceeded maximum allowed threshold."
          )
        );
      }
    }

    this.recordSeenOp(op.opId);
    this.updateFrontierClock(op.replicaId, op.hlc);

    let applied = false;
    let superseded = false;

    if (op.kind === "ADD") {
      const currentAdd = this.adds.get(op.elementKey);
      if (!currentAdd || compareHlcStamps(op.hlc, currentAdd.hlc) > 0) {
        this.adds.set(op.elementKey, {
          value: op.payload as T,
          hlc: op.hlc,
          opId: op.opId
        });
        applied = true;
      } else {
        superseded = true;
      }
    } else if (op.kind === "REMOVE") {
      const currentRemove = this.removes.get(op.elementKey);
      if (!currentRemove || compareHlcStamps(op.hlc, currentRemove.hlc) > 0) {
        this.removes.set(op.elementKey, {
          hlc: op.hlc,
          opId: op.opId
        });
        applied = true;
      } else {
        superseded = true;
      }
    }

    return ok({
      applied,
      duplicate: false,
      superseded,
      activeAfterOp: this.has(op.elementKey)
    });
  }

  public mergeSnapshot(snapshot: LwwElementSnapshot<T>): {
    readonly addsUpdated: number;
    readonly removesUpdated: number;
  } {
    let addsUpdated = 0;
    let removesUpdated = 0;

    for (const [key, remoteAdd] of Object.entries(snapshot.adds)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (!Number.isSafeInteger(remoteAdd.hlc.physicalMs) || !Number.isSafeInteger(remoteAdd.hlc.logical)) continue;
      const localAdd = this.adds.get(key);
      if (!localAdd || compareHlcStamps(remoteAdd.hlc, localAdd.hlc) > 0) {
        this.adds.set(key, remoteAdd);
        this.recordSeenOp(remoteAdd.opId);
        addsUpdated += 1;
      }
    }

    for (const [key, remoteRemove] of Object.entries(snapshot.removes)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (!Number.isSafeInteger(remoteRemove.hlc.physicalMs) || !Number.isSafeInteger(remoteRemove.hlc.logical)) continue;
      const localRemove = this.removes.get(key);
      if (!localRemove || compareHlcStamps(remoteRemove.hlc, localRemove.hlc) > 0) {
        this.removes.set(key, remoteRemove);
        this.recordSeenOp(remoteRemove.opId);
        removesUpdated += 1;
      }
    }

    for (const [replica, stamp] of Object.entries(snapshot.frontierClock)) {
      this.updateFrontierClock(replica, stamp);
    }

    return { addsUpdated, removesUpdated };
  }

  public has(elementKey: string): boolean {
    const addRec = this.adds.get(elementKey);
    if (!addRec) return false;
    const remRec = this.removes.get(elementKey);
    if (!remRec) return true;
    return compareHlcStamps(addRec.hlc, remRec.hlc) > 0;
  }

  public get(elementKey: string): T | undefined {
    if (!this.has(elementKey)) return undefined;
    return this.adds.get(elementKey)?.value;
  }

  public entries(): ReadonlyArray<readonly [string, T]> {
    const result: Array<readonly [string, T]> = [];
    for (const [key, addRec] of this.adds.entries()) {
      const remRec = this.removes.get(key);
      if (!remRec || compareHlcStamps(addRec.hlc, remRec.hlc) > 0) {
        result.push([key, addRec.value]);
      }
    }
    return result;
  }

  public getFrontierClock(): Readonly<Record<string, HlcStamp>> {
    const out: Record<string, HlcStamp> = Object.create(null) as Record<string, HlcStamp>;
    for (const [replica, stamp] of this.frontierClock.entries()) {
      if (replica === "__proto__" || replica === "constructor" || replica === "prototype") continue;
      out[replica] = stamp;
    }
    return out;
  }

  public exportSnapshot(): LwwElementSnapshot<T> {
    const adds: Record<string, LwwAddRecord<T>> = Object.create(null) as Record<string, LwwAddRecord<T>>;
    for (const [key, rec] of this.adds.entries()) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      adds[key] = rec;
    }
    const removes: Record<string, LwwRemoveRecord> = Object.create(null) as Record<string, LwwRemoveRecord>;
    for (const [key, rec] of this.removes.entries()) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      removes[key] = rec;
    }
    return {
      adds,
      removes,
      frontierClock: this.getFrontierClock()
    };
  }

  public drainOutbox(maxBatchSize = 128): readonly IncrementalOperation<T>[] {
    if (this.pendingOutbox.length === 0) return [];
    return this.pendingOutbox.splice(0, Math.max(1, maxBatchSize));
  }

  public compactTombstones(stableHorizonHlc: HlcStamp): number {
    let purged = 0;
    for (const [key, remRec] of this.removes.entries()) {
      if (compareHlcStamps(remRec.hlc, stableHorizonHlc) <= 0) {
        const addRec = this.adds.get(key);
        if (!addRec || compareHlcStamps(addRec.hlc, remRec.hlc) <= 0) {
          this.removes.delete(key);
          this.adds.delete(key);
          purged += 1;
        }
      }
    }
    return purged;
  }

  public async computeStateFingerprint(): Promise<Result<string, SyncConvergenceError>> {
    try {
      const activeEntries = [...this.entries()].sort(([a], [b]) => compareLex(a, b));
      const canonical = canonicalJson({
        tenantId: this.tenantId,
        namespace: this.namespace,
        entries: activeEntries
      });
      return ok(await digestHex("SHA-256", canonical));
    } catch (cause) {
      return err(
        new SyncConvergenceError(
          "SYNC_FINGERPRINT_FAILED",
          `Failed computing CRDT state fingerprint: ${cause instanceof Error ? cause.message : String(cause)}`
        )
      );
    }
  }

  private collectCausalParents(elementKey: string): readonly string[] {
    const parents: string[] = [];
    const lastAdd = this.adds.get(elementKey);
    const lastRem = this.removes.get(elementKey);
    if (lastAdd) parents.push(lastAdd.opId);
    if (lastRem) parents.push(lastRem.opId);
    return parents;
  }

  private enqueueOutbox(op: IncrementalOperation<T>): void {
    if (this.pendingOutbox.length >= this.maxOutboxSize) {
      this.pendingOutbox.shift();
    }
    this.pendingOutbox.push(op);
  }

  private recordSeenOp(opId: string): void {
    if (this.seenOpIds.size >= this.maxSeenOpIds) {
      const oldest = this.seenOpIds.values().next().value;
      if (oldest !== undefined) this.seenOpIds.delete(oldest);
    }
    this.seenOpIds.add(opId);
  }

  private updateFrontierClock(replicaId: string, candidate: HlcStamp): void {
    const existing = this.frontierClock.get(replicaId);
    if (!existing || compareHlcStamps(candidate, existing) > 0) {
      this.frontierClock.set(replicaId, candidate);
    }
  }
}
