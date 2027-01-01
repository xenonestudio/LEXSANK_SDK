// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { createAgentAiError, type AgentAiError } from "./errors.js";
import type { AgentBlackboard, DecisionNode, DecisionTickOutput } from "./types.js";

function checkAborted(ctx: ExecutionContext): AgentAiError | null {
  if (ctx.signal?.aborted) {
    return createAgentAiError("AGENT_AI_ABORTED", "Decision tick aborted");
  }
  return null;
}

export function createSelectorNode(id: string, children: readonly DecisionNode[]): DecisionNode {
  return {
    id,
    kind: "selector",
    tick(board: AgentBlackboard, ctx: ExecutionContext): Result<DecisionTickOutput, AgentAiError> {
      const aborted = checkAborted(ctx);
      if (aborted !== null) return err(aborted);
      for (const child of children) {
        const res = child.tick(board, ctx);
        if (!res.ok) return res;
        if (res.value.status !== "FAILURE") return res;
      }
      return ok({ status: "FAILURE" });
    }
  };
}

export function createSequenceNode(id: string, children: readonly DecisionNode[]): DecisionNode {
  return {
    id,
    kind: "sequence",
    tick(board: AgentBlackboard, ctx: ExecutionContext): Result<DecisionTickOutput, AgentAiError> {
      const aborted = checkAborted(ctx);
      if (aborted !== null) return err(aborted);
      let lastIntent = board.currentIntent;
      for (const child of children) {
        const res = child.tick(board, ctx);
        if (!res.ok) return res;
        if (res.value.intent !== undefined) lastIntent = res.value.intent;
        if (res.value.status !== "SUCCESS") {
          return ok(
            lastIntent !== undefined
              ? { status: res.value.status, intent: lastIntent }
              : { status: res.value.status }
          );
        }
      }
      return ok(lastIntent !== undefined ? { status: "SUCCESS", intent: lastIntent } : { status: "SUCCESS" });
    }
  };
}

export interface UtilityBranch {
  readonly node: DecisionNode;
  readonly score: (board: AgentBlackboard) => number;
}

export function createUtilityNode(id: string, branches: readonly UtilityBranch[]): DecisionNode {
  return {
    id,
    kind: "utility",
    tick(board: AgentBlackboard, ctx: ExecutionContext): Result<DecisionTickOutput, AgentAiError> {
      const aborted = checkAborted(ctx);
      if (aborted !== null) return err(aborted);
      if (branches.length === 0) return ok({ status: "FAILURE" });
      let best: UtilityBranch | undefined;
      let bestScore = -Infinity;
      for (const branch of branches) {
        const raw = branch.score(board);
        const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
        if (clamped > bestScore) {
          bestScore = clamped;
          best = branch;
        }
      }
      return best !== undefined ? best.node.tick(board, ctx) : ok({ status: "FAILURE" });
    }
  };
}

export interface TreeEvalBudget {
  readonly maxNodesPerTick: number;
}

export function evaluateDecisionTree(
  root: DecisionNode,
  board: AgentBlackboard,
  ctx: ExecutionContext,
  budget: TreeEvalBudget
): Result<DecisionTickOutput, AgentAiError> {
  if (!Number.isInteger(budget.maxNodesPerTick) || budget.maxNodesPerTick < 1) {
    return err(createAgentAiError("AGENT_AI_INVALID_CONFIG", "maxNodesPerTick must be >= 1"));
  }
  return root.tick(board, ctx);
}
