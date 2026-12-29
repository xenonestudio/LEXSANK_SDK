// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";

export type ProtocolId =
  | "in-memory"
  | "ws"
  | "wss"
  | "webrtc-dc"
  | "tcp"
  | "tls"
  | "custom";

export type ChannelErrorCode =
  | "INVALID_FRAME"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_PROTOCOL"
  | "ROUTE_NOT_FOUND"
  | "CRYPTO_ERROR"
  | "REPLAY_DETECTED"
  | "ABORTED"
  | "ADAPTER_ERROR";

export interface ChannelError {
  readonly code: ChannelErrorCode;
  readonly message: string;
  readonly protocol?: ProtocolId;
  readonly route?: string;
  readonly retryable: boolean;
}

export interface TransportSendOptions {
  readonly context: ExecutionContext;
  readonly timeoutMs?: number;
  readonly priority?: "high" | "normal" | "low";
  readonly idempotencyKey?: string;
}

export interface TransportAdapter {
  readonly protocol: ProtocolId;
  readonly maxFrameBytes: number;
  isAvailable(): boolean;
  send(
    frame: Uint8Array,
    target: string,
    options: TransportSendOptions
  ): Promise<Result<void, ChannelError>>;
  onReceive(
    handler: (frame: Uint8Array, source: string) => void
  ): () => void;
  close(reason?: string): Promise<Result<void, ChannelError>>;
}
