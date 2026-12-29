// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { ToolCallRequest, ToolPolicyPort } from "../contracts.js";
import { AiError } from "../errors.js";
import type { ToolRegistry } from "./tool-registry.js";

const textEncoder = new TextEncoder();

export interface SafeToolRunnerOptions {
  readonly registry: ToolRegistry;
  readonly policy?: ToolPolicyPort;
  readonly clock?: ClockProvider;
  readonly maxToolCallsPerRun?: number;
  readonly maxArgDepth?: number;
  readonly idempotencyTtlMs?: number;
}

function hasForbiddenKeys(value: unknown, maxDepth: number, depth = 0): boolean {
  if (depth > maxDepth) return true;
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasForbiddenKeys(item, maxDepth, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return true;
    const child = (value as Record<string, unknown>)[key];
    if (hasForbiddenKeys(child, maxDepth, depth + 1)) return true;
  }
  return false;
}

export class SafeToolRunner {
  private readonly registry: ToolRegistry;
  private readonly policy: ToolPolicyPort | undefined;
  private readonly maxToolCallsPerRun: number;
  private readonly maxArgDepth: number;
  private readonly idempotencyStore: InMemoryIdempotencyStore<unknown>;

  public constructor(options: SafeToolRunnerOptions) {
    this.registry = options.registry;
    this.policy = options.policy;
    this.maxToolCallsPerRun = Math.max(1, options.maxToolCallsPerRun ?? 16);
    this.maxArgDepth = Math.max(1, options.maxArgDepth ?? 8);
    this.idempotencyStore = new InMemoryIdempotencyStore<unknown>({
      maxEntries: 1024,
      defaultTtlMs: options.idempotencyTtlMs ?? 60_000,
      clock: options.clock ?? new SystemClock()
    });
  }

  public async runBatch(
    calls: readonly ToolCallRequest[],
    context: ExecutionContext,
    allowlist?: readonly string[]
  ): Promise<readonly Result<unknown, AiError>[]> {
    if (calls.length > this.maxToolCallsPerRun) {
      return [
        err(
          new AiError(
            "AI_TOOL_LIMIT_EXCEEDED",
            `Tool call count (${calls.length}) exceeds maxToolCallsPerRun (${this.maxToolCallsPerRun})`,
            { statusCode: 429 }
          )
        )
      ];
    }
    const results: Result<unknown, AiError>[] = [];
    for (const call of calls) {
      results.push(await this.runOne(call, context, allowlist));
    }
    return results;
  }

  public async runOne(
    call: ToolCallRequest,
    context: ExecutionContext,
    allowlist?: readonly string[]
  ): Promise<Result<unknown, AiError>> {
    const active = assertActiveContext(context);
    if (!active.ok) {
      return err(new AiError("AI_ABORTED", active.error.message, { statusCode: active.error.statusCode }));
    }

    const tool = this.registry.get(call.name);
    if (!tool) {
      return err(new AiError("AI_TOOL_NOT_FOUND", `Tool not registered: ${call.name}`, { statusCode: 404 }));
    }

    if (!this.registry.isAllowed(call.name, allowlist)) {
      return err(new AiError("AI_TOOL_DENIED", `Tool not permitted by allowlist: ${call.name}`, { statusCode: 403 }));
    }

    if (hasForbiddenKeys(call.arguments, this.maxArgDepth)) {
      return err(
        new AiError(
          "AI_TOOL_VALIDATION_FAILED",
          "Forbidden key or max argument depth exceeded",
          { statusCode: 400 }
        )
      );
    }

    const rawBytes = textEncoder.encode(canonicalJson(call.arguments)).byteLength;
    if (rawBytes > tool.maxPayloadBytes) {
      return err(
        new AiError(
          "AI_TOOL_VALIDATION_FAILED",
          `Tool input payload (${rawBytes}B) exceeds limit (${tool.maxPayloadBytes}B)`,
          { statusCode: 413 }
        )
      );
    }

    const validated = tool.validateArgs(call.arguments);
    if (!validated.ok) return validated;

    if (this.policy) {
      const auth = await this.policy.authorize(call.name, validated.value, context);
      if (!auth.ok) return auth;
      if (!auth.value) {
        return err(new AiError("AI_TOOL_DENIED", `Tool denied by policy: ${call.name}`, { statusCode: 403 }));
      }
    }

    const idemKey = call.idempotencyKey
      ? canonicalJson({ idempotencyKey: call.idempotencyKey, tenantId: context.tenantId, tool: call.name })
      : undefined;
    if (idemKey !== undefined) {
      const cached = this.idempotencyStore.get(idemKey);
      if (cached !== undefined) {
        return ok(cached);
      }
    }

    const ac = new AbortController();
    const onParentAbort = (): void => ac.abort();
    context.signal?.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), Math.max(1, tool.timeoutMs));

    let execRes: Result<unknown, AiError>;
    try {
      execRes = await tool.execute(validated.value, { ...context, signal: ac.signal });
      if (ac.signal.aborted && !context.signal?.aborted) {
        execRes = err(new AiError("AI_TIMEOUT", `Tool timed out: ${call.name}`, { statusCode: 504, retryable: true }));
      }
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Tool execution failed";
      execRes = err(new AiError("AI_TOOL_EXECUTION_FAILED", msg, { statusCode: 500 }));
    } finally {
      clearTimeout(timer);
      context.signal?.removeEventListener("abort", onParentAbort);
    }

    if (!execRes.ok) return execRes;

    const sanitized =
      execRes.value !== null && typeof execRes.value === "object"
        ? redactObject(execRes.value as Record<string, unknown>)
        : execRes.value;

    const outBytes = textEncoder.encode(canonicalJson(sanitized)).byteLength;
    if (outBytes > tool.maxPayloadBytes) {
      return err(
        new AiError(
          "AI_TOOL_VALIDATION_FAILED",
          `Tool output payload (${outBytes}B) exceeds limit (${tool.maxPayloadBytes}B)`,
          { statusCode: 413 }
        )
      );
    }

    if (idemKey !== undefined) {
      this.idempotencyStore.set(idemKey, sanitized);
    }

    return ok(sanitized);
  }
}
