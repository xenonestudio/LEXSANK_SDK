// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { LruTtlCache, digestHex, zeroize } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { createAgentAiError, type AgentAiError } from "./errors.js";
import type { Vec2 } from "./types.js";

export const IMPASSABLE_COST = 255 as const;

export interface FlowFieldResult {
  readonly width: number;
  readonly height: number;
  readonly integration: Uint32Array;
  readonly vectors: Float32Array; // interleaved dx, dz
}

const CARDINAL_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];

export function buildFlowField(
  width: number,
  height: number,
  costs: Uint8Array,
  goalCellId: number,
  maxIterations: number
): Result<FlowFieldResult, AgentAiError> {
  const total = width * height;
  if (width <= 0 || height <= 0 || costs.length !== total) {
    return err(createAgentAiError("AGENT_AI_INVALID_GRID", "Invalid flow grid dimensions"));
  }
  if (!Number.isInteger(goalCellId) || goalCellId < 0 || goalCellId >= total) {
    return err(createAgentAiError("AGENT_AI_INVALID_GRID", "Goal cell out of bounds"));
  }

  const integration = new Uint32Array(total);
  integration.fill(0xffff_ffff);
  integration[goalCellId] = 0;

  const queue: number[] = [goalCellId];
  let head = 0;
  let iterations = 0;

  while (head < queue.length) {
    if (iterations >= maxIterations) {
      zeroize(new Uint8Array(integration.buffer));
      return err(createAgentAiError("AGENT_AI_BUDGET_EXCEEDED", "Flow field iteration budget exceeded"));
    }
    iterations++;
    const current = queue[head++]!;
    const cx = current % width;
    const cz = (current - cx) / width;
    const curCost = integration[current]!;

    for (const [dx, dz] of CARDINAL_DIRS) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= width || nz < 0 || nz >= height) continue;
      const nIdx = nz * width + nx;
      const stepCost = costs[nIdx]!;
      if (stepCost >= IMPASSABLE_COST) continue;
      const candidate = curCost + Math.max(1, stepCost);
      if (candidate < integration[nIdx]!) {
        integration[nIdx] = candidate;
        queue.push(nIdx);
      }
    }
  }

  const vectors = new Float32Array(total * 2);
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const idx = z * width + x;
      if (costs[idx]! >= IMPASSABLE_COST || integration[idx] === 0xffff_ffff) continue;
      let bestCost = integration[idx]!;
      let bestDx = 0;
      let bestDz = 0;
      for (const [dx, dz] of CARDINAL_DIRS) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nx >= width || nz < 0 || nz >= height) continue;
        const nIdx = nz * width + nx;
        const c = integration[nIdx]!;
        if (c < bestCost) {
          bestCost = c;
          bestDx = dx;
          bestDz = dz;
        }
      }
      const len = Math.hypot(bestDx, bestDz);
      if (len > 0) {
        vectors[idx * 2] = bestDx / len;
        vectors[idx * 2 + 1] = bestDz / len;
      }
    }
  }

  return ok({ width, height, integration, vectors });
}

export function sampleFlowVectorBilinear(field: FlowFieldResult, x: number, z: number): Vec2 {
  const maxX = field.width - 1;
  const maxZ = field.height - 1;
  const cx = Math.max(0, Math.min(maxX, x));
  const cz = Math.max(0, Math.min(maxZ, z));
  const x0 = Math.floor(cx);
  const z0 = Math.floor(cz);
  const x1 = Math.min(maxX, x0 + 1);
  const z1 = Math.min(maxZ, z0 + 1);
  const fx = cx - x0;
  const fz = cz - z0;

  const getVec = (gx: number, gz: number): Vec2 => {
    const i = (gz * field.width + gx) * 2;
    return { x: field.vectors[i] ?? 0, z: field.vectors[i + 1] ?? 0 };
  };

  const v00 = getVec(x0, z0);
  const v10 = getVec(x1, z0);
  const v01 = getVec(x0, z1);
  const v11 = getVec(x1, z1);

  const rx = (v00.x * (1 - fx) + v10.x * fx) * (1 - fz) + (v01.x * (1 - fx) + v11.x * fx) * fz;
  const rz = (v00.z * (1 - fx) + v10.z * fx) * (1 - fz) + (v01.z * (1 - fx) + v11.z * fx) * fz;
  const len = Math.hypot(rx, rz);
  return len > 1e-6 ? { x: rx / len, z: rz / len } : { x: 0, z: 0 };
}

export class FlowFieldCache {
  private readonly cache: LruTtlCache<FlowFieldResult>;

  constructor(maxEntries: number, ttlMs: number, clock: ClockProvider) {
    this.cache = new LruTtlCache<FlowFieldResult>({ maxEntries, defaultTtlMs: ttlMs, clock });
  }

  async makeKey(chunkId: string, goalCellId: number, costRevision: number): Promise<string> {
    return digestHex("SHA-256", canonicalJson({ chunkId, goalCellId, costRevision }));
  }

  get(key: string): FlowFieldResult | undefined {
    return this.cache.get(key);
  }

  set(key: string, value: FlowFieldResult): void {
    this.cache.set(key, value);
  }

  clear(): void {
    this.cache.clear();
  }
}

export function disposeFlowField(field: FlowFieldResult): void {
  zeroize(new Uint8Array(field.integration.buffer));
  zeroize(new Uint8Array(field.vectors.buffer));
}

export async function getOrBuildFlowField(
  cache: FlowFieldCache,
  chunkId: string,
  width: number,
  height: number,
  costs: Uint8Array,
  costRevision: number,
  goalCellId: number,
  maxIterations: number,
  ctx: ExecutionContext
): Promise<Result<FlowFieldResult, AgentAiError>> {
  if (ctx.signal?.aborted) {
    return err(createAgentAiError("AGENT_AI_ABORTED", "Flow build aborted"));
  }
  const key = await cache.makeKey(chunkId, goalCellId, costRevision);
  const hit = cache.get(key);
  if (hit !== undefined) return ok(hit);
  const built = buildFlowField(width, height, costs, goalCellId, maxIterations);
  if (!built.ok) return built;
  cache.set(key, built.value);
  return built;
}
