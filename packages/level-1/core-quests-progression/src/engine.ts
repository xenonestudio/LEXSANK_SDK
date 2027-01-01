// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";
import { createQuestError, type QuestProgressionError } from "./errors.js";

export const QUEST_PROGRESSION_SCHEMA_VERSION = 1 as const;

export type QuestLifecycleState =
  | "locked"
  | "available"
  | "active"
  | "completed"
  | "failed"
  | "abandoned"
  | "expired";

export interface QuestObjectiveDefinition {
  readonly objectiveId: string;
  readonly eventPattern: string;
  readonly targetCount: number;
  readonly optional?: boolean;
}

export interface QuestDefinition {
  readonly schemaVersion: typeof QUEST_PROGRESSION_SCHEMA_VERSION;
  readonly questId: string;
  readonly minLevel: number;
  readonly prerequisiteQuestIds: readonly string[];
  readonly xpReward: number;
  readonly objectives: readonly QuestObjectiveDefinition[];
}

export interface PlayerQuestRecord {
  readonly questId: string;
  readonly state: QuestLifecycleState;
  readonly objectiveProgress: Readonly<Record<string, number>>;
  readonly updatedAtHlc: string;
  readonly rewardClaimed: boolean;
}

const TRANSITIONS: Readonly<Record<QuestLifecycleState, readonly QuestLifecycleState[]>> = {
  locked: ["available"],
  available: ["active", "expired"],
  active: ["completed", "failed", "abandoned", "expired"],
  completed: [],
  failed: ["available"],
  abandoned: ["available"],
  expired: ["available"]
};

export function validateQuestDag(definitions: readonly QuestDefinition[]): Result<void, QuestProgressionError> {
  const byId = new Map<string, QuestDefinition>();
  for (const def of definitions) byId.set(def.questId, def);
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const dfs = (id: string): boolean => {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    const def = byId.get(id);
    if (def !== undefined) {
      for (const prereq of def.prerequisiteQuestIds) {
        if (!dfs(prereq)) return false;
      }
    }
    visiting.delete(id);
    visited.add(id);
    return true;
  };

  for (const def of definitions) {
    if (!dfs(def.questId)) {
      return err(createQuestError("QUEST_CYCLE_DETECTED", `Cycle detected involving quest ${def.questId}`));
    }
  }
  return ok(undefined);
}

export function transitionQuestState(
  record: PlayerQuestRecord,
  next: QuestLifecycleState,
  hlc: BoundedHlcClock
): Result<PlayerQuestRecord, QuestProgressionError> {
  if (!TRANSITIONS[record.state].includes(next)) {
    return err(createQuestError("INVALID_STATE_TRANSITION", `Cannot transition ${record.state} -> ${next}`));
  }
  return ok({ ...record, state: next, updatedAtHlc: formatHlcStamp(hlc.now()) });
}

export function applyQuestEvent(
  def: QuestDefinition,
  record: PlayerQuestRecord,
  eventTopic: string,
  increment: number,
  hlc: BoundedHlcClock
): PlayerQuestRecord {
  if (record.state !== "active") return record;
  const progress: Record<string, number> = { ...record.objectiveProgress };
  let changed = false;
  for (const obj of def.objectives) {
    if (matchesPattern(obj.eventPattern, eventTopic)) {
      const current = progress[obj.objectiveId] ?? 0;
      progress[obj.objectiveId] = Math.min(obj.targetCount, current + Math.max(0, Math.trunc(increment)));
      changed = true;
    }
  }
  if (!changed) return record;
  const allRequiredDone = def.objectives
    .filter((o) => o.optional !== true)
    .every((o) => (progress[o.objectiveId] ?? 0) >= o.targetCount);
  return {
    ...record,
    objectiveProgress: progress,
    state: allRequiredDone ? "completed" : record.state,
    updatedAtHlc: formatHlcStamp(hlc.now())
  };
}

export function computeLevelFromXp(totalXp: number, xpPerLevelBase = 100): number {
  let xp = Math.max(0, Math.trunc(totalXp));
  let level = 1;
  while (xp >= level * xpPerLevelBase) {
    xp -= level * xpPerLevelBase;
    level++;
  }
  return level;
}
