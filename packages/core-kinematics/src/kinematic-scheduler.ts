// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type FrameCallback = (timestampMs: number, dtSeconds: number) => boolean;
export type FrameRequester = (cb: (timestampMs: number) => void) => number;
export type FrameCanceler = (id: number) => void;

export class KinematicScheduler {
  private readonly tasks = new Set<FrameCallback>();
  private frameId: number | null = null;
  private lastTimestampMs: number | null = null;
  private timeScale = 1;

  constructor(
    private readonly requestFrame: FrameRequester,
    private readonly cancelFrame: FrameCanceler
  ) {}

  public get isRunning(): boolean {
    return this.frameId !== null;
  }

  public get activeTaskCount(): number {
    return this.tasks.size;
  }

  public get currentFrameId(): number | null {
    return this.frameId;
  }

  public getTimeScale(): number {
    return this.timeScale;
  }

  /** Sets a global time multiplier (e.g. 0.2 for slow-motion DevTools inspection) */
  public setTimeScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.timeScale = Math.max(0.05, Math.min(4, scale));
  }

  public register(task: FrameCallback): () => void {
    this.tasks.add(task);
    this.wake();
    return () => {
      this.tasks.delete(task);
      if (this.tasks.size === 0) {
        this.sleep();
      }
    };
  }

  public wake(): void {
    if (this.frameId !== null || this.tasks.size === 0) return;
    this.lastTimestampMs = null;
    this.frameId = this.requestFrame(this.tick);
  }

  public dispose(): void {
    this.tasks.clear();
    this.sleep();
  }

  private readonly tick = (timestampMs: number): void => {
    const rawDt =
      this.lastTimestampMs === null ? 1 / 120 : (timestampMs - this.lastTimestampMs) / 1000;
    const dtSeconds = Math.max(0, rawDt) * this.timeScale;
    this.lastTimestampMs = timestampMs;

    for (const task of Array.from(this.tasks)) {
      const keepAlive = task(timestampMs, dtSeconds);
      if (!keepAlive) {
        this.tasks.delete(task);
      }
    }

    if (this.tasks.size > 0) {
      this.frameId = this.requestFrame(this.tick);
    } else {
      this.sleep();
    }
  };

  private sleep(): void {
    if (this.frameId !== null) {
      this.cancelFrame(this.frameId);
      this.frameId = null;
    }
    this.lastTimestampMs = null;
  }
}
