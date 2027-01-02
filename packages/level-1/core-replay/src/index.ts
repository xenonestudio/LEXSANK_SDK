// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";

export interface ReplayFrame<TInput = unknown> {
  readonly tick: number;
  readonly input: TInput;
  readonly prevDigestHex: string;
  readonly frameDigestHex: string;
}

export interface ReplayError {
  readonly code: "TICK_REGRESSION" | "REPLAY_TAMPERED";
  readonly message: string;
}

export class ReplayRecorder<TInput = unknown> {
  private readonly frames: ReplayFrame<TInput>[] = [];
  private lastTick = -1;
  private lastDigest = "0".repeat(64);

  public constructor(public readonly sessionId: string) {}

  public async record(tick: number, input: TInput): Promise<Result<ReplayFrame<TInput>, ReplayError>> {
    if (!Number.isInteger(tick) || tick <= this.lastTick) {
      return err({ code: "TICK_REGRESSION", message: `Tick ${tick} must be > ${this.lastTick}` });
    }
    const frameDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({ sessionId: this.sessionId, tick, prevDigestHex: this.lastDigest, input })
    );
    const frame: ReplayFrame<TInput> = {
      tick,
      input,
      prevDigestHex: this.lastDigest,
      frameDigestHex
    };
    this.frames.push(frame);
    this.lastTick = tick;
    this.lastDigest = frameDigestHex;
    return ok(frame);
  }

  public getFrames(): readonly ReplayFrame<TInput>[] {
    return this.frames.slice();
  }
}

export async function verifyReplayChain<TInput>(
  sessionId: string,
  frames: readonly ReplayFrame<TInput>[]
): Promise<Result<true, ReplayError>> {
  let expectedPrev = "0".repeat(64);
  let lastTick = -1;

  for (const frame of frames) {
    if (!Number.isInteger(frame.tick) || frame.tick <= lastTick) {
      return err({ code: "TICK_REGRESSION", message: `Invalid tick order at ${frame.tick}` });
    }
    if (!timingSafeEqualHex(frame.prevDigestHex, expectedPrev)) {
      return err({ code: "REPLAY_TAMPERED", message: `Broken hash chain at tick ${frame.tick}` });
    }
    const recomputed = await digestHex(
      "SHA-256",
      canonicalJson({ sessionId, tick: frame.tick, prevDigestHex: frame.prevDigestHex, input: frame.input })
    );
    if (!timingSafeEqualHex(frame.frameDigestHex, recomputed)) {
      return err({ code: "REPLAY_TAMPERED", message: `Frame digest mismatch at tick ${frame.tick}` });
    }
    expectedPrev = frame.frameDigestHex;
    lastTick = frame.tick;
  }

  return ok(true);
}
