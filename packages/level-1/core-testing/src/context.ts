// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import type { ExecutionContext, Result } from "@lexsank/core-kernel";

export interface TestContextOverrides {
  readonly tenantId?: string;
  readonly correlationId?: string;
  readonly causationId?: string;
  readonly actorId?: string;
  readonly signal?: AbortSignal;
}

export function createTestContext(overrides: TestContextOverrides = {}): ExecutionContext {
  return {
    tenantId: overrides.tenantId ?? "test-tenant",
    correlationId: overrides.correlationId ?? "test-correlation",
    ...(overrides.causationId !== undefined ? { causationId: overrides.causationId } : {}),
    ...(overrides.actorId !== undefined ? { actorId: overrides.actorId } : {}),
    ...(overrides.signal !== undefined ? { signal: overrides.signal } : {})
  };
}

export interface AbortableTestContext {
  readonly context: ExecutionContext;
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}

export function createAbortableContext(
  overrides: Omit<TestContextOverrides, "signal"> = {}
): AbortableTestContext {
  const controller = new AbortController();
  return {
    context: createTestContext({ ...overrides, signal: controller.signal }),
    signal: controller.signal,
    abort(reason?: unknown): void {
      controller.abort(reason);
    }
  };
}

export function unwrapOk<T, E>(res: Result<T, E>, label = "Expected ok Result"): T {
  if (!res.ok) {
    const safeErr = redactObject(res.error);
    throw new Error(`${label}, received err: ${canonicalJson(safeErr)}`);
  }
  return res.value;
}

export function unwrapErr<T, E>(
  res: Result<T, E>,
  expectedCode?: string,
  label = "Expected err Result"
): E {
  if (res.ok) {
    throw new Error(`${label}, received ok value`);
  }
  if (expectedCode !== undefined) {
    const errObj = res.error as { readonly code?: unknown } | null;
    if (!errObj || typeof errObj !== "object" || errObj.code !== expectedCode) {
      throw new Error(`${label} with code "${expectedCode}", received "${String(errObj?.code)}"`);
    }
  }
  return res.error;
}
