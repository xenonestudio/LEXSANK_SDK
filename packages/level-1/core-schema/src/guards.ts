// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { SchemaLimits } from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const DEFAULT_SCHEMA_LIMITS: SchemaLimits = {
  maxDepth: 32,
  maxNodes: 10_000,
  maxArrayLength: 1_000,
  maxStringLength: 100_000,
  maxKeys: 500
};

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_KEYS.has(key);
}

export function resolveLimits(partial?: Partial<SchemaLimits>): SchemaLimits {
  return {
    maxDepth: partial?.maxDepth ?? DEFAULT_SCHEMA_LIMITS.maxDepth,
    maxNodes: partial?.maxNodes ?? DEFAULT_SCHEMA_LIMITS.maxNodes,
    maxArrayLength: partial?.maxArrayLength ?? DEFAULT_SCHEMA_LIMITS.maxArrayLength,
    maxStringLength: partial?.maxStringLength ?? DEFAULT_SCHEMA_LIMITS.maxStringLength,
    maxKeys: partial?.maxKeys ?? DEFAULT_SCHEMA_LIMITS.maxKeys
  };
}
