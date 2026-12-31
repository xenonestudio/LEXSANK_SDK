// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createAsrError, type AsrError } from "./errors.js";
import type { AsrCapabilities, AsrFeatureFlags, AsrFeaturePolicy } from "./types.js";

export const DEFAULT_ASR_FEATURE_FLAGS: AsrFeatureFlags = {
  streaming: true,
  secondPass: false,
  wordTimestamps: false,
  vad: false,
  languageId: false
};

export interface NegotiatedFeatures {
  readonly active: AsrFeatureFlags;
  readonly degraded: readonly (keyof AsrFeatureFlags)[];
}

export function negotiateCapabilities(
  requested: AsrFeatureFlags,
  available: AsrCapabilities,
  policy: AsrFeaturePolicy = { mode: "optional", required: {} }
): Result<NegotiatedFeatures, AsrError> {
  const keys: readonly (keyof AsrFeatureFlags)[] = [
    "streaming",
    "secondPass",
    "wordTimestamps",
    "vad",
    "languageId"
  ];

  const active: Record<keyof AsrFeatureFlags, boolean> = {
    streaming: false,
    secondPass: false,
    wordTimestamps: false,
    vad: false,
    languageId: false
  };
  const degraded: (keyof AsrFeatureFlags)[] = [];

  for (const key of keys) {
    if (!requested[key]) {
      active[key] = false;
      continue;
    }
    if (available[key]) {
      active[key] = true;
      continue;
    }
    const isRequired = policy.mode === "strict" || policy.required[key] === true;
    if (isRequired) {
      return err(
        createAsrError(
          "ASR_UNSUPPORTED_FEATURE",
          `Required ASR feature '${key}' is not supported by adapter '${available.adapterName}'.`,
          { details: { feature: key, adapter: available.adapterName } }
        )
      );
    }
    degraded.push(key);
    active[key] = false;
  }

  return ok({ active: active as AsrFeatureFlags, degraded });
}
