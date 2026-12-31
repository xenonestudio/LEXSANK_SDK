// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";

export const ENTITIES_CHARACTERS_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;
export const MAX_HIERARCHY_DEPTH = 16 as const;
export const MAX_ROLE_INHERITANCE_DEPTH = 8 as const;
export const MAX_MODIFIERS_PER_ATTRIBUTE = 64 as const;

export type EntityTier = "micro" | "meso" | "macro" | "global";
export type EntityLifecycleState = "spawning" | "active" | "hibernated" | "dead" | "archived";
export type ModifierOp = "flat_add" | "percent_add" | "percent_mult" | "override";

export interface EntitiesError {
  readonly code: "CYCLE_DETECTED" | "LIMIT_EXCEEDED" | "NOT_FOUND" | "INVALID_STATE" | "POLICY_DENIED";
  readonly message: string;
}

export interface AttributeDefinition {
  readonly key: string;
  readonly baseDefaultFp: number;
  readonly minFp: number;
  readonly maxFp: number;
  readonly integerOnly: boolean;
}

export interface AttributeModifier {
  readonly id: string;
  readonly attributeKey: string;
  readonly sourceId: string;
  readonly op: ModifierOp;
  readonly valueFp: number;
  readonly priority: number;
}

/**
 * Deterministic fixed-point attribute evaluator (FIXED_SCALE = 10_000).
 * Order: base -> flat_add -> percent_add -> percent_mult -> override -> clamp.
 */
export function evaluateAttributeFp(
  def: AttributeDefinition,
  baseFp: number,
  modifiers: readonly AttributeModifier[]
): Result<number, EntitiesError> {
  const relevant = modifiers
    .filter((m) => m.attributeKey === def.key)
    .slice(0, MAX_MODIFIERS_PER_ATTRIBUTE)
    .sort((a, b) => a.priority - b.priority);

  let val = baseFp;
  let pctAddSum = 0;

  for (const m of relevant) {
    if (m.op === "flat_add") val += m.valueFp;
    else if (m.op === "percent_add") pctAddSum += m.valueFp;
  }
  if (pctAddSum !== 0) {
    val = Math.trunc((val * (FIXED_SCALE + pctAddSum)) / FIXED_SCALE);
  }
  for (const m of relevant) {
    if (m.op === "percent_mult") {
      val = Math.trunc((val * m.valueFp) / FIXED_SCALE);
    }
  }
  for (const m of relevant) {
    if (m.op === "override") {
      val = m.valueFp;
    }
  }

  val = Math.max(def.minFp, Math.min(def.maxFp, val));
  if (def.integerOnly) {
    val = Math.trunc(val / FIXED_SCALE) * FIXED_SCALE;
  }
  return ok(val);
}

export interface RoleDefinition {
  readonly roleId: string;
  readonly label: string;
  readonly parentRoleIds: readonly string[];
  readonly capabilities: readonly string[];
}

export class RolePolicyEngine {
  private readonly roles = new Map<string, RoleDefinition>();

  public register(role: RoleDefinition): void {
    this.roles.set(role.roleId, role);
  }

  public collectCapabilities(roleId: string, depth = 0, seen = new Set<string>()): Result<ReadonlySet<string>, EntitiesError> {
    if (depth > MAX_ROLE_INHERITANCE_DEPTH) {
      return err({ code: "LIMIT_EXCEEDED", message: "Role inheritance depth exceeded." });
    }
    if (seen.has(roleId)) return ok(new Set<string>());
    seen.add(roleId);
    const role = this.roles.get(roleId);
    if (!role) return err({ code: "NOT_FOUND", message: `Role '${roleId}' not found.` });

    const caps = new Set<string>(role.capabilities);
    for (const parentId of role.parentRoleIds) {
      const parentCaps = this.collectCapabilities(parentId, depth + 1, seen);
      if (!parentCaps.ok) return parentCaps;
      for (const c of parentCaps.value) caps.add(c);
    }
    return ok(caps);
  }

  public hasCapability(roleId: string, capability: string): boolean {
    const caps = this.collectCapabilities(roleId);
    if (!caps.ok) return false;
    for (const pattern of caps.value) {
      if (matchesPattern(pattern, capability, ":")) return true;
    }
    return false;
  }
}

export interface EntityRecord {
  readonly entityId: string;
  readonly tier: EntityTier;
  readonly state: EntityLifecycleState;
  readonly parentId?: string;
}

export class MultiscaleEntityManager {
  private readonly entities = new Map<string, EntityRecord>();

  public upsert(entity: EntityRecord): Result<void, EntitiesError> {
    if (entity.parentId !== undefined) {
      let current: string | undefined = entity.parentId;
      let depth = 1;
      while (current !== undefined) {
        if (current === entity.entityId) {
          return err({ code: "CYCLE_DETECTED", message: "Entity hierarchy cycle detected." });
        }
        if (depth > MAX_HIERARCHY_DEPTH) {
          return err({ code: "LIMIT_EXCEEDED", message: "Entity hierarchy depth exceeded." });
        }
        current = this.entities.get(current)?.parentId;
        depth += 1;
      }
    }
    this.entities.set(entity.entityId, entity);
    return ok(undefined);
  }

  public get(entityId: string): EntityRecord | undefined {
    return this.entities.get(entityId);
  }

  public countByTier(tier: EntityTier): number {
    let count = 0;
    for (const e of this.entities.values()) {
      if (e.tier === tier) count += 1;
    }
    return count;
  }
}
