// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createWeatherError, type WeatherAtmosphereError } from "./errors.js";
import { FIXED_SCALE, MAX_ACTIVE_FRONTS, type AtmosphericSnapshot } from "./types.js";

export type WeatherFrontKind = "cold" | "warm" | "storm" | "dust";

export interface WeatherFront {
  readonly frontId: string;
  readonly kind: WeatherFrontKind;
  readonly centerX: number;
  readonly centerZ: number;
  readonly radiusMeters: number;
  readonly velocityX: number;
  readonly velocityZ: number;
  readonly intensityScaled: number; // 0..FIXED_SCALE
  readonly pressureDeltaPa: number;
}

export class WeatherFrontSimulator {
  private readonly fronts = new Map<string, WeatherFront>();

  public upsertFront(front: WeatherFront): Result<void, WeatherAtmosphereError> {
    if (!this.fronts.has(front.frontId) && this.fronts.size >= MAX_ACTIVE_FRONTS) {
      return err(createWeatherError("WEATHER_LIMIT_EXCEEDED", `Maximum active fronts (${MAX_ACTIVE_FRONTS}) reached`));
    }
    this.fronts.set(front.frontId, front);
    return ok(undefined);
  }

  public removeFront(frontId: string): boolean {
    return this.fronts.delete(frontId);
  }

  public stepFronts(dtSeconds: number): readonly WeatherFront[] {
    const dt = Math.max(0, Math.trunc(dtSeconds));
    const out: WeatherFront[] = [];
    for (const [id, f] of this.fronts.entries()) {
      const moved: WeatherFront = {
        ...f,
        centerX: f.centerX + f.velocityX * dt,
        centerZ: f.centerZ + f.velocityZ * dt
      };
      this.fronts.set(id, moved);
      out.push(moved);
    }
    return out;
  }

  /**
   * Computes net barometric pressure delta (Pa) at a world coordinate from active fronts.
   */
  public samplePressureDeltaPa(x: number, z: number): number {
    let delta = 0;
    for (const f of this.fronts.values()) {
      const dist = Math.hypot(x - f.centerX, z - f.centerZ);
      if (dist >= f.radiusMeters || f.radiusMeters <= 0) continue;
      const influence = Math.trunc(((f.radiusMeters - dist) * FIXED_SCALE) / f.radiusMeters);
      delta += Math.trunc((f.pressureDeltaPa * influence * f.intensityScaled) / (FIXED_SCALE * FIXED_SCALE));
    }
    return delta;
  }
}

function lerpInt(a: number, b: number, tFp: number): number {
  const t = Math.max(0, Math.min(FIXED_SCALE, Math.trunc(tFp)));
  return Math.trunc(a + ((b - a) * t) / FIXED_SCALE);
}

/**
 * Deterministic fixed-point microclimate interpolation between two atmospheric snapshots.
 */
export function interpolateMicroclimate(
  from: AtmosphericSnapshot,
  to: AtmosphericSnapshot,
  progressFp: number
): Pick<
  AtmosphericSnapshot,
  | "temperatureCentiC"
  | "pressurePa"
  | "humidityScaled"
  | "cloudCoverScaled"
  | "fogDensityScaled"
  | "precipitationScaled"
  | "visibilityMeters"
> {
  return {
    temperatureCentiC: lerpInt(from.temperatureCentiC, to.temperatureCentiC, progressFp),
    pressurePa: lerpInt(from.pressurePa, to.pressurePa, progressFp),
    humidityScaled: lerpInt(from.humidityScaled, to.humidityScaled, progressFp),
    cloudCoverScaled: lerpInt(from.cloudCoverScaled, to.cloudCoverScaled, progressFp),
    fogDensityScaled: lerpInt(from.fogDensityScaled, to.fogDensityScaled, progressFp),
    precipitationScaled: lerpInt(from.precipitationScaled, to.precipitationScaled, progressFp),
    visibilityMeters: lerpInt(from.visibilityMeters, to.visibilityMeters, progressFp)
  };
}
