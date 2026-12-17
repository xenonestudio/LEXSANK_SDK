// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { WebCryptoHmacService, type HmacKeyDescriptor } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import {
  abortableSleep,
  computeBackoffMs,
  InMemoryIdempotencyStore,
  OutboxRelay
} from "@lexsank/core-resilience";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class TopicSubscriptionIndex<TSubscriber = string> {
  private readonly index = new PatternIndex<TSubscriber>(":");

  public subscribe(topicPattern: string, subscriber: TSubscriber): void {
    this.index.add(topicPattern, subscriber);
  }

  public resolve(topic: string): readonly TSubscriber[] {
    return this.index.match(topic);
  }
}

export interface SignedWebhookPayload {
  readonly canonicalBody: string;
  readonly signatureHex: string;
  readonly keyId: string;
  readonly keyVersion: number;
  readonly issuedAtIso: string;
}

export class WebhookPayloadSigner {
  private readonly hmac: WebCryptoHmacService;
  private readonly clock: ClockProvider;

  public constructor(hmac: WebCryptoHmacService = new WebCryptoHmacService(), clock: ClockProvider = new SystemClock()) {
    this.hmac = hmac;
    this.clock = clock;
  }

  public async sign(
    key: HmacKeyDescriptor,
    payload: unknown,
    context: ExecutionContext
  ): Promise<Result<SignedWebhookPayload, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const canonicalBody = canonicalJson(payload);
    const issuedAtIso = this.clock.nowIso();
    const signingInput = canonicalJson({
      issuedAtIso,
      keyId: key.keyId,
      keyVersion: key.version,
      canonicalBody
    });
    const sigRes = await this.hmac.signHex(key, signingInput, context);
    if (!sigRes.ok) return sigRes;

    return ok({
      canonicalBody,
      signatureHex: sigRes.value,
      keyId: key.keyId,
      keyVersion: key.version,
      issuedAtIso
    });
  }
}

export type DeliveryFn = (
  idempotencyKey: string,
  payload: unknown,
  context: ExecutionContext
) => Promise<Result<void, KernelError>>;

export class NotificationDispatcher {
  private readonly idempotency: InMemoryIdempotencyStore<boolean>;
  private readonly inFlight = new Set<string>();
  private readonly outbox = new OutboxRelay<unknown>();
  private readonly deliver: DeliveryFn;
  private readonly maxRetries: number;

  public constructor(
    deliver: DeliveryFn,
    options?: { maxEntries?: number; ttlMs?: number; maxRetries?: number; clock?: ClockProvider }
  ) {
    this.deliver = deliver;
    this.maxRetries = Math.max(0, options?.maxRetries ?? 2);
    this.idempotency = new InMemoryIdempotencyStore<boolean>({
      maxEntries: options?.maxEntries ?? 512,
      defaultTtlMs: options?.ttlMs ?? 300_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public async dispatch(
    idempotencyKey: string,
    payload: unknown,
    context: ExecutionContext
  ): Promise<Result<{ readonly deduplicated: boolean }, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    if (this.idempotency.get(idempotencyKey) || this.inFlight.has(idempotencyKey)) {
      return ok({ deduplicated: true });
    }

    this.inFlight.add(idempotencyKey);
    try {
      const sanitizedAudit = redactObject(payload);
      this.outbox.enqueue(idempotencyKey, sanitizedAudit);

      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        this.outbox.markStatus(idempotencyKey, attempt === 0 ? "processing" : "retrying", attempt + 1);
        const res = await this.deliver(idempotencyKey, payload, context);
        if (res.ok) {
          this.idempotency.set(idempotencyKey, true);
          this.outbox.markStatus(idempotencyKey, "delivered", attempt + 1);
          return ok({ deduplicated: false });
        }
        if (attempt < this.maxRetries) {
          const delay = computeBackoffMs(attempt, { baseMs: 50, maxMs: 500, jitterFactor: 0.2 });
          const slept = await abortableSleep(delay, context.signal);
          if (!slept.ok) return err(slept.error);
        } else {
          this.outbox.markStatus(idempotencyKey, "dead_letter", attempt + 1);
          return res;
        }
      }

      return err(new KernelError({ code: "DISPATCH_FAILED", message: "Notification dispatch failed", statusCode: 502 }));
    } finally {
      this.inFlight.delete(idempotencyKey);
    }
  }
}
