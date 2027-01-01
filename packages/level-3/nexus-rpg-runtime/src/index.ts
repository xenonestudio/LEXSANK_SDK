// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { selectDialogueChoice, type DialogueNode, type NarrativeGraph, type VariableBag } from "@lexsank/core-dialogue-narrative";
import { AchievementUnlockLedger, type UnlockReceipt } from "@lexsank/core-events-achievements";
import { EconomyLedgerEngine, type LedgerEntry } from "@lexsank/core-items-economy";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import {
  rollLootDeterministic,
  type LootTableEntry,
  type PityPolicy,
  type RolledLootItem
} from "@lexsank/core-loot-requirements";
import {
  applyQuestEvent,
  computeLevelFromXp,
  type PlayerQuestRecord,
  type QuestDefinition
} from "@lexsank/core-quests-progression";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";

export interface QuestCompletionOutcome {
  readonly quest: PlayerQuestRecord;
  readonly newLevel: number;
  readonly loot: readonly RolledLootItem[];
  readonly rewardTransfer?: LedgerEntry;
  readonly achievement?: UnlockReceipt;
  readonly hlcTimestamp: string;
  readonly outcomeDigestHex: string;
}

export class NexusRpgRuntime {
  public readonly economy: EconomyLedgerEngine;
  public readonly achievements: AchievementUnlockLedger;

  public constructor(
    private readonly hlc: BoundedHlcClock,
    clock: ClockProvider
  ) {
    this.economy = new EconomyLedgerEngine(hlc, clock);
    this.achievements = new AchievementUnlockLedger(hlc, clock);
  }

  public advanceDialogue(
    graph: NarrativeGraph,
    nodeId: string,
    choiceId: string,
    vars: VariableBag,
    ctx: ExecutionContext
  ): Result<DialogueNode, { readonly code: string; readonly message: string }> {
    const res = selectDialogueChoice(graph, nodeId, choiceId, vars, ctx);
    if (!res.ok) return err({ code: res.error.code, message: res.error.message });
    return ok(res.value);
  }

  public async processQuestEventAndReward(params: {
    readonly actorId: string;
    readonly questDef: QuestDefinition;
    readonly record: PlayerQuestRecord;
    readonly eventTopic: string;
    readonly increment: number;
    readonly previousTotalXp: number;
    readonly lootSeed: string;
    readonly lootTable: readonly LootTableEntry[];
    readonly pityPolicy?: PityPolicy;
    readonly treasuryAccountId?: string;
    readonly goldRewardMinor?: bigint;
    readonly completionAchievementId?: string;
  }): Promise<Result<QuestCompletionOutcome, { readonly code: string; readonly message: string }>> {
    const updatedQuest = applyQuestEvent(params.questDef, params.record, params.eventTopic, params.increment, this.hlc);
    const justCompleted = params.record.state !== "completed" && updatedQuest.state === "completed";

    let totalXp = params.previousTotalXp;
    let loot: readonly RolledLootItem[] = [];
    let rewardTransfer: LedgerEntry | undefined;
    let achievement: UnlockReceipt | undefined;

    if (justCompleted) {
      totalXp += params.questDef.xpReward;
      const rolled = await rollLootDeterministic(params.lootSeed, params.lootTable, 1, 0, params.pityPolicy);
      if (!rolled.ok) return err({ code: rolled.error.code, message: rolled.error.message });
      loot = rolled.value.items;

      if (params.treasuryAccountId !== undefined && params.goldRewardMinor !== undefined && params.goldRewardMinor > 0n) {
        const tx = await this.economy.transfer(
          `quest:${params.questDef.questId}:${params.actorId}`,
          params.treasuryAccountId,
          params.actorId,
          "gold",
          params.goldRewardMinor,
          `idem:quest:${params.questDef.questId}:${params.actorId}`
        );
        if (!tx.ok) return err({ code: tx.error.code, message: tx.error.message });
        rewardTransfer = tx.value;
      }

      if (params.completionAchievementId !== undefined) {
        achievement = await this.achievements.unlock(
          params.actorId,
          params.completionAchievementId,
          `idem:ach:${params.actorId}:${params.completionAchievementId}`
        );
      }
    }

    const newLevel = computeLevelFromXp(totalXp, 100);
    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const outcomeDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({
        actorId: params.actorId,
        questId: params.questDef.questId,
        state: updatedQuest.state,
        newLevel,
        lootCount: loot.length,
        hasTransfer: rewardTransfer !== undefined,
        hasAchievement: achievement !== undefined,
        hlcTimestamp
      })
    );

    return ok({
      quest: updatedQuest,
      newLevel,
      loot,
      ...(rewardTransfer !== undefined ? { rewardTransfer } : {}),
      ...(achievement !== undefined ? { achievement } : {}),
      hlcTimestamp,
      outcomeDigestHex
    });
  }
}
