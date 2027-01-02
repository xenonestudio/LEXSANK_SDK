// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { PlayerQuestRecord, QuestLifecycleState } from "@lexsank/core-quests-progression";

export interface QuestSqlExecutorPort {
  exec(sql: string): void;
  run(sql: string, params: readonly (string | number | null)[]): void;
  get<T extends Record<string, unknown>>(sql: string, params: readonly (string | number | null)[]): T | undefined;
}

export interface QuestsStoreError {
  readonly code: "SQL_ERROR" | "OCC_CONFLICT" | "NOT_FOUND";
  readonly message: string;
}

export class QuestsStoreAdapter {
  public constructor(private readonly db: QuestSqlExecutorPort) {}

  public initSchema(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS player_quests (tenant_id TEXT NOT NULL, actor_id TEXT NOT NULL, quest_id TEXT NOT NULL, state TEXT NOT NULL, progress_json TEXT NOT NULL, updated_hlc TEXT NOT NULL, reward_claimed INTEGER NOT NULL, version INTEGER NOT NULL, PRIMARY KEY (tenant_id, actor_id, quest_id));"
    );
  }

  public saveRecord(
    tenantId: string,
    actorId: string,
    record: PlayerQuestRecord,
    expectedVersion: number
  ): Result<number, QuestsStoreError> {
    try {
      const existing = this.db.get<{ version: number }>(
        "SELECT version FROM player_quests WHERE tenant_id = ? AND actor_id = ? AND quest_id = ?",
        [tenantId, actorId, record.questId]
      );
      const currentVersion = existing ? Number(existing.version) : 0;
      if (currentVersion !== expectedVersion) {
        return err({ code: "OCC_CONFLICT", message: `Expected version ${expectedVersion}, actual ${currentVersion}` });
      }
      const nextVersion = currentVersion + 1;
      const progressJson = canonicalJson(record.objectiveProgress);
      this.db.run(
        "INSERT INTO player_quests (tenant_id, actor_id, quest_id, state, progress_json, updated_hlc, reward_claimed, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id, actor_id, quest_id) DO UPDATE SET state=excluded.state, progress_json=excluded.progress_json, updated_hlc=excluded.updated_hlc, reward_claimed=excluded.reward_claimed, version=excluded.version",
        [
          tenantId,
          actorId,
          record.questId,
          record.state,
          progressJson,
          record.updatedAtHlc,
          record.rewardClaimed ? 1 : 0,
          nextVersion
        ]
      );
      return ok(nextVersion);
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "saveRecord failed" });
    }
  }

  public loadRecord(
    tenantId: string,
    actorId: string,
    questId: string
  ): Result<{ readonly record: PlayerQuestRecord; readonly version: number }, QuestsStoreError> {
    try {
      const row = this.db.get<{
        quest_id: string;
        state: string;
        progress_json: string;
        updated_hlc: string;
        reward_claimed: number;
        version: number;
      }>(
        "SELECT quest_id, state, progress_json, updated_hlc, reward_claimed, version FROM player_quests WHERE tenant_id = ? AND actor_id = ? AND quest_id = ?",
        [tenantId, actorId, questId]
      );
      if (!row) return err({ code: "NOT_FOUND", message: `Quest ${questId} not found for actor ${actorId}` });
      const parsed = JSON.parse(row.progress_json, safeJsonReviver) as Record<string, number>;
      return ok({
        version: Number(row.version),
        record: {
          questId: row.quest_id,
          state: row.state as QuestLifecycleState,
          objectiveProgress: parsed,
          updatedAtHlc: row.updated_hlc,
          rewardClaimed: Number(row.reward_claimed) === 1
        }
      });
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "loadRecord failed" });
    }
  }
}
