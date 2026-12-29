// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { timingSafeEqualHex } from "@lexsank/core-crypto";
import { err, KernelError, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class WebhookSecurityError extends KernelError {
  public constructor(
    code: "WEBHOOK_BAD_SECRET" | "WEBHOOK_EXPIRED" | "WEBHOOK_BAD_SIGNATURE",
    message: string,
    statusCode = 401
  ) {
    super({ code, message, statusCode });
  }
}

const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export interface SignedWebhookHeaders {
  readonly timestampSec: string;
  readonly signatureHex: string;
}

export async function signWebhookPayload(
  secret: string,
  rawBody: string,
  clock: ClockProvider = new SystemClock()
): Promise<Result<SignedWebhookHeaders, WebhookSecurityError>> {
  if (!secret || secret.length < 16) {
    return err(new WebhookSecurityError("WEBHOOK_BAD_SECRET", "Webhook secret must be >= 16 chars", 400));
  }
  const timestampSec = String(Math.floor(clock.nowMs() / 1000));
  const signatureHex = await computeHmacHex(secret, `${timestampSec}.${rawBody}`);
  return ok({ timestampSec, signatureHex });
}

export async function verifyWebhookPayload(options: {
  readonly secret: string;
  readonly rawBody: string;
  readonly timestampSec: string;
  readonly signatureHex: string;
  readonly toleranceSec?: number;
  readonly clock?: ClockProvider;
}): Promise<Result<void, WebhookSecurityError>> {
  if (!options.secret || options.secret.length < 16) {
    return err(new WebhookSecurityError("WEBHOOK_BAD_SECRET", "Webhook secret must be >= 16 chars", 400));
  }
  const ts = Number.parseInt(options.timestampSec, 10);
  if (!Number.isFinite(ts) || ts <= 0) {
    return err(new WebhookSecurityError("WEBHOOK_EXPIRED", "Invalid webhook timestamp"));
  }
  const nowSec = Math.floor((options.clock ?? new SystemClock()).nowMs() / 1000);
  const tol = Math.max(1, options.toleranceSec ?? 300);
  if (Math.abs(nowSec - ts) > tol) {
    return err(new WebhookSecurityError("WEBHOOK_EXPIRED", "Webhook timestamp outside anti-replay window"));
  }
  const expected = await computeHmacHex(options.secret, `${options.timestampSec}.${options.rawBody}`);
  if (!timingSafeEqualHex(expected, options.signatureHex.toLowerCase())) {
    return err(new WebhookSecurityError("WEBHOOK_BAD_SIGNATURE", "Webhook HMAC signature mismatch"));
  }
  return ok(undefined);
}
