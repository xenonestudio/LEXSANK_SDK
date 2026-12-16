// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { redactObject } from "@lexsank/core-canonical";
import type { ClockProvider, IdGenerator } from "@lexsank/core-time";

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export type SecurityLevel = 0 | 1 | 2 | 3 | 4;

export const SECURITY_LEVEL = {
  PUBLIC: 0 as SecurityLevel,
  INTERNAL: 1 as SecurityLevel,
  CONFIDENTIAL: 2 as SecurityLevel,
  SECRET: 3 as SecurityLevel,
  TOP_SECRET: 4 as SecurityLevel
} as const;

export interface SecurityLabel {
  readonly level: SecurityLevel;
  readonly compartments?: readonly string[];
  readonly bitmask?: bigint;
}

export interface ExecutionContext {
  readonly tenantId: string;
  readonly correlationId: string;
  readonly causationId?: string;
  readonly actorId?: string;
  readonly signal?: AbortSignal;
  readonly clearance?: SecurityLabel;
}

export interface KernelErrorOptions {
  readonly code: string;
  readonly message: string;
  readonly statusCode?: number;
  readonly details?: Record<string, unknown>;
}

export class KernelError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details: Readonly<Record<string, unknown>> | undefined;

  public constructor(options: KernelErrorOptions) {
    super(options.message);
    this.name = "KernelError";
    this.code = options.code;
    this.statusCode = options.statusCode ?? 500;
    this.details = options.details ? redactObject(options.details) : undefined;
  }

  public toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      statusCode: this.statusCode,
      ...(this.details ? { details: this.details } : {})
    };
  }
}

export function assertActiveContext(context: ExecutionContext): Result<ExecutionContext, KernelError> {
  if (context.signal?.aborted) {
    return err(new KernelError({ code: "CONTEXT_ABORTED", message: "Execution context was aborted", statusCode: 499 }));
  }
  if (!context.tenantId.trim() || !context.correlationId.trim()) {
    return err(new KernelError({ code: "INVALID_CONTEXT", message: "tenantId and correlationId are required", statusCode: 400 }));
  }
  return ok(context);
}

export interface EventEnvelope<TPayload = unknown> {
  readonly id: string;
  readonly type: string;
  readonly tenantId: string;
  readonly correlationId: string;
  readonly causationId?: string;
  readonly actorId?: string;
  readonly occurredAt: string;
  readonly payload: TPayload;
}

export interface CreateEventOptions<TPayload> {
  readonly type: string;
  readonly payload: TPayload;
  readonly context: ExecutionContext;
  readonly clock: ClockProvider;
  readonly idGenerator: IdGenerator;
}

export function createEventEnvelope<TPayload>(
  options: CreateEventOptions<TPayload>
): Result<EventEnvelope<TPayload>, KernelError> {
  const ctxCheck = assertActiveContext(options.context);
  if (!ctxCheck.ok) return ctxCheck;

  if (!options.type.trim()) {
    return err(
      new KernelError({
        code: "INVALID_EVENT_METADATA",
        message: "Event type must not be empty",
        statusCode: 400
      })
    );
  }

  const envelope: EventEnvelope<TPayload> = {
    id: options.idGenerator.nextId("evt"),
    type: options.type.trim(),
    tenantId: options.context.tenantId,
    correlationId: options.context.correlationId,
    ...(options.context.causationId !== undefined ? { causationId: options.context.causationId } : {}),
    ...(options.context.actorId !== undefined ? { actorId: options.context.actorId } : {}),
    occurredAt: options.clock.nowIso(),
    payload: redactObject(options.payload)
  };

  return ok(envelope);
}
