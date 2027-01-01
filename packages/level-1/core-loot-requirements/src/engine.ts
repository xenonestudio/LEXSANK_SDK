// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createLootReqError, type LootReqError } from "./errors.js";

export const LOOT_REQUIREMENTS_SCHEMA_VERSION = 1 as const;
export const MAX_LOOT_TABLE_DEPTH = 8 as const;
export const MAX_ROLLS_PER_REQUEST = 128 as const;
export const MAX_REQUIREMENT_AST_DEPTH = 10 as const;
export const MAX_REQUIREMENT_NODES = 64 as const;
export const WEIGHT_SCALE = 10_000 as const;

export type LootRarityId = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic" | (string & {});

export interface LootTableEntry {
  readonly entryId: string;
  readonly targetId: string;
  readonly weight: number;
  readonly rarity: LootRarityId;
  readonly minQty: number;
  readonly maxQty: number;
}

export interface PityPolicy {
  readonly targetRarities: readonly LootRarityId[];
  readonly hardPityThreshold: number;
}

export interface RolledLootItem {
  readonly entryId: string;
  readonly targetId: string;
  readonly rarity: LootRarityId;
  readonly quantity: number;
  readonly seedDigestHex: string;
  readonly triggeredHardPity: boolean;
}

export async function rollLootDeterministic(
  seedInput: string,
  entries: readonly LootTableEntry[],
  rollCount: number,
  pityMisses = 0,
  pityPolicy?: PityPolicy
): Promise<Result<{ readonly items: readonly RolledLootItem[]; readonly nextPityMisses: number }, LootReqError>> {
  if (entries.length === 0) {
    return err(createLootReqError("LOOT_INVALID_TABLE", "Loot table cannot be empty"));
  }
  if (!Number.isInteger(rollCount) || rollCount < 1 || rollCount > MAX_ROLLS_PER_REQUEST) {
    return err(createLootReqError("LOOT_LIMIT_EXCEEDED", `rollCount must be in 1..${MAX_ROLLS_PER_REQUEST}`));
  }

  let totalWeight = 0;
  for (const e of entries) {
    if (e.weight < 0 || !Number.isInteger(e.weight)) {
      return err(createLootReqError("LOOT_INVALID_TABLE", `Invalid weight on ${e.entryId}`));
    }
    totalWeight += e.weight;
  }
  if (totalWeight <= 0) {
    return err(createLootReqError("LOOT_INVALID_TABLE", "Total weight must be > 0"));
  }

  const items: RolledLootItem[] = [];
  let misses = Math.max(0, Math.trunc(pityMisses));

  for (let i = 0; i < rollCount; i++) {
    const seedDigestHex = await digestHex("SHA-256", `${seedInput}:roll:${i}`);
    const rollVal = Number.parseInt(seedDigestHex.slice(0, 8), 16);
    const forcePity = pityPolicy !== undefined && misses + 1 >= pityPolicy.hardPityThreshold;
    const pool = forcePity
      ? entries.filter((e) => pityPolicy.targetRarities.includes(e.rarity))
      : entries;
    const effectivePool = pool.length > 0 ? pool : entries;
    const effTotal = effectivePool.reduce((acc, e) => acc + e.weight, 0);
    let cursor = rollVal % Math.max(1, effTotal);
    let chosen = effectivePool[effectivePool.length - 1]!;
    for (const candidate of effectivePool) {
      if (cursor < candidate.weight) {
        chosen = candidate;
        break;
      }
      cursor -= candidate.weight;
    }

    const qtySpan = Math.max(1, chosen.maxQty - chosen.minQty + 1);
    const quantity = chosen.minQty + (rollVal % qtySpan);
    const hitPityTarget = pityPolicy !== undefined && pityPolicy.targetRarities.includes(chosen.rarity);
    misses = hitPityTarget ? 0 : misses + 1;

    items.push({
      entryId: chosen.entryId,
      targetId: chosen.targetId,
      rarity: chosen.rarity,
      quantity,
      seedDigestHex,
      triggeredHardPity: forcePity && hitPityTarget
    });
  }

  return ok({ items, nextPityMisses: misses });
}

export type RequirementNode =
  | { readonly kind: "all"; readonly children: readonly RequirementNode[] }
  | { readonly kind: "any"; readonly children: readonly RequirementNode[] }
  | { readonly kind: "not"; readonly child: RequirementNode }
  | { readonly kind: "min_level"; readonly value: number }
  | { readonly kind: "tag"; readonly tag: string; readonly mustHave: boolean }
  | { readonly kind: "faction_reputation"; readonly factionId: string; readonly minStanding: number };

export interface SubjectSnapshot {
  readonly level: number;
  readonly tags: readonly string[];
  readonly factionStandings: Readonly<Record<string, number>>;
}

export function evaluateRequirementAst(
  node: RequirementNode,
  subject: SubjectSnapshot
): Result<boolean, LootReqError> {
  let visited = 0;

  const evalNode = (n: RequirementNode, depth: number): Result<boolean, LootReqError> => {
    if (depth > MAX_REQUIREMENT_AST_DEPTH) {
      return err(createLootReqError("REQ_DEPTH_EXCEEDED", "Requirement AST depth exceeded"));
    }
    visited++;
    if (visited > MAX_REQUIREMENT_NODES) {
      return err(createLootReqError("REQ_NODE_LIMIT_EXCEEDED", "Requirement AST node limit exceeded"));
    }
    switch (n.kind) {
      case "min_level":
        return ok(subject.level >= n.value);
      case "tag":
        return ok(subject.tags.includes(n.tag) === n.mustHave);
      case "faction_reputation":
        return ok((subject.factionStandings[n.factionId] ?? 0) >= n.minStanding);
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
