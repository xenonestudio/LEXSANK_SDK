// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { CausalRelation, VersionVector } from "./contracts.js";

function isForbiddenKey(key: string): boolean {
  return key === "__proto__" || key === "constructor" || key === "prototype";
}

export function compareVersionVectors(a: VersionVector, b: VersionVector): CausalRelation {
  let aGreater = false;
  let bGreater = false;
  const keys = new Set<string>();
  for (const k of Object.keys(a)) {
    if (!isForbiddenKey(k)) keys.add(k);
  }
  for (const k of Object.keys(b)) {
    if (!isForbiddenKey(k)) keys.add(k);
  }

  for (const k of keys) {
    const av = Object.hasOwn(a, k) ? (a[k] ?? 0) : 0;
    const bv = Object.hasOwn(b, k) ? (b[k] ?? 0) : 0;
    if (av > bv) aGreater = true;
    else if (bv > av) bGreater = true;
    if (aGreater && bGreater) return "concurrent";
  }

  if (aGreater && !bGreater) return "after";
  if (bGreater && !aGreater) return "before";
  return "equal";
}

export function mergeVersionVectors(a: VersionVector, b: VersionVector): VersionVector {
  const out = Object.create(null) as Record<string, number>;
  for (const [k, v] of Object.entries(a)) {
    if (isForbiddenKey(k)) continue;
    out[k] = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  }
  for (const [k, v] of Object.entries(b)) {
    if (isForbiddenKey(k)) continue;
    const safe = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
    out[k] = Math.max(out[k] ?? 0, safe);
  }
  return Object.freeze(out);
}

export function incrementVersionVector(vector: VersionVector, nodeId: string): VersionVector {
  const out = Object.create(null) as Record<string, number>;
  for (const [k, v] of Object.entries(vector)) {
    if (isForbiddenKey(k)) continue;
    out[k] = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  }
  if (!isForbiddenKey(nodeId)) {
    out[nodeId] = (out[nodeId] ?? 0) + 1;
  }
  return Object.freeze(out);
}
