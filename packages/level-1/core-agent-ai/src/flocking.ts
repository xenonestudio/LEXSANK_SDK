// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import type { Vec2 } from "./types.js";

export interface FlockNeighbor {
  readonly position: Vec2;
  readonly velocity: Vec2;
}

export interface FlockingWeights {
  readonly separation: number;
  readonly alignment: number;
  readonly cohesion: number;
}

export const DEFAULT_FLOCKING_WEIGHTS: FlockingWeights = {
  separation: 1.5,
  alignment: 0.75,
  cohesion: 0.5
};

/**
 * Computes combined separation, alignment, and cohesion steering vector for a crowd agent.
 */
export function computeFlockingVector(
  position: Vec2,
  neighbors: readonly FlockNeighbor[],
  neighborRadius: number,
  separationRadius: number,
  weights: FlockingWeights = DEFAULT_FLOCKING_WEIGHTS
): Vec2 {
  let sepX = 0, sepZ = 0;
  let aliX = 0, aliZ = 0;
  let cohX = 0, cohZ = 0;
  let count = 0;
  const rSq = Math.max(0.01, neighborRadius * neighborRadius);
  const sSq = Math.max(0.01, separationRadius * separationRadius);

  for (const n of neighbors) {
    const dx = n.position.x - position.x;
    const dz = n.position.z - position.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < 1e-6 || dSq > rSq) continue;
    count++;
    aliX += n.velocity.x;
    aliZ += n.velocity.z;
    cohX += n.position.x;
    cohZ += n.position.z;
    if (dSq < sSq) {
      const dist = Math.sqrt(dSq);
      const w = (separationRadius - dist) / separationRadius;
      sepX -= (dx / dist) * w;
      sepZ -= (dz / dist) * w;
    }
  }

  if (count === 0) return { x: 0, z: 0 };
  aliX /= count;
  aliZ /= count;
  cohX = cohX / count - position.x;
  cohZ = cohZ / count - position.z;

  const rx = sepX * weights.separation + aliX * weights.alignment + cohX * weights.cohesion;
  const rz = sepZ * weights.separation + aliZ * weights.alignment + cohZ * weights.cohesion;
  const len = Math.hypot(rx, rz);
  return len > 1e-6 ? { x: rx / len, z: rz / len } : { x: 0, z: 0 };
}

/**
 * Tracks per-chunk flow-field cost revisions for partial dirty-region rebuilds.
 */
export class ChunkedFlowRevisionTracker {
  private readonly revisions = new Map<string, number>();
  private readonly dirty = new Set<string>();

  public getRevision(chunkId: string): number {
    return this.revisions.get(chunkId) ?? 0;
  }

  public markDirty(chunkId: string): number {
    const next = this.getRevision(chunkId) + 1;
    this.revisions.set(chunkId, next);
    this.dirty.add(chunkId);
    return next;
  }

  public drainDirtyChunks(): readonly string[] {
    const out = Array.from(this.dirty);
    this.dirty.clear();
    return out;
  }
}
