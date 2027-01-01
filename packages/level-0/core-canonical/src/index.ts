// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

export class CanonicalError extends Error {
  public readonly code: string;
  public constructor(code: string, message: string) {
    super(message);
    this.name = "CanonicalError";
    this.code = code;
  }
}

const SENSITIVE_TOKENS: readonly string[] = [
  "password",
  "passwd",
  "pwd",
  "token",
  "secret",
  "authorization",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "cookie",
  "email",
  "phone",
  "ssn",
  "creditcard",
  "cardnumber",
  "cvv",
  "cvc",
  "iban",
  "passport",
  "patientid",
  "patient_id",
  "mrn",
  "studentid",
  "student_id"
];

const EXACT_SENSITIVE_KEYS: ReadonlySet<string> = new Set(["pan", "pin"]);

function isSensitiveKey(key: string, extraSet?: ReadonlySet<string>): boolean {
  const lower = key.toLowerCase();
  if (extraSet?.has(lower) || EXACT_SENSITIVE_KEYS.has(lower)) return true;
  for (const tok of SENSITIVE_TOKENS) {
    if (lower === tok || lower.includes(tok)) return true;
  }
  return false;
}

const MAX_CANONICAL_DEPTH = 128;

function normalizeValue(value: unknown, seen: WeakSet<object>, depth: number): string {
  if (depth > MAX_CANONICAL_DEPTH) {
    throw new CanonicalError("MAX_DEPTH_EXCEEDED", `Max depth ${MAX_CANONICAL_DEPTH} exceeded in canonicalJson`);
  }
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (typeof value !== "object") return "null";

  if (seen.has(value)) {
    throw new CanonicalError("CIRCULAR_REFERENCE", "Circular reference detected in canonicalJson");
  }
  seen.add(value);

  try {
    if (Array.isArray(value)) {
      const items = value.map((item) => normalizeValue(item, seen, depth + 1));
      return `[${items.join(",")}]`;
    }
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? "null" : JSON.stringify(value.toISOString());
    }
    if (value instanceof Uint8Array) {
      let hex = "";
      for (let i = 0; i < value.length; i++) {
        hex += value[i]!.toString(16).padStart(2, "0");
      }
      return `{"$bytes":"${hex}"}`;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const k of keys) {
      const v = record[k];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
      parts.push(`${JSON.stringify(k)}:${normalizeValue(v, seen, depth + 1)}`);
    }
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

export function canonicalJson(value: unknown): string {
  return normalizeValue(value, new WeakSet<object>(), 0);
}

function equalsInternal(a: unknown, b: unknown, visited: WeakMap<object, WeakSet<object>>, depth: number): boolean {
  if (depth > MAX_CANONICAL_DEPTH) return false;
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }

  if (a instanceof Date || b instanceof Date) {
    if (!(a instanceof Date && b instanceof Date)) return false;
    const ta = a.getTime();
    const tb = b.getTime();
    return ta === tb || (Number.isNaN(ta) && Number.isNaN(tb));
  }

  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    if (!(a instanceof Uint8Array && b instanceof Uint8Array)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  if (Array.isArray(a) !== Array.isArray(b)) return false;

  let seenForA = visited.get(a);
  if (seenForA?.has(b)) return true;
  if (!seenForA) {
    seenForA = new WeakSet<object>();
    visited.set(a, seenForA);
  }
  seenForA.add(b);

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!equalsInternal(a[i], b[i], visited, depth + 1)) return false;
    }
    return true;
  }

  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const isSerializable = (v: unknown): boolean =>
    v !== undefined && typeof v !== "function" && typeof v !== "symbol";
  const keysA = Object.keys(recA).filter((k) => isSerializable(recA[k]));
  const keysB = Object.keys(recB).filter((k) => isSerializable(recB[k]));
  if (keysA.length !== keysB.length) return false;

  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(recB, k)) return false;
    if (!equalsInternal(recA[k], recB[k], visited, depth + 1)) return false;
  }
  return true;
}

export function canonicalEquals(a: unknown, b: unknown): boolean {
  return equalsInternal(a, b, new WeakMap<object, WeakSet<object>>(), 0);
}

const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi;
const PEM_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

export interface RedactPolicy {
  readonly extraKeys?: readonly string[];
  readonly maxDepth?: number;
  readonly maxStringLength?: number;
}

export function scanAndRedactString(input: string, maxStringLength = 4096): string {
  let out = input
    .replace(PEM_KEY_RE, "[REDACTED:PEM_KEY]")
    .replace(JWT_RE, "[REDACTED:JWT]")
    .replace(AUTH_SCHEME_RE, (_m, scheme: string) => `${scheme} [REDACTED]`);
  if (out.length > maxStringLength) {
    out = `${out.slice(0, maxStringLength)}...[TRUNCATED]`;
  }
  return out;
}

export function redactObject<T>(input: T, policyOrExtraKeys?: readonly string[] | RedactPolicy): T {
  const policy: RedactPolicy = Array.isArray(policyOrExtraKeys)
    ? { extraKeys: policyOrExtraKeys }
    : (policyOrExtraKeys as RedactPolicy | undefined) ?? {};

  const extraSet = policy.extraKeys ? new Set<string>(policy.extraKeys.map((k) => k.toLowerCase())) : undefined;
  const maxDepth = Math.max(1, policy.maxDepth ?? 12);
  const maxStringLength = Math.max(32, policy.maxStringLength ?? 4096);
  const seen = new WeakSet<object>();

  const walk = (val: unknown, depth: number): unknown => {
    if (typeof val === "string") return scanAndRedactString(val, maxStringLength);
    if (typeof val === "bigint") return val.toString();
    if (val === null || typeof val !== "object") return val;
    if (val instanceof Date) return new Date(val.getTime());
    if (val instanceof Uint8Array) return `[Uint8Array(${val.byteLength} bytes)]`;
    if (val instanceof Error) {
      return {
        name: val.name,
        message: scanAndRedactString(val.message, maxStringLength)
      };
    }
    if (depth > maxDepth) return "[MAX_DEPTH]";
    if (seen.has(val)) return "[CIRCULAR]";
    seen.add(val);
    try {
      if (Array.isArray(val)) return val.map((item) => walk(item, depth + 1));
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
        if (isSensitiveKey(k, extraSet)) {
          out[k] = "[REDACTED]";
        } else {
          out[k] = walk(v, depth + 1);
        }
      }
      return out;
    } finally {
      seen.delete(val);
    }
  };

  return walk(input, 0) as T;
}

/**
 * JSON.parse reviver that strips prototype-pollution keys (__proto__, constructor, prototype).
 */
export function safeJsonReviver(key: string, value: unknown): unknown {
  if (FORBIDDEN_PROTO_KEYS.has(key)) return undefined;
  return value;
}

/**
 * Locale-independent deterministic lexicographic comparator (UTF-16 code units).
 */
export function compareLex(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Returns true if the property key is forbidden due to prototype pollution risk.
 */
export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_PROTO_KEYS.has(key);
}

/**
 * Returns true if the value is a non-null, non-array plain object record.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
