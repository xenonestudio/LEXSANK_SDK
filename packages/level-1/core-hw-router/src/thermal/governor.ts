// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { ClockProvider } from "@lexsank/core-time";
import type { BackendClass, ThermalSnapshot, ThermalState } from "../types.js";

export interface ThermalThreshold {
  readonly elevatedCoreC: number;
  readonly throttledCoreC: number;
  readonly criticalCoreC: number;
  readonly hysteresisCoreC: number;
  readonly elevatedSkinC?: number;
  readonly throttledSkinC?: number;
  readonly criticalSkinC?: number;
  readonly hysteresisSkinC?: number;
}

export const DEFAULT_THERMAL_THRESHOLDS: Readonly<Record<BackendClass, ThermalThreshold>> = {
  dgpu: { elevatedCoreC: 75, throttledCoreC: 83, criticalCoreC: 90, hysteresisCoreC: 6 },
  igpu: { elevatedCoreC: 72, throttledCoreC: 80, criticalCoreC: 88, hysteresisCoreC: 6 },
  apple_m2: {
    elevatedCoreC: 75,
    throttledCoreC: 85,
    criticalCoreC: 95,
    hysteresisCoreC: 7,
    elevatedSkinC: 40,
    throttledSkinC: 44,
    criticalSkinC: 48,
    hysteresisSkinC: 3
  },
  npu: { elevatedCoreC: 65, throttledCoreC: 75, criticalCoreC: 82, hysteresisCoreC: 5 },
  cpu: { elevatedCoreC: 78, throttledCoreC: 88, criticalCoreC: 96, hysteresisCoreC: 6 }
};

const SEVERITY_ORDER: Readonly<Record<ThermalState, number>> = {
  nominal: 0,
  elevated: 1,
  throttled: 2,
  critical: 3,
  emergency: 4
};

interface GovernorEntry {
  state: ThermalState;
  enteredAtMs: number;
  lastSnapshot?: ThermalSnapshot;
}

export interface ThermalGovernorOptions {
  readonly minDwellMs?: number;
  readonly emergencyMarginC?: number;
  readonly thresholds?: Readonly<Partial<Record<BackendClass, ThermalThreshold>>>;
}

export class ThermalGovernor {
  private readonly clock: ClockProvider;
  private readonly minDwellMs: number;
  private readonly emergencyMarginC: number;
  private readonly thresholds: Readonly<Record<BackendClass, ThermalThreshold>>;
  private readonly entries = new Map<string, GovernorEntry>();

  public constructor(clock: ClockProvider, options?: ThermalGovernorOptions) {
    this.clock = clock;
    this.minDwellMs = options?.minDwellMs ?? 15_000;
    this.emergencyMarginC = options?.emergencyMarginC ?? 5;
    this.thresholds = {
      ...DEFAULT_THERMAL_THRESHOLDS,
      ...(options?.thresholds ?? {})
    };
  }

  public getState(backendId: string): ThermalState {
    return this.entries.get(backendId)?.state ?? "nominal";
  }

  public isLockedOut(backendId: string): boolean {
    const state = this.getState(backendId);
    return state === "critical" || state === "emergency";
  }

  private evaluateRawState(kind: BackendClass, snap: ThermalSnapshot): ThermalState {
    const t = this.thresholds[kind];
    let state: ThermalState = "nominal";

    if (snap.coreTempC >= t.criticalCoreC + this.emergencyMarginC) {
      state = "emergency";
    } else if (snap.coreTempC >= t.criticalCoreC) {
      state = "critical";
    } else if (snap.coreTempC >= t.throttledCoreC) {
      state = "throttled";
    } else if (snap.coreTempC >= t.elevatedCoreC) {
      state = "elevated";
    }

    if (snap.skinTempC !== undefined && t.criticalSkinC !== undefined && t.throttledSkinC !== undefined && t.elevatedSkinC !== undefined) {
      let skinState: ThermalState = "nominal";
      if (snap.skinTempC >= t.criticalSkinC + 2) {
        skinState = "emergency";
      } else if (snap.skinTempC >= t.criticalSkinC) {
        skinState = "critical";
      } else if (snap.skinTempC >= t.throttledSkinC) {
        skinState = "throttled";
      } else if (snap.skinTempC >= t.elevatedSkinC) {
        skinState = "elevated";
      }
      if (SEVERITY_ORDER[skinState] > SEVERITY_ORDER[state]) {
        state = skinState;
      }
    }

    if (snap.hardwareThrottling && SEVERITY_ORDER[state] < SEVERITY_ORDER.throttled) {
      state = "throttled";
    }

    return state;
  }

  private canRecoverTo(kind: BackendClass, current: ThermalState, snap: ThermalSnapshot): boolean {
    if (snap.hardwareThrottling && SEVERITY_ORDER[current] >= SEVERITY_ORDER.throttled) {
      return false;
    }
    const t = this.thresholds[kind];
    const coreHyst = t.hysteresisCoreC;
    const skinHyst = t.hysteresisSkinC ?? 0;

    if (current === "emergency" || current === "critical") {
      const coreOk = snap.coreTempC <= t.criticalCoreC - coreHyst;
      const skinOk =
        snap.skinTempC === undefined || t.criticalSkinC === undefined
          ? true
          : snap.skinTempC <= t.criticalSkinC - skinHyst;
      return coreOk && skinOk;
    }
    if (current === "throttled") {
      const coreOk = snap.coreTempC <= t.throttledCoreC - coreHyst;
      const skinOk =
        snap.skinTempC === undefined || t.throttledSkinC === undefined
          ? true
          : snap.skinTempC <= t.throttledSkinC - skinHyst;
      return coreOk && skinOk;
    }
    if (current === "elevated") {
      const coreOk = snap.coreTempC <= t.elevatedCoreC - coreHyst;
      const skinOk =
        snap.skinTempC === undefined || t.elevatedSkinC === undefined
          ? true
          : snap.skinTempC <= t.elevatedSkinC - skinHyst;
      return coreOk && skinOk;
    }
    return true;
  }

  public update(kind: BackendClass, snapshot: ThermalSnapshot): ThermalState {
    const now = this.clock.nowMs();
    const raw = this.evaluateRawState(kind, snapshot);
    let entry = this.entries.get(snapshot.backendId);
    if (!entry) {
      entry = { state: raw, enteredAtMs: now, lastSnapshot: snapshot };
      this.entries.set(snapshot.backendId, entry);
      return raw;
    }

    entry.lastSnapshot = snapshot;

    // Immediate promotion on rising severity (zero delay for safety).
    if (SEVERITY_ORDER[raw] > SEVERITY_ORDER[entry.state]) {
      entry.state = raw;
      entry.enteredAtMs = now;
      return raw;
    }

    // Asymmetric hysteresis + dwell time on recovery (anti-flapping).
    if (SEVERITY_ORDER[raw] < SEVERITY_ORDER[entry.state]) {
      const dwelledEnough = now - entry.enteredAtMs >= this.minDwellMs;
      if (dwelledEnough && this.canRecoverTo(kind, entry.state, snapshot)) {
        const prevOrder = SEVERITY_ORDER[entry.state];
        const stepDownOrder = prevOrder - 1;
        const states: readonly ThermalState[] = ["nominal", "elevated", "throttled", "critical", "emergency"];
        entry.state = states[stepDownOrder] ?? "nominal";
        entry.enteredAtMs = now;
      }
    }

    return entry.state;
  }
}
