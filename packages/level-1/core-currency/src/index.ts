// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { abortableSleep, computeBackoffMs } from "@lexsank/core-resilience";

export interface Money {
  readonly amountMinor: bigint;
  readonly currencyCode: string;
  readonly scale: number;
}

export type RoundingMode = "HALF_EVEN" | "HALF_UP" | "FLOOR";

function normalizeCurrencyCode(code: string): string {
  return code.trim().toUpperCase();
}

function assertSameCurrency(a: Money, b: Money): Result<void, KernelError> {
  if (normalizeCurrencyCode(a.currencyCode) !== normalizeCurrencyCode(b.currencyCode) || a.scale !== b.scale) {
    return err(
      new KernelError({
        code: "CURRENCY_MISMATCH",
        message: `Cannot operate on ${a.currencyCode}(${a.scale}) and ${b.currencyCode}(${b.scale})`,
        statusCode: 400
      })
    );
  }
  return ok(undefined);
}

export function addMoney(a: Money, b: Money): Result<Money, KernelError> {
  const check = assertSameCurrency(a, b);
  if (!check.ok) return check;
  return ok({ amountMinor: a.amountMinor + b.amountMinor, currencyCode: normalizeCurrencyCode(a.currencyCode), scale: a.scale });
}

export function subtractMoney(a: Money, b: Money): Result<Money, KernelError> {
  const check = assertSameCurrency(a, b);
  if (!check.ok) return check;
  return ok({ amountMinor: a.amountMinor - b.amountMinor, currencyCode: normalizeCurrencyCode(a.currencyCode), scale: a.scale });
}

export function allocateMoney(money: Money, ratios: readonly bigint[]): Result<readonly Money[], KernelError> {
  if (ratios.length === 0) {
    return err(new KernelError({ code: "INVALID_RATIOS", message: "Ratios must not be empty", statusCode: 400 }));
  }
  if (ratios.some((r) => r < 0n)) {
    return err(new KernelError({ code: "INVALID_RATIOS", message: "Ratios must be non-negative", statusCode: 400 }));
  }
  const totalRatio = ratios.reduce((acc, r) => acc + r, 0n);
  if (totalRatio <= 0n) {
    return err(new KernelError({ code: "INVALID_RATIOS", message: "Total ratio must be positive", statusCode: 400 }));
  }

  let remainder = money.amountMinor;
  const parts = ratios.map((r, index) => {
    const numerator = money.amountMinor * r;
    const share = numerator / totalRatio;
    const fracRem = numerator % totalRatio;
    const absFrac = fracRem < 0n ? -fracRem : fracRem;
    remainder -= share;
    return { index, share, absFrac };
  });

  const ordered = [...parts].sort((a, b) => {
    if (b.absFrac !== a.absFrac) return b.absFrac > a.absFrac ? 1 : -1;
    return a.index - b.index;
  });

  const step = remainder >= 0n ? 1n : -1n;
  let pos = 0;
  while (remainder !== 0n) {
    const slot = ordered[pos];
    if (slot) {
      parts[slot.index]!.share += step;
    }
    remainder -= step;
    pos = (pos + 1) % ordered.length;
  }

  return ok(
    parts.map((p) => ({
      amountMinor: p.share,
      currencyCode: money.currencyCode,
      scale: money.scale
    }))
  );
}

function divRoundBigInt(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) return quotient;

  const negative = (numerator < 0n) !== (denominator < 0n);
  const absRem = remainder < 0n ? -remainder : remainder;
  const absDen = denominator < 0n ? -denominator : denominator;
  const twiceRem = absRem * 2n;

  if (mode === "FLOOR") {
    return negative ? quotient - 1n : quotient;
  }
  if (mode === "HALF_UP") {
    if (twiceRem >= absDen) return negative ? quotient - 1n : quotient + 1n;
    return quotient;
  }
  // HALF_EVEN
  if (twiceRem > absDen) return negative ? quotient - 1n : quotient + 1n;
  if (twiceRem < absDen) return quotient;
  const isOdd = (quotient < 0n ? -quotient : quotient) % 2n === 1n;
  if (!isOdd) return quotient;
  return negative ? quotient - 1n : quotient + 1n;
}

export function convertMoney(
  money: Money,
  targetCurrencyCode: string,
  targetScale: number,
  rateScaled: bigint,
  rateScale: number,
  roundingMode: RoundingMode = "HALF_EVEN"
): Result<Money, KernelError> {
  if (
    rateScaled <= 0n ||
    !Number.isInteger(rateScale) ||
    rateScale < 0 ||
    !Number.isInteger(targetScale) ||
    targetScale < 0 ||
    !Number.isInteger(money.scale) ||
    money.scale < 0
  ) {
    return err(new KernelError({ code: "INVALID_CONVERSION", message: "Invalid rate or non-integer/negative scale", statusCode: 400 }));
  }
  const scaleDiff = targetScale - money.scale;
  const numerator =
    scaleDiff >= 0
      ? money.amountMinor * rateScaled * 10n ** BigInt(scaleDiff)
      : money.amountMinor * rateScaled;
  const denominator =
    scaleDiff >= 0
      ? 10n ** BigInt(rateScale)
      : 10n ** BigInt(rateScale + -scaleDiff);

  return ok({
    amountMinor: divRoundBigInt(numerator, denominator, roundingMode),
    currencyCode: targetCurrencyCode.toUpperCase(),
    scale: targetScale
  });
}

export interface ExchangeRateQuery {
  readonly baseCurrency: string;
  readonly quoteCurrency: string;
}

export type RateFetcher = (canonicalKey: string, context: ExecutionContext) => Promise<Result<bigint, KernelError>>;

export class ExchangeRateProvider {
  private readonly fetcher: RateFetcher;
  private readonly maxRetries: number;

  public constructor(fetcher: RateFetcher, maxRetries = 2) {
    this.fetcher = fetcher;
    this.maxRetries = Math.max(0, maxRetries);
  }

  public async getRateScaled(
    query: ExchangeRateQuery,
    context: ExecutionContext
  ): Promise<Result<bigint, KernelError>> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const key = canonicalJson({
      base: query.baseCurrency.toUpperCase(),
      quote: query.quoteCurrency.toUpperCase()
    });

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const res = await this.fetcher(key, context);
      if (res.ok) return res;
      if (attempt < this.maxRetries) {
        const delay = computeBackoffMs(attempt, { baseMs: 50, maxMs: 500, jitterFactor: 0.2 });
        const slept = await abortableSleep(delay, context.signal);
        if (!slept.ok) return err(slept.error);
      } else {
        return res;
      }
    }
    return err(new KernelError({ code: "RATE_FETCH_FAILED", message: "Failed to fetch exchange rate", statusCode: 502 }));
  }
}
