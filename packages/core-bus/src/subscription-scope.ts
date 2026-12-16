// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { Unsubscribe } from './types.js';

export class SubscriptionScope {
  private readonly cleanups: Unsubscribe[] = [];
  private isDisposed = false;

  public get disposed(): boolean {
    return this.isDisposed;
  }

  public get size(): number {
    return this.cleanups.length;
  }

  /** Registers a cleanup or unsubscribe callback inside this lifecycle scope */
  public add(cleanup: Unsubscribe): Unsubscribe {
    if (this.isDisposed) {
      cleanup();
      return () => {};
    }

    this.cleanups.push(cleanup);

    return () => {
      const idx = this.cleanups.indexOf(cleanup);
      if (idx !== -1) {
        this.cleanups.splice(idx, 1);
        cleanup();
      }
    };
  }

  /** Binds a native AbortSignal (Web Components / DOM listeners / fetch) */
  public bindAbortSignal(signal: AbortSignal): void {
    if (signal.aborted) {
      this.dispose();
      return;
    }
    const onAbort = (): void => {
      this.dispose();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    this.add(() => signal.removeEventListener('abort', onAbort));
  }

  /** Releases all registered resources in strict reverse (LIFO) order */
  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    while (this.cleanups.length > 0) {
      const cleanup = this.cleanups.pop();
      if (!cleanup) continue;
      try {
        cleanup();
      } catch (err) {
        console.error('[SubscriptionScope] Error durante la limpieza de recurso:', err);
      }
    }
  }
}
