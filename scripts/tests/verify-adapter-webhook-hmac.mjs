// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { signWebhookPayload, verifyWebhookPayload } from "../../packages/adapters/webhook-hmac/dist/index.js";

const secret = "webhook-super-secret-key-2026";
const clock = new ManualClock(1_700_000_000_000);
const body = '{"event":"order.paid","amount":100}';

const signed = await signWebhookPayload(secret, body, clock);
assert.equal(signed.ok, true);

const okRes = await verifyWebhookPayload({
  secret,
  rawBody: body,
  timestampSec: signed.value.timestampSec,
  signatureHex: signed.value.signatureHex,
  clock
});
assert.equal(okRes.ok, true);

// Tampered body rejected
const badBody = await verifyWebhookPayload({
  secret,
  rawBody: body + " ",
  timestampSec: signed.value.timestampSec,
  signatureHex: signed.value.signatureHex,
  clock
});
assert.equal(badBody.error.code, "WEBHOOK_BAD_SIGNATURE");

// Replay outside window rejected
clock.advanceBy(400_000);
const expired = await verifyWebhookPayload({
  secret,
  rawBody: body,
  timestampSec: signed.value.timestampSec,
  signatureHex: signed.value.signatureHex,
  clock
});
assert.equal(expired.error.code, "WEBHOOK_EXPIRED");

console.log("Adapter Webhook HMAC Suite: 1 passed, 0 failed");
