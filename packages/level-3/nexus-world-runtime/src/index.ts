// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { FixedTickScheduler } from "@lexsank/core-net-sync";
import { TelemetryDiagnosticsService, type RealTimeDiagnosticReport } from "@lexsank/core-telemetry-diagnostics";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import { selectSimulationLod, type SimulationLod } from "@lexsank/core-vehicles";
import { WeatherAtmosphereEngine, type AtmosphericSnapshot } from "@lexsank/core-weather-atmosphere";
import { GENRE_FRAME_PROFILES, type GenreKind } from "@lexsank/core-world-frames";

export interface NexusWorldTickInput {
  readonly zoneId: string;
  readonly elapsedMs: number;
  readonly cameraDistanceToHeroMeters: number;
}

export interface NexusWorldTickOutcome {
  readonly tick: number;
  readonly ticksAdvanced: number;
  readonly tickRateHz: number;
  readonly activeLod: SimulationLod;
  readonly atmosphere: AtmosphericSnapshot;
  readonly diagnostics: RealTimeDiagnosticReport;
  readonly hlcTimestamp: string;
  readonly worldDigestHex: string;
}

export class NexusWorldRuntime {
  private readonly scheduler: FixedTickScheduler;
  private readonly weather: WeatherAtmosphereEngine;
  private readonly telemetry: TelemetryDiagnosticsService;
  private readonly tickRateHz: number;

  public constructor(
    public readonly genre: GenreKind,
    worldSeed: string,
    private readonly hlc: BoundedHlcClock,
    clock: ClockProvider
  ) {
    this.tickRateHz = GENRE_FRAME_PROFILES[genre].tickRateHz;
    this.scheduler = new FixedTickScheduler(this.tickRateHz);
    this.weather = new WeatherAtmosphereEngine(worldSeed, hlc);
    this.telemetry = new TelemetryDiagnosticsService(hlc, clock, 512);
  }

  public registerZone(zoneId: string): Result<void, { readonly code: string; readonly message: string }> {
    const res = this.weather.registerZone(zoneId);
    if (!res.ok) return err({ code: res.error.code, message: res.error.message });
    return ok(undefined);
  }

  public async step(
    input: NexusWorldTickInput,
    ctx: ExecutionContext
  ): Promise<Result<NexusWorldTickOutcome, { readonly code: string; readonly message: string }>> {
    const ticksAdvanced = Math.max(1, this.scheduler.advance(input.elapsedMs));
    const tick = this.scheduler.currentTick();
    const activeLod = selectSimulationLod(input.cameraDistanceToHeroMeters);

    const weatherRes = await this.weather.stepZone(input.zoneId, tick, ctx);
    if (!weatherRes.ok) {
      return err({ code: weatherRes.error.code, message: weatherRes.error.message });
    }

    this.telemetry.recordLatencyFixed(Math.trunc((10_000 * 1000) / Math.max(1, this.tickRateHz * 60)), {
      genre: this.genre,
      zoneId: input.zoneId,
      activeLod
    });

    const diagnostics = await this.telemetry.buildReport(
      `world-tick-${tick}`,
      { metricName: "frame_latency", targetFixed: 5_000, warningFixed: 8_000, comparator: "lte" },
      `tick=${tick} lod=${activeLod}`
    );

    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const worldDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({
        genre: this.genre,
        tick,
        activeLod,
        weatherHash: weatherRes.value.stateHashHex,
        diagnosticsDigest: diagnostics.digestHex
      })
    );

    return ok({
      tick,
      ticksAdvanced,
      tickRateHz: this.tickRateHz,
      activeLod,
      atmosphere: weatherRes.value,
      diagnostics,
      hlcTimestamp,
      worldDigestHex
    });
  }

  public dispose(): void {
    this.telemetry.dispose();
  }
}
