// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ScoredCandidate } from "../scoring/cost-model.js";
import type { WorkloadProfile } from "../types.js";

/**
 * Builds an ordered fallback chain from ranked eligible candidates.
 * When allowCpuFallback is true, CPU backends are anchored at the tail
 * as the universal safety net unless already ranked last.
 */
export function buildFallbackChain(
  ranked: readonly ScoredCandidate[],
  selectedBackendId: string,
  workload: WorkloadProfile
): readonly string[] {
  const nonCpu: string[] = [];
  const cpus: string[] = [];

  for (const item of ranked) {
    if (item.backend.backendId === selectedBackendId) continue;
    if (item.backend.kind === "cpu" || item.backend.subLane === "m2_cpu") {
      cpus.push(item.backend.backendId);
    } else {
      nonCpu.push(item.backend.backendId);
    }
  }

  if (workload.allowCpuFallback) {
    return Object.freeze([...nonCpu, ...cpus]);
  }
  return Object.freeze(nonCpu);
}
