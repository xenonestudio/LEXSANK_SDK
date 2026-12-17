// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export interface EndpointLatencyStats {
  readonly endpointId: string;
  readonly ewmaTtftMs: number;
  readonly sampleCount: number;
}

export class AdaptiveHlcRouter {
  readonly #stats = new Map<string, { ewma: number; count: number }>();
  readonly #alpha: number;

  constructor(alpha = 0.25) {
    this.#alpha = alpha;
  }

  public recordObservation(endpointId: string, ttftMs: number): void {
    const prev = this.#stats.get(endpointId);
    if (!prev) {
      this.#stats.set(endpointId, { ewma: ttftMs, count: 1 });
      return;
    }
    this.#stats.set(endpointId, {
      ewma: this.#alpha * ttftMs + (1 - this.#alpha) * prev.ewma,
      count: prev.count + 1,
    });
  }

  public rankEndpoints(endpointIds: readonly string[]): readonly EndpointLatencyStats[] {
    return [...endpointIds]
      .map((endpointId) => {
        const s = this.#stats.get(endpointId);
        return { endpointId, ewmaTtftMs: s?.ewma ?? 1000, sampleCount: s?.count ?? 0 };
      })
      .sort((a, b) => a.ewmaTtftMs - b.ewmaTtftMs);
  }
}

export class HedgedInferenceCoordinator {
  /**
   * Ejecuta inferencia primaria y lanza respaldo especulativo si hedgeDelayMs vence,
   * cancelando automaticamente la rama perdedora via AbortController.
   */
  public async executeHedged<T>(
    primary: (signal: AbortSignal) => Promise<T>,
    backup: (signal: AbortSignal) => Promise<T>,
    hedgeDelayMs: number
  ): Promise<{ value: T; winner: "primary" | "backup" }> {
    const primaryCtrl = new AbortController();
    const backupCtrl = new AbortController();

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const finish = (winner: "primary" | "backup", value: T) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (winner === "primary") backupCtrl.abort();
        else primaryCtrl.abort();
        resolve({ value, winner });
      };

      let failures = 0;
      let backupStarted = false;

      const onError = (err: unknown) => {
        failures++;
        if (settled) return;
        if (!backupStarted || failures >= 2) {
          if (timer) clearTimeout(timer);
          settled = true;
          reject(err);
        }
      };

      primary(primaryCtrl.signal).then((v) => finish("primary", v), onError);

      timer = setTimeout(() => {
        if (settled) return;
        backupStarted = true;
        backup(backupCtrl.signal).then((v) => finish("backup", v), onError);
      }, Math.max(1, hedgeDelayMs));
    });
  }
}
