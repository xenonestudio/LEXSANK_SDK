// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { KernelError } from "@lexsank/core-kernel";

export type StreamErrorCode =
  | "BACKPRESSURE_OVERFLOW"
  | "MAX_SUBSCRIBERS_EXCEEDED"
  | "CHUNK_TOO_LARGE"
  | "STREAM_ABORTED"
  | "STREAM_CLOSED"
  | "INVALID_ARGUMENT";

export class StreamError extends KernelError {
  public readonly streamCode: StreamErrorCode;

  public constructor(code: StreamErrorCode, message: string, statusCode = 400) {
    super({ code, message, statusCode });
    this.name = "StreamError";
    this.streamCode = code;
  }
}
