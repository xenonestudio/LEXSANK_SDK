// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { ConfigError, type EnvironmentResolution, type RuntimeEnvironment } from "./types.js";

const ENV_ALIASES: Readonly<Record<string, RuntimeEnvironment>> = {
  dev: "development",
  development: "development",
  test: "test",
  testing: "test",
  stage: "staging",
  staging: "staging",
  prod: "production",
  production: "production"
};

export function resolveEnvironment(
  raw: string | undefined,
  fallback: RuntimeEnvironment = "development"
): Result<EnvironmentResolution, ConfigError> {
  if (raw === undefined || raw.trim() === "") {
    return ok({
      raw,
      resolved: fallback,
      isProduction: fallback === "production",
      strictValidation: fallback === "production"
    });
  }

  const normalized = raw.trim().toLowerCase();
  const resolved = Object.hasOwn(ENV_ALIASES, normalized) ? ENV_ALIASES[normalized] : undefined;
  if (!resolved) {
    return err(
      new ConfigError(
        "CONFIG_INVALID_ENV",
        `Unknown runtime environment: ${normalized}`,
        [{ path: "environment", code: "CONFIG_INVALID_ENV", message: `Unsupported environment: ${normalized}` }]
      )
    );
  }

  return ok({
    raw,
    resolved,
    isProduction: resolved === "production",
    strictValidation: resolved === "production"
  });
}
