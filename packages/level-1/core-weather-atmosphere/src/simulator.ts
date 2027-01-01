// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";
import { createWeatherError, type WeatherAtmosphereError } from "./errors.js";
import {
  FIXED_SCALE,
  FULL_CIRCLE_UNITS,
  MAX_CLIMATE_ZONES,
  WEATHER_ATMOSPHERE_SCHEMA_VERSION,
  type AstronomicalState,
  type AtmosphericSnapshot,
  type CelestialEventKind,
  type DaylightPhase,
  type SeasonId,
  type WeatherCondition
} from "./types.js";

const CONDITION_ORDER: readonly WeatherCondition[] = [
  "CLEAR",
  "PARTLY_CLOUDY",
  "OVERCAST",
  "FOG",
  "DRIZZLE",
  "RAIN",
  "HEAVY_RAIN",
  "THUNDERSTORM",
  "SNOW",
  "BLIZZARD",
  "SANDSTORM",
  "HEATWAVE"
];

function computeDaylightPhase(timeOfDayUnits: number): DaylightPhase {
  if (timeOfDayUnits < 2_000 || timeOfDayUnits >= 9_000) return "NIGHT";
  if (timeOfDayUnits < 2_800) return "DAWN";
  if (timeOfDayUnits < 4_500) return "MORNING";
  if (timeOfDayUnits < 5_800) return "NOON";
  if (timeOfDayUnits < 8_000) return "AFTERNOON";
  return "DUSK";
}

function computeSeason(dayOfYear: number): SeasonId {
  if (dayOfYear < 90) return "SPRING";
  if (dayOfYear < 180) return "SUMMER";
  if (dayOfYear < 270) return "AUTUMN";
  return "WINTER";
}

function computeCelestialEvent(dayOfYear: number, moonPhaseUnits: number): CelestialEventKind {
  if (dayOfYear === 80 || dayOfYear === 265) return "EQUINOX";
  if (dayOfYear === 172 || dayOfYear === 355) return "SOLSTICE";
  if (dayOfYear % 120 === 0 && moonPhaseUnits < 250) return "SOLAR_ECLIPSE";
  if (dayOfYear % 95 === 0 && moonPhaseUnits > 4_750 && moonPhaseUnits < 5_250) return "LUNAR_ECLIPSE";
  return "NONE";
}

export function computeAstronomicalState(
  worldTick: number,
  ticksPerDay: number,
  daysPerYear: number
): AstronomicalState {
  const safeDayTicks = Math.max(1, ticksPerDay);
  const safeYearDays = Math.max(1, daysPerYear);
  const dayIndex = Math.trunc(worldTick / safeDayTicks);
  const dayOfYear = dayIndex % safeYearDays;
  const timeOfDayUnits = Math.trunc(((worldTick % safeDayTicks) * FIXED_SCALE) / safeDayTicks);
  const moonPhaseUnits = Math.trunc(((dayIndex % 30) * FIXED_SCALE) / 30);
  const illuminationScaled = moonPhaseUnits <= 5_000 ? moonPhaseUnits * 2 : (FIXED_SCALE - moonPhaseUnits) * 2;
  const sunAzimuth = Math.trunc((timeOfDayUnits * FULL_CIRCLE_UNITS) / FIXED_SCALE);
  const distFromNoon = Math.abs(timeOfDayUnits - 5_000);
  const sunElevation = Math.trunc(750_000 - (distFromNoon * 1_500_000) / 5_000);
  const sunIrradiance = Math.max(0, Math.min(FIXED_SCALE, Math.trunc(((sunElevation + 100_000) * FIXED_SCALE) / 850_000)));
  const activeEvent = computeCelestialEvent(dayOfYear, moonPhaseUnits);

  return {
    schemaVersion: WEATHER_ATMOSPHERE_SCHEMA_VERSION,
    worldTick,
    dayOfYear,
    timeOfDayUnits,
    season: computeSeason(dayOfYear),
    daylightPhase: computeDaylightPhase(timeOfDayUnits),
    sun: { azimuthUnits: sunAzimuth, elevationUnits: sunElevation, irradianceScaled: sunIrradiance },
    moon: {
      azimuthUnits: (sunAzimuth + FULL_CIRCLE_UNITS / 2) % FULL_CIRCLE_UNITS,
      elevationUnits: -sunElevation,
      irradianceScaled: Math.trunc(illuminationScaled / 10),
      phaseUnits: moonPhaseUnits,
      illuminationScaled
    },
    activeEvent,
    eventIntensityScaled: activeEvent === "NONE" ? 0 : FIXED_SCALE
  };
}

