// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { CinematicsError } from "./errors.js";

export const CINEMATICS_CAMERA_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;
export const MAX_TRACKS_PER_SEQUENCE = 64 as const;
export const MAX_KEYFRAMES_PER_TRACK = 1_024 as const;
export const MAX_ACTIVE_BLENDS = 8 as const;
export const DEFAULT_TICK_RATE_HZ = 60 as const;
export const MAX_SEQUENCE_DURATION_TICKS = 216_000 as const;

export type CutTransitionKind =
  | "hard_cut"
  | "cross_dissolve"
  | "blend_ease"
  | "whip_pan"
  | "match_cut"
  | "dip_to_black";

export type EasingKind =
  | "linear"
  | "step"
  | "ease_in_cubic"
  | "ease_out_cubic"
  | "ease_in_out_cubic"
  | "cubic_bezier";

export type SequenceState =
  | "idle"
  | "validating"
  | "playing"
  | "paused"
  | "blending_out"
  | "completed"
  | "skipped"
  | "aborted";

export interface FixedVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FixedQuat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface CameraPose {
  readonly position: FixedVec3;
  readonly rotation: FixedQuat;
  readonly fovDegFixed: number;
  readonly nearClipFixed: number;
  readonly farClipFixed: number;
  readonly rollDegFixed: number;
}

export interface CameraKeyframe {
  readonly tick: number;
  readonly pose: CameraPose;
  readonly easing: EasingKind;
}

export interface CameraShot {
  readonly shotId: string;
  readonly startTick: number;
  readonly endTick: number;
  readonly priority: number;
  readonly keyframes: readonly CameraKeyframe[];
}

export interface CameraCutSpec {
  readonly cutId: string;
  readonly fromShotId: string;
  readonly toShotId: string;
  readonly kind: CutTransitionKind;
  readonly startTick: number;
  readonly durationTicks: number;
  readonly easing: EasingKind;
  readonly priority: number;
}

export interface EvaluatedCameraFrame {
  readonly schemaVersion: typeof CINEMATICS_CAMERA_SCHEMA_VERSION;
  readonly sequenceId: string;
  readonly tick: number;
  readonly hlcTimestamp: string;
  readonly activeShotId: string;
  readonly activeCutId?: string;
  readonly blendWeightFixed: number;
  readonly pose: CameraPose;
  readonly frameDigestHex: string;
}

export interface CameraOutputPort {
  applyFrame(frame: EvaluatedCameraFrame, ctx: ExecutionContext): Promise<Result<void, CinematicsError>>;
}
