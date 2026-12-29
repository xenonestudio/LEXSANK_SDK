// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { resolveEnvironment } from "./env-resolver.js";
import { mergeConfigLayers } from "./merge.js";
import { redactConfig } from "./redactor.js";
import {
  ConfigError,
  type ConfigLayer,
  type ConfigSchema,
  type ConfigSource,
  type ResolvedConfig,
  type RuntimeEnvironment
} from "./types.js";
import { validateAndCoerceConfig } from "./validator.js";

export interface LoadConfigOptions<T extends Record<string, unknown>> {
  readonly schema: ConfigSchema<T>;
  readonly sources: readonly ConfigSource[];
  readonly environment?: string;
  readonly fallbackEnvironment?: RuntimeEnvironment;
  readonly clock?: ClockProvider;
  readonly context?: ExecutionContext;
  readonly computeDigest?: boolean;
  readonly extraSecretPatterns?: readonly string[];
}

export async function loadConfig<T extends Record<string, unknown>>(
  options: LoadConfigOptions<T>
): Promise<Result<ResolvedConfig<T>, ConfigError>> {
  if (options.context?.signal?.aborted) {
    return err(new ConfigError("CONFIG_SOURCE_FAILED", "Config load aborted by signal", [], 499));
  }

  const envRes = resolveEnvironment(options.environment, options.fallbackEnvironment ?? "development");
  if (!envRes.ok) return envRes;

  const layers: ConfigLayer[] = [];
  for (const source of options.sources) {
    if (options.context?.signal?.aborted) {
      return err(new ConfigError("CONFIG_SOURCE_FAILED", "Config load aborted by signal", [], 499));
    }
    const loaded = await source.load(options.context);
    if (!loaded.ok) return loaded;
    layers.push(loaded.value);
  }

  const mergedRes = mergeConfigLayers(layers);
  if (!mergedRes.ok) return mergedRes;

  const validatedRes = validateAndCoerceConfig(mergedRes.value.merged, options.schema);
  if (!validatedRes.ok) return validatedRes;

  const clock = options.clock ?? new SystemClock();
  const loadedAtMs = clock.nowMs();
  const digest = options.computeDigest
    ? await digestHex("SHA-256", canonicalJson(validatedRes.value))
    : undefined;

  const resolved: ResolvedConfig<T> = {
    value: validatedRes.value,
    environment: envRes.value,
    loadedAtMs,
    sources: Object.freeze([...mergedRes.value.sources]),
    ...(digest !== undefined ? { digestHex: digest } : {}),
    toRedacted: () => redactConfig(validatedRes.value, options.schema, options.extraSecretPatterns)
  };

  return ok(resolved);
}
