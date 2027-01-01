// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export interface ClockProvider {
  nowMs(): number;
  nowIso(): string;
}

export interface IdGenerator {
  nextId(prefix?: string): string;
}

export class SystemClock implements ClockProvider {
  public nowMs(): number {
    return Date.now();
  }
  public nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }
}

export class FixedClock implements ClockProvider {
  private readonly fixedMs: number;
  public constructor(fixedMs: number) {
    this.fixedMs = fixedMs;
  }
  public nowMs(): number {
    return this.fixedMs;
  }
  public nowIso(): string {
    return new Date(this.fixedMs).toISOString();
  }
}

export class ManualClock implements ClockProvider {
  private currentMs: number;
  public constructor(initialMs: number) {
    this.currentMs = initialMs;
  }
  public advanceBy(deltaMs: number): void {
    if (deltaMs > 0) this.currentMs += deltaMs;
  }
  public setMs(ms: number): void {
    this.currentMs = ms;
  }
  public nowMs(): number {
    return this.currentMs;
  }
  public nowIso(): string {
    return new Date(this.currentMs).toISOString();
  }
}

export class MonotonicTelemetryClock implements ClockProvider {
  private readonly baseClock: ClockProvider;
  private lastMs = 0;

  public constructor(baseClock: ClockProvider = new SystemClock()) {
    this.baseClock = baseClock;
  }

  public nowMs(): number {
    const current = this.baseClock.nowMs();
    this.lastMs = Math.max(this.lastMs, current);
    return this.lastMs;
  }

  public nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }
}

export function createIdGenerator(clock: ClockProvider = new SystemClock()): IdGenerator {
  return {
    nextId(prefix = "id"): string {
      const ts = clock.nowMs().toString(36);
      const bytes = new Uint8Array(6);
      globalThis.crypto.getRandomValues(bytes);
      const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      return `${prefix}_${ts}_${rand}`;
    }
  };
}

export const defaultIdGenerator: IdGenerator = createIdGenerator();

export interface HlcStamp {
  readonly physicalMs: number;
  readonly logical: number;
  readonly nodeId: string;
}

export function formatHlcStamp(stamp: HlcStamp): string {
  return `${stamp.physicalMs}:${String(stamp.logical).padStart(4, "0")}:${stamp.nodeId}`;
}

export function parseHlcStamp(raw: string): HlcStamp | null {
  const parts = raw.split(":");
  if (parts.length < 3) return null;
  const physicalMs = Number.parseInt(parts[0] ?? "", 10);
  const logical = Number.parseInt(parts[1] ?? "", 10);
  const nodeId = parts.slice(2).join(":");
  if (!Number.isFinite(physicalMs) || !Number.isFinite(logical) || logical < 0 || !nodeId) return null;
  return { physicalMs, logical, nodeId };
}

export class BoundedHlcClock {
  private lastPhysicalMs = 0;
  private logical = 0;
  private readonly maxDriftMs: number;

  public constructor(
    private readonly nodeId: string,
    private readonly clock: ClockProvider = new SystemClock(),
    options?: { readonly maxDriftMs?: number }
  ) {
    this.maxDriftMs = Math.max(1_000, options?.maxDriftMs ?? 60_000);
  }

  public now(): HlcStamp {
    const pt = this.clock.nowMs();
    if (pt > this.lastPhysicalMs) {
      this.lastPhysicalMs = pt;
      this.logical = 0;
    } else {
      this.logical += 1;
    }
    return { physicalMs: this.lastPhysicalMs, logical: this.logical, nodeId: this.nodeId };
  }

  public receive(remote: HlcStamp): { readonly ok: true; readonly value: HlcStamp } | { readonly ok: false; readonly code: "HLC_DRIFT_EXCEEDED" } {
    const pt = this.clock.nowMs();
    if (
      !Number.isSafeInteger(remote.physicalMs) ||
      remote.physicalMs < 0 ||
      !Number.isSafeInteger(remote.logical) ||
      remote.logical < 0 ||
      remote.physicalMs - pt > this.maxDriftMs
    ) {
      return { ok: false, code: "HLC_DRIFT_EXCEEDED" };
    }
    const maxPhys = Math.max(pt, this.lastPhysicalMs, remote.physicalMs);
    if (maxPhys === this.lastPhysicalMs && maxPhys === remote.physicalMs) {
      this.logical = Math.max(this.logical, remote.logical) + 1;
    } else if (maxPhys === this.lastPhysicalMs) {
      this.logical += 1;
    } else if (maxPhys === remote.physicalMs) {
      this.logical = remote.logical + 1;
    } else {
      this.logical = 0;
    }
    this.lastPhysicalMs = maxPhys;
    return { ok: true, value: { physicalMs: this.lastPhysicalMs, logical: this.logical, nodeId: this.nodeId } };
  }
}

/**
 * Deterministic total-order comparator for HLC stamps (physicalMs, logical, nodeId).
 */
export function compareHlcStamps(a: HlcStamp, b: HlcStamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs - b.physicalMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  if (a.nodeId < b.nodeId) return -1;
  if (a.nodeId > b.nodeId) return 1;
  return 0;
}
