// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { scanAndRedactString } from "@lexsank/core-canonical";

export type WeatherAtmosphereErrorCode =
  | "WEATHER_INVALID_CONFIG"
  | "WEATHER_INVALID_ZONE"
  | "WEATHER_INVALID_TRANSITION"
  | "WEATHER_TICK_OUT_OF_ORDER"
  | "WEATHER_SCHEMA_MISMATCH"
  | "WEATHER_ABORTED"
  | "WEATHER_STORAGE_FAILED"
  | "WEATHER_SYNC_FAILED"
  | "WEATHER_LIMIT_EXCEEDED";

export interface WeatherAtmosphereError {
  readonly code: WeatherAtmosphereErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

export function createWeatherError(
  code: WeatherAtmosphereErrorCode,
  message: string,
  details?: Readonly<Record<string, string | number | boolean>>
): WeatherAtmosphereError {
  const safeMessage = scanAndRedactString(message);
  return details !== undefined
    ? { code, message: safeMessage, details }
    : { code, message: safeMessage };
}
