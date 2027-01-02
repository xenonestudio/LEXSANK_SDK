// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type ItemsEconomyErrorCode =
  | "ITEM_NOT_FOUND"
  | "ITEM_INVALID_QUANTITY"
  | "ITEM_BROKEN"
  | "CONTAINER_FULL"
  | "SLOT_NOT_FOUND"
  | "EQUIPMENT_SLOT_OCCUPIED"
  | "OVER_WEIGHT_LIMIT"
  | "HEALTH_DEAD"
  | "LEDGER_INSUFFICIENT_FUNDS"
  | "LEDGER_INVALID_AMOUNT"
  | "LEDGER_DUPLICATE_KEY"
  | "LEDGER_UNBALANCED";

export interface ItemsEconomyError {
  readonly code: ItemsEconomyErrorCode;
  readonly message: string;
}

export function createItemsEconomyError(code: ItemsEconomyErrorCode, message: string): ItemsEconomyError {
  return { code, message: scanAndRedactString(message) };
}
