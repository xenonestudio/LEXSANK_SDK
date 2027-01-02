// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createCinematicsError, type CinematicsError } from "./errors.js";
import { FIXED_SCALE, type CameraCutSpec } from "./types.js";

export interface TimelineMarker {
  readonly markerId: string;
  readonly tick: number;
  readonly topic: string;
  readonly payload: Readonly<Record<string, string | number | boolean>>;
}

export interface ActiveCutEvaluation {
  readonly cut: CameraCutSpec;
  readonly weightFixed: number; // 0..FIXED_SCALE
}

export function validateCutSchedule(cuts: readonly CameraCutSpec[]): Result<void, CinematicsError> {
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i]!;
    const aEnd = a.startTick + Math.max(0, a.durationTicks);
    for (let j = i + 1; j < cuts.length; j++) {
      const b = cuts[j]!;
      const bEnd = b.startTick + Math.max(0, b.durationTicks);
      const overlaps = a.startTick < bEnd && b.startTick < aEnd;
      if (overlaps && a.priority === b.priority) {
        return err(
          createCinematicsError(
            "CINEMATICS_OVERLAPPING_CUT",
            `Cuts ${a.cutId} and ${b.cutId} overlap with equal priority ${a.priority}`
          )
        );
      }
    }
  }
  return ok(undefined);
}

/**
 * Selects the highest-priority active cut at the given tick and computes its blend weight.
 */
export function resolveActiveCut(cuts: readonly CameraCutSpec[], tick: number): ActiveCutEvaluation | null {
  let winner: CameraCutSpec | null = null;
  for (const cut of cuts) {
    const end = cut.startTick + Math.max(0, cut.durationTicks);
    const isActive =
      cut.kind === "hard_cut" || cut.durationTicks <= 0
        ? tick === cut.startTick
        : tick >= cut.startTick && tick <= end;
    if (!isActive) continue;
    if (winner === null || cut.priority > winner.priority) {
      winner = cut;
    }
  }
  if (winner === null) return null;
  if (winner.kind === "hard_cut" || winner.durationTicks <= 0) {
    return { cut: winner, weightFixed: FIXED_SCALE };
  }
  const elapsed = tick - winner.startTick;
  const weightFixed = Math.max(0, Math.min(FIXED_SCALE, Math.trunc((elapsed * FIXED_SCALE) / winner.durationTicks)));
  return { cut: winner, weightFixed };
}

/**
 * Returns markers crossed in the half-open tick window (prevTick, currentTick].
 */
export function collectDueMarkers(
  markers: readonly TimelineMarker[],
  prevTick: number,
  currentTick: number
): readonly TimelineMarker[] {
  return markers
    .filter((m) => m.tick > prevTick && m.tick <= currentTick)
    .sort((a, b) => a.tick - b.tick);
}
