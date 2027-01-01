// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { AgentAiError } from "./errors.js";

export const AGENT_AI_SCHEMA_VERSION = 1 as const;

export type NodeStatus = "SUCCESS" | "FAILURE" | "RUNNING";

export type CinematicGait =
  | "stealth"
  | "casual_walk"
  | "brisk_walk"
  | "tactical_jog"
  | "sprint"
  | "crowd_drift";

export type EmotionHint = "neutral" | "alert" | "relaxed" | "urgent";

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface NavigationIntent {
  readonly intentId: string;
  readonly goalCellId: number;
  readonly targetWorld: Vec2;
  readonly gait: CinematicGait;
  readonly priority: number;
  readonly lookAtTarget?: Vec2;
  readonly emotionHint?: EmotionHint;
}

export interface AgentBlackboard {
  readonly agentId: string;
  readonly hlcTimestamp: string;
  readonly currentIntent?: NavigationIntent;
  readonly entries: Readonly<Record<string, unknown>>;
}

export interface DecisionTickOutput {
  readonly status: NodeStatus;
  readonly intent?: NavigationIntent;
}

export interface DecisionNode {
  readonly id: string;
  readonly kind: "selector" | "sequence" | "utility" | "decorator" | "leaf";
  tick(
    board: AgentBlackboard,
    ctx: ExecutionContext
  ): Result<DecisionTickOutput, AgentAiError>;
}

export interface AnimationSignal {
  readonly agentId: string;
  readonly speedNormalized: number;
  readonly turnAngleRad: number;
  readonly leanFactor: number;
  readonly headLookTarget: Vec2;
  readonly gaitBlend: CinematicGait;
  readonly expressionHint: EmotionHint;
}

export interface SpatialGridChunk {
  readonly chunkId: string;
  readonly width: number;
  readonly height: number;
  readonly costRevision: number;
  readonly costs: Uint8Array;
}

export interface SpatialGridPort {
  getChunk(chunkId: string, ctx: ExecutionContext): Result<SpatialGridChunk, AgentAiError>;
}

export interface FlowComputePort {
  computeVectors(
    chunk: SpatialGridChunk,
    goalCellId: number,
    ctx: ExecutionContext
  ): Promise<Result<Float32Array, AgentAiError>>;
}

export interface AgentTelemetryPort {
  recordTick(metrics: Readonly<Record<string, unknown>>, ctx: ExecutionContext): void;
}
