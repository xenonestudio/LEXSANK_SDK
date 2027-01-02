// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createVehicleError, type VehicleError } from "./errors.js";
import { FIXED_SCALE, type VehicleKinematicState } from "./types.js";

/**
 * Spring-damper suspension force in fixed-point integer arithmetic.
 */
export function computeSuspensionForceFp(
  compressionFp: number,
  compressionVelocityFp: number,
  springStiffnessFp: number,
  dampingFp: number
): number {
  const springTerm = Math.trunc((Math.max(0, compressionFp) * springStiffnessFp) / FIXED_SCALE);
  const dampTerm = Math.trunc((compressionVelocityFp * dampingFp) / FIXED_SCALE);
  return Math.max(0, springTerm + dampTerm);
}

/**
 * Evaluates a discrete torque curve lookup table (sorted rpm -> torqueFp).
 */
export function sampleTorqueCurveFp(
  rpm: number,
  curve: readonly (readonly [number, number])[]
): number {
  if (curve.length === 0) return 0;
  if (rpm <= curve[0]![0]) return curve[0]![1];
  const last = curve[curve.length - 1]!;
  if (rpm >= last[0]) return last[1];

  for (let i = 0; i < curve.length - 1; i++) {
    const [r0, t0] = curve[i]!;
    const [r1, t1] = curve[i + 1]!;
    if (rpm >= r0 && rpm <= r1) {
      const span = Math.max(1, r1 - r0);
      return Math.trunc(t0 + ((t1 - t0) * (rpm - r0)) / span);
    }
  }
  return last[1];
}

/**
 * Bounded corrective anti-rollover torque when lateral roll exceeds safety threshold.
 */
export function computeAntiRolloverTorqueFp(
  rollAngleFp: number,
  safeThresholdFp: number,
  maxCorrectionFp: number
): number {
  const absRoll = Math.abs(rollAngleFp);
  if (absRoll <= safeThresholdFp) return 0;
  const excess = absRoll - safeThresholdFp;
  const mag = Math.min(Math.max(0, maxCorrectionFp), excess * 2);
  return rollAngleFp > 0 ? -mag : mag;
}

export interface VehicleSnapshot {
  readonly state: VehicleKinematicState;
  readonly digestHex: string;
}

export async function createVehicleSnapshot(state: VehicleKinematicState): Promise<VehicleSnapshot> {
  const hash = await digestHex("SHA-256", canonicalJson(state));
  return { state, digestHex: hash };
}

export async function verifyVehicleSnapshot(
  snapshot: VehicleSnapshot
): Promise<Result<true, VehicleError>> {
  const recomputed = await digestHex("SHA-256", canonicalJson(snapshot.state));
  if (!timingSafeEqualHex(snapshot.digestHex, recomputed)) {
    return err(createVehicleError("DIGEST_MISMATCH", `Vehicle ${snapshot.state.vehicleId} snapshot digest mismatch`));
  }
  return ok(true);
}
