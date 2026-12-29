// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type Result } from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs } from "@lexsank/core-resilience";
import type { ChannelError, ProtocolId, TransportAdapter, TransportSendOptions } from "./ports.js";
import type { TransportRouter } from "./router.js";

export interface MultiProtocolEngineOptions {
  readonly router: TransportRouter;
  readonly adapters: readonly TransportAdapter[];
  readonly maxRetriesPerAdapter?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
}

export class MultiProtocolTransportEngine {
  private readonly router: TransportRouter;
  private readonly adapters = new Map<ProtocolId, TransportAdapter>();
  private readonly maxRetriesPerAdapter: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;

  public constructor(options: MultiProtocolEngineOptions) {
    this.router = options.router;
    for (const adapter of options.adapters) {
      this.adapters.set(adapter.protocol, adapter);
    }
    this.maxRetriesPerAdapter = Math.max(1, options.maxRetriesPerAdapter ?? 2);
    this.baseBackoffMs = Math.max(1, options.baseBackoffMs ?? 10);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 200);
  }

  public async send(
    topic: string,
    frame: Uint8Array,
    options: TransportSendOptions
  ): Promise<Result<ProtocolId, ChannelError>> {
    const active = assertActiveContext(options.context);
    if (!active.ok) {
      return err({ code: "ABORTED", message: active.error.message, route: topic, retryable: false });
    }

    const routeRes = this.router.resolve(options.context.tenantId, topic);
    if (!routeRes.ok) return routeRes;
    const route = routeRes.value;

    let lastError: ChannelError = {
      code: "UNSUPPORTED_PROTOCOL",
      message: `No available adapter for route ${topic}`,
      route: topic,
      retryable: true
    };

    for (const protocol of route.preferredProtocols) {
      const adapter = this.adapters.get(protocol);
      if (!adapter || !adapter.isAvailable()) continue;
      if (frame.byteLength > adapter.maxFrameBytes) {
        lastError = {
          code: "PAYLOAD_TOO_LARGE",
          message: `Frame (${frame.byteLength}B) exceeds adapter max (${adapter.maxFrameBytes}B)`,
          protocol,
          route: topic,
          retryable: false
        };
        continue;
      }

      for (let attempt = 0; attempt < this.maxRetriesPerAdapter; attempt++) {
        if (options.context.signal?.aborted) {
          return err({ code: "ABORTED", message: "Transport send aborted", protocol, route: topic, retryable: false });
        }
        const sent = await adapter.send(frame, route.target, options);
        if (sent.ok) return ok(protocol);
        lastError = sent.error;
        if (!lastError.retryable) break;
        if (attempt + 1 < this.maxRetriesPerAdapter) {
          const delay = computeBackoffMs(attempt, {
            baseMs: this.baseBackoffMs,
            maxMs: this.maxBackoffMs,
            jitterFactor: 0.1
          });
          const sleep = await abortableSleep(delay, options.context.signal);
          if (!sleep.ok) {
            return err({ code: "ABORTED", message: "Backoff aborted", protocol, route: topic, retryable: false });
          }
        }
      }
    }

    return err(lastError);
  }
}
