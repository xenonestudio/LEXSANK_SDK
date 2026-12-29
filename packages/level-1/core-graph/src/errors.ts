// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type GraphErrorCode =
  | "CYCLE_DETECTED"
  | "NODE_NOT_FOUND"
  | "DUPLICATE_NODE"
  | "DUPLICATE_EDGE"
  | "LIMIT_EXCEEDED"
  | "ABORTED"
  | "INVALID_GRAPH";

export class GraphError extends KernelError {
  public readonly graphCode: GraphErrorCode;

  public constructor(
    code: GraphErrorCode,
    message: string,
    statusCode = 400,
    details?: Record<string, unknown>
  ) {
    super(details ? { code, message, statusCode, details } : { code, message, statusCode });
    this.name = "GraphError";
    this.graphCode = code;
  }
}
