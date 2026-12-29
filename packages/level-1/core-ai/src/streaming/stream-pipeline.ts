// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import type { AiStreamEvent, ModelResponse, ModelUsage, ToolCallRequest } from "../contracts.js";
import { AiError } from "../errors.js";

export interface CollectStreamOptions {
  readonly maxBufferedEvents?: number;
  readonly onEvent?: (event: AiStreamEvent) => void;
}

export async function collectStream(
  stream: AsyncIterable<AiStreamEvent>,
  context: ExecutionContext,
  options?: CollectStreamOptions
): Promise<Result<ModelResponse, AiError>> {
  const active = assertActiveContext(context);
  if (!active.ok) {
    return err(new AiError("AI_ABORTED", active.error.message, { statusCode: active.error.statusCode }));
  }

  const maxEvents = Math.max(1, options?.maxBufferedEvents ?? 2048);
  let eventCount = 0;
  let lastSeq = -1;
  let modelId = "";
  let content = "";
  const toolCalls: ToolCallRequest[] = [];
  let usage: ModelUsage = { inputTokens: 0, outputTokens: 0, latencyMs: 0 };
  let finishReason: ModelResponse["finishReason"] = "stop";
  let terminalSeen = false;

  for await (const event of stream) {
    if (context.signal?.aborted) {
      return err(new AiError("AI_ABORTED", "Stream aborted by signal", { statusCode: 499 }));
    }

    eventCount += 1;
    if (eventCount > maxEvents) {
      return err(
        new AiError(
          "AI_STREAM_OVERFLOW",
          `Stream exceeded maxBufferedEvents (${maxEvents})`,
          { statusCode: 429 }
        )
      );
    }

    if (event.seq <= lastSeq) {
      return err(
        new AiError(
          "AI_INVALID_INPUT",
          `Non-monotonic stream sequence: ${event.seq} <= ${lastSeq}`,
          { statusCode: 400 }
        )
      );
    }
    lastSeq = event.seq;

    if (terminalSeen) {
      return err(
        new AiError("AI_INVALID_INPUT", "Received stream event after terminal event", { statusCode: 400 })
      );
    }

    options?.onEvent?.(event);

    switch (event.type) {
      case "start":
        modelId = event.modelId;
        break;
      case "delta":
        content += event.text;
        break;
      case "tool_call":
        toolCalls.push(event.call);
        break;
      case "usage":
        usage = event.usage;
        break;
      case "done":
        finishReason = event.finishReason;
        terminalSeen = true;
        break;
      case "error":
        terminalSeen = true;
        return err(event.error);
      case "tool_result":
        break;
    }
  }

  return ok({
    modelId,
    content,
    toolCalls,
    usage,
    finishReason
  });
}
