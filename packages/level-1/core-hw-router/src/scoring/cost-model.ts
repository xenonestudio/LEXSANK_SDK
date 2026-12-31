// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { compareLex } from "@lexsank/core-canonical";
import type {
  BackendDescriptor,
  PowerSensitivity,
  ThermalState,
  WorkloadModality,
  WorkloadProfile
} from "../types.js";

export interface ScoringWeights {
  readonly perf: number;
  readonly mem: number;
  readonly power: number;
  readonly thermal: number;
  readonly switchCost: number;
}

export interface ScoreInput {
  readonly backend: BackendDescriptor;
  readonly workload: WorkloadProfile;
  readonly availableMemoryBytes: number;
  readonly thermalState: ThermalState;
  readonly maxThroughput: number;
  readonly activeBackendId?: string;
}

const WEIGHT_PROFILES: Readonly<Record<PowerSensitivity, ScoringWeights>> = {
  strict: { perf: 0.2, mem: 0.15, power: 0.55, thermal: 0.4, switchCost: 0.15 },
  balanced: { perf: 0.4, mem: 0.2, power: 0.3, thermal: 0.3, switchCost: 0.1 },
  low: { perf: 0.65, mem: 0.2, power: 0.05, thermal: 0.25, switchCost: 0.05 }
};

const THERMAL_PENALTY: Readonly<Record<ThermalState, number>> = {
  nominal: 0,
  elevated: 0.2,
  throttled: 0.55,
  critical: 1.0,
  emergency: 1.0
};

function modalityBonus(modality: WorkloadModality, backend: BackendDescriptor): number {
  if (modality === "asr") {
    if (backend.kind === "npu" || backend.subLane === "m2_ane") return 0.25;
    if (backend.kind === "igpu" || backend.subLane === "m2_gpu") return 0.1;
    return 0;
  }
  if (modality === "slm") {
    if (backend.subLane === "m2_gpu" || backend.kind === "dgpu") return 0.25;
    if (backend.subLane === "m2_ane" || backend.kind === "npu") return 0.15;
    return 0;
  }
  if (modality === "vlm" || modality === "vision") {
    if (backend.kind === "dgpu" || backend.subLane === "m2_gpu") return 0.25;
    if (backend.kind === "igpu") return 0.12;
    return 0;
  }
  return 0;
}

export function computeBackendScore(input: ScoreInput): number {
  const weights = WEIGHT_PROFILES[input.workload.powerSensitivity];
  const denomThroughput = input.maxThroughput > 0 ? input.maxThroughput : 1;
  const normThroughput = Math.min(1, Math.max(0, input.backend.relativeThroughput / denomThroughput));

  const reqMem = input.workload.estimatedMemoryBytes > 0 ? input.workload.estimatedMemoryBytes : 1;
  const memHeadroom = Math.min(1, Math.max(0, (input.availableMemoryBytes - reqMem) / (reqMem * 2)));

  // Lower TDP yields higher efficiency score (normalized against 250W reference).
  const efficiencyScore = Math.max(0, Math.min(1, 1 - input.backend.ratedTdpWatts / 250));
  const thermalPenalty = THERMAL_PENALTY[input.thermalState];
  const migrationCost =
    input.activeBackendId !== undefined && input.activeBackendId !== input.backend.backendId ? 1 : 0;

  const base =
    weights.perf * normThroughput +
    weights.mem * memHeadroom +
    weights.power * efficiencyScore -
    weights.thermal * thermalPenalty -
    weights.switchCost * migrationCost;

  return Number((base + modalityBonus(input.workload.modality, input.backend)).toFixed(6));
}

export interface ScoredCandidate {
  readonly backend: BackendDescriptor;
  readonly score: number;
}

export function rankCandidates(candidates: readonly ScoredCandidate[]): readonly ScoredCandidate[] {
  return [...candidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.backend.priorityHint !== a.backend.priorityHint) {
      return b.backend.priorityHint - a.backend.priorityHint;
    }
    return compareLex(a.backend.backendId, b.backend.backendId);
  });
}
