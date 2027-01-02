// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type QuestProgressionErrorCode =
  | "QUEST_NOT_FOUND"
  | "QUEST_CYCLE_DETECTED"
  | "INVALID_STATE_TRANSITION"
  | "PREREQUISITE_NOT_MET"
  | "OCC_VERSION_CONFLICT"
  | "DUPLICATE_IDEMPOTENCY_KEY"
  | "REWARD_ALREADY_CLAIMED"
  | "INVALID_XP_CURVE"
  | "MASTERY_CAP_EXCEEDED";

export interface QuestProgressionError {
  readonly code: QuestProgressionErrorCode;
  readonly message: string;
}

export function createQuestError(code: QuestProgressionErrorCode, message: string): QuestProgressionError {
  return { code, message: scanAndRedactString(message) };
}
