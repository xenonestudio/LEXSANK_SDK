// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SchemaValidationError } from "./errors.js";
import type {
  CompatibilityMode,
  SchemaDefinition,
  SchemaMigration,
  SchemaNode,
  SchemaVersion
} from "./types.js";

function isNodeCompatible(prev: SchemaNode, next: SchemaNode): boolean {
  if (prev.kind !== next.kind) return false;
  if (prev.kind === "object" && next.kind === "object") {
    // Removing required/existing field or adding a new required field is breaking
    for (const [k, prevProp] of Object.entries(prev.properties)) {
      const nextProp = next.properties[k];
      if (!nextProp) {
        if (!prevProp.optional) return false;
        continue;
      }
      if (!isNodeCompatible(prevProp.schema, nextProp.schema)) return false;
    }
    for (const [k, nextProp] of Object.entries(next.properties)) {
      if (!Object.hasOwn(prev.properties, k) && !nextProp.optional) return false;
    }
  }
  return true;
}

export function checkSchemaCompatibility(
  previous: SchemaDefinition,
  next: SchemaDefinition
): CompatibilityMode {
  if (!isNodeCompatible(previous.node, next.node)) return "BREAKING";
  if (previous.node.kind === "object" && next.node.kind === "object") {
    const prevKeys = Object.keys(previous.node.properties);
    const nextProps = next.node.properties;
    const nextKeys = Object.keys(nextProps);
    if (prevKeys.length === nextKeys.length && prevKeys.every((k) => Object.hasOwn(nextProps, k))) {
      return "FULL";
    }
    return "BACKWARD";
  }
  return "FULL";
}

export class SchemaRegistry {
  private readonly schemas = new Map<string, SchemaDefinition>();
  private readonly migrations = new Map<string, SchemaMigration[]>();

  private key(id: string, version: SchemaVersion): string {
    return `${id}@${version}`;
  }

  public register<T>(schema: SchemaDefinition<T>): Result<void, SchemaValidationError> {
    const k = this.key(schema.id, schema.version);
    if (this.schemas.has(k)) {
      return err(
        new SchemaValidationError(
          "SCHEMA_VERSION_CONFLICT",
          `Schema already registered: ${k}`,
          { schemaId: schema.id, schemaVersion: schema.version, statusCode: 409 }
        )
      );
    }
    this.schemas.set(k, schema as SchemaDefinition);
    return ok(undefined);
  }

  public get(id: string, version: SchemaVersion): SchemaDefinition | undefined {
    return this.schemas.get(this.key(id, version));
  }

  public registerMigration<TFrom, TTo>(
    migration: SchemaMigration<TFrom, TTo>
  ): Result<void, SchemaValidationError> {
    const list = this.migrations.get(migration.schemaId) ?? [];
    list.push(migration as SchemaMigration);
    this.migrations.set(migration.schemaId, list);
    return ok(undefined);
  }

  public evolve<T>(
    schemaId: string,
    fromVersion: SchemaVersion,
    toVersion: SchemaVersion,
    payload: unknown
  ): Result<T, SchemaValidationError> {
    if (fromVersion === toVersion) return ok(payload as T);

    const edges = this.migrations.get(schemaId) ?? [];
    const queue: Array<{ version: SchemaVersion; path: SchemaMigration[] }> = [
      { version: fromVersion, path: [] }
    ];
    const visited = new Set<string>([fromVersion]);

    let head = 0;
    while (head < queue.length) {
      const current = queue[head++];
      if (!current) break;
      for (const edge of edges) {
        if (edge.fromVersion !== current.version || visited.has(edge.toVersion)) continue;
        const nextPath = [...current.path, edge];
        if (edge.toVersion === toVersion) {
          let val: unknown = payload;
          for (const step of nextPath) {
            const res = step.migrate(val);
            if (!res.ok) return res;
            val = res.value;
          }
          return ok(val as T);
        }
        visited.add(edge.toVersion);
        queue.push({ version: edge.toVersion, path: nextPath });
      }
    }

    return err(
      new SchemaValidationError(
        "SCHEMA_MIGRATION_FAILED",
        `No migration path found for ${schemaId}: ${fromVersion} -> ${toVersion}`,
        { schemaId, schemaVersion: toVersion }
      )
    );
  }
}
