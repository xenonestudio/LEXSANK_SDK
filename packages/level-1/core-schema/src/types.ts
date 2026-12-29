// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { Result } from "@lexsank/core-kernel";
import type { SchemaValidationError } from "./errors.js";

export type SchemaVersion = `${number}.${number}.${number}`;
export type UnknownFieldPolicy = "reject" | "strip" | "passthrough";
export type CompatibilityMode = "BACKWARD" | "FORWARD" | "FULL" | "BREAKING";

export interface SchemaLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxArrayLength: number;
  readonly maxStringLength: number;
  readonly maxKeys: number;
}

export type SchemaNode =
  | {
      readonly kind: "string";
      readonly minLength?: number;
      readonly maxLength?: number;
      readonly enum?: readonly string[];
    }
  | {
      readonly kind: "number";
      readonly min?: number;
      readonly max?: number;
      readonly integer?: boolean;
    }
  | { readonly kind: "boolean" }
  | { readonly kind: "null" }
  | { readonly kind: "literal"; readonly value: string | number | boolean | null }
  | {
      readonly kind: "array";
      readonly items: SchemaNode;
      readonly minItems?: number;
      readonly maxItems?: number;
    }
  | {
      readonly kind: "object";
      readonly properties: Readonly<
        Record<string, { readonly schema: SchemaNode; readonly optional?: boolean }>
      >;
      readonly unknownFields?: UnknownFieldPolicy;
    }
  | {
      readonly kind: "union";
      readonly discriminator: string;
      readonly variants: Readonly<Record<string, SchemaNode>>;
    }
  | { readonly kind: "nullable"; readonly inner: SchemaNode };

export interface SchemaDefinition<T = unknown> {
  readonly id: string;
  readonly version: SchemaVersion;
  readonly title?: string;
  readonly node: SchemaNode;
  readonly unknownFields?: UnknownFieldPolicy;
  readonly _type?: T;
}

export interface ValidationOptions {
  readonly limits?: Partial<SchemaLimits>;
  readonly unknownFields?: UnknownFieldPolicy;
  readonly abortEarly?: boolean;
}

export interface ContractEnvelope<T = unknown> {
  readonly schemaId: string;
  readonly schemaVersion: SchemaVersion;
  readonly serializedAt: string;
  readonly payload: T;
}

export interface SchemaMigration<TFrom = unknown, TTo = unknown> {
  readonly schemaId: string;
  readonly fromVersion: SchemaVersion;
  readonly toVersion: SchemaVersion;
  readonly compatibility: CompatibilityMode;
  readonly migrate: (input: TFrom) => Result<TTo, SchemaValidationError>;
}
