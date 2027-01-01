// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { createDialogueError, type DialogueError, type ScalarValue, type VariableScope } from "./errors.js";

export const DIALOGUE_NARRATIVE_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;
export const MAX_CONDITION_DEPTH = 12 as const;

export type ConditionAst =
  | { readonly kind: "and"; readonly children: readonly ConditionAst[] }
  | { readonly kind: "or"; readonly children: readonly ConditionAst[] }
  | { readonly kind: "not"; readonly child: ConditionAst }
  | { readonly kind: "eq"; readonly scope: VariableScope; readonly key: string; readonly value: ScalarValue }
  | { readonly kind: "gte"; readonly scope: VariableScope; readonly key: string; readonly value: number }
  | { readonly kind: "matches_pattern"; readonly scope: VariableScope; readonly key: string; readonly pattern: string };

export interface VariableBag {
  readonly local: Readonly<Record<string, ScalarValue>>;
  readonly global: Readonly<Record<string, ScalarValue>>;
}

export function evaluateConditionAst(
  node: ConditionAst,
  vars: VariableBag,
  depth = 0
): Result<boolean, DialogueError> {
  if (depth > MAX_CONDITION_DEPTH) {
    return err(createDialogueError("CONDITION_DEPTH_EXCEEDED", "Condition AST depth exceeded"));
  }
  switch (node.kind) {
    case "eq":
      return ok((node.scope === "local" ? vars.local[node.key] : vars.global[node.key]) === node.value);
    case "gte": {
      const val = node.scope === "local" ? vars.local[node.key] : vars.global[node.key];
      return ok(typeof val === "number" && val >= node.value);
    }
    case "matches_pattern": {
      const val = node.scope === "local" ? vars.local[node.key] : vars.global[node.key];
      return ok(typeof val === "string" && matchesPattern(node.pattern, val));
    }
    case "not": {
      const res = evaluateConditionAst(node.child, vars, depth + 1);
      return res.ok ? ok(!res.value) : res;
    }
    case "and": {
      for (const c of node.children) {
        const res = evaluateConditionAst(c, vars, depth + 1);
        if (!res.ok) return res;
        if (!res.value) return ok(false);
      }
      return ok(true);
    }
    case "or": {
      for (const c of node.children) {
        const res = evaluateConditionAst(c, vars, depth + 1);
        if (!res.ok) return res;
        if (res.value) return ok(true);
      }
      return ok(false);
    }
  }
}

export interface DialogueChoice {
  readonly choiceId: string;
  readonly lineKey: string;
  readonly nextNodeId: string;
  readonly condition?: ConditionAst;
}

export interface DialogueNode {
  readonly nodeId: string;
  readonly kind: "speech" | "choice" | "end";
  readonly lineKey?: string;
  readonly nextNodeId?: string;
  readonly choices?: readonly DialogueChoice[];
}

export interface NarrativeGraph {
  readonly schemaVersion: typeof DIALOGUE_NARRATIVE_SCHEMA_VERSION;
  readonly graphId: string;
  readonly entryNodeId: string;
  readonly nodes: Readonly<Record<string, DialogueNode>>;
}

export function selectDialogueChoice(
  graph: NarrativeGraph,
  nodeId: string,
  choiceId: string,
  vars: VariableBag,
  ctx: ExecutionContext
): Result<DialogueNode, DialogueError> {
  if (ctx.signal?.aborted) {
    return err(createDialogueError("CONTEXT_ABORTED", "Dialogue choice aborted", true));
  }
  const node = graph.nodes[nodeId];
  if (node === undefined) {
    return err(createDialogueError("NODE_NOT_FOUND", `Node ${nodeId} not found`));
  }
  const choice = node.choices?.find((c) => c.choiceId === choiceId);
  if (choice === undefined) {
    return err(createDialogueError("INVALID_CHOICE", `Choice ${choiceId} not found on node ${nodeId}`));
  }
  if (choice.condition !== undefined) {
    const allowed = evaluateConditionAst(choice.condition, vars);
    if (!allowed.ok) return allowed;
    if (!allowed.value) {
      return err(createDialogueError("INVALID_CHOICE", `Choice ${choiceId} condition not satisfied`));
    }
  }
  const next = graph.nodes[choice.nextNodeId];
  if (next === undefined) {
    return err(createDialogueError("NODE_NOT_FOUND", `Target node ${choice.nextNodeId} not found`));
  }
  return ok(next);
}