export class WeatherAtmosphereEngine {
  private lastTick = -1;
  private readonly zones = new Map<string, { condition: WeatherCondition; lastChangeTick: number }>();

  constructor(
    private readonly worldSeed: string,
    private readonly hlc: BoundedHlcClock,
    private readonly ticksPerDay = 1_200,
    private readonly daysPerYear = 360,
    private readonly minDwellTicks = 10
  ) {}

  registerZone(zoneId: string, initialCondition: WeatherCondition = "CLEAR"): Result<void, WeatherAtmosphereError> {
    if (zoneId.trim().length === 0) {
      return err(createWeatherError("WEATHER_INVALID_ZONE", "zoneId cannot be empty"));
    }
    if (this.zones.size >= MAX_CLIMATE_ZONES && !this.zones.has(zoneId)) {
      return err(createWeatherError("WEATHER_LIMIT_EXCEEDED", "Maximum climate zones reached"));
    }
    this.zones.set(zoneId, { condition: initialCondition, lastChangeTick: 0 });
    return ok(undefined);
  }

  async stepZone(
    zoneId: string,
    worldTick: number,
    ctx: ExecutionContext
  ): Promise<Result<AtmosphericSnapshot, WeatherAtmosphereError>> {
    if (ctx.signal?.aborted) {
      return err(createWeatherError("WEATHER_ABORTED", "Weather step aborted"));
    }
    if (!Number.isInteger(worldTick) || worldTick <= this.lastTick) {
      return err(createWeatherError("WEATHER_TICK_OUT_OF_ORDER", `Tick ${worldTick} must be > ${this.lastTick}`));
    }
    const zone = this.zones.get(zoneId);
    if (zone === undefined) {
      return err(createWeatherError("WEATHER_INVALID_ZONE", `Unknown zone ${zoneId}`));
    }

    const rollHex = await digestHex("SHA-256", `${this.worldSeed}:${zoneId}:${worldTick}`);
    const roll = Number.parseInt(rollHex.slice(0, 8), 16) % 100;
    if (worldTick - zone.lastChangeTick >= this.minDwellTicks && roll < 25) {
      const nextIdx = (CONDITION_ORDER.indexOf(zone.condition) + 1 + (roll % 3)) % CONDITION_ORDER.length;
      zone.condition = CONDITION_ORDER[nextIdx]!;
      zone.lastChangeTick = worldTick;
    }

    const astronomical = computeAstronomicalState(worldTick, this.ticksPerDay, this.daysPerYear);
    const isWet = zone.condition === "RAIN" || zone.condition === "HEAVY_RAIN" || zone.condition === "THUNDERSTORM" || zone.condition === "DRIZZLE";
    const isStorm = zone.condition === "THUNDERSTORM" || zone.condition === "BLIZZARD" || zone.condition === "SANDSTORM";
    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const baseSnapshot = {
      schemaVersion: WEATHER_ATMOSPHERE_SCHEMA_VERSION,
      zoneId,
      worldTick,
      hlcTimestamp,
      condition: zone.condition,
      transitionProgressScaled: FIXED_SCALE,
      temperatureCentiC: zone.condition === "HEATWAVE" ? 3_800 : zone.condition === "SNOW" || zone.condition === "BLIZZARD" ? -400 : 2_100,
      pressurePa: isStorm ? 99_400 : isWet ? 100_600 : 101_325,
      humidityScaled: isWet ? 8_500 : zone.condition === "FOG" ? 9_500 : 4_500,
      cloudCoverScaled: zone.condition === "CLEAR" ? 500 : isWet || isStorm ? 9_000 : 4_500,
      fogDensityScaled: zone.condition === "FOG" ? 8_500 : isStorm ? 4_000 : 200,
      precipitationScaled: zone.condition === "HEAVY_RAIN" || zone.condition === "THUNDERSTORM" ? 9_000 : isWet ? 5_000 : 0,
      lightningScaled: zone.condition === "THUNDERSTORM" ? 7_500 : 0,
      visibilityMeters: zone.condition === "FOG" ? 120 : isStorm ? 300 : isWet ? 1_200 : 12_000,
      wind: {
        directionUnits: (worldTick * 1_500) % FULL_CIRCLE_UNITS,
        speedCmPerSec: isStorm ? 1_800 : isWet ? 700 : 250,
        gustCmPerSec: isStorm ? 2_900 : isWet ? 1_100 : 400
      },
      astronomical
    };

    const stateHashHex = await digestHex("SHA-256", canonicalJson(baseSnapshot));
    this.lastTick = worldTick;
    return ok({ ...baseSnapshot, stateHashHex });
  }
}
