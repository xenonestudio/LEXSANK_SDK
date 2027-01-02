// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import assert from "node:assert/strict";
import http from "node:http";
import { safeJsonReviver } from "../../packages/level-0/core-canonical/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { StandardHealthRouter } from "../../packages/adapters/http-health/dist/index.js";
import { signWebhookPayload, verifyWebhookPayload } from "../../packages/adapters/webhook-hmac/dist/index.js";

const WEBHOOK_SECRET = "dast-synthetic-hmac-secret-2027";
const ADMIN_TOKEN = "dast-synthetic-admin-token";
const MAX_BODY_BYTES = 4_096;
const clock = new FixedClock(1_800_000_000_000);
const seenSignatures = new Set();

const healthRouter = new StandardHealthRouter({
  version: "0.5.1",
  environment: "dast-test",
  clock,
  isAuthorized: (headers) => headers["x-admin-token"] === ADMIN_TOKEN,
  getTelemetry: () => ({ requestsTotal: 12, apiKey: "should-be-redacted" })
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const method = req.method ?? "GET";

  const send = (status, headers, body) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      ...headers
    });
    res.end(body);
  };

  if (url.pathname === "/api/v1/health" || url.pathname === "/api/v1/telemetry") {
    if (method !== "GET") {
      send(405, {}, JSON.stringify({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }));
      return;
    }
    const resp = await healthRouter.handle(url.pathname, {
      "x-admin-token": typeof req.headers["x-admin-token"] === "string" ? req.headers["x-admin-token"] : undefined
    });
    send(resp.statusCode, resp.headers, resp.body);
    return;
  }

  if (url.pathname === "/api/v1/webhook") {
    if (method !== "POST") {
      send(405, {}, JSON.stringify({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }));
      return;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        send(413, {}, JSON.stringify({ ok: false, error: { code: "PAYLOAD_TOO_LARGE" } }));
        return;
      }
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const ts = String(req.headers["x-webhook-timestamp"] ?? "");
    const sig = String(req.headers["x-webhook-signature"] ?? "");

    const verified = await verifyWebhookPayload({
      secret: WEBHOOK_SECRET,
      rawBody,
      timestampSec: ts,
      signatureHex: sig,
      toleranceSec: 300,
      clock
    });
    if (!verified.ok) {
      send(verified.error.statusCode, {}, JSON.stringify({ ok: false, error: { code: verified.error.code } }));
      return;
    }
    if (seenSignatures.has(sig)) {
      send(409, {}, JSON.stringify({ ok: false, error: { code: "WEBHOOK_REPLAY" } }));
      return;
    }
    seenSignatures.add(sig);

    let parsed;
    try {
      parsed = JSON.parse(rawBody, safeJsonReviver);
    } catch {
      send(400, {}, JSON.stringify({ ok: false, error: { code: "INVALID_JSON" } }));
      return;
    }
    send(200, {}, JSON.stringify({ ok: true, hasProto: Object.prototype.hasOwnProperty.call(parsed, "__proto__") }));
    return;
  }

  send(404, {}, JSON.stringify({ ok: false, error: { code: "NOT_FOUND" } }));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const addr = server.address();
const baseUrl = `http://127.0.0.1:${addr.port}`;

try {
  // 1. Public health probe minimal + security headers
  const h1 = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(h1.status, 200);
  assert.equal(h1.headers.get("cache-control"), "no-store, private");
  assert.equal(h1.headers.get("x-content-type-options"), "nosniff");
  assert.equal(h1.headers.get("x-frame-options"), "DENY");
  const h1Json = await h1.json();
  assert.equal(h1Json.ok, true);
  assert.equal("dependencies" in h1Json, false);

  // 2. Restricted telemetry without/with token
  assert.equal((await fetch(`${baseUrl}/api/v1/telemetry`)).status, 403);
  const tOk = await fetch(`${baseUrl}/api/v1/telemetry`, { headers: { "x-admin-token": ADMIN_TOKEN } });
  assert.equal(tOk.status, 200);
  const tText = await tOk.text();
  assert.equal(tText.includes("should-be-redacted"), false);

  // 3. Unknown route & wrong method
  assert.equal((await fetch(`${baseUrl}/api/v1/missing`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/v1/health`, { method: "DELETE" })).status, 405);

  // 4. Valid HMAC webhook + __proto__ stripping
  const payload = '{"event":"ping","__proto__":{"polluted":true}}';
  const signed = await signWebhookPayload(WEBHOOK_SECRET, payload, clock);
  assert.equal(signed.ok, true);
  const wOk = await fetch(`${baseUrl}/api/v1/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-webhook-timestamp": signed.value.timestampSec,
      "x-webhook-signature": signed.value.signatureHex
    },
    body: payload
  });
  assert.equal(wOk.status, 200);
  assert.equal((await wOk.json()).hasProto, false);

  // 5. Replay attack blocked
  const wReplay = await fetch(`${baseUrl}/api/v1/webhook`, {
    method: "POST",
    headers: {
      "x-webhook-timestamp": signed.value.timestampSec,
      "x-webhook-signature": signed.value.signatureHex
    },
    body: payload
  });
  assert.equal(wReplay.status, 409);

  // 6. Tampered body rejected
  const wTamper = await fetch(`${baseUrl}/api/v1/webhook`, {
    method: "POST",
    headers: {
      "x-webhook-timestamp": signed.value.timestampSec,
      "x-webhook-signature": signed.value.signatureHex
    },
    body: '{"event":"tampered"}'
  });
  assert.equal(wTamper.status, 401);

  // 7. Expired timestamp rejected
  const oldTs = String(Math.floor(clock.nowMs() / 1000) - 999);
  const wExp = await fetch(`${baseUrl}/api/v1/webhook`, {
    method: "POST",
    headers: {
      "x-webhook-timestamp": oldTs,
      "x-webhook-signature": "0".repeat(64)
    },
    body: payload
  });
  assert.equal(wExp.status, 401);

  // 8. Oversized payload rejected
  const wBig = await fetch(`${baseUrl}/api/v1/webhook`, {
    method: "POST",
    body: "A".repeat(MAX_BODY_BYTES + 256)
  });
  assert.equal(wBig.status, 413);

  console.log("PASS: live DAST HTTP security suite (8/8 probes)");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
