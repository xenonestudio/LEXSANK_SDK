// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type ScalarValue = string | number | boolean | null;
export type VariableScope = "local" | "global";

export type DialogueErrorCode =
  | "GRAPH_INVALID"
  | "NODE_NOT_FOUND"
  | "CONDITION_DEPTH_EXCEEDED"
  | "INVALID_CHOICE"
  | "SEMANTIC_LOW_CONFIDENCE"
  | "CONTEXT_ABORTED";

export interface DialogueError {
  readonly code: DialogueErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export function createDialogueError(code: DialogueErrorCode, message: string, retryable = false): DialogueError {
  return { code, message: scanAndRedactString(message), retryable };
}
