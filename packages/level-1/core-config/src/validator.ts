// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { ConfigError, type ConfigFieldSpec, type ConfigIssue, type ConfigSchema } from "./types.js";

function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== "object") return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function coerceAndValidateField(
  raw: unknown,
  spec: ConfigFieldSpec,
  path: string,
  issues: ConfigIssue[]
): unknown {
  const value = raw === undefined ? spec.defaultValue : raw;
  if (value === undefined) {
    if (spec.required !== false) {
      issues.push({ path, code: "CONFIG_MISSING_REQUIRED", message: `Missing required config field: ${path}` });
    }
    return undefined;
  }

  let coerced: unknown = value;
  switch (spec.kind) {
    case "string": {
      if (typeof value !== "string") {
        issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected string at ${path}` });
        return undefined;
      }
      if (!spec.allowEmpty && value.trim() === "") {
        issues.push({ path, code: "CONFIG_CONSTRAINT_VIOLATION", message: `Empty string not allowed at ${path}` });
        return undefined;
      }
      coerced = value;
      break;
    }
    case "number": {
      if (typeof value === "number") {
        if (!Number.isFinite(value)) {
          issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected finite number at ${path}` });
          return undefined;
        }
        coerced = value;
      } else if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed === "") {
          issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Empty string is not a valid number at ${path}` });
          return undefined;
        }
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) {
          issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Invalid numeric string at ${path}` });
          return undefined;
        }
        coerced = parsed;
      } else {
        issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected number at ${path}` });
        return undefined;
      }
      break;
    }
    case "boolean": {
      if (typeof value === "boolean") {
        coerced = value;
      } else if (typeof value === "string") {
        const norm = value.trim().toLowerCase();
        if (norm === "true" || norm === "1") coerced = true;
        else if (norm === "false" || norm === "0") coerced = false;
        else {
          issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Invalid boolean string at ${path}` });
          return undefined;
        }
      } else {
        issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected boolean at ${path}` });
        return undefined;
      }
      break;
    }
    case "enum": {
      if (!spec.allowedValues || !spec.allowedValues.includes(value)) {
        issues.push({
          path,
          code: "CONFIG_CONSTRAINT_VIOLATION",
          message: `Value at ${path} is not in allowedValues`
        });
        return undefined;
      }
      coerced = value;
      break;
    }
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected object at ${path}` });
        return undefined;
      }
      const objOut: Record<string, unknown> = {};
      if (spec.properties) {
        for (const [k, propSpec] of Object.entries(spec.properties)) {
          const childVal = (value as Record<string, unknown>)[k];
          const validatedChild = coerceAndValidateField(childVal, propSpec, `${path}.${k}`, issues);
          if (validatedChild !== undefined) objOut[k] = validatedChild;
        }
      } else {
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          objOut[k] = v;
        }
      }
      coerced = objOut;
      break;
    }
    case "array": {
      if (!Array.isArray(value)) {
        issues.push({ path, code: "CONFIG_TYPE_MISMATCH", message: `Expected array at ${path}` });
        return undefined;
      }
      coerced = spec.itemSpec
        ? value.map((item, idx) =>
            coerceAndValidateField(item, spec.itemSpec as ConfigFieldSpec, `${path}[${idx}]`, issues)
          )
        : value.slice();
      break;
    }
  }

  if (spec.validate) {
    const check = spec.validate(coerced);
    if (!check.ok) {
      issues.push({
        path,
        code: "CONFIG_CONSTRAINT_VIOLATION",
        // Never interpolate secret raw values into error messages
        message: spec.secret ? `Validation failed at secret field ${path}` : check.error
      });
      return undefined;
    }
    coerced = check.value;
  }

  return coerced;
}

export function validateAndCoerceConfig<T extends Record<string, unknown>>(
  raw: Readonly<Record<string, unknown>>,
  schema: ConfigSchema<T>
): Result<Readonly<T>, ConfigError> {
  const issues: ConfigIssue[] = [];
  const out: Record<string, unknown> = {};

  for (const key of Object.keys(schema)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const spec = schema[key as keyof T] as ConfigFieldSpec;
    const val = coerceAndValidateField(raw[key], spec, key, issues);
    if (val !== undefined) out[key] = val;
  }

  if (issues.length > 0) {
    return err(new ConfigError("CONFIG_INVALID_SCHEMA", "Configuration validation failed", issues));
  }

  return ok(deepFreeze(out) as Readonly<T>);
}
