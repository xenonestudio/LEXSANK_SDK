// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import {
  assertActiveContext,
  createEventEnvelope,
  err,
  ok,
  type EventEnvelope,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import type { ClockProvider, IdGenerator } from "@lexsank/core-time";
import {
  PersistenceAdapterError,
  type SqlExecutor,
  type SqlTransactionSession
} from "./dialect.js";
import { normalizeDriverError } from "./driver-errors.js";
import { SqlIdempotencyRepository } from "./idempotency-repo.js";
import {
  SqlMigrationRunner,
  type AppliedMigrationReport,
  type SqlMigrationDefinition
} from "./migrations.js";
import { SqlOutboxRepository } from "./outbox-repo.js";

export interface TransactionalWorkContext {
  readonly tx: SqlTransactionSession;
  readonly idempotency: SqlIdempotencyRepository;
  readonly outbox: SqlOutboxRepository;
  emitEvent<TPayload>(
    topic: string,
    payload: TPayload
  ): Promise<Result<EventEnvelope<TPayload>, PersistenceAdapterError>>;
}

export interface IdempotentCommandOptions<TResult> {
  readonly idempotencyKey: string;
  readonly ttlMs?: number;
  readonly execute: (
    uow: TransactionalWorkContext
  ) => Promise<Result<TResult, PersistenceAdapterError>>;
}

export interface MaintenanceSummary {
  readonly prunedIdempotencyRows: number;
  readonly prunedOutboxRows: number;
}

export class DatabaseOrchestrator {
  private readonly migrations: SqlMigrationRunner;

  public constructor(
    private readonly executor: SqlExecutor,
    private readonly clock: ClockProvider,
    private readonly idGenerator: IdGenerator
  ) {
    this.migrations = new SqlMigrationRunner(executor, clock);
  }

  public async ensureSchema(signal?: AbortSignal): Promise<Result<void, PersistenceAdapterError>> {
    return this.migrations.ensureBaseSchema(signal);
  }

  public async initialize(
    domainMigrations: readonly SqlMigrationDefinition[] = [],
    signal?: AbortSignal
  ): Promise<Result<AppliedMigrationReport, PersistenceAdapterError>> {
    return this.migrations.migrate(domainMigrations, signal);
  }

  public async runAtomic<TResult>(
    context: ExecutionContext,
    work: (uow: TransactionalWorkContext) => Promise<Result<TResult, PersistenceAdapterError>>
  ): Promise<Result<TResult, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    try {
      return await this.executor.inTransaction(async (tx) => {
        const idempotency = new SqlIdempotencyRepository(tx, this.clock);
        const outbox = new SqlOutboxRepository(tx, this.clock);

        const uow: TransactionalWorkContext = {
          tx,
          idempotency,
          outbox,
          emitEvent: async <TPayload>(topic: string, payload: TPayload) => {
            const envRes = createEventEnvelope({
              type: topic,
              payload,
              context,
              clock: this.clock,
              idGenerator: this.idGenerator
            });
            if (!envRes.ok) {
              return err(
                new PersistenceAdapterError(
                  envRes.error.code,
                  envRes.error.message,
                  envRes.error.details ? { ...envRes.error.details } : undefined
                )
              );
            }

            const enqRes = await outbox.enqueue(envRes.value.id, topic, envRes.value, context);
            if (!enqRes.ok) {
              return enqRes;
            }
            return ok(envRes.value);
          }
        };

        const outcome = await work(uow);
        if (!outcome.ok) {
          throw outcome.error;
        }
        return outcome;
      }, context.signal);
    } catch (caught) {
      return err(normalizeDriverError(this.executor.dialect, caught, "transaction"));
    }
  }

  public async runIdempotentCommand<TResult>(
    context: ExecutionContext,
    options: IdempotentCommandOptions<TResult>
  ): Promise<Result<{ readonly value: TResult; readonly replayed: boolean }, PersistenceAdapterError>> {
    const ctxCheck = assertActiveContext(context);
    if (!ctxCheck.ok) {
      return err(new PersistenceAdapterError(ctxCheck.error.code, ctxCheck.error.message));
    }

    const ttlMs = options.ttlMs ?? 86_400_000;
    const lookupRepo = new SqlIdempotencyRepository(this.executor, this.clock);

    const existingRes = await lookupRepo.get<TResult>(options.idempotencyKey, context);
    if (!existingRes.ok) {
      return existingRes;
    }
    if (existingRes.value !== undefined) {
      return ok({ value: existingRes.value, replayed: true });
    }

    let replayedInTx = false;
    const atomicRes = await this.runAtomic(context, async (uow) => {
      const recheckRes = await uow.idempotency.get<TResult>(options.idempotencyKey, context);
      if (!recheckRes.ok) {
        return recheckRes;
      }
      if (recheckRes.value !== undefined) {
        replayedInTx = true;
        return ok(recheckRes.value);
      }

      const execRes = await options.execute(uow);
      if (!execRes.ok) {
        return execRes;
      }

      const saveRes = await uow.idempotency.set(
        options.idempotencyKey,
        execRes.value,
        ttlMs,
        context
      );
      if (!saveRes.ok) {
        return saveRes;
      }

      return ok(execRes.value);
    });

    if (!atomicRes.ok) {
      return atomicRes;
    }

    return ok({ value: atomicRes.value, replayed: replayedInTx });
  }

  public async runMaintenance(
    deliveredRetentionMs = 604_800_000,
    signal?: AbortSignal
  ): Promise<Result<MaintenanceSummary, PersistenceAdapterError>> {
    const idemRepo = new SqlIdempotencyRepository(this.executor, this.clock);
    const outboxRepo = new SqlOutboxRepository(this.executor, this.clock);

    const idemRes = await idemRepo.pruneExpired(signal);
    if (!idemRes.ok) {
      return idemRes;
    }

    const outboxRes = await outboxRepo.pruneDelivered(deliveredRetentionMs, signal);
    if (!outboxRes.ok) {
      return outboxRes;
    }

    return ok({
      prunedIdempotencyRows: idemRes.value,
      prunedOutboxRows: outboxRes.value
    });
  }
}
