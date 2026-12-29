// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SchemaValidationError, type SchemaIssue } from "./errors.js";
import { isForbiddenKey, resolveLimits } from "./guards.js";
import type {
  SchemaDefinition,
  SchemaLimits,
  SchemaNode,
  UnknownFieldPolicy,
  ValidationOptions
} from "./types.js";

interface WalkState {
  nodes: number;
  readonly limits: SchemaLimits;
  readonly unknownFields: UnknownFieldPolicy;
  readonly abortEarly: boolean;
  readonly issues: SchemaIssue[];
  readonly seen: WeakSet<object>;
}

function shouldStop(state: WalkState): boolean {
  return state.abortEarly && state.issues.length > 0;
}

function validateNode(
  node: SchemaNode,
  value: unknown,
  path: string,
  depth: number,
  state: WalkState
): unknown {
  if (shouldStop(state)) return undefined;
  state.nodes += 1;
  if (state.nodes > state.limits.maxNodes) {
    state.issues.push({
      path,
      code: "LIMIT_EXCEEDED",
      message: `Max node count (${state.limits.maxNodes}) exceeded`
    });
    return undefined;
  }
  if (depth > state.limits.maxDepth) {
    state.issues.push({
      path,
      code: "LIMIT_EXCEEDED",
      message: `Max depth (${state.limits.maxDepth}) exceeded`
    });
    return undefined;
  }

  switch (node.kind) {
    case "null": {
      if (value !== null) {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected null", expected: "null", received: typeof value });
      }
      return null;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected boolean", expected: "boolean", received: typeof value });
      }
      return value;
    }
    case "literal": {
      if (value !== node.value) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Expected literal ${String(node.value)}` });
      }
      return value;
    }
    case "string": {
      if (typeof value !== "string") {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected string", expected: "string", received: typeof value });
        return undefined;
      }
      if (value.length > state.limits.maxStringLength) {
        state.issues.push({ path, code: "LIMIT_EXCEEDED", message: `String exceeds maxStringLength (${state.limits.maxStringLength})` });
        return undefined;
      }
      if (node.minLength !== undefined && value.length < node.minLength) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `String length < ${node.minLength}` });
      }
      if (node.maxLength !== undefined && value.length > node.maxLength) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `String length > ${node.maxLength}` });
      }
      if (node.enum && !node.enum.includes(value)) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Value not in enum` });
      }
      return value;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected finite number", expected: "number", received: typeof value });
        return undefined;
      }
      if (node.integer && !Number.isInteger(value)) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: "Expected integer" });
      }
      if (node.min !== undefined && value < node.min) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Number < ${node.min}` });
      }
      if (node.max !== undefined && value > node.max) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Number > ${node.max}` });
      }
      return value;
    }
    case "nullable": {
      if (value === null) return null;
      return validateNode(node.inner, value, path, depth + 1, state);
    }
    case "array": {
      if (!Array.isArray(value)) {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected array", expected: "array", received: typeof value });
        return undefined;
      }
      if (state.seen.has(value)) {
        state.issues.push({ path, code: "CIRCULAR_REFERENCE", message: "Circular array reference" });
        return undefined;
      }
      if (value.length > state.limits.maxArrayLength) {
        state.issues.push({ path, code: "LIMIT_EXCEEDED", message: `Array length exceeds ${state.limits.maxArrayLength}` });
        return undefined;
      }
      if (node.minItems !== undefined && value.length < node.minItems) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Array length < ${node.minItems}` });
      }
      if (node.maxItems !== undefined && value.length > node.maxItems) {
        state.issues.push({ path, code: "CONSTRAINT_VIOLATION", message: `Array length > ${node.maxItems}` });
      }
      state.seen.add(value);
      const out = value.map((item, idx) => validateNode(node.items, item, `${path}[${idx}]`, depth + 1, state));
      state.seen.delete(value);
      return out;
    }
    case "object": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected object", expected: "object", received: value === null ? "null" : typeof value });
        return undefined;
      }
      const obj = value as Record<string, unknown>;
      if (state.seen.has(obj)) {
        state.issues.push({ path, code: "CIRCULAR_REFERENCE", message: "Circular object reference" });
        return undefined;
      }
      const keys = Object.keys(obj);
      if (keys.length > state.limits.maxKeys) {
        state.issues.push({ path, code: "LIMIT_EXCEEDED", message: `Object key count exceeds ${state.limits.maxKeys}` });
        return undefined;
      }

      state.seen.add(obj);
      const out: Record<string, unknown> = {};
      const policy = node.unknownFields ?? state.unknownFields;

      for (const key of keys) {
        if (isForbiddenKey(key)) {
          state.issues.push({ path: path ? `${path}.${key}` : key, code: "UNSAFE_KEY", message: `Forbidden key: ${key}` });
          continue;
        }
        if (!Object.hasOwn(node.properties, key)) {
          if (policy === "reject") {
            state.issues.push({ path: path ? `${path}.${key}` : key, code: "UNKNOWN_FIELD", message: `Unknown field: ${key}` });
          } else if (policy === "passthrough") {
            out[key] = obj[key];
          }
        }
      }

      for (const [propKey, propSpec] of Object.entries(node.properties)) {
        if (shouldStop(state)) break;
        const propPath = path ? `${path}.${propKey}` : propKey;
        const hasKey = Object.hasOwn(obj, propKey) && obj[propKey] !== undefined;
        if (!hasKey) {
          if (!propSpec.optional) {
            state.issues.push({ path: propPath, code: "REQUIRED_FIELD", message: `Missing required field: ${propKey}` });
          }
          continue;
        }
        out[propKey] = validateNode(propSpec.schema, obj[propKey], propPath, depth + 1, state);
      }

      state.seen.delete(obj);
      return out;
    }
    case "union": {
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        state.issues.push({ path, code: "INVALID_TYPE", message: "Expected discriminated union object" });
        return undefined;
      }
      const obj = value as Record<string, unknown>;
      const disc = obj[node.discriminator];
      if (typeof disc !== "string" || !Object.hasOwn(node.variants, disc)) {
        state.issues.push({
          path: path ? `${path}.${node.discriminator}` : node.discriminator,
          code: "INVALID_DISCRIMINATOR",
          message: `Invalid union discriminator value`
        });
        return undefined;
      }
      const variant = node.variants[disc];
      if (!variant) return undefined;
      return validateNode(variant, value, path, depth + 1, state);
    }
  }
}

export function validateSchema<T>(
  schema: SchemaDefinition<T>,
  input: unknown,
  options?: ValidationOptions
): Result<T, SchemaValidationError> {
  const state: WalkState = {
    nodes: 0,
    limits: resolveLimits(options?.limits),
    unknownFields: options?.unknownFields ?? schema.unknownFields ?? "reject",
    abortEarly: options?.abortEarly ?? false,
    issues: [],
    seen: new WeakSet<object>()
  };

  const out = validateNode(schema.node, input, "$", 0, state);
  if (state.issues.length > 0) {
    return err(
      new SchemaValidationError("SCHEMA_VALIDATION_FAILED", `Schema validation failed for ${schema.id}@${schema.version}`, {
        schemaId: schema.id,
        schemaVersion: schema.version,
        issues: state.issues
      })
    );
  }
  return ok(out as T);
}
