// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ClockProvider } from "@lexsank/core-time";

export interface HealthTrackerOptions {
  readonly failureThreshold?: number;
  readonly windowMs?: number;
  readonly backoffScheduleMs?: readonly number[];
}

export type CircuitState = "closed" | "open" | "half_open";

interface BackendHealthEntry {
  failureTimestamps: number[];
  openUntilMs: number;
  backoffStage: number;
  halfOpenProbeInFlight: boolean;
  excludedWorkloads: Set<string>;
}

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_BACKOFF_SCHEDULE_MS: readonly number[] = [15_000, 60_000, 300_000];

export class HealthTracker {
  private readonly clock: ClockProvider;
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly backoffScheduleMs: readonly number[];
  private readonly entries = new Map<string, BackendHealthEntry>();

  public constructor(clock: ClockProvider, options?: HealthTrackerOptions) {
    this.clock = clock;
    this.failureThreshold = options?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
    this.backoffScheduleMs = options?.backoffScheduleMs ?? DEFAULT_BACKOFF_SCHEDULE_MS;
  }

  private getOrCreate(backendId: string): BackendHealthEntry {
    let entry = this.entries.get(backendId);
    if (!entry) {
      entry = {
        failureTimestamps: [],
        openUntilMs: 0,
        backoffStage: 0,
        halfOpenProbeInFlight: false,
        excludedWorkloads: new Set<string>()
      };
      this.entries.set(backendId, entry);
    }
    return entry;
  }

  public getState(backendId: string): CircuitState {
    const entry = this.entries.get(backendId);
    if (!entry || entry.openUntilMs === 0) return "closed";
    const now = this.clock.nowMs();
    if (now < entry.openUntilMs) return "open";
    return "half_open";
  }

  public isExcludedForWorkload(backendId: string, workloadId: string): boolean {
    return this.entries.get(backendId)?.excludedWorkloads.has(workloadId) ?? false;
  }

  public excludeForWorkload(backendId: string, workloadId: string): void {
    this.getOrCreate(backendId).excludedWorkloads.add(workloadId);
  }

  public canDispatch(backendId: string, workloadId: string): boolean {
    if (this.isExcludedForWorkload(backendId, workloadId)) return false;
    const state = this.getState(backendId);
    if (state === "closed") return true;
    if (state === "open") return false;
    const entry = this.getOrCreate(backendId);
    return !entry.halfOpenProbeInFlight;
  }

  public beginProbeIfHalfOpen(backendId: string): void {
    if (this.getState(backendId) === "half_open") {
      this.getOrCreate(backendId).halfOpenProbeInFlight = true;
    }
  }

  public recordSuccess(backendId: string): void {
    const entry = this.entries.get(backendId);
    if (!entry) return;
    entry.failureTimestamps = [];
    entry.openUntilMs = 0;
    entry.backoffStage = 0;
    entry.halfOpenProbeInFlight = false;
  }

  public recordHardFailure(backendId: string): CircuitState {
    const now = this.clock.nowMs();
    const entry = this.getOrCreate(backendId);
    const wasHalfOpen = entry.openUntilMs > 0 && now >= entry.openUntilMs;
    entry.halfOpenProbeInFlight = false;

    if (wasHalfOpen) {
      const stage = Math.min(entry.backoffStage + 1, this.backoffScheduleMs.length - 1);
      entry.backoffStage = stage;
      const delay = this.backoffScheduleMs[stage] ?? 300_000;
      entry.openUntilMs = now + delay;
      return "open";
    }

    const cutoff = now - this.windowMs;
    entry.failureTimestamps = entry.failureTimestamps.filter((ts) => ts >= cutoff);
    entry.failureTimestamps.push(now);

    if (entry.failureTimestamps.length >= this.failureThreshold) {
      const stage = Math.min(entry.backoffStage, this.backoffScheduleMs.length - 1);
      const delay = this.backoffScheduleMs[stage] ?? 15_000;
      entry.openUntilMs = now + delay;
      return "open";
    }
    return "closed";
  }
}
