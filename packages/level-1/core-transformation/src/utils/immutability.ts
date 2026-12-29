// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "../types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function safeClone<T>(value: T, seen = new WeakSet<object>()): Result<T> {
  if (value === null || typeof value !== "object") {
    return ok(value);
  }
  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return err({
      code: "CIRCULAR_REFERENCE",
      stage: "immutability",
      message: "Circular reference detected during safeClone",
      severity: "FATAL"
    });
  }
  seen.add(obj);

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const cloned = safeClone(item, seen);
      if (!cloned.ok) return cloned;
      out.push(cloned.value);
    }
    seen.delete(obj);
    return ok(out as unknown as T);
  }

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) {
      seen.delete(obj);
      return err({
        code: "FORBIDDEN_KEY",
        stage: "immutability",
        message: `Forbidden key detected: ${key}`,
        path: [key],
        severity: "FATAL"
      });
    }
    const child = (value as Record<string, unknown>)[key];
    const cloned = safeClone(child, seen);
    if (!cloned.ok) {
      seen.delete(obj);
      return cloned;
    }
    out[key] = cloned.value;
  }
  seen.delete(obj);
  return ok(out as T);
}

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): Readonly<T> {
  if (value === null || typeof value !== "object") return value;
  const obj = value as unknown as object;
  if (seen.has(obj)) return value;
  seen.add(obj);
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item, seen);
    }
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key], seen);
    }
  }
  return value;
}
