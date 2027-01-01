// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type LootReqErrorCode =
  | "LOOT_INVALID_TABLE"
  | "LOOT_CYCLE_DETECTED"
  | "LOOT_LIMIT_EXCEEDED"
  | "REQ_DEPTH_EXCEEDED"
  | "REQ_NODE_LIMIT_EXCEEDED"
  | "REQ_DENIED";

export interface LootReqError {
  readonly code: LootReqErrorCode;
  readonly message: string;
}

export function createLootReqError(code: LootReqErrorCode, message: string): LootReqError {
  return { code, message: scanAndRedactString(message) };
}
