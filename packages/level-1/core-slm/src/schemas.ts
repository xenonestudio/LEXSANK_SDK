// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createSlmError, type SlmError } from "./errors.js";
import {
  DEFAULT_SLM_PROMPT_BOUNDS,
  type SlmPromptBounds,
  type SlmPromptRequest
} from "./prompt.js";
import type { SlmStreamEnvelope } from "./stream.js";

export const SLM_SCHEMA_VERSION = 1 as const;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasForbiddenObjectKey(value: unknown, seen = new WeakSet<object>()): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenObjectKey(item, seen));
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    const child = (value as Record<string, unknown>)[key];
    if (hasForbiddenObjectKey(child, seen)) return true;
  }
  return false;
}

export function validateSlmPromptRequest(
  request: SlmPromptRequest,
  bounds: SlmPromptBounds = DEFAULT_SLM_PROMPT_BOUNDS
): Result<SlmPromptRequest, SlmError> {
  if (hasForbiddenObjectKey(request)) {
    return err(createSlmError("SLM_PROTOTYPE_POLLUTION_BLOCKED", "Forbidden key detected in SLM prompt request."));
  }
  if (request.schemaVersion !== SLM_SCHEMA_VERSION) {
    return err(createSlmError("SLM_UNSUPPORTED_SCHEMA_VERSION", "Unsupported SLM prompt schema version."));
  }
  if (!request.requestId.trim()) {
    return err(createSlmError("SLM_INVALID_PROMPT", "requestId must be non-empty."));
  }
  if (request.messages.length === 0) {
    return err(createSlmError("SLM_INVALID_PROMPT", "messages must not be empty."));
  }
  if (request.messages.length > bounds.maxMessages) {
    return err(createSlmError("SLM_LIMIT_EXCEEDED", "messages exceeds maxMessages."));
  }
  if (request.sampling.maxOutputTokens < 1 || !Number.isInteger(request.sampling.maxOutputTokens)) {
    return err(createSlmError("SLM_INVALID_PROMPT", "sampling.maxOutputTokens must be a positive integer."));
  }
  if (request.tools && request.tools.length > bounds.maxTools) {
    return err(createSlmError("SLM_LIMIT_EXCEEDED", "tools exceeds maxTools."));
  }
  if (request.sampling.stopSequences && request.sampling.stopSequences.length > bounds.maxStopSequences) {
    return err(createSlmError("SLM_LIMIT_EXCEEDED", "stopSequences exceeds maxStopSequences."));
  }

  let totalChars = 0;
  for (const msg of request.messages) {
    let msgChars = 0;
    for (const part of msg.parts) {
      if (part.kind === "text") msgChars += part.text.length;
      if (part.kind === "tool_result") msgChars += part.content.length;
      if (part.kind === "tool_call") msgChars += part.argumentsJson.length;
    }
    if (msgChars > bounds.maxMessageChars) {
      return err(createSlmError("SLM_LIMIT_EXCEEDED", "Message exceeds maxMessageChars."));
    }
    totalChars += msgChars;
  }
  if (totalChars > bounds.maxTotalPromptChars) {
    return err(createSlmError("SLM_LIMIT_EXCEEDED", "Prompt exceeds maxTotalPromptChars."));
  }
  return ok(request);
}

export function serializeSlmStreamEnvelope(envelope: SlmStreamEnvelope): string {
  return canonicalJson(envelope);
}

export function parseSlmPromptJson(rawJson: string): Result<SlmPromptRequest, SlmError> {
  if (/"(?:__proto__|constructor|prototype)"\s*:/.test(rawJson)) {
    return err(createSlmError("SLM_PROTOTYPE_POLLUTION_BLOCKED", "Forbidden key detected in prompt JSON."));
  }
  try {
    const parsed = JSON.parse(rawJson, safeJsonReviver) as SlmPromptRequest;
    return validateSlmPromptRequest(parsed);
  } catch {
    return err(createSlmError("SLM_INVALID_SCHEMA", "Failed to parse SLM prompt JSON safely."));
  }
}
