// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { canonicalJson, safeJsonReviver } from "@lexsank/core-canonical";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { createAsrError, type AsrError } from "./errors.js";
import type {
  AsrTranscriptEnvelope,
  AsrTranscriptResult,
  LanguageDetection,
  WordTimestamp
} from "./types.js";

export const ASR_SCHEMA_VERSION = 1 as const;
export type AsrSchemaVersion = typeof ASR_SCHEMA_VERSION;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return false;
    }
  }
  return true;
}

function hasForbiddenRawKey(rawJson: string): boolean {
  return /"(?:__proto__|constructor|prototype)"\s*:/.test(rawJson);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isUnitConfidence(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function validateWordTimestamp(input: unknown): Result<WordTimestamp, AsrError> {
  if (!isPlainRecord(input)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "WordTimestamp must be a plain object."));
  }
  const word = input["word"];
  const startMs = input["startMs"];
  const endMs = input["endMs"];
  const confidence = input["confidence"];

  if (typeof word !== "string" || !isFiniteNonNegative(startMs) || !isFiniteNonNegative(endMs) || endMs < startMs) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "Invalid WordTimestamp fields."));
  }
  if (confidence !== undefined && !isUnitConfidence(confidence)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "WordTimestamp.confidence must be within [0, 1]."));
  }
  return ok({
    word,
    startMs,
    endMs,
    ...(confidence !== undefined ? { confidence } : {})
  });
}

export function validateLanguageDetection(input: unknown): Result<LanguageDetection, AsrError> {
  if (!isPlainRecord(input)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "LanguageDetection must be a plain object."));
  }
  const languageCode = input["languageCode"];
  const confidence = input["confidence"];
  if (typeof languageCode !== "string" || languageCode.trim().length < 2 || !isUnitConfidence(confidence)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "Invalid LanguageDetection fields."));
  }
  return ok({ languageCode: languageCode.trim().toLowerCase(), confidence });
}

export function validateAsrTranscriptResultV1(input: unknown): Result<AsrTranscriptResult, AsrError> {
  if (!isPlainRecord(input)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "AsrTranscriptResult must be a plain object."));
  }
  if (input["schemaVersion"] !== ASR_SCHEMA_VERSION) {
    return err(
      createAsrError(
        "ASR_UNSUPPORTED_SCHEMA_VERSION",
        "Unsupported ASR transcript schema version.",
        { details: { expected: ASR_SCHEMA_VERSION, received: input["schemaVersion"] } }
      )
    );
  }
  const text = input["text"];
  const isFinal = input["isFinal"];
  const pass = input["pass"];
  const timestampMs = input["timestampMs"];

  if (typeof text !== "string" || typeof isFinal !== "boolean" || !isFiniteNonNegative(timestampMs)) {
    return err(createAsrError("ASR_INVALID_SCHEMA", "Invalid core fields in AsrTranscriptResult v1."));
  }
  if (pass !== "streaming" && pass !== "second_pass") {
    return err(createAsrError("ASR_INVALID_SCHEMA", "AsrTranscriptResult.pass must be 'streaming' or 'second_pass'."));
  }

  let validatedWords: WordTimestamp[] | undefined;
  if (input["words"] !== undefined) {
    if (!Array.isArray(input["words"])) {
      return err(createAsrError("ASR_INVALID_SCHEMA", "AsrTranscriptResult.words must be an array."));
    }
    validatedWords = [];
    for (const item of input["words"]) {
      const res = validateWordTimestamp(item);
      if (!res.ok) return res;
      validatedWords.push(res.value);
    }
  }

  let validatedLid: LanguageDetection | undefined;
  if (input["detectedLanguage"] !== undefined) {
    const res = validateLanguageDetection(input["detectedLanguage"]);
    if (!res.ok) return res;
    validatedLid = res.value;
  }

  return ok({
    schemaVersion: ASR_SCHEMA_VERSION,
    text,
    isFinal,
    pass,
    timestampMs,
    ...(validatedWords ? { words: validatedWords } : {}),
    ...(validatedLid ? { detectedLanguage: validatedLid } : {})
  });
}

export function serializeAsrEnvelopeCanonical(envelope: AsrTranscriptEnvelope): string {
  return canonicalJson(envelope);
}

export function parseAsrEnvelopeJson(rawJson: string): Result<AsrTranscriptEnvelope, AsrError> {
  if (hasForbiddenRawKey(rawJson)) {
    return err(createAsrError("ASR_PROTOTYPE_POLLUTION_BLOCKED", "Forbidden key detected in envelope JSON."));
  }
  try {
    const parsed: unknown = JSON.parse(rawJson, safeJsonReviver);
    if (!isPlainRecord(parsed)) {
      return err(createAsrError("ASR_INVALID_SCHEMA", "Envelope JSON must be an object."));
    }
    if (parsed["schemaVersion"] !== ASR_SCHEMA_VERSION) {
      return err(createAsrError("ASR_UNSUPPORTED_SCHEMA_VERSION", "Unsupported envelope schema version."));
    }
    const payloadRes = validateAsrTranscriptResultV1(parsed["payload"]);
    if (!payloadRes.ok) return payloadRes;
    const sessionId = parsed["sessionId"];
    const sequence = parsed["sequence"];
    const emittedAtMs = parsed["emittedAtMs"];
    if (typeof sessionId !== "string" || !isFiniteNonNegative(sequence) || !isFiniteNonNegative(emittedAtMs)) {
      return err(createAsrError("ASR_INVALID_SCHEMA", "Invalid envelope header fields."));
    }
    return ok({
      schemaVersion: ASR_SCHEMA_VERSION,
      sessionId,
      sequence,
      emittedAtMs,
      payload: payloadRes.value
    });
  } catch {
    return err(createAsrError("ASR_INVALID_SCHEMA", "Failed to parse ASR envelope JSON safely."));
  }
}
