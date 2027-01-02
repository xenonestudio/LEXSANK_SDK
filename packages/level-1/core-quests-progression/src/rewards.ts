// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";
import { createQuestError, type QuestProgressionError } from "./errors.js";

export interface RewardClaimReceipt {
  readonly questId: string;
  readonly actorId: string;
  readonly idempotencyKey: string;
  readonly version: number;
  readonly claimedAtHlc: string;
}

export class RewardCoordinator {
  private readonly versions = new Map<string, number>();
  private readonly claimed = new Map<string, RewardClaimReceipt>();
  private readonly byIdempotencyKey = new Map<string, RewardClaimReceipt>();

  public constructor(private readonly hlc: BoundedHlcClock) {}

  public getVersion(actorId: string, questId: string): number {
    return this.versions.get(`${actorId}:${questId}`) ?? 0;
  }

  public claimReward(
    actorId: string,
    questId: string,
    expectedVersion: number,
    idempotencyKey: string
  ): Result<RewardClaimReceipt, QuestProgressionError> {
    const prevByKey = this.byIdempotencyKey.get(idempotencyKey);
    if (prevByKey !== undefined) {
      if (prevByKey.actorId === actorId && prevByKey.questId === questId) {
        return ok(prevByKey);
      }
      return err(createQuestError("DUPLICATE_IDEMPOTENCY_KEY", `Idempotency key ${idempotencyKey} already bound to another claim`));
    }

    const key = `${actorId}:${questId}`;
    if (this.claimed.has(key)) {
      return err(createQuestError("REWARD_ALREADY_CLAIMED", `Reward for quest ${questId} already claimed by ${actorId}`));
    }

    const currentVersion = this.versions.get(key) ?? 0;
    if (expectedVersion !== currentVersion) {
      return err(
        createQuestError("OCC_VERSION_CONFLICT", `Expected version ${expectedVersion}, actual ${currentVersion}`)
      );
    }

    const nextVersion = currentVersion + 1;
    const receipt: RewardClaimReceipt = {
      questId,
      actorId,
      idempotencyKey,
      version: nextVersion,
      claimedAtHlc: formatHlcStamp(this.hlc.now())
    };
    this.versions.set(key, nextVersion);
    this.claimed.set(key, receipt);
    this.byIdempotencyKey.set(idempotencyKey, receipt);
    return ok(receipt);
  }
}
