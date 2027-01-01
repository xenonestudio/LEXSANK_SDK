// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type AgentAiErrorCode =
  | "AGENT_AI_INVALID_CONFIG"
  | "AGENT_AI_INVALID_GRID"
  | "AGENT_AI_BUDGET_EXCEEDED"
  | "AGENT_AI_ABORTED"
  | "AGENT_AI_NO_PATH"
  | "AGENT_AI_NODE_FAILURE";

export interface AgentAiError {
  readonly code: AgentAiErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

export function createAgentAiError(
  code: AgentAiErrorCode,
  message: string,
  details?: Readonly<Record<string, string | number | boolean>>
): AgentAiError {
  const safeMessage = scanAndRedactString(message);
  return details !== undefined
    ? { code, message: safeMessage, details }
    : { code, message: safeMessage };
}
