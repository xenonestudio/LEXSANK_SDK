// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type PerformanceProfile = 'high' | 'balanced' | 'low';

export interface PerformanceGovernorOptions {
  /** Sliding window size in frames (default: 60) */
  readonly windowSize?: number;
  /** Minimum cooldown between profile transitions in ms to prevent flapping (default: 2000) */
  readonly cooldownMs?: number;
  /** P95 threshold (ms) to downgrade high -> balanced (default: 9.5ms) */
  readonly balancedThresholdMs?: number;
  /** P95 threshold (ms) to downgrade balanced -> low (default: 15.0ms) */
  readonly lowThresholdMs?: number;
  /** Evaluate P95 every N frames once window is full (default: 1) */
  readonly evalIntervalFrames?: number;
}

/**
 * Zero-GC sliding-window P95 frame-time monitor with hysteresis & cooldown
 * for adaptive high/balanced/low GPU profile selection.
 */
export class PerformanceGovernor {
  private readonly samples: Float64Array;
  private readonly sortedScratch: Float64Array;
  private readonly windowSize: number;
  private readonly cooldownMs: number;
  private readonly balancedThresholdMs: number;
  private readonly lowThresholdMs: number;
  private readonly evalIntervalFrames: number;

  private writeIndex = 0;
  private sampleCount = 0;
  private framesSinceEval = 0;
  private profile: PerformanceProfile = 'high';
  private lastTransitionMs = -Infinity;

  constructor(options: PerformanceGovernorOptions = {}) {
    this.windowSize = Math.max(10, options.windowSize ?? 60);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 2000);
    this.balancedThresholdMs = options.balancedThresholdMs ?? 9.5;
    this.lowThresholdMs = options.lowThresholdMs ?? 15.0;
    this.evalIntervalFrames = Math.max(1, options.evalIntervalFrames ?? 1);
    this.samples = new Float64Array(this.windowSize);
    this.sortedScratch = new Float64Array(this.windowSize);
  }

  public getProfile(): PerformanceProfile {
    return this.profile;
  }

  public recordFrame(frameDurationMs: number, nowMs = performance.now()): PerformanceProfile {
    this.samples[this.writeIndex] = Math.max(0, frameDurationMs);
    this.writeIndex = (this.writeIndex + 1) % this.windowSize;
    if (this.sampleCount < this.windowSize) {
      this.sampleCount += 1;
    }

    if (this.sampleCount < this.windowSize) {
      return this.profile;
    }
    if (nowMs - this.lastTransitionMs < this.cooldownMs) {
      return this.profile;
    }

    this.framesSinceEval += 1;
    if (this.framesSinceEval < this.evalIntervalFrames) {
      return this.profile;
    }
    this.framesSinceEval = 0;

    const p95 = this.computeP95();
    let next: PerformanceProfile = this.profile;

    if (p95 >= this.lowThresholdMs) {
      next = 'low';
    } else if (this.profile === 'low') {
      // Hysteresis deadband on low -> balanced to prevent flapping near lowThresholdMs
      if (p95 < this.balancedThresholdMs * 0.78) {
        next = 'high';
      } else if (p95 < this.lowThresholdMs * 0.85) {
        next = 'balanced';
      }
    } else if (p95 >= this.balancedThresholdMs) {
      next = 'balanced';
    } else if (p95 < this.balancedThresholdMs * 0.78) {
      // Hysteresis margin: recover only when comfortably below threshold
      next = 'high';
    }

    if (next !== this.profile) {
      this.profile = next;
      this.lastTransitionMs = nowMs;
    }
    return this.profile;
  }

  public computeP95(): number {
    if (this.sampleCount === 0) return 0;
    const len = this.sampleCount;
    const view = this.sortedScratch.subarray(0, len);
    view.set(this.samples.subarray(0, len));
    view.sort();
    const idx = Math.min(len - 1, Math.floor(0.95 * len));
    return view[idx] ?? 0;
  }
}
