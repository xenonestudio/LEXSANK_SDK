// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "../policy-types.js";
import type { TenantId } from "../tenant-partition.js";
import {
  DEFAULT_DXR_CONFIG,
  type DxrBackpressureConfig,
  type DxrEnvelopeItem,
  type DxrIngestStats,
  type DxrWatermarkState,
} from "./dxr-types.js";
import { LockFreeSecurityRingBuffer } from "./lock-free-ring-buffer.js";

export class DxrSecurityIngestPipeline {
  readonly #ring: LockFreeSecurityRingBuffer<DxrEnvelopeItem>;
  readonly #config: DxrBackpressureConfig;
  readonly #tenantCounts = new Map<TenantId, number>();
  #watermarkState: DxrWatermarkState = "NORMAL";
  #enqueued = 0;
  #dropped = 0;
  #drained = 0;

  constructor(config: DxrBackpressureConfig = DEFAULT_DXR_CONFIG) {
    this.#config = config;
    this.#ring = new LockFreeSecurityRingBuffer<DxrEnvelopeItem>(config.capacity);
  }

  public enqueue(item: DxrEnvelopeItem): Result<void, SecurityError> {
    if (item.tenantId !== item.trace.tenantId) {
      this.#dropped++;
      return err(
        new SecurityError("TENANT_MISMATCH", "tenantId del item DXR no coincide con la traza.", 403)
      );
    }
    const ratio = this.#ring.size / this.#ring.capacity;
    this.#updateWatermark(ratio);

    if (!item.isCritical && ratio >= this.#config.criticalReserveRatio) {
      this.#dropped++;
      return err(
        new SecurityError(
          "RING_BUFFER_FULL",
          "Buffer DXR en CRITICAL_HEADROOM: reservado exclusivamente para eventos criticos.",
          429
        )
      );
    }

    const tenantDepth = this.#tenantCounts.get(item.tenantId) ?? 0;
    const criticalCap = Math.min(
      this.#ring.capacity,
      Math.max(this.#config.maxQueuedPerTenant * 2, Math.floor(this.#ring.capacity * 0.25))
    );
    const tenantLimit = item.isCritical ? criticalCap : this.#config.maxQueuedPerTenant;
    if (tenantDepth >= tenantLimit) {
      this.#dropped++;
      return err(
        new SecurityError(
          "QUOTA_EXCEEDED",
          `Cuota de ingesta DXR excedida para tenant ${item.tenantId}.`,
          429
        )
      );
    }

    if (!this.#ring.tryPush(item)) {
      this.#dropped++;
      return err(new SecurityError("RING_BUFFER_FULL", "Ring buffer DXR lleno.", 429));
    }

    this.#tenantCounts.set(item.tenantId, tenantDepth + 1);
    this.#enqueued++;
    return ok(undefined);
  }

  public drainBatch(maxItems = 128): DxrEnvelopeItem[] {
    const batch: DxrEnvelopeItem[] = [];
    for (let i = 0; i < maxItems; i++) {
      const item = this.#ring.tryPop();
      if (!item) break;
      const count = this.#tenantCounts.get(item.tenantId) ?? 0;
      if (count <= 1) {
        this.#tenantCounts.delete(item.tenantId);
      } else {
        this.#tenantCounts.set(item.tenantId, count - 1);
      }
      batch.push(item);
      this.#drained++;
    }
    this.#updateWatermark(this.#ring.size / this.#ring.capacity);
    return batch;
  }

  public stats(): DxrIngestStats {
    return {
      enqueued: this.#enqueued,
      dropped: this.#dropped,
      drained: this.#drained,
      currentDepth: this.#ring.size,
      watermarkState: this.#watermarkState,
    };
  }

  #updateWatermark(ratio: number): void {
    if (ratio >= this.#config.criticalReserveRatio) {
      this.#watermarkState = "CRITICAL_HEADROOM";
    } else if (ratio >= this.#config.highWatermarkRatio) {
      this.#watermarkState = "HIGH_WATER";
    } else if (ratio <= this.#config.lowWatermarkRatio) {
      this.#watermarkState = "NORMAL";
    }
  }
}
