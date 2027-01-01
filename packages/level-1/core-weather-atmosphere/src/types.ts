// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

export const WEATHER_ATMOSPHERE_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;
export const FULL_CIRCLE_UNITS = 3_600_000 as const;
export const MAX_CLIMATE_ZONES = 256 as const;
export const MAX_ACTIVE_FRONTS = 32 as const;

export type SeasonId = "SPRING" | "SUMMER" | "AUTUMN" | "WINTER";
export type DaylightPhase = "NIGHT" | "DAWN" | "MORNING" | "NOON" | "AFTERNOON" | "DUSK";
export type CelestialEventKind =
  | "NONE"
  | "SOLAR_ECLIPSE"
  | "LUNAR_ECLIPSE"
  | "METEOR_SHOWER"
  | "SOLSTICE"
  | "EQUINOX";

export type WeatherCondition =
  | "CLEAR"
  | "PARTLY_CLOUDY"
  | "OVERCAST"
  | "FOG"
  | "DRIZZLE"
  | "RAIN"
  | "HEAVY_RAIN"
  | "THUNDERSTORM"
  | "SNOW"
  | "BLIZZARD"
  | "SANDSTORM"
  | "HEATWAVE";

export interface CelestialVector {
  readonly azimuthUnits: number;
  readonly elevationUnits: number;
  readonly irradianceScaled: number;
}

export interface AstronomicalState {
  readonly schemaVersion: typeof WEATHER_ATMOSPHERE_SCHEMA_VERSION;
  readonly worldTick: number;
  readonly dayOfYear: number;
  readonly timeOfDayUnits: number;
  readonly season: SeasonId;
  readonly daylightPhase: DaylightPhase;
  readonly sun: CelestialVector;
  readonly moon: CelestialVector & {
    readonly phaseUnits: number;
    readonly illuminationScaled: number;
  };
  readonly activeEvent: CelestialEventKind;
  readonly eventIntensityScaled: number;
}

export interface WindVector {
  readonly directionUnits: number;
  readonly speedCmPerSec: number;
  readonly gustCmPerSec: number;
}

export interface AtmosphericSnapshot {
  readonly schemaVersion: typeof WEATHER_ATMOSPHERE_SCHEMA_VERSION;
  readonly zoneId: string;
  readonly worldTick: number;
  readonly hlcTimestamp: string;
  readonly condition: WeatherCondition;
  readonly transitionProgressScaled: number;
  readonly temperatureCentiC: number;
  readonly pressurePa: number;
  readonly humidityScaled: number;
  readonly cloudCoverScaled: number;
  readonly fogDensityScaled: number;
  readonly precipitationScaled: number;
  readonly lightningScaled: number;
  readonly visibilityMeters: number;
  readonly wind: WindVector;
  readonly astronomical: AstronomicalState;
  readonly stateHashHex: string;
}
