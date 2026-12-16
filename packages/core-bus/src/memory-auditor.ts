// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { AuditableBus } from './types.js';

interface AuditRecord {
  readonly busId: string;
  readonly createdAt: number;
  readonly weakRef: WeakRef<AuditableBus>;
  disposed: boolean;
}

export class MemoryAuditor {
  private static readonly records = new Map<string, AuditRecord>();
  private static leakCount = 0;

  private static readonly registry: FinalizationRegistry<string> | null =
    typeof FinalizationRegistry !== 'undefined'
      ? new FinalizationRegistry<string>((busId) => {
          const record = MemoryAuditor.records.get(busId);
          if (record && !record.disposed) {
            MemoryAuditor.leakCount += 1;
            console.error(
              `[MemoryAuditor] FUGA DETECTADA: El bus '${busId}' fue recolectado por el GC sin invocar .dispose(). Verifica el ciclo de vida del componente padre.`
            );
          }
          MemoryAuditor.records.delete(busId);
        })
      : null;

  public static registerBus(bus: AuditableBus): void {
    const record: AuditRecord = {
      busId: bus.busId,
      createdAt: performance.now(),
      weakRef: new WeakRef(bus),
      disposed: false,
    };
    this.records.set(bus.busId, record);
    this.registry?.register(bus, bus.busId, bus);
  }

  public static markDisposed(busId: string, bus?: AuditableBus): void {
    const record = this.records.get(busId);
    if (record) {
      record.disposed = true;
      this.records.delete(busId);
    }
    if (bus) {
      this.registry?.unregister(bus);
    }
  }

  public static getActiveBusCount(): number {
    return this.records.size;
  }

  public static getDetectedLeakCount(): number {
    return this.leakCount;
  }

  public static resetForTesting(): void {
    this.records.clear();
    this.leakCount = 0;
  }
}
