// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";
import { createCinematicsError, type CinematicsError } from "./errors.js";
import {
  CINEMATICS_CAMERA_SCHEMA_VERSION,
  FIXED_SCALE,
  MAX_KEYFRAMES_PER_TRACK,
  type CameraPose,
  type CameraShot,
  type EasingKind,
  type EvaluatedCameraFrame,
  type SequenceState
} from "./types.js";

function easeFixed(tFp: number, easing: EasingKind): number {
  const t = Math.max(0, Math.min(FIXED_SCALE, Math.trunc(tFp)));
  if (easing === "step") return t < FIXED_SCALE ? 0 : FIXED_SCALE;
  if (easing === "ease_in_cubic") {
    return Math.trunc((t * t * t) / (FIXED_SCALE * FIXED_SCALE));
  }
  if (easing === "ease_out_cubic") {
    const inv = FIXED_SCALE - t;
    return FIXED_SCALE - Math.trunc((inv * inv * inv) / (FIXED_SCALE * FIXED_SCALE));
  }
  if (easing === "ease_in_out_cubic") {
    if (t < FIXED_SCALE / 2) {
      return Math.trunc((4 * t * t * t) / (FIXED_SCALE * FIXED_SCALE));
    }
    const inv = 2 * FIXED_SCALE - 2 * t;
    return FIXED_SCALE - Math.trunc((inv * inv * inv) / (2 * FIXED_SCALE * FIXED_SCALE));
  }
  return t;
}

function lerpFp(a: number, b: number, tFp: number): number {
  return Math.trunc(a + ((b - a) * tFp) / FIXED_SCALE);
}

export function interpolateCameraPose(a: CameraPose, b: CameraPose, tFp: number, easing: EasingKind): CameraPose {
  const w = easeFixed(tFp, easing);
  return {
    position: {
      x: lerpFp(a.position.x, b.position.x, w),
      y: lerpFp(a.position.y, b.position.y, w),
      z: lerpFp(a.position.z, b.position.z, w)
    },
    rotation: {
      x: lerpFp(a.rotation.x, b.rotation.x, w),
      y: lerpFp(a.rotation.y, b.rotation.y, w),
      z: lerpFp(a.rotation.z, b.rotation.z, w),
      w: lerpFp(a.rotation.w, b.rotation.w, w)
    },
    fovDegFixed: lerpFp(a.fovDegFixed, b.fovDegFixed, w),
    nearClipFixed: lerpFp(a.nearClipFixed, b.nearClipFixed, w),
    farClipFixed: lerpFp(a.farClipFixed, b.farClipFixed, w),
    rollDegFixed: lerpFp(a.rollDegFixed, b.rollDegFixed, w)
  };
}

export function validateShotKeyframes(shot: CameraShot): Result<void, CinematicsError> {
  if (shot.keyframes.length === 0 || shot.keyframes.length > MAX_KEYFRAMES_PER_TRACK) {
    return err(createCinematicsError("CINEMATICS_LIMIT_EXCEEDED", `Invalid keyframe count for shot ${shot.shotId}`));
  }
  let prev = -1;
  for (const kf of shot.keyframes) {
    if (kf.tick <= prev) {
      return err(createCinematicsError("CINEMATICS_NON_MONOTONIC_KEYFRAMES", `Non-monotonic tick ${kf.tick} in shot ${shot.shotId}`));
    }
    prev = kf.tick;
  }
  return ok(undefined);
}

const VALID_TRANSITIONS: Readonly<Record<SequenceState, readonly SequenceState[]>> = {
  idle: ["validating", "playing", "aborted"],
  validating: ["playing", "aborted"],
  playing: ["paused", "blending_out", "completed", "skipped", "aborted"],
  paused: ["playing", "skipped", "aborted"],
  blending_out: ["completed", "skipped", "aborted"],
  completed: ["idle"],
  skipped: ["idle"],
  aborted: ["idle"]
};

export class CinematicSequenceController {
  private state: SequenceState = "idle";

  constructor(
    private readonly sequenceId: string,
    private readonly hlc: BoundedHlcClock
  ) {}

  getState(): SequenceState {
    return this.state;
  }

  transition(next: SequenceState): Result<SequenceState, CinematicsError> {
    if (!VALID_TRANSITIONS[this.state].includes(next)) {
      return err(createCinematicsError("CINEMATICS_INVALID_STATE_TRANSITION", `Cannot transition ${this.state} -> ${next}`));
    }
    this.state = next;
    return ok(this.state);
  }

  async evaluateShotFrame(
    shot: CameraShot,
    tick: number,
    ctx: ExecutionContext
  ): Promise<Result<EvaluatedCameraFrame, CinematicsError>> {
    if (ctx.signal?.aborted) {
      return err(createCinematicsError("CINEMATICS_ABORTED", "Camera evaluation aborted"));
    }
    const valid = validateShotKeyframes(shot);
    if (!valid.ok) return valid;

    const first = shot.keyframes[0]!;
    const last = shot.keyframes[shot.keyframes.length - 1]!;
    let pose = first.pose;
    if (tick >= last.tick) {
      pose = last.pose;
    } else if (tick > first.tick) {
      for (let i = 0; i < shot.keyframes.length - 1; i++) {
        const k0 = shot.keyframes[i]!;
        const k1 = shot.keyframes[i + 1]!;
        if (tick >= k0.tick && tick <= k1.tick) {
          const span = Math.max(1, k1.tick - k0.tick);
          const tFp = Math.trunc(((tick - k0.tick) * FIXED_SCALE) / span);
          pose = interpolateCameraPose(k0.pose, k1.pose, tFp, k0.easing);
          break;
        }
      }
    }

    const base = {
      schemaVersion: CINEMATICS_CAMERA_SCHEMA_VERSION,
      sequenceId: this.sequenceId,
      tick,
      hlcTimestamp: formatHlcStamp(this.hlc.now()),
      activeShotId: shot.shotId,
      blendWeightFixed: FIXED_SCALE,
      pose
    };
    const frameDigestHex = await digestHex("SHA-256", canonicalJson(base));
    return ok({ ...base, frameDigestHex });
  }
}
