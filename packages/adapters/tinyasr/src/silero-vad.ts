// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { createAsrError, type AsrError, type AudioChunkInput, type VadPort } from "@lexsank/core-asr";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export interface SileroVadConfig {
  readonly enabled: boolean;
  readonly speechThreshold?: number;
  readonly silenceThreshold?: number;
  readonly minSpeechMs?: number;
  readonly hangoverMs?: number;
}

export type VadProbabilityFn = (chunk: AudioChunkInput, ctx: ExecutionContext) => Promise<Result<number, AsrError>>;

export class SileroVadRunner implements VadPort {
  private readonly enabled: boolean;
  private readonly speechThreshold: number;
  private readonly silenceThreshold: number;
  private readonly minSpeechMs: number;
  private readonly hangoverMs: number;
  private readonly scoreSpeech: VadProbabilityFn;
  private inSpeech = false;
  private speechAccumMs = 0;
  private silenceAccumMs = 0;
  private ready = true;

  public constructor(config: SileroVadConfig, scoreSpeech: VadProbabilityFn) {
    this.enabled = config.enabled;
    this.speechThreshold = config.speechThreshold ?? 0.5;
    this.silenceThreshold = config.silenceThreshold ?? 0.35;
    this.minSpeechMs = config.minSpeechMs ?? 150;
    this.hangoverMs = config.hangoverMs ?? 300;
    this.scoreSpeech = scoreSpeech;
  }

  public get isReady(): boolean {
    return this.ready;
  }

  public async hasSpeech(chunk: AudioChunkInput, ctx: ExecutionContext): Promise<Result<boolean, AsrError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(createAsrError("ASR_ABORTED", active.error.message));
    if (!this.enabled) return ok(true);

    const probRes = await this.scoreSpeech(chunk, ctx);
    if (!probRes.ok) return probRes;
    const prob = probRes.value;
    const durMs = chunk.durationMs ?? (chunk.pcm.length / chunk.sampleRateHz) * 1000;

    if (!this.inSpeech) {
      if (prob >= this.speechThreshold) {
        this.speechAccumMs += durMs;
        this.silenceAccumMs = 0;
        if (this.speechAccumMs >= this.minSpeechMs) {
          this.inSpeech = true;
        }
      } else {
        this.speechAccumMs = 0;
      }
      return ok(this.inSpeech);
    }

    if (prob < this.silenceThreshold) {
      this.silenceAccumMs += durMs;
      if (this.silenceAccumMs >= this.hangoverMs) {
        this.inSpeech = false;
        this.speechAccumMs = 0;
      }
    } else {
      this.silenceAccumMs = 0;
    }
    return ok(this.inSpeech);
  }

  public async reset(): Promise<Result<void, AsrError>> {
    this.inSpeech = false;
    this.speechAccumMs = 0;
    this.silenceAccumMs = 0;
    return ok(undefined);
  }

  public async dispose(): Promise<Result<void, AsrError>> {
    this.ready = false;
    return this.reset();
  }
}
