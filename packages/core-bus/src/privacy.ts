// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

const SENSITIVE_PATTERN = /(password|token|secret|pin|otp|cvv|credential)/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Mandatory privacy filter for ReactiveBus devMode logs and telemetry.
 * Redacts sensitive event types and nested payload fields while preventing prototype pollution.
 */
export function redactSensitivePayload(eventType: string, payload: unknown, maxDepth = 4): unknown {
  if (SENSITIVE_PATTERN.test(eventType)) {
    return '[REDACTED_SENSITIVE_EVENT]';
  }
  return redactValue(payload, 0, maxDepth);
}

function redactValue(value: unknown, depth: number, maxDepth: number): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (depth >= maxDepth) {
    return '[MAX_DEPTH]';
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1, maxDepth));
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    sanitized[key] = SENSITIVE_PATTERN.test(key)
      ? '[REDACTED]'
      : redactValue(val, depth + 1, maxDepth);
  }
  return sanitized;
}
