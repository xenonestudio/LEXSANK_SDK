// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

export type Result<T, E = TransformationError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export type ErrorSeverity = "WARNING" | "ERROR" | "FATAL";

export interface TransformationError {
  readonly code: string;
  readonly stage: string;
  readonly message: string;
  readonly path?: readonly string[];
  readonly severity: ErrorSeverity;
}

export interface TransformationContext {
  readonly pipelineId: string;
  readonly correlationId?: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface TransformationStage<TIn, TOut> {
  readonly id: string;
  readonly description?: string;
  readonly transform: (input: Readonly<TIn>, context: Readonly<TransformationContext>) => Result<TOut>;
}

export interface PipelineOptions {
  readonly mode: "fail-fast" | "collect-errors";
  readonly enforceImmutability?: boolean;
  readonly validateBoundaries?: boolean;
  readonly correlationId?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface PipelineResult<TOut> {
  readonly ok: boolean;
  readonly value?: TOut;
  readonly errors: readonly TransformationError[];
  readonly executedStages: readonly string[];
}

export interface IntegrityRule<T> {
  readonly id: string;
  readonly check: (value: Readonly<T>) => Result<void>;
}

export interface TransformationPipeline<TIn, TOut> {
  readonly id: string;
  pipe<TNext>(stage: TransformationStage<TOut, TNext>): TransformationPipeline<TIn, TNext>;
  validate(rule: IntegrityRule<TOut>): TransformationPipeline<TIn, TOut>;
  execute(input: TIn, options?: PipelineOptions): PipelineResult<TOut>;
}
