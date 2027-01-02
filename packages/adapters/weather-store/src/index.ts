// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import type { AtmosphericSnapshot } from "@lexsank/core-weather-atmosphere";

export interface WeatherSqlExecutorPort {
  exec(sql: string): void;
  run(sql: string, params: readonly (string | number | null)[]): void;
  get<T extends Record<string, unknown>>(sql: string, params: readonly (string | number | null)[]): T | undefined;
}

export interface WeatherStoreError {
  readonly code: "SQL_ERROR" | "NOT_FOUND";
  readonly message: string;
}

export class WeatherStoreAdapter {
  public constructor(private readonly db: WeatherSqlExecutorPort) {}

  public initSchema(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS weather_snapshots (tenant_id TEXT NOT NULL, zone_id TEXT NOT NULL, world_tick INTEGER NOT NULL, state_hash TEXT NOT NULL, snapshot_json TEXT NOT NULL, PRIMARY KEY (tenant_id, zone_id, world_tick));"
    );
  }

  public saveSnapshot(tenantId: string, snapshot: AtmosphericSnapshot): Result<void, WeatherStoreError> {
    try {
      const json = canonicalJson(snapshot);
      this.db.run(
        "INSERT INTO weather_snapshots (tenant_id, zone_id, world_tick, state_hash, snapshot_json) VALUES (?, ?, ?, ?, ?) ON CONFLICT(tenant_id, zone_id, world_tick) DO UPDATE SET state_hash=excluded.state_hash, snapshot_json=excluded.snapshot_json",
        [tenantId, snapshot.zoneId, snapshot.worldTick, snapshot.stateHashHex, json]
      );
      return ok(undefined);
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "saveSnapshot failed" });
    }
  }

  public loadLatestSnapshot(tenantId: string, zoneId: string): Result<AtmosphericSnapshot, WeatherStoreError> {
    try {
      const row = this.db.get<{ snapshot_json: string }>(
        "SELECT snapshot_json FROM weather_snapshots WHERE tenant_id = ? AND zone_id = ? ORDER BY world_tick DESC LIMIT 1",
        [tenantId, zoneId]
      );
      if (!row) return err({ code: "NOT_FOUND", message: `No snapshot for zone ${zoneId}` });
      return ok(JSON.parse(row.snapshot_json, safeJsonReviver) as AtmosphericSnapshot);
    } catch (cause) {
      return err({ code: "SQL_ERROR", message: cause instanceof Error ? cause.message : "loadLatestSnapshot failed" });
    }
  }
}
