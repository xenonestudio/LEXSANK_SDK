// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { computeDynamicValueMinor } from "./engine.js";
import { SCALE, type ItemDefinition, type ItemInstance } from "./types.js";

export type ItemRarityTier = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";

export const RARITY_MULTIPLIER_FP: Readonly<Record<ItemRarityTier, number>> = {
  common: 10_000,
  uncommon: 12_500,
  rare: 17_500,
  epic: 25_000,
  legendary: 40_000,
  mythic: 65_000
};

export interface MarketPricingContext {
  readonly rarity?: ItemRarityTier;
  /** 10_000 = neutral, >10_000 = scarce/expensive, <10_000 = surplus/cheap. */
  readonly supplyDemandFp?: number;
  /** 0..5_000 discount in basis points (10_000 scale). */
  readonly merchantDiscountFp?: number;
  /** 0..5_000 tax rate in basis points (10_000 scale). */
  readonly taxRateFp?: number;
}

export interface MarketPriceBreakdown {
  readonly conditionAdjustedMinor: bigint;
  readonly subtotalMinor: bigint;
  readonly taxMinor: bigint;
  readonly totalMinor: bigint;
}

export function computeMarketPriceMinor(
  instance: ItemInstance,
  def: ItemDefinition,
  ctx: MarketPricingContext = {}
): MarketPriceBreakdown {
  const unitBase = computeDynamicValueMinor(instance, def);
  const conditionAdjustedMinor = unitBase * BigInt(Math.max(1, Math.trunc(instance.quantity)));

  const rarityFp = BigInt(RARITY_MULTIPLIER_FP[ctx.rarity ?? "common"]);
  const supplyFp = BigInt(Math.max(2_500, Math.min(40_000, Math.trunc(ctx.supplyDemandFp ?? SCALE))));
  const discountFp = BigInt(Math.max(0, Math.min(5_000, Math.trunc(ctx.merchantDiscountFp ?? 0))));
  const taxFp = BigInt(Math.max(0, Math.min(5_000, Math.trunc(ctx.taxRateFp ?? 0))));
  const scaleBig = BigInt(SCALE);

  const afterRarity = (conditionAdjustedMinor * rarityFp) / scaleBig;
  const afterSupply = (afterRarity * supplyFp) / scaleBig;
  const subtotalMinor = (afterSupply * (scaleBig - discountFp)) / scaleBig;
  const taxMinor = (subtotalMinor * taxFp) / scaleBig;
  const totalMinor = subtotalMinor + taxMinor;

  return { conditionAdjustedMinor, subtotalMinor, taxMinor, totalMinor };
}
