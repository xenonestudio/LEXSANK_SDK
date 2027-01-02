// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createLootReqError, type LootReqError } from "./errors.js";
import { MAX_REQUIREMENT_AST_DEPTH, MAX_REQUIREMENT_NODES } from "./engine.js";

export const MAX_AFFIXES_PER_ITEM = 12 as const;

export interface AffixDefinition {
  readonly affixId: string;
  readonly group: string;
  readonly weight: number;
  readonly minTier: number;
  readonly maxTier: number;
}

/**
 * Computes effective weight boost in basis points under soft pity escalation.
 */
export function computeSoftPityBoostBps(
  misses: number,
  softPityStart: number,
  softPityIncrementBps: number
): number {
  if (misses < softPityStart || softPityIncrementBps <= 0) return 0;
  return (misses - softPityStart + 1) * Math.trunc(softPityIncrementBps);
}

/**
 * Deterministically rolls non-duplicate affixes (at most one per conflict group).
 */
export async function rollAffixesDeterministic(
  seedInput: string,
  pool: readonly AffixDefinition[],
  count: number
): Promise<Result<readonly string[], LootReqError>> {
  const clamped = Math.max(0, Math.min(MAX_AFFIXES_PER_ITEM, Math.trunc(count)));
  if (clamped === 0 || pool.length === 0) return ok([]);

  const remaining = [...pool.filter((a) => a.weight > 0)];
  const usedGroups = new Set<string>();
  const picked: string[] = [];

  for (let i = 0; i < clamped; i++) {
    const eligible = remaining.filter((a) => !usedGroups.has(a.group));
    if (eligible.length === 0) break;

    const totalWeight = eligible.reduce((acc, a) => acc + a.weight, 0);
    const hex = await digestHex("SHA-256", `${seedInput}:affix:${i}`);
    let cursor = Number.parseInt(hex.slice(0, 8), 16) % Math.max(1, totalWeight);
    let chosen = eligible[eligible.length - 1]!;
    for (const candidate of eligible) {
      if (cursor < candidate.weight) {
        chosen = candidate;
        break;
      }
      cursor -= candidate.weight;
    }

    picked.push(chosen.affixId);
    usedGroups.add(chosen.group);
    const idx = remaining.indexOf(chosen);
    if (idx >= 0) remaining.splice(idx, 1);
  }

  return ok(picked);
}

export type ExtendedComparisonOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in";

export type ExtendedRequirementNode =
  | { readonly kind: "all"; readonly children: readonly ExtendedRequirementNode[] }
  | { readonly kind: "any"; readonly children: readonly ExtendedRequirementNode[] }
  | { readonly kind: "not"; readonly child: ExtendedRequirementNode }
  | { readonly kind: "min_level"; readonly value: number }
  | { readonly kind: "archetype"; readonly allowed: readonly string[] }
  | {
      readonly kind: "attribute";
      readonly key: string;
      readonly op: ExtendedComparisonOp;
      readonly value: number | string | boolean | readonly (number | string)[];
    }
  | { readonly kind: "item_condition"; readonly minDurabilityFp: number; readonly allowBroken?: boolean }
  | { readonly kind: "hlc_window"; readonly notBeforeMs?: number; readonly notAfterMs?: number };

export interface ExtendedSubjectSnapshot {
  readonly level: number;
  readonly archetype?: string;
  readonly attributes: Readonly<Record<string, number | string | boolean>>;
  readonly itemDurabilityFp?: number;
  readonly nowMs: number;
}

export function evaluateExtendedRequirementAst(
  node: ExtendedRequirementNode,
  subject: ExtendedSubjectSnapshot
): Result<boolean, LootReqError> {
  let visited = 0;

  const evalNode = (n: ExtendedRequirementNode, depth: number): Result<boolean, LootReqError> => {
    if (depth > MAX_REQUIREMENT_AST_DEPTH) {
      return err(createLootReqError("REQ_DEPTH_EXCEEDED", "Extended AST depth exceeded"));
    }
    visited++;
    if (visited > MAX_REQUIREMENT_NODES) {
      return err(createLootReqError("REQ_NODE_LIMIT_EXCEEDED", "Extended AST node limit exceeded"));
    }

    switch (n.kind) {
      case "min_level":
        return ok(subject.level >= n.value);
      case "archetype":
        return ok(subject.archetype !== undefined && n.allowed.includes(subject.archetype));
      case "item_condition": {
        const dur = subject.itemDurabilityFp ?? 0;
        if (dur <= 0 && n.allowBroken !== true) return ok(false);
        return ok(dur >= n.minDurabilityFp);
      }
      case "hlc_window": {
        if (n.notBeforeMs !== undefined && subject.nowMs < n.notBeforeMs) return ok(false);
        if (n.notAfterMs !== undefined && subject.nowMs > n.notAfterMs) return ok(false);
        return ok(true);
      }
      case "attribute": {
        const actual = subject.attributes[n.key];
        if (actual === undefined) return ok(false);
        if (n.op === "eq") return ok(actual === n.value);
        if (n.op === "neq") return ok(actual !== n.value);
        if (n.op === "in") return ok(Array.isArray(n.value) && n.value.includes(actual as string | number));
        if (typeof actual !== "number" || typeof n.value !== "number") return ok(false);
        if (n.op === "gt") return ok(actual > n.value);
        if (n.op === "gte") return ok(actual >= n.value);
        if (n.op === "lt") return ok(actual < n.value);
        return ok(actual <= n.value);
      }
      case "not": {
        const res = evalNode(n.child, depth + 1);
        return res.ok ? ok(!res.value) : res;
      }
      case "all": {
        for (const c of n.children) {
          const res = evalNode(c, depth + 1);
          if (!res.ok) return res;
          if (!res.value) return ok(false);
        }
        return ok(true);
      }
      case "any": {
        for (const c of n.children) {
          const res = evalNode(c, depth + 1);
          if (!res.ok) return res;
          if (res.value) return ok(true);
        }
        return ok(false);
      }
    }
  };

  return evalNode(node, 0);
}
