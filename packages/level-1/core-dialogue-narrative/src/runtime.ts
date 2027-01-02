// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { isForbiddenKey, scanAndRedactString } from "@lexsank/core-canonical";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { createDialogueError, type DialogueError, type ScalarValue, type VariableScope } from "./errors.js";
import { FIXED_SCALE } from "./engine.js";

export const MAX_SUBTREE_DEPTH = 8 as const;

export interface VariableMutation {
  readonly scope: VariableScope;
  readonly key: string;
  readonly op: "set" | "increment" | "decrement" | "toggle" | "delete";
  readonly value?: ScalarValue;
}

export interface MutableVariableState {
  readonly local: Record<string, ScalarValue>;
  readonly globalPatches: VariableMutation[];
}

export function applyVariableMutations(
  state: MutableVariableState,
  mutations: readonly VariableMutation[]
): Result<MutableVariableState, DialogueError> {
  const local: Record<string, ScalarValue> = { ...state.local };
  const globalPatches: VariableMutation[] = [...state.globalPatches];

  for (const m of mutations) {
    if (isForbiddenKey(m.key)) {
      return err(createDialogueError("GRAPH_INVALID", `Forbidden variable key: ${m.key}`));
    }
    if (m.scope === "global") {
      globalPatches.push(m);
      continue;
    }
    const prev = local[m.key];
    switch (m.op) {
      case "set":
        local[m.key] = m.value ?? null;
        break;
      case "increment":
        local[m.key] = (typeof prev === "number" ? prev : 0) + (typeof m.value === "number" ? m.value : 1);
        break;
      case "decrement":
        local[m.key] = (typeof prev === "number" ? prev : 0) - (typeof m.value === "number" ? m.value : 1);
        break;
      case "toggle":
        local[m.key] = !(prev === true);
        break;
      case "delete":
        delete local[m.key];
        break;
    }
  }

  return ok({ local, globalPatches });
}

export interface SemanticIntentCandidate {
  readonly intentId: string;
  readonly confidenceFixed: number; // 0..FIXED_SCALE
  readonly slots?: Readonly<Record<string, ScalarValue>>;
}

export interface SemanticIntentRequest {
  readonly sessionId: string;
  readonly nodeId: string;
  readonly redactedInput: string;
  readonly allowedIntentIds: readonly string[];
  readonly locale: string;
}

export interface SemanticIntentPort {
  resolveIntent(
    request: SemanticIntentRequest,
    context: ExecutionContext
  ): Promise<Result<readonly SemanticIntentCandidate[], DialogueError>>;
}

export async function resolveSemanticTransition(params: {
  readonly sessionId: string;
  readonly nodeId: string;
  readonly rawInput: string;
  readonly locale: string;
  readonly allowedRoutes: Readonly<Record<string, string>>;
  readonly confidenceThresholdFixed?: number;
  readonly fallbackNodeId: string;
  readonly port: SemanticIntentPort;
  readonly ctx: ExecutionContext;
}): Promise<Result<{ readonly nextNodeId: string; readonly matchedIntentId?: string; readonly usedFallback: boolean }, DialogueError>> {
  if (params.ctx.signal?.aborted) {
    return err(createDialogueError("CONTEXT_ABORTED", "Semantic resolution aborted", true));
  }
  const threshold = Math.max(0, Math.min(FIXED_SCALE, params.confidenceThresholdFixed ?? 7_500));
  const redactedInput = scanAndRedactString(params.rawInput);
  const allowedIntentIds = Object.keys(params.allowedRoutes);

  const res = await params.port.resolveIntent(
    {
      sessionId: params.sessionId,
      nodeId: params.nodeId,
      redactedInput,
      allowedIntentIds,
      locale: params.locale
    },
    params.ctx
  );
  if (!res.ok) return res;

  let best: SemanticIntentCandidate | undefined;
  for (const c of res.value) {
    const nextTarget = params.allowedRoutes[c.intentId];
    if (nextTarget === undefined) continue;
    if (best === undefined || c.confidenceFixed > best.confidenceFixed) {
      best = c;
    }
  }

  if (best === undefined || best.confidenceFixed < threshold) {
    return ok({ nextNodeId: params.fallbackNodeId, usedFallback: true });
  }
  return ok({
    nextNodeId: params.allowedRoutes[best.intentId]!,
    matchedIntentId: best.intentId,
    usedFallback: false
  });
}

export class SubtreeCallStack {
  private readonly stack: Array<{ readonly graphId: string; readonly returnNodeId: string }> = [];

  public push(graphId: string, returnNodeId: string): Result<number, DialogueError> {
    if (this.stack.length >= MAX_SUBTREE_DEPTH) {
      return err(createDialogueError("GRAPH_INVALID", `Subtree depth exceeds ${MAX_SUBTREE_DEPTH}`));
    }
    this.stack.push({ graphId, returnNodeId });
    return ok(this.stack.length);
  }

  public pop(): { readonly graphId: string; readonly returnNodeId: string } | undefined {
    return this.stack.pop();
  }

  public depth(): number {
    return this.stack.length;
  }
}
