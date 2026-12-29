// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { ConfigError, type ConfigIssue, type ConfigLayer } from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function scanAndMerge(
  target: Record<string, unknown>,
  source: Readonly<Record<string, unknown>>,
  sourceId: string,
  prefix: string,
  issues: ConfigIssue[]
): void {
  for (const key of Object.keys(source)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (FORBIDDEN_KEYS.has(key)) {
      issues.push({
        path,
        code: "CONFIG_FORBIDDEN_KEY",
        message: `Forbidden key detected: ${key}`,
        sourceId
      });
      continue;
    }

    const incoming = source[key];
    const existing = target[key];

    if (isPlainObject(incoming)) {
      const nextObj: Record<string, unknown> = isPlainObject(existing) ? { ...existing } : {};
      scanAndMerge(nextObj, incoming, sourceId, path, issues);
      target[key] = nextObj;
    } else if (Array.isArray(incoming)) {
      target[key] = incoming.slice();
    } else {
      target[key] = incoming;
    }
  }
}

export function mergeConfigLayers(
  layers: readonly ConfigLayer[]
): Result<{ readonly merged: Record<string, unknown>; readonly sources: readonly string[] }, ConfigError> {
  const ordered = [...layers].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.sourceId === b.sourceId) return 0;
    return a.sourceId < b.sourceId ? -1 : 1;
  });

  const merged: Record<string, unknown> = {};
  const issues: ConfigIssue[] = [];
  const sources: string[] = [];

  for (const layer of ordered) {
    sources.push(layer.sourceId);
    scanAndMerge(merged, layer.data, layer.sourceId, "", issues);
  }

  if (issues.length > 0) {
    return err(new ConfigError("CONFIG_FORBIDDEN_KEY", "Config merge rejected forbidden keys", issues));
  }

  return ok({ merged, sources });
}
