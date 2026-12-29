// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { PatternIndex } from "@lexsank/core-patterns";
import type { ResourceBudget, WorkerTaskEnvelope } from "./contracts.js";
import { WorkerError } from "./errors.js";

const textEncoder = new TextEncoder();

export function validateResourceBudget(budget: ResourceBudget): Result<void, WorkerError> {
  if (
    !Number.isInteger(budget.maxConcurrency) || budget.maxConcurrency < 1 ||
    !Number.isInteger(budget.maxQueueSize) || budget.maxQueueSize < 0 ||
    !Number.isInteger(budget.maxInputBytes) || budget.maxInputBytes < 1 ||
    !Number.isInteger(budget.maxOutputBytes) || budget.maxOutputBytes < 1 ||
    !Number.isFinite(budget.timeoutMs) || budget.timeoutMs < 1 ||
    !Number.isInteger(budget.maxRetries) || budget.maxRetries < 0
  ) {
    return err(new WorkerError("WORKER_INVALID_SPEC", "Invalid ResourceBudget parameters", 400));
  }
  return ok(undefined);
}

export function applyBudgetOverrides(
  base: ResourceBudget,
  overrides?: WorkerTaskEnvelope["budgetOverrides"]
): ResourceBudget {
  if (!overrides) return base;
  return {
    ...base,
    timeoutMs: overrides.timeoutMs !== undefined ? Math.min(base.timeoutMs, Math.max(1, overrides.timeoutMs)) : base.timeoutMs,
    maxInputBytes: overrides.maxInputBytes !== undefined ? Math.min(base.maxInputBytes, Math.max(1, overrides.maxInputBytes)) : base.maxInputBytes,
    maxOutputBytes: overrides.maxOutputBytes !== undefined ? Math.min(base.maxOutputBytes, Math.max(1, overrides.maxOutputBytes)) : base.maxOutputBytes
  };
}

export function measureCanonicalBytes(value: unknown): Result<number, WorkerError> {
  try {
    const serialized = canonicalJson(value);
    return ok(textEncoder.encode(serialized).byteLength);
  } catch (cause) {
    const msg = cause instanceof Error ? cause.message : "Failed to canonicalize payload";
    return err(new WorkerError("WORKER_INVALID_SPEC", msg, 400, undefined, cause));
  }
}

export function isTaskTypeAllowed(index: PatternIndex<boolean>, taskType: string): boolean {
  return index.match(taskType).length > 0;
}
