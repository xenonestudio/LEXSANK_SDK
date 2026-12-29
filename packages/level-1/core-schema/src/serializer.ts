// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { SchemaValidationError } from "./errors.js";
import type { ContractEnvelope, SchemaDefinition, ValidationOptions } from "./types.js";
import { validateSchema } from "./validator.js";

export function serializeContract<T>(
  schema: SchemaDefinition<T>,
  value: T,
  clock: ClockProvider = new SystemClock()
): Result<string, SchemaValidationError> {
  const valid = validateSchema(schema, value);
  if (!valid.ok) return valid;

  const envelope: ContractEnvelope<T> = {
    schemaId: schema.id,
    schemaVersion: schema.version,
    serializedAt: clock.nowIso(),
    payload: valid.value
  };

  try {
    return ok(canonicalJson(envelope));
  } catch (cause) {
    const msg = cause instanceof Error ? cause.message : "Failed to serialize contract";
    return err(
      new SchemaValidationError("SCHEMA_SERIALIZATION_FAILED", msg, {
        schemaId: schema.id,
        schemaVersion: schema.version
      })
    );
  }
}

export function deserializeContract<T>(
  schema: SchemaDefinition<T>,
  rawJson: string,
  options?: ValidationOptions
): Result<ContractEnvelope<T>, SchemaValidationError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson, safeJsonReviver);
  } catch {
    return err(
      new SchemaValidationError("SCHEMA_DESERIALIZATION_FAILED", "Invalid JSON contract envelope", {
        schemaId: schema.id,
        schemaVersion: schema.version
      })
    );
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return err(
      new SchemaValidationError("SCHEMA_DESERIALIZATION_FAILED", "Contract envelope must be an object", {
        schemaId: schema.id,
        schemaVersion: schema.version
      })
    );
  }

  const env = parsed as Record<string, unknown>;
  if (env["schemaId"] !== schema.id || env["schemaVersion"] !== schema.version) {
    return err(
      new SchemaValidationError(
        "SCHEMA_INCOMPATIBLE",
        `Envelope mismatch: expected ${schema.id}@${schema.version}`,
        { schemaId: schema.id, schemaVersion: schema.version }
      )
    );
  }

  const payloadRes = validateSchema(schema, env["payload"], options);
  if (!payloadRes.ok) return payloadRes;

  return ok({
    schemaId: schema.id,
    schemaVersion: schema.version,
    serializedAt: typeof env["serializedAt"] === "string" ? env["serializedAt"] : "",
    payload: payloadRes.value
  });
}
