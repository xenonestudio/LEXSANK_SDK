// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { scanAndRedactString } from "@lexsank/core-canonical";
import { zeroize } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { validateNormalizedBBox } from "./bbox.js";
import { createVlmError, type VlmError } from "./errors.js";
import type { VlmBackendPort, VlmPreprocessPort, VlmTelemetryPort } from "./ports.js";
import {
  VLM_SCHEMA_VERSION,
  type VlmInferenceResult,
  type VlmModelDescriptor,
  type VlmPromptEnvelope,
  type VlmResourceBudget,
  type VlmResourceTelemetry,
  type VlmStreamEnvelope,
  type VlmThermalState
} from "./types.js";

export type VlmEngineState = "uninitialized" | "initializing" | "ready" | "running" | "error" | "disposed";

const THERMAL_RANK: Readonly<Record<VlmThermalState, number>> = {
  nominal: 0,
  fair: 1,
  serious: 2,
  critical: 3,
  unknown: 1
};

export interface VlmEngineConfig {
  readonly backend: VlmBackendPort;
  readonly preprocess?: VlmPreprocessPort;
  readonly telemetry?: VlmTelemetryPort;
  readonly budget?: VlmResourceBudget;
}

export class VlmEngine {
  private readonly backend: VlmBackendPort;
  private readonly preprocess: VlmPreprocessPort | undefined;
  private readonly telemetry: VlmTelemetryPort | undefined;
  private readonly budget: VlmResourceBudget | undefined;
  private state: VlmEngineState = "uninitialized";
  private inFlight = 0;

  public constructor(config: VlmEngineConfig) {
    this.backend = config.backend;
    this.preprocess = config.preprocess;
    this.telemetry = config.telemetry;
    this.budget = config.budget;
  }

  public getState(): VlmEngineState {
    return this.state;
  }

