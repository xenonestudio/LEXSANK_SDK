// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createMcpError, type McpError } from "./errors.js";
import type { McpJsonSchema } from "./types.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function validateJsonAgainstSchema(
  value: unknown,
  schema: McpJsonSchema,
  path = "$"
): Result<void, McpError> {
  if (schema.enum && !schema.enum.includes(value as string | number | boolean | null)) {
    return err(createMcpError("MCP_VALIDATION_FAILED", `Value at ${path} not in enum.`));
  }
  switch (schema.type) {
    case "null":
      return value === null ? ok(undefined) : err(createMcpError("MCP_VALIDATION_FAILED", `Expected null at ${path}.`));
    case "boolean":
      return typeof value === "boolean" ? ok(undefined) : err(createMcpError("MCP_VALIDATION_FAILED", `Expected boolean at ${path}.`));
    case "string":
      if (typeof value !== "string") return err(createMcpError("MCP_VALIDATION_FAILED", `Expected string at ${path}.`));
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        return err(createMcpError("MCP_LIMIT_EXCEEDED", `String at ${path} exceeds maxLength ${schema.maxLength}.`));
      }
      return ok(undefined);
    case "number":
    case "integer":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return err(createMcpError("MCP_VALIDATION_FAILED", `Expected finite number at ${path}.`));
      }
      if (schema.type === "integer" && !Number.isInteger(value)) {
        return err(createMcpError("MCP_VALIDATION_FAILED", `Expected integer at ${path}.`));
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        return err(createMcpError("MCP_VALIDATION_FAILED", `Number at ${path} below minimum ${schema.minimum}.`));
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        return err(createMcpError("MCP_VALIDATION_FAILED", `Number at ${path} above maximum ${schema.maximum}.`));
      }
      return ok(undefined);
    case "array":
      if (!Array.isArray(value)) return err(createMcpError("MCP_VALIDATION_FAILED", `Expected array at ${path}.`));
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        return err(createMcpError("MCP_LIMIT_EXCEEDED", `Array at ${path} exceeds maxItems ${schema.maxItems}.`));
      }
      if (schema.items) {
        for (let i = 0; i < value.length; i++) {
          const r = validateJsonAgainstSchema(value[i], schema.items, `${path}[${i}]`);
          if (!r.ok) return r;
        }
      }
      return ok(undefined);
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return err(createMcpError("MCP_VALIDATION_FAILED", `Expected object at ${path}.`));
      }
      const record = value as Record<string, unknown>;
      for (const k of Object.keys(record)) {
        if (FORBIDDEN_KEYS.has(k)) {
          return err(createMcpError("MCP_SECURITY_VIOLATION", `Forbidden key '${k}' at ${path}.`));
        }
      }
      if (schema.required) {
        for (const reqKey of schema.required) {
          if (!Object.hasOwn(record, reqKey) || record[reqKey] === undefined) {
            return err(createMcpError("MCP_VALIDATION_FAILED", `Missing required property '${reqKey}' at ${path}.`));
          }
        }
      }
      if (schema.properties) {
        for (const k of Object.keys(record)) {
          const propSchema = schema.properties[k];
          if (!propSchema) {
            if (schema.additionalProperties === false) {
              return err(createMcpError("MCP_VALIDATION_FAILED", `Unknown property '${k}' at ${path}.`));
            }
            continue;
          }
          const r = validateJsonAgainstSchema(record[k], propSchema, `${path}.${k}`);
          if (!r.ok) return r;
        }
      }
      return ok(undefined);
    }
  }
}
