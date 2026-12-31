// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import type { HlcStamp } from "@lexsank/core-time";
import type { SlmResourceTelemetrySnapshot, SlmTokenUsage } from "./telemetry.js";

export type SlmStreamChannel = "reasoning" | "content";

export type SlmFinishReason =
  | "stop"
  | "length"
  | "tool_calls"
  | "stop_sequence"
  | "aborted"
  | "resource_limit"
  | "error";

export interface SlmTokenDeltaEvent {
  readonly kind: "token_delta";
  readonly channel: SlmStreamChannel;
  readonly text: string;
  readonly tokenId?: number;
  readonly logprob?: number;
  readonly isSpecial?: boolean;
}

export interface SlmReasoningBoundaryEvent {
  readonly kind: "reasoning_boundary";
  readonly phase: "start" | "end";
  readonly delimiter?: string;
  readonly elapsedReasoningMs?: number;
}

export interface SlmToolCallDeltaEvent {
  readonly kind: "tool_call_delta";
  readonly index: number;
  readonly callId?: string;
  readonly name?: string;
  readonly argumentsJsonDelta: string;
}

export interface SlmTelemetryEvent {
  readonly kind: "telemetry";
  readonly snapshot: SlmResourceTelemetrySnapshot;
}

export interface SlmDoneEvent {
  readonly kind: "done";
  readonly finishReason: SlmFinishReason;
  readonly usage: SlmTokenUsage;
  readonly finalTelemetry?: SlmResourceTelemetrySnapshot;
  readonly matchedStopSequence?: string;
}

export type SlmStreamPayload =
  | SlmTokenDeltaEvent
  | SlmReasoningBoundaryEvent
  | SlmToolCallDeltaEvent
  | SlmTelemetryEvent
  | SlmDoneEvent;

export interface SlmStreamEnvelope {
  readonly schemaVersion: 1;
  readonly requestId: string;
  readonly sessionId: string;
  readonly sequence: number;
  readonly emittedAtMs: number;
  readonly hlc?: HlcStamp;
  readonly digestHex?: string;
  readonly event: SlmStreamPayload;
}
