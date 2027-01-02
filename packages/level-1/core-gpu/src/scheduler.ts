// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { err, ok, type Result } from "@lexsank/core-kernel";
import { GpuError } from "./index.js";

export interface RenderPassNode {
  readonly passId: string;
  readonly dependsOn: readonly string[];
  readonly transientBytes: number;
}

export interface RenderPassPlan {
  readonly orderedPassIds: readonly string[];
  readonly peakTransientBytes: number;
}

/**
 * Topologically orders render passes and computes peak concurrent transient VRAM bytes.
 */
export function planRenderPasses(nodes: readonly RenderPassNode[]): Result<RenderPassPlan, GpuError> {
  const byId = new Map<string, RenderPassNode>();
  for (const n of nodes) byId.set(n.passId, n);

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const ordered: string[] = [];

  const dfs = (id: string): Result<void, GpuError> => {
    if (visited.has(id)) return ok(undefined);
    if (visiting.has(id)) {
      return err(new GpuError("GPU_DISPATCH_FAILED", `Cycle detected in render pass graph at ${id}`, 400));
    }
    const node = byId.get(id);
    if (!node) {
      return err(new GpuError("GPU_DISPATCH_FAILED", `Unknown render pass dependency: ${id}`, 400));
    }
    visiting.add(id);
    for (const dep of node.dependsOn) {
      const res = dfs(dep);
      if (!res.ok) return res;
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(id);
    return ok(undefined);
  };

  for (const n of nodes) {
    const res = dfs(n.passId);
    if (!res.ok) return res;
  }

  let peakTransientBytes = 0;
  for (const id of ordered) {
    const node = byId.get(id)!;
    if (node.transientBytes > peakTransientBytes) {
      peakTransientBytes = node.transientBytes;
    }
  }
  return ok({ orderedPassIds: ordered, peakTransientBytes });
}

/**
 * Reference temporal reprojection blend denoiser (CPU-safe, deterministic Float32Array).
 */
export function blendTemporalDenoise(
  currentFrame: Float32Array,
  historyFrame: Float32Array,
  historyWeight = 0.8
): Result<Float32Array, GpuError> {
  if (currentFrame.length !== historyFrame.length) {
    return err(new GpuError("GPU_DENOISER_FAILED", "Frame buffer length mismatch for temporal denoise", 400));
  }
  const wHist = Math.max(0, Math.min(0.95, historyWeight));
  const wCurr = 1 - wHist;
  const out = new Float32Array(currentFrame.length);
  for (let i = 0; i < currentFrame.length; i++) {
    out[i] = currentFrame[i]! * wCurr + historyFrame[i]! * wHist;
  }
  return ok(out);
}
