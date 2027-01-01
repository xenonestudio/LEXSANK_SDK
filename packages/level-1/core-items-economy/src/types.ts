// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

export const ITEMS_ECONOMY_SCHEMA_VERSION = 1 as const;
export const SCALE = 10_000 as const;

export interface PhysicalProfile {
  readonly massGrams: number;
  readonly volumeCm3: number;
  readonly frictionFp: number;
  readonly buoyancyFp: number;
}

export interface ItemDefinition {
  readonly schemaVersion: typeof ITEMS_ECONOMY_SCHEMA_VERSION;
  readonly itemId: string;
  readonly maxStack: number;
  readonly maxDurabilityFp: number;
  readonly maxHealthFp: number;
  readonly baseValueMinor: bigint;
  readonly physics: PhysicalProfile;
}

export interface ItemInstance {
  readonly instanceId: string;
  readonly itemId: string;
  readonly quantity: number;
  readonly durabilityFp: number;
  readonly healthFp: number;
}

export interface LedgerEntry {
  readonly entryId: string;
  readonly debitAccountId: string;
  readonly creditAccountId: string;
  readonly currencyId: string;
  readonly amountMinor: bigint;
  readonly hlcTimestamp: string;
  readonly receiptDigestHex: string;
}
