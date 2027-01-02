// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createItemsEconomyError, type ItemsEconomyError } from "./errors.js";
import { SCALE } from "./types.js";

export type HealthConditionState = "healthy" | "wounded" | "critical" | "destroyed";

export interface HealthPool {
  readonly currentFp: number;
  readonly maxFp: number;
}

export function classifyHealthState(pool: HealthPool): HealthConditionState {
  if (pool.currentFp <= 0) return "destroyed";
  const ratioFp = Math.trunc((pool.currentFp * SCALE) / Math.max(1, pool.maxFp));
  if (ratioFp <= 2_500) return "critical";
  if (ratioFp <= 7_000) return "wounded";
  return "healthy";
}

export function applyDamageFp(
  pool: HealthPool,
  rawDamageFp: number,
  resistanceFp = 0
): Result<{ readonly pool: HealthPool; readonly effectiveDamageFp: number; readonly state: HealthConditionState }, ItemsEconomyError> {
  if (rawDamageFp < 0) {
    return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "rawDamageFp must be >= 0"));
  }
  const clampedRes = Math.max(0, Math.min(9_000, Math.trunc(resistanceFp)));
  const effectiveDamageFp = Math.trunc((rawDamageFp * (SCALE - clampedRes)) / SCALE);
  const nextCurrent = Math.max(0, pool.currentFp - effectiveDamageFp);
  const nextPool: HealthPool = { currentFp: nextCurrent, maxFp: pool.maxFp };
  return ok({ pool: nextPool, effectiveDamageFp, state: classifyHealthState(nextPool) });
}

export function applyHealFp(
  pool: HealthPool,
  healFp: number,
  allowRevive = false
): Result<{ readonly pool: HealthPool; readonly state: HealthConditionState }, ItemsEconomyError> {
  if (healFp <= 0) {
    return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "healFp must be > 0"));
  }
  if (pool.currentFp <= 0 && !allowRevive) {
    return err(createItemsEconomyError("HEALTH_DEAD", "Cannot heal destroyed/dead health pool without allowRevive"));
  }
  const nextPool: HealthPool = { currentFp: Math.min(pool.maxFp, pool.currentFp + Math.trunc(healFp)), maxFp: pool.maxFp };
  return ok({ pool: nextPool, state: classifyHealthState(nextPool) });
}
