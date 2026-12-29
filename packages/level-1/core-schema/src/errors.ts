// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError } from "@lexsank/core-kernel";

export type SchemaIssueCode =
  | "INVALID_TYPE"
  | "REQUIRED_FIELD"
  | "UNKNOWN_FIELD"
  | "CONSTRAINT_VIOLATION"
  | "UNSAFE_KEY"
  | "LIMIT_EXCEEDED"
  | "INVALID_DISCRIMINATOR"
  | "CIRCULAR_REFERENCE";

export interface SchemaIssue {
  readonly path: string;
  readonly code: SchemaIssueCode;
  readonly message: string;
  readonly expected?: string;
  readonly received?: string;
}

export type SchemaErrorCode =
  | "SCHEMA_VALIDATION_FAILED"
  | "SCHEMA_SERIALIZATION_FAILED"
  | "SCHEMA_DESERIALIZATION_FAILED"
  | "SCHEMA_NOT_FOUND"
  | "SCHEMA_VERSION_CONFLICT"
  | "SCHEMA_MIGRATION_FAILED"
  | "SCHEMA_INCOMPATIBLE";

export class SchemaValidationError extends KernelError {
  public readonly schemaCode: SchemaErrorCode;
  public readonly schemaId?: string;
  public readonly schemaVersion?: string;
  public readonly issues: readonly SchemaIssue[];

  public constructor(
    code: SchemaErrorCode,
    message: string,
    options?: {
      readonly schemaId?: string;
      readonly schemaVersion?: string;
      readonly issues?: readonly SchemaIssue[];
      readonly details?: Record<string, unknown>;
      readonly statusCode?: number;
    }
  ) {
    const safeDetails = options?.details ? redactObject(options.details) : undefined;
    super({
      code,
      message,
      statusCode: options?.statusCode ?? 400,
      ...(safeDetails !== undefined ? { details: safeDetails } : {})
    });
    this.name = "SchemaValidationError";
    this.schemaCode = code;
    if (options?.schemaId !== undefined) this.schemaId = options.schemaId;
    if (options?.schemaVersion !== undefined) this.schemaVersion = options.schemaVersion;
    this.issues = Object.freeze([...(options?.issues ?? [])]);
  }
}
