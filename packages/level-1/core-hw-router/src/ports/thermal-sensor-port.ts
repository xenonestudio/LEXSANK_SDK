// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { RoutingError } from "../errors.js";
import type { ThermalSnapshot } from "../types.js";

export interface ThermalSensorPort {
  readSnapshot(
    backendId: string,
    context: ExecutionContext
  ): Promise<Result<ThermalSnapshot, RoutingError>>;
}
