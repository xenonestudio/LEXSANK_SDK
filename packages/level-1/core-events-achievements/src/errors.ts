// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type EventsAchievementsErrorCode =
  | "EVENT_NOT_FOUND"
  | "EVENT_TERMINAL_STATE"
  | "OCC_CONFLICT"
  | "ACHIEVEMENT_NOT_FOUND"
  | "TITLE_NOT_UNLOCKED";

export interface EventsAchievementsError {
  readonly code: EventsAchievementsErrorCode;
  readonly message: string;
}

export function createEventsAchievementsError(
  code: EventsAchievementsErrorCode,
  message: string
): EventsAchievementsError {
  return { code, message: scanAndRedactString(message) };
}
