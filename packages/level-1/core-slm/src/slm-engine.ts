// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { BoundedHlcClock, ClockProvider } from "@lexsank/core-time";
import { createSlmError, type SlmError } from "./errors.js";
import {
  DEFAULT_SLM_FEATURE_FLAGS,
  negotiateSlmCapabilities,
  type NegotiatedSlmFeatures,
  type SlmFeatureFlags,
  type SlmFeaturePolicy
} from "./features.js";
import type {
  SlmBackendPort,
  SlmModelArtifactDescriptor,
  SlmModelLoaderPort,
  SlmResourceMonitorPort,
  SlmTelemetryPort,
  SlmTokenizerPort
} from "./ports/index.js";
import type { SlmPromptBounds, SlmPromptRequest } from "./prompt.js";
import { SLM_SCHEMA_VERSION, validateSlmPromptRequest } from "./schemas.js";
import type { SlmStreamEnvelope, SlmStreamPayload } from "./stream.js";
import type { SlmResourceBudget } from "./telemetry.js";

export type SlmEngineState = "idle" | "initializing" | "ready" | "generating" | "error" | "closed";

export interface SlmEngineConfig {
  readonly sessionId: string;
  readonly modelId: string;
  readonly clock: ClockProvider;
  readonly hlcClock?: BoundedHlcClock;
  readonly loader: SlmModelLoaderPort;
  readonly backend: SlmBackendPort;
  readonly tokenizer?: SlmTokenizerPort;
  readonly resourceMonitor?: SlmResourceMonitorPort;
  readonly telemetry?: SlmTelemetryPort;
  readonly requestedFeatures?: SlmFeatureFlags;
  readonly featurePolicy?: SlmFeaturePolicy;
  readonly promptBounds?: SlmPromptBounds;
  readonly resourceBudget?: SlmResourceBudget;
}

export class SlmEngine {
  private readonly config: SlmEngineConfig;
  private state: SlmEngineState = "idle";
  private loadedDescriptor: SlmModelArtifactDescriptor | undefined;

  public constructor(config: SlmEngineConfig) {
    this.config = config;
  }

  public getState(): SlmEngineState {
    return this.state;
  }

  public getLoadedModel(): SlmModelArtifactDescriptor | undefined {
    return this.loadedDescriptor;
  }

  private recordError(error: SlmError, requestId?: string): SlmError {
    this.config.telemetry?.emitError(error, requestId);
    return error;
  }

  public async init(ctx: ExecutionContext): Promise<Result<NegotiatedSlmFeatures, SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(this.recordError(createSlmError("SLM_ABORTED", active.error.message)));
    if (this.state !== "idle") {
      return err(this.recordError(createSlmError("SLM_INVALID_STATE", `Cannot init from state '${this.state}'`)));
    }
    this.state = "initializing";

    const negotiated = negotiateSlmCapabilities(
      this.config.requestedFeatures ?? DEFAULT_SLM_FEATURE_FLAGS,
      this.config.backend.capabilities(),
      this.config.featurePolicy
    );
    if (!negotiated.ok) {
      this.state = "error";
      return err(this.recordError(negotiated.error));
    }

    const artifactRes = await this.config.loader.resolveArtifact(this.config.modelId, ctx);
    if (!artifactRes.ok) {
      this.state = "error";
      return err(this.recordError(artifactRes.error));
    }

    const integrityRes = await this.config.loader.verifyIntegrity(artifactRes.value, ctx);
    if (!integrityRes.ok) {
      this.state = "error";
      return err(this.recordError(integrityRes.error));
    }

    const loadRes = await this.config.backend.load(artifactRes.value, ctx);
    if (!loadRes.ok) {
      this.state = "error";
      return err(this.recordError(loadRes.error));
    }

