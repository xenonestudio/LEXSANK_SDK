// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  createEventEnvelope,
  err,
  ok,
  type EventEnvelope,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import type { EventSinkPort, ObservabilityError } from "./types.js";

export type EventSubscriber = (event: EventEnvelope<Record<string, unknown>>) => void | Promise<void>;

interface Subscription {
  readonly id: string;
  readonly topicPattern: string;
  readonly tenantId?: string;
  readonly handler: EventSubscriber;
}

export interface ObservabilityEventRouterOptions {
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
  readonly maxQueueSize?: number;
  readonly sink?: EventSinkPort;
}

export class ObservabilityEventRouter {
  private readonly clock: ClockProvider;
  private readonly idGenerator: IdGenerator;
  private readonly maxQueueSize: number;
  private readonly sink: EventSinkPort | undefined;
  private readonly subscriptions: Subscription[] = [];
  private readonly queue: Array<{ ctx: ExecutionContext; event: EventEnvelope<Record<string, unknown>> }> = [];
  private droppedCount = 0;
  private subscriberErrorCount = 0;

  public constructor(options?: ObservabilityEventRouterOptions) {
    this.clock = options?.clock ?? new SystemClock();
    this.idGenerator = options?.idGenerator ?? createIdGenerator(this.clock);
    this.maxQueueSize = Math.max(1, options?.maxQueueSize ?? 1024);
    this.sink = options?.sink;
  }

  public get queueDepth(): number {
    return this.queue.length;
  }

  public get dropped(): number {
    return this.droppedCount;
  }

  public get subscriberErrors(): number {
    return this.subscriberErrorCount;
  }

  public subscribe(
    topicPattern: string,
    handler: EventSubscriber,
    tenantId?: string
  ): () => void {
    const sub: Subscription = {
      id: this.idGenerator.nextId("sub"),
      topicPattern,
      ...(tenantId !== undefined ? { tenantId } : {}),
      handler
    };
    this.subscriptions.push(sub);
    return () => {
      const idx = this.subscriptions.indexOf(sub);
      if (idx >= 0) this.subscriptions.splice(idx, 1);
    };
  }

  public publish(
    ctx: ExecutionContext,
    topic: string,
    payload: Readonly<Record<string, unknown>>
  ): Result<EventEnvelope<Record<string, unknown>>, ObservabilityError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err({
        code: ctx.signal?.aborted ? "CONTEXT_ABORTED" : "INVALID_CONTEXT",
        message: active.error.message
      });
    }
    if (!topic.trim()) {
      return err({ code: "INVALID_ARGUMENT", message: "Event topic must not be empty" });
    }
    if (this.queue.length >= this.maxQueueSize) {
      this.droppedCount += 1;
      return err({
        code: "QUEUE_FULL",
        message: `Observability event queue full (${this.maxQueueSize})`
      });
    }

    const sanitizedPayload = redactObject(payload);
    const envelopeRes = createEventEnvelope({
      type: topic,
      payload: sanitizedPayload,
      context: ctx,
      clock: this.clock,
      idGenerator: this.idGenerator
    });
    if (!envelopeRes.ok) {
      return err({ code: "INVALID_CONTEXT", message: envelopeRes.error.message });
    }

    this.queue.push({ ctx, event: envelopeRes.value });
    return ok(envelopeRes.value);
  }

  public async drain(): Promise<Result<number, ObservabilityError>> {
    let delivered = 0;
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.queue.length);
      for (const item of batch) {
        const { ctx, event } = item;

        for (const sub of this.subscriptions) {
          if (sub.tenantId !== undefined && sub.tenantId !== ctx.tenantId) continue;
          if (!matchesPattern(sub.topicPattern, event.type, ".")) continue;
          try {
            await sub.handler(event);
          } catch {
            this.subscriberErrorCount += 1;
          }
        }

        if (this.sink) {
          try {
            const sinkRes = await this.sink.emit(ctx, event as unknown as Record<string, unknown>);
            if (!sinkRes.ok) {
              this.subscriberErrorCount += 1;
            }
          } catch {
            this.subscriberErrorCount += 1;
          }
        }
        delivered += 1;
      }
    }
    return ok(delivered);
  }
}
