// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs, InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import { type ClockProvider } from "@lexsank/core-time";

export interface NormalizedAddress {
  readonly countryCode: string;
  readonly administrativeArea: string;
  readonly locality: string;
  readonly postalCode: string;
  readonly streetLines: readonly string[];
  readonly buildingNumber?: string;
}

function normStr(value: string): string {
  return value.trim().replace(/\s+/g, " ").toUpperCase();
}

export function normalizeAddress(address: NormalizedAddress): NormalizedAddress {
  return {
    countryCode: normStr(address.countryCode),
    administrativeArea: normStr(address.administrativeArea),
    locality: normStr(address.locality),
    postalCode: normStr(address.postalCode),
    streetLines: address.streetLines.map(normStr).filter((s) => s.length > 0),
    ...(address.buildingNumber !== undefined ? { buildingNumber: normStr(address.buildingNumber) } : {})
  };
}

export async function computeAddressHash(address: NormalizedAddress): Promise<string> {
  const normalized = normalizeAddress(address);
  return digestHex("SHA-256", canonicalJson(normalized));
}

export interface GeoCoordinates {
  readonly lat: number;
  readonly lng: number;
}

export type GeocoderFn = (
  address: NormalizedAddress,
  context: ExecutionContext
) => Promise<Result<GeoCoordinates, KernelError>>;

export class GeocodingGateway {
  private readonly geocoder: GeocoderFn;
  private readonly idempotency: InMemoryIdempotencyStore<GeoCoordinates>;
  private readonly maxRetries: number;

  public constructor(
    geocoder: GeocoderFn,
    options?: { maxEntries?: number; ttlMs?: number; maxRetries?: number; clock?: ClockProvider }
  ) {
    this.geocoder = geocoder;
    this.maxRetries = Math.max(0, options?.maxRetries ?? 2);
    this.idempotency = new InMemoryIdempotencyStore<GeoCoordinates>({
      maxEntries: options?.maxEntries ?? 256,
      defaultTtlMs: options?.ttlMs ?? 300_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public async resolve(
    address: NormalizedAddress,
    context: ExecutionContext
  ): Promise<Result<GeoCoordinates, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const normalized = normalizeAddress(address);
    const hash = await computeAddressHash(normalized);
    const cached = this.idempotency.get(hash);
    if (cached) return ok(cached);

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const res = await this.geocoder(normalized, context);
      if (res.ok) {
        this.idempotency.set(hash, res.value);
        return res;
      }
      if (attempt < this.maxRetries) {
        const delay = computeBackoffMs(attempt, { baseMs: 50, maxMs: 500, jitterFactor: 0.2 });
        const slept = await abortableSleep(delay, context.signal);
        if (!slept.ok) return err(slept.error);
      } else {
        return res;
      }
    }
    return err(new KernelError({ code: "GEOCODE_FAILED", message: "Failed to geocode address", statusCode: 502 }));
  }
}
