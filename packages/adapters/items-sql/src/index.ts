// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson } from "@lexsank/core-canonical";
import type { ItemInstance, LedgerEntry } from "@lexsank/core-items-economy";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";

export interface SqlExecutorPort {
  exec(sql: string): void;
  run(sql: string, params: readonly (string | number | bigint | null)[]): void;
  all<T extends Record<string, unknown>>(sql: string, params: readonly (string | number | bigint | null)[]): readonly T[];
}

export interface AdapterSqlError {
  readonly code: "SQL_ERROR" | "NOT_FOUND";
  readonly message: string;
}

export class ItemsSqlAdapter {
  public constructor(
    private readonly db: SqlExecutorPort,
    private readonly hlc: BoundedHlcClock
  ) {}

  public initSchema(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS inventory_items (tenant_id TEXT NOT NULL, container_id TEXT NOT NULL, instance_id TEXT NOT NULL, item_id TEXT NOT NULL, quantity INTEGER NOT NULL, durability_fp INTEGER NOT NULL, health_fp INTEGER NOT NULL, updated_hlc TEXT NOT NULL, PRIMARY KEY (tenant_id, container_id, instance_id));"
    );
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS economy_ledger (tenant_id TEXT NOT NULL, entry_id TEXT NOT NULL, debit_account TEXT NOT NULL, credit_account TEXT NOT NULL, currency_id TEXT NOT NULL, amount_minor TEXT NOT NULL, hlc_timestamp TEXT NOT NULL, receipt_digest TEXT NOT NULL, payload_json TEXT NOT NULL, PRIMARY KEY (tenant_id, entry_id));"
    );
  }

  public upsertItem(
    tenantId: string,
    containerId: string,
    item: ItemInstance
  ): Result<void, AdapterSqlError> {
    try {
      const hlcStamp = formatHlcStamp(this.hlc.now());
      this.db.run(
        "INSERT INTO inventory_items (tenant_id, container_id, instance_id, item_id, quantity, durability_fp, health_fp, updated_hlc) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id, container_id, instance_id) DO UPDATE SET quantity=excluded.quantity, durability_fp=excluded.durability_fp, health_fp=excluded.health_fp, updated_hlc=excluded.updated_hlc",
        [tenantId, containerId, item.instanceId, item.itemId, item.quantity, item.durabilityFp, item.healthFp, hlcStamp]
      );
      return ok(undefined);
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "upsertItem failed" });
    }
  }

  public listItems(tenantId: string, containerId: string): Result<readonly ItemInstance[], AdapterSqlError> {
    try {
      const rows = this.db.all<{
        instance_id: string;
        item_id: string;
        quantity: number;
        durability_fp: number;
        health_fp: number;
      }>(
        "SELECT instance_id, item_id, quantity, durability_fp, health_fp FROM inventory_items WHERE tenant_id = ? AND container_id = ? ORDER BY instance_id",
        [tenantId, containerId]
      );
      return ok(
        rows.map((r) => ({
          instanceId: r.instance_id,
          itemId: r.item_id,
          quantity: Number(r.quantity),
          durabilityFp: Number(r.durability_fp),
          healthFp: Number(r.health_fp)
        }))
      );
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "listItems failed" });
    }
  }

  public appendLedgerEntry(tenantId: string, entry: LedgerEntry): Result<void, AdapterSqlError> {
    try {
      const payload = canonicalJson({
        entryId: entry.entryId,
        debitAccountId: entry.debitAccountId,
        creditAccountId: entry.creditAccountId,
        currencyId: entry.currencyId,
        amountMinor: entry.amountMinor.toString(),
        hlcTimestamp: entry.hlcTimestamp,
        receiptDigestHex: entry.receiptDigestHex
      });
      this.db.run(
        "INSERT OR IGNORE INTO economy_ledger (tenant_id, entry_id, debit_account, credit_account, currency_id, amount_minor, hlc_timestamp, receipt_digest, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          tenantId,
          entry.entryId,
          entry.debitAccountId,
          entry.creditAccountId,
          entry.currencyId,
          entry.amountMinor.toString(),
          entry.hlcTimestamp,
          entry.receiptDigestHex,
          payload
        ]
      );
      return ok(undefined);
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "appendLedgerEntry failed" });
    }
  }

  public listLedgerEntries(tenantId: string): Result<readonly LedgerEntry[], AdapterSqlError> {
    try {
      const rows = this.db.all<{
        entry_id: string;
        debit_account: string;
        credit_account: string;
        currency_id: string;
        amount_minor: string;
        hlc_timestamp: string;
        receipt_digest: string;
      }>(
        "SELECT entry_id, debit_account, credit_account, currency_id, amount_minor, hlc_timestamp, receipt_digest FROM economy_ledger WHERE tenant_id = ? ORDER BY hlc_timestamp, entry_id",
        [tenantId]
      );
      return ok(
        rows.map((r) => ({
          entryId: r.entry_id,
          debitAccountId: r.debit_account,
          creditAccountId: r.credit_account,
          currencyId: r.currency_id,
          amountMinor: BigInt(r.amount_minor),
          hlcTimestamp: r.hlc_timestamp,
          receiptDigestHex: r.receipt_digest
        }))
      );
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "listLedgerEntries failed" });
    }
  }
}
