// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { PatternIndex } from "@lexsank/core-patterns";
import type { ConfigFieldSpec, ConfigSchema } from "./types.js";

const REDACTED = "[REDACTED]";

function redactBySpec(
  value: unknown,
  spec: ConfigFieldSpec | undefined,
  path: string,
  patternIndex: PatternIndex<boolean> | undefined
): unknown {
  if (spec?.secret) return REDACTED;
  if (patternIndex && path && patternIndex.match(path).length > 0) return REDACTED;

  if (value === null || typeof value !== "object") return value;

  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      redactBySpec(item, spec?.itemSpec, `${path}[${idx}]`, patternIndex)
    );
  }

  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const childPath = path ? `${path}.${key}` : key;
    const childSpec = spec?.properties?.[key];
    out[key] = redactBySpec(child, childSpec, childPath, patternIndex);
  }
  return out;
}

export function redactConfig<T extends Record<string, unknown>>(
  value: Readonly<T>,
  schema: ConfigSchema<T>,
  extraSecretPatterns?: readonly string[]
): Readonly<Record<string, unknown>> {
  let patternIndex: PatternIndex<boolean> | undefined;
  if (extraSecretPatterns && extraSecretPatterns.length > 0) {
    patternIndex = new PatternIndex<boolean>(".");
    for (const pat of extraSecretPatterns) {
      patternIndex.add(pat, true);
    }
  }

  const firstPass: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const spec = schema[key as keyof T] as ConfigFieldSpec | undefined;
    firstPass[key] = redactBySpec(child, spec, key, patternIndex);
  }

  return Object.freeze(redactObject(firstPass));
}
