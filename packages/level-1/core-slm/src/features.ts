// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createSlmError, type SlmError } from "./errors.js";

export interface SlmFeatureFlags {
  readonly streaming: boolean;
  readonly reasoning: boolean;
  readonly toolCalling: boolean;
  readonly structuredJson: boolean;
  readonly kvCacheReuse: boolean;
}

export interface SlmCapabilities extends SlmFeatureFlags {
  readonly adapterName: string;
  readonly adapterVersion: string;
  readonly maxContextLength: number;
}

export interface SlmFeaturePolicy {
  readonly mode: "strict" | "optional";
  readonly required: Partial<SlmFeatureFlags>;
}

export interface NegotiatedSlmFeatures {
  readonly active: SlmFeatureFlags;
  readonly degraded: readonly (keyof SlmFeatureFlags)[];
}

export const DEFAULT_SLM_FEATURE_FLAGS: SlmFeatureFlags = {
  streaming: true,
  reasoning: false,
  toolCalling: false,
  structuredJson: false,
  kvCacheReuse: false
};

export function negotiateSlmCapabilities(
  requested: SlmFeatureFlags,
  available: SlmCapabilities,
  policy: SlmFeaturePolicy = { mode: "optional", required: {} }
): Result<NegotiatedSlmFeatures, SlmError> {
  const keys: readonly (keyof SlmFeatureFlags)[] = [
    "streaming",
    "reasoning",
    "toolCalling",
    "structuredJson",
    "kvCacheReuse"
  ];
  const active: Record<keyof SlmFeatureFlags, boolean> = {
    streaming: false,
    reasoning: false,
    toolCalling: false,
    structuredJson: false,
    kvCacheReuse: false
  };
  const degraded: (keyof SlmFeatureFlags)[] = [];

  for (const key of keys) {
    if (!requested[key]) {
      active[key] = false;
      continue;
    }
    if (available[key]) {
      active[key] = true;
      continue;
    }
    if (policy.mode === "strict" || policy.required[key] === true) {
      return err(
        createSlmError(
          "SLM_UNSUPPORTED_FEATURE",
          `Required SLM feature '${key}' is not supported by adapter '${available.adapterName}'.`,
          { details: { feature: key, adapter: available.adapterName } }
        )
      );
    }
    degraded.push(key);
    active[key] = false;
  }

  return ok({ active: active as SlmFeatureFlags, degraded });
}
