// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "./policy-types.js";

export interface ExfiltrationThresholds {
  readonly maxOutputTokens: number;
  readonly maxTokensPerSecond: number;
  readonly maxAmplificationFactor: number;
  readonly maxShannonEntropyBits: number;
  readonly maxEncodedRunLength: number;
}

export const DEFAULT_EXFILTRATION_THRESHOLDS: ExfiltrationThresholds = Object.freeze({
  maxOutputTokens: 32_768,
  maxTokensPerSecond: 450,
  maxAmplificationFactor: 60,
  maxShannonEntropyBits: 5.85,
  maxEncodedRunLength: 88,
});

export interface StreamInspectionSample {
  readonly textChunk: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly elapsedSeconds: number;
}

const ENCODED_RUN_REGEX = /[A-Za-z0-9+/=_-]{88,}/;

export function computeShannonEntropy(text: string): number {
  if (text.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of text) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  const len = text.length;
  for (const count of counts.values()) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

export class OutOfBandExfiltrationInspector {
  readonly #thresholds: ExfiltrationThresholds;

  constructor(thresholds: ExfiltrationThresholds = DEFAULT_EXFILTRATION_THRESHOLDS) {
    this.#thresholds = thresholds;
  }

  public inspect(sample: StreamInspectionSample): Result<void, SecurityError> {
    if (sample.outputTokens > this.#thresholds.maxOutputTokens) {
      return err(
        new SecurityError(
          "EXFILTRATION_DETECTED",
          `Presupuesto de tokens excedido: ${sample.outputTokens}.`,
          403
        )
      );
    }
    if (sample.elapsedSeconds > 0) {
      const rate = sample.outputTokens / sample.elapsedSeconds;
      if (rate > this.#thresholds.maxTokensPerSecond) {
        return err(
          new SecurityError(
            "EXFILTRATION_DETECTED",
            `Tasa de salida anomala: ${rate.toFixed(1)} tok/s.`,
            403
          )
        );
      }
    }
    if (sample.inputTokens > 0) {
      const amplification = sample.outputTokens / sample.inputTokens;
      if (amplification > this.#thresholds.maxAmplificationFactor) {
        return err(
          new SecurityError(
            "EXFILTRATION_DETECTED",
            `Factor de amplificacion anomalo: ${amplification.toFixed(1)}x.`,
            403
          )
        );
      }
    }
    if (sample.textChunk.length >= this.#thresholds.maxEncodedRunLength) {
      if (ENCODED_RUN_REGEX.test(sample.textChunk)) {
        return err(
          new SecurityError(
            "EXFILTRATION_DETECTED",
            "Secuencia contigua Base64/Hex sospechosa detectada.",
            403
          )
        );
      }
      const entropy = computeShannonEntropy(sample.textChunk);
      if (entropy >= this.#thresholds.maxShannonEntropyBits) {
        return err(
          new SecurityError(
            "EXFILTRATION_DETECTED",
            `Entropia de Shannon anomala: ${entropy.toFixed(2)} bits/char.`,
            403
          )
        );
      }
    }
    return ok(undefined);
  }
}
