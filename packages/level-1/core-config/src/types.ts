// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export type ConfigErrorCode =
  | "CONFIG_SOURCE_FAILED"
  | "CONFIG_INVALID_SCHEMA"
  | "CONFIG_MISSING_REQUIRED"
  | "CONFIG_TYPE_MISMATCH"
  | "CONFIG_CONSTRAINT_VIOLATION"
  | "CONFIG_FORBIDDEN_KEY"
  | "CONFIG_INVALID_ENV"
  | "CONFIG_MERGE_CONFLICT";

export interface ConfigIssue {
  readonly path: string;
  readonly code: ConfigErrorCode;
  readonly message: string;
  readonly sourceId?: string;
}

export class ConfigError extends KernelError {
  public readonly configCode: ConfigErrorCode;
  public readonly issues: readonly ConfigIssue[];

  public constructor(
    code: ConfigErrorCode,
    message: string,
    issues: readonly ConfigIssue[] = [],
    statusCode = 400
  ) {
    super({ code, message, statusCode });
    this.name = "ConfigError";
    this.configCode = code;
    this.issues = Object.freeze([...issues]);
  }
}

export interface ConfigLayer {
  readonly sourceId: string;
  readonly priority: number;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface ConfigSource {
  readonly id: string;
  readonly priority: number;
  load(
    ctx?: ExecutionContext
  ): Promise<Result<ConfigLayer, ConfigError>> | Result<ConfigLayer, ConfigError>;
}

export type ConfigFieldKind = "string" | "number" | "boolean" | "enum" | "object" | "array";

export interface ConfigFieldSpec<T = unknown> {
  readonly kind: ConfigFieldKind;
  readonly required?: boolean;
  readonly defaultValue?: T;
  readonly envKey?: string;
  readonly secret?: boolean;
  readonly allowEmpty?: boolean;
  readonly allowedValues?: readonly T[];
  readonly validate?: (value: T) => Result<T, string>;
  readonly properties?: Readonly<Record<string, ConfigFieldSpec>>;
  readonly itemSpec?: ConfigFieldSpec;
}

export type ConfigSchema<T extends Record<string, unknown>> = {
  readonly [K in keyof T]: ConfigFieldSpec<T[K]>;
};

export type RuntimeEnvironment = "development" | "test" | "staging" | "production";

export interface EnvironmentResolution {
  readonly raw: string | undefined;
  readonly resolved: RuntimeEnvironment;
  readonly isProduction: boolean;
  readonly strictValidation: boolean;
}

export interface ResolvedConfig<T extends Record<string, unknown>> {
  readonly value: Readonly<T>;
  readonly environment: EnvironmentResolution;
  readonly loadedAtMs: number;
  readonly sources: readonly string[];
  readonly digestHex?: string;
  toRedacted(): Readonly<Record<string, unknown>>;
}
