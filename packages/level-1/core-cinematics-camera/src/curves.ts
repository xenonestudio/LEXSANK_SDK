// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { FIXED_SCALE, type FixedQuat, type FixedVec3 } from "./types.js";

function clampT(tFp: number): number {
  return Math.max(0, Math.min(FIXED_SCALE, Math.trunc(tFp)));
}

/**
 * Evaluates a cubic Bezier curve in fixed-point (tFp in 0..FIXED_SCALE).
 */
export function evaluateCubicBezierVec3(
  p0: FixedVec3,
  p1: FixedVec3,
  p2: FixedVec3,
  p3: FixedVec3,
  tFp: number
): FixedVec3 {
  const t = clampT(tFp) / FIXED_SCALE;
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return {
    x: Math.trunc(p0.x * b0 + p1.x * b1 + p2.x * b2 + p3.x * b3),
    y: Math.trunc(p0.y * b0 + p1.y * b1 + p2.y * b2 + p3.y * b3),
    z: Math.trunc(p0.z * b0 + p1.z * b1 + p2.z * b2 + p3.z * b3)
  };
}

/**
 * Evaluates a Catmull-Rom spline segment between p1 and p2 (tFp in 0..FIXED_SCALE).
 */
export function evaluateCatmullRomVec3(
  p0: FixedVec3,
  p1: FixedVec3,
  p2: FixedVec3,
  p3: FixedVec3,
  tFp: number
): FixedVec3 {
  const t = clampT(tFp) / FIXED_SCALE;
  const t2 = t * t;
  const t3 = t2 * t;
  const calc = (a: number, b: number, c: number, d: number): number =>
    Math.trunc(
      0.5 *
        (2 * b +
          (-a + c) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (-a + 3 * b - 3 * c + d) * t3)
    );
  return {
    x: calc(p0.x, p1.x, p2.x, p3.x),
    y: calc(p0.y, p1.y, p2.y, p3.y),
    z: calc(p0.z, p1.z, p2.z, p3.z)
  };
}

/**
 * Deterministic shortest-path quaternion SLERP returning a normalized FixedQuat.
 */
export function slerpFixedQuat(a: FixedQuat, b: FixedQuat, tFp: number): FixedQuat {
  const t = clampT(tFp) / FIXED_SCALE;
  const inv = 1 / FIXED_SCALE;
  let ax = a.x * inv, ay = a.y * inv, az = a.z * inv, aw = a.w * inv;
  let bx = b.x * inv, by = b.y * inv, bz = b.z * inv, bw = b.w * inv;

  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  let rx: number, ry: number, rz: number, rw: number;
  if (dot > 0.9995) {
    rx = ax + (bx - ax) * t;
    ry = ay + (by - ay) * t;
    rz = az + (bz - az) * t;
    rw = aw + (bw - aw) * t;
  } else {
    const theta0 = Math.acos(Math.min(1, dot));
    const sinTheta0 = Math.sin(theta0);
    const theta = theta0 * t;
    const s0 = Math.sin(theta0 - theta) / sinTheta0;
    const s1 = Math.sin(theta) / sinTheta0;
    rx = ax * s0 + bx * s1;
    ry = ay * s0 + by * s1;
    rz = az * s0 + bz * s1;
    rw = aw * s0 + bw * s1;
  }

  const len = Math.hypot(rx, ry, rz, rw) || 1;
  return {
    x: Math.trunc((rx / len) * FIXED_SCALE),
    y: Math.trunc((ry / len) * FIXED_SCALE),
    z: Math.trunc((rz / len) * FIXED_SCALE),
    w: Math.trunc((rw / len) * FIXED_SCALE)
  };
}
