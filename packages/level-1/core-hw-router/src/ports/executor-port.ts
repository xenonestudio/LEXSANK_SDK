// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { RoutingError } from "../errors.js";
import type { ExecutionHint, WorkloadProfile } from "../types.js";

export interface ExecutorPort {
  execute<TInput, TOutput>(
    hint: ExecutionHint,
    workload: WorkloadProfile,
    input: TInput,
    context: ExecutionContext
  ): Promise<Result<TOutput, RoutingError>>;
}
