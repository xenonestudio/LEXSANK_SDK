// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import { formatHlcStamp, type BoundedHlcClock, type ClockProvider } from "@lexsank/core-time";
import { createItemsEconomyError, type ItemsEconomyError } from "./errors.js";
import { SCALE, type ItemDefinition, type ItemInstance, type LedgerEntry } from "./types.js";

export function applyDurabilityWear(
  instance: ItemInstance,
  wearFp: number
): Result<ItemInstance, ItemsEconomyError> {
  if (wearFp < 0) {
    return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "wearFp must be >= 0"));
  }
  const next = Math.max(0, instance.durabilityFp - Math.trunc(wearFp));
  return ok({ ...instance, durabilityFp: next });
}

export function repairItem(
  instance: ItemInstance,
  def: ItemDefinition,
  amountFp: number
): Result<ItemInstance, ItemsEconomyError> {
  if (amountFp <= 0) {
    return err(createItemsEconomyError("ITEM_INVALID_QUANTITY", "repair amount must be > 0"));
  }
  return ok({ ...instance, durabilityFp: Math.min(def.maxDurabilityFp, instance.durabilityFp + Math.trunc(amountFp)) });
}

export function computeDynamicValueMinor(instance: ItemInstance, def: ItemDefinition): bigint {
  if (def.maxDurabilityFp <= 0 || def.maxHealthFp <= 0) return def.baseValueMinor;
  const durRatio = Math.trunc((instance.durabilityFp * SCALE) / def.maxDurabilityFp);
  const hpRatio = Math.trunc((instance.healthFp * SCALE) / def.maxHealthFp);
  const combined = BigInt(Math.max(1_000, Math.trunc((durRatio + hpRatio) / 2)));
  return (def.baseValueMinor * combined) / BigInt(SCALE);
}

export class EconomyLedgerEngine {
  private readonly balances = new Map<string, bigint>();
  private readonly entries: LedgerEntry[] = [];
  private readonly idempotency: InMemoryIdempotencyStore<LedgerEntry>;

  constructor(
    private readonly hlc: BoundedHlcClock,
    clock: ClockProvider,
    idempotencyTtlMs = 300_000
  ) {
    this.idempotency = new InMemoryIdempotencyStore<LedgerEntry>({
      maxEntries: 20_000,
      defaultTtlMs: idempotencyTtlMs,
      clock
    });
  }

  private accountKey(accountId: string, currencyId: string): string {
    return `${currencyId}:${accountId}`;
  }

  seedBalance(accountId: string, currencyId: string, amountMinor: bigint): void {
    this.balances.set(this.accountKey(accountId, currencyId), amountMinor);
  }

  getBalance(accountId: string, currencyId: string): bigint {
    return this.balances.get(this.accountKey(accountId, currencyId)) ?? 0n;
  }

  async transfer(
    entryId: string,
    debitAccountId: string,
    creditAccountId: string,
    currencyId: string,
    amountMinor: bigint,
    idempotencyKey: string
  ): Promise<Result<LedgerEntry, ItemsEconomyError>> {
    const existing = this.idempotency.get(idempotencyKey);
    if (existing !== undefined) return ok(existing);
    if (amountMinor <= 0n) {
      return err(createItemsEconomyError("LEDGER_INVALID_AMOUNT", "Transfer amount must be > 0"));
    }
    const debitKey = this.accountKey(debitAccountId, currencyId);
    const creditKey = this.accountKey(creditAccountId, currencyId);
    const debitBal = this.balances.get(debitKey) ?? 0n;
    if (debitBal < amountMinor) {
      return err(createItemsEconomyError("LEDGER_INSUFFICIENT_FUNDS", `Insufficient funds on ${debitAccountId}`));
    }
    this.balances.set(debitKey, debitBal - amountMinor);
    this.balances.set(creditKey, (this.balances.get(creditKey) ?? 0n) + amountMinor);

    const hlcTimestamp = formatHlcStamp(this.hlc.now());
    const payload = {
      entryId,
      debitAccountId,
      creditAccountId,
      currencyId,
      amountMinor: amountMinor.toString(),
      hlcTimestamp
    };
    const receiptDigestHex = await digestHex("SHA-256", canonicalJson(payload));
    const entry: LedgerEntry = {
      entryId,
      debitAccountId,
      creditAccountId,
      currencyId,
      amountMinor,
      hlcTimestamp,
      receiptDigestHex
    };
    this.entries.push(entry);
    this.idempotency.set(idempotencyKey, entry);
    return ok(entry);
  }

  listEntries(): readonly LedgerEntry[] {
    return this.entries;
  }
}
