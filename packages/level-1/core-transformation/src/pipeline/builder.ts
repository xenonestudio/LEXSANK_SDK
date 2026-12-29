// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type {
  IntegrityRule,
  PipelineOptions,
  PipelineResult,
  TransformationContext,
  TransformationError,
  TransformationPipeline,
  TransformationStage
} from "../types.js";
import { deepFreeze, safeClone } from "../utils/immutability.js";

type PipelineStep =
  | { readonly kind: "stage"; readonly id: string; readonly stage: TransformationStage<unknown, unknown> }
  | { readonly kind: "rule"; readonly id: string; readonly rule: IntegrityRule<unknown> };

function buildPipeline<TIn, TOut>(
  id: string,
  steps: readonly PipelineStep[]
): TransformationPipeline<TIn, TOut> {
  return {
    id,
    pipe<TNext>(stage: TransformationStage<TOut, TNext>): TransformationPipeline<TIn, TNext> {
      const nextSteps: PipelineStep[] = [
        ...steps,
        { kind: "stage", id: stage.id, stage: stage as unknown as TransformationStage<unknown, unknown> }
      ];
      return buildPipeline<TIn, TNext>(id, nextSteps);
    },
    validate(rule: IntegrityRule<TOut>): TransformationPipeline<TIn, TOut> {
      const nextSteps: PipelineStep[] = [
        ...steps,
        { kind: "rule", id: rule.id, rule: rule as unknown as IntegrityRule<unknown> }
      ];
      return buildPipeline<TIn, TOut>(id, nextSteps);
    },
    execute(input: TIn, options?: PipelineOptions): PipelineResult<TOut> {
      const mode = options?.mode ?? "fail-fast";
      const enforceImmutability = options?.enforceImmutability ?? true;
      const errors: TransformationError[] = [];
      const executedStages: string[] = [];

      const context: TransformationContext = deepFreeze({
        pipelineId: id,
        ...(options?.correlationId !== undefined ? { correlationId: options.correlationId } : {}),
        metadata: options?.metadata ? { ...options.metadata } : {}
      });

      let current: unknown = input;
      if (enforceImmutability) {
        const cloned = safeClone(input);
        if (!cloned.ok) {
          return { ok: false, errors: [cloned.error], executedStages };
        }
        current = deepFreeze(cloned.value);
      }

      for (const step of steps) {
        executedStages.push(step.id);
        if (step.kind === "stage") {
          const res = step.stage.transform(current as Readonly<unknown>, context);
          if (!res.ok) {
            errors.push(res.error);
            if (mode === "fail-fast") {
              return { ok: false, errors, executedStages };
            }
            continue;
          }
          current = enforceImmutability ? deepFreeze(res.value) : res.value;
        } else {
          const res = step.rule.check(current as Readonly<unknown>);
          if (!res.ok) {
            errors.push(res.error);
            if (mode === "fail-fast") {
              return { ok: false, errors, executedStages };
            }
          }
        }
      }

      if (errors.length > 0) {
        return { ok: false, errors, executedStages };
      }
      return {
        ok: true,
        value: current as TOut,
        errors: [],
        executedStages
      };
    }
  };
}

export function createPipeline<TIn>(id: string): TransformationPipeline<TIn, TIn> {
  return buildPipeline<TIn, TIn>(id, []);
}
