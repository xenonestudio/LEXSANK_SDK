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
    hedgeDelayMs: number,
    parentSignal?: AbortSignal
  ): Promise<{ value: T; winner: "primary" | "backup" }> {
    const primaryCtrl = new AbortController();
    const backupCtrl = new AbortController();
    const delayMs = Number.isFinite(hedgeDelayMs) && hedgeDelayMs >= 1 ? hedgeDelayMs : 50;

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let failures = 0;
      let backupStarted = false;

      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        if (parentSignal) {
          parentSignal.removeEventListener("abort", onParentAbort);
        }
      };

      const onParentAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        primaryCtrl.abort();
        backupCtrl.abort();
        reject(new Error("HEDGED_INFERENCE_ABORTED"));
      };

      if (parentSignal?.aborted) {
        onParentAbort();
        return;
      }
      parentSignal?.addEventListener("abort", onParentAbort, { once: true });

      const finish = (winner: "primary" | "backup", value: T) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (winner === "primary") backupCtrl.abort();
        else primaryCtrl.abort();
        resolve({ value, winner });
      };

      const startBackup = () => {
        if (settled || backupStarted) return;
        backupStarted = true;
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        Promise.resolve()
          .then(() => backup(backupCtrl.signal))
          .then((v) => finish("backup", v), onError);
      };

      const onError = (err: unknown) => {
        failures++;
        if (settled) return;
        if (!backupStarted) {
          startBackup();
          return;
        }
        if (failures >= 2) {
          settled = true;
          cleanup();
          reject(err);
        }
      };

      Promise.resolve()
        .then(() => primary(primaryCtrl.signal))
        .then((v) => finish("primary", v), onError);

      timer = setTimeout(startBackup, delayMs);
    });
  }
}