    this.loadedDescriptor = artifactRes.value;
    this.state = "ready";
    return negotiated;
  }

  public async generate(
    request: SlmPromptRequest,
    onEnvelope: (envelope: SlmStreamEnvelope) => void,
    ctx: ExecutionContext
  ): Promise<Result<readonly SlmStreamEnvelope[], SlmError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(this.recordError(createSlmError("SLM_ABORTED", active.error.message), request.requestId));
    }
    if (this.state !== "ready" || !this.loadedDescriptor) {
      return err(this.recordError(createSlmError("SLM_MODEL_NOT_LOADED", "SLM engine is not ready"), request.requestId));
    }

    const validPrompt = validateSlmPromptRequest(request, this.config.promptBounds);
    if (!validPrompt.ok) {
      return err(this.recordError(validPrompt.error, request.requestId));
    }

    if (this.config.tokenizer) {
      const countRes = await this.config.tokenizer.countTokens(request.messages, ctx);
      if (!countRes.ok) {
        return err(this.recordError(countRes.error, request.requestId));
      }
      if (countRes.value + request.sampling.maxOutputTokens > this.loadedDescriptor.contextLength) {
        return err(
          this.recordError(
            createSlmError("SLM_CONTEXT_LENGTH_EXCEEDED", "Prompt + maxOutputTokens exceeds model contextLength"),
            request.requestId
          )
        );
      }
    }

    if (this.config.resourceMonitor && this.config.resourceBudget) {
      const budget = this.config.resourceBudget;
      if (budget.abortOnThermalCritical) {
        const thermalRes = await this.config.resourceMonitor.sampleThermal(ctx);
        if (thermalRes.ok && thermalRes.value.state === "critical") {
          return err(
            this.recordError(
              createSlmError("SLM_THERMAL_THROTTLE_ABORT", "Generation aborted due to critical thermal state"),
              request.requestId
            )
          );
        }
      }
      const memRes = await this.config.resourceMonitor.sampleMemory(ctx);
      if (memRes.ok) {
        if (
          budget.maxDeviceVramBytes !== undefined &&
          memRes.value.deviceVramUsedBytes !== undefined &&
          memRes.value.deviceVramUsedBytes > budget.maxDeviceVramBytes
        ) {
          return err(
            this.recordError(
              createSlmError("SLM_RESOURCE_EXHAUSTED", "Device VRAM usage exceeds budget"),
              request.requestId
            )
          );
        }
        if (
          budget.maxHostRamBytes !== undefined &&
          memRes.value.hostRamUsedBytes !== undefined &&
          memRes.value.hostRamUsedBytes > budget.maxHostRamBytes
        ) {
          return err(
            this.recordError(
              createSlmError("SLM_RESOURCE_EXHAUSTED", "Host RAM usage exceeds budget"),
              request.requestId
            )
          );
        }
      }
    }

    this.state = "generating";
    const envelopes: SlmStreamEnvelope[] = [];
    let seq = 0;

    const emit = (event: SlmStreamPayload): void => {
      const env: SlmStreamEnvelope = {
        schemaVersion: SLM_SCHEMA_VERSION,
        requestId: request.requestId,
        sessionId: this.config.sessionId,
        sequence: seq++,
        emittedAtMs: this.config.clock.nowMs(),
        ...(this.config.hlcClock ? { hlc: this.config.hlcClock.now() } : {}),
        event
      };
      if (event.kind === "telemetry") {
        this.config.telemetry?.emitSnapshot(event.snapshot);
      } else if (event.kind === "done" && event.finalTelemetry) {
        this.config.telemetry?.emitSnapshot(event.finalTelemetry);
      }
      envelopes.push(env);
      onEnvelope(env);
    };

    try {
      const streamRes = await this.config.backend.generateStream(request, emit, ctx);
      if (!streamRes.ok) {
        this.state = "ready";
        return err(this.recordError(streamRes.error, request.requestId));
      }
      const last = envelopes[envelopes.length - 1];
      if (last && !last.digestHex) {
        const digest = await digestHex("SHA-256", canonicalJson({
          requestId: request.requestId,
          count: envelopes.length
        }));
        const sealed: SlmStreamEnvelope = { ...last, digestHex: digest };
        envelopes[envelopes.length - 1] = sealed;
      }
      this.state = "ready";
      return ok(envelopes);
    } catch {
      this.state = "error";
      return err(this.recordError(createSlmError("SLM_BACKEND_FAILURE", "Unexpected backend stream error"), request.requestId));
    }
  }

  public async reset(ctx: ExecutionContext): Promise<Result<void, SlmError>> {
    if (this.state === "closed") {
      return err(this.recordError(createSlmError("SLM_INVALID_STATE", "Cannot reset a closed SLM engine")));
    }
    const res = await this.config.backend.reset(ctx);
    if (!res.ok) return res;
    this.state = this.loadedDescriptor ? "ready" : "idle";
    return ok(undefined);
  }

  public async dispose(): Promise<void> {
    if (this.state === "closed") return;
    await this.config.backend.dispose();
    this.loadedDescriptor = undefined;
    this.state = "closed";
  }
}