  private validatePrompt(prompt: VlmPromptEnvelope, desc: VlmModelDescriptor): Result<void, VlmError> {
    if (prompt.schemaVersion !== VLM_SCHEMA_VERSION) {
      return err(createVlmError("VLM_INVALID_PROMPT", "Unsupported VLM prompt schemaVersion."));
    }
    if (!desc.capabilities.includes(prompt.task)) {
      return err(createVlmError("VLM_UNSUPPORTED_TASK", `Task '${prompt.task}' not supported by model '${desc.modelId}'.`));
    }
    if (prompt.images.length < 1 || prompt.images.length > desc.maxImagesPerPrompt) {
      return err(createVlmError("VLM_INVALID_IMAGE", `Image count ${prompt.images.length} out of bounds [1, ${desc.maxImagesPerPrompt}].`));
    }
    const imageIds = new Set<string>();
    for (const img of prompt.images) {
      const { width, height } = img.source;
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width <= 0 ||
        height <= 0 ||
        width > desc.maxImageWidth ||
        height > desc.maxImageHeight
      ) {
        return err(createVlmError("VLM_INVALID_IMAGE", `Image '${img.imageId}' dimensions exceed bounds.`));
      }
      imageIds.add(img.imageId);
    }
    for (const part of prompt.parts) {
      if (part.type === "image" && !imageIds.has(part.imageId)) {
        return err(createVlmError("VLM_INVALID_PROMPT", `Prompt references unknown imageId '${part.imageId}'.`));
      }
      if (part.type === "bbox_ref") {
        const bboxOk = validateNormalizedBBox(part.bbox);
        if (!bboxOk.ok) return bboxOk;
      }
    }
    return ok(undefined);
  }

  private sanitizeTelemetry(t: VlmResourceTelemetry): VlmResourceTelemetry {
    return t.degradationReason
      ? { ...t, degradationReason: scanAndRedactString(t.degradationReason) }
      : t;
  }

  private checkBudget(t: VlmResourceTelemetry): Result<void, VlmError> {
    if (!this.budget) return ok(undefined);
    if (t.memory.peakRamBytes > this.budget.maxRamBytes) {
      return err(createVlmError("VLM_BUDGET_EXCEEDED", "Peak RAM exceeds VLM resource budget."));
    }
    if (
      this.budget.maxVramBytes !== undefined &&
      t.memory.peakVramBytes !== undefined &&
      t.memory.peakVramBytes > this.budget.maxVramBytes
    ) {
      return err(createVlmError("VLM_BUDGET_EXCEEDED", "Peak VRAM exceeds VLM resource budget."));
    }
    if (THERMAL_RANK[t.thermalState] > THERMAL_RANK[this.budget.maxThermalState]) {
      return err(createVlmError("VLM_THERMAL_THROTTLED", `Thermal state '${t.thermalState}' exceeds budget.`));
    }
    return ok(undefined);
  }

  public async initialize(ctx: ExecutionContext): Promise<Result<void, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createVlmError("VLM_ABORTED", active.error.message));
    if (this.state === "disposed") return err(createVlmError("VLM_DISPOSED", "VlmEngine is disposed."));
    this.state = "initializing";
    const res = await this.backend.initialize(ctx);
    if (!res.ok) {
      this.state = "error";
      return res;
    }
    this.state = "ready";
    return ok(undefined);
  }

  public async infer(
    prompt: VlmPromptEnvelope,
    ctx: ExecutionContext
  ): Promise<Result<VlmInferenceResult, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createVlmError("VLM_ABORTED", active.error.message));
    if (this.state === "disposed") return err(createVlmError("VLM_DISPOSED", "VlmEngine is disposed."));
    if (this.state !== "ready") {
      return err(createVlmError("VLM_INFERENCE_FAILED", `Cannot infer in state '${this.state}'.`));
    }
    if (this.budget && this.inFlight >= this.budget.maxConcurrentRequests) {
      return err(createVlmError("VLM_BUDGET_EXCEEDED", "Max concurrent VLM requests reached."));
    }

    const valid = this.validatePrompt(prompt, this.backend.descriptor);
    if (!valid.ok) return valid;

    this.state = "running";
    this.inFlight += 1;
    const transientBytes: Uint8Array[] = [];
    try {
      let effectivePrompt = prompt;
      if (this.preprocess) {
        const preparedImages = [];
        for (const img of prompt.images) {
          const prep = await this.preprocess.prepare(
            img,
            { maxWidth: this.backend.descriptor.maxImageWidth, maxHeight: this.backend.descriptor.maxImageHeight },
            ctx
          );
          if (!prep.ok) return prep;
          if (prep.value.source.kind === "bytes" && img.sensitive) {
            transientBytes.push(prep.value.source.data);
          }
          preparedImages.push(prep.value);
        }
        effectivePrompt = { ...prompt, images: preparedImages };
      }

      const res = await this.backend.infer(effectivePrompt, ctx);
      if (!res.ok) return res;

      for (const det of res.value.detections) {
        const bboxOk = validateNormalizedBBox(det.bbox);
        if (!bboxOk.ok) return bboxOk;
      }
      const cleanTelemetry = this.sanitizeTelemetry(res.value.telemetry);
      const budgetOk = this.checkBudget(cleanTelemetry);
      if (!budgetOk.ok) return budgetOk;

      this.telemetry?.record(cleanTelemetry);
      return ok({ ...res.value, telemetry: cleanTelemetry });
    } finally {
      for (const buf of transientBytes) zeroize(buf);
      this.inFlight -= 1;
      if (this.state === "running") this.state = "ready";
    }
  }

  public async *inferStream(
    prompt: VlmPromptEnvelope,
    ctx: ExecutionContext
  ): AsyncIterable<Result<VlmStreamEnvelope, VlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      yield err(createVlmError("VLM_ABORTED", active.error.message));
      return;
    }
    if (this.state !== "ready") {
      yield err(createVlmError("VLM_INFERENCE_FAILED", `Cannot stream in state '${this.state}'.`));
      return;
    }
    const valid = this.validatePrompt(prompt, this.backend.descriptor);
    if (!valid.ok) {
      yield valid;
      return;
    }

    let expectedSeq = 0;
    for await (const item of this.backend.inferStream(prompt, ctx)) {
      if (ctx.signal?.aborted) {
        yield err(createVlmError("VLM_ABORTED", "Stream aborted."));
        return;
      }
      if (!item.ok) {
        yield item;
        return;
      }
      if (item.value.seq !== expectedSeq) {
        yield err(createVlmError("VLM_STREAM_ORDER_VIOLATION", `Expected seq ${expectedSeq}, received ${item.value.seq}.`));
        return;
      }
      expectedSeq += 1;
      if (item.value.event.kind === "completed") {
        this.telemetry?.record(this.sanitizeTelemetry(item.value.event.telemetry));
      }
      yield item;
    }
  }

  public async reset(ctx: ExecutionContext): Promise<Result<void, VlmError>> {
    if (this.state === "disposed") return err(createVlmError("VLM_DISPOSED", "VlmEngine is disposed."));
    const res = await this.backend.reset(ctx);
    if (res.ok) this.state = "ready";
    return res;
  }

  public async dispose(): Promise<void> {
    if (this.state === "disposed") return;
    await this.backend.dispose();
    this.state = "disposed";
  }
}
