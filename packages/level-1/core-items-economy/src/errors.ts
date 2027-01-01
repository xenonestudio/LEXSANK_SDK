// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type ItemsEconomyErrorCode =
  | "ITEM_NOT_FOUND"
  | "ITEM_INVALID_QUANTITY"
  | "ITEM_BROKEN"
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
