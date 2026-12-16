// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

/** Maximum SDK CPU/GPU frame budget inside an 8.33ms (120Hz) frame window */
export const FRAME_BUDGET_MS_P95 = 2.5;
export const ANDROID_FRAME_BUDGET_MS_P95 = 4.5;

interface CdpTraceEvent {
  readonly name?: string;
  readonly dur?: number;
}

/**
 * Extracts FireAnimationFrame durations (in milliseconds) from raw CDP Tracing NDJSON chunks.
 */
export function extractAnimationFrameDurations(rawTrace: string): number[] {
  const durations: number[] = [];
  for (const line of rawTrace.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.includes('FireAnimationFrame')) continue;
    try {
      const parsed = JSON.parse(trimmed) as CdpTraceEvent | ReadonlyArray<CdpTraceEvent>;
      const events = Array.isArray(parsed) ? parsed : [parsed];
      for (const ev of events) {
        if (ev.name === 'FireAnimationFrame' && typeof ev.dur === 'number' && Number.isFinite(ev.dur)) {
          durations.push(ev.dur / 1000);
        }
      }
    } catch {
      // Skip malformed partial trace lines
    }
  }
  return durations.length > 0 ? durations : [0];
}

export function computePercentile(values: ReadonlyArray<number>, percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const clamped = Math.max(0, Math.min(100, percentile));
  const idx = Math.min(sorted.length - 1, Math.floor((clamped / 100) * sorted.length));
  return sorted[idx] ?? 0;
}
