// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { err, ok, type Result } from "@lexsank/core-kernel";

export const FIXED_SCALE = 10_000 as const;

export interface FixedVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FixedAabb {
  readonly min: FixedVec3;
  readonly max: FixedVec3;
}

export interface FixedSphere {
  readonly center: FixedVec3;
  readonly radiusFp: number;
}

export interface RaycastHit {
  readonly hit: boolean;
  readonly distanceFp: number;
}

export function aabbOverlaps(a: FixedAabb, b: FixedAabb): boolean {
  return (
    a.min.x <= b.max.x &&
    a.max.x >= b.min.x &&
    a.min.y <= b.max.y &&
    a.max.y >= b.min.y &&
    a.min.z <= b.max.z &&
    a.max.z >= b.min.z
  );
}

export function sphereOverlaps(a: FixedSphere, b: FixedSphere): boolean {
  const dx = a.center.x - b.center.x;
  const dy = a.center.y - b.center.y;
  const dz = a.center.z - b.center.z;
  const rSum = Math.max(0, a.radiusFp) + Math.max(0, b.radiusFp);
  return dx * dx + dy * dy + dz * dz <= rSum * rSum;
}

export function raycastAabbFp(
  origin: FixedVec3,
  dir: FixedVec3,
  box: FixedAabb
): Result<RaycastHit, { readonly code: "INVALID_RAY"; readonly message: string }> {
  if (dir.x === 0 && dir.y === 0 && dir.z === 0) {
    return err({ code: "INVALID_RAY", message: "Ray direction cannot be zero vector" });
  }
  let tMin = 0;
  let tMax = Number.MAX_SAFE_INTEGER;

  const axes: readonly [number, number, number, number][] = [
    [origin.x, dir.x, box.min.x, box.max.x],
    [origin.y, dir.y, box.min.y, box.max.y],
    [origin.z, dir.z, box.min.z, box.max.z]
  ];

  for (const [o, d, bMin, bMax] of axes) {
    if (d === 0) {
      if (o < bMin || o > bMax) return ok({ hit: false, distanceFp: 0 });
      continue;
    }
    let t1 = Math.trunc(((bMin - o) * FIXED_SCALE) / d);
    let t2 = Math.trunc(((bMax - o) * FIXED_SCALE) / d);
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return ok({ hit: false, distanceFp: 0 });
  }
  return ok({ hit: true, distanceFp: tMin });
}
