// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import {
  EncryptedChannel,
  MultiProtocolTransportEngine,
  TransportRouter
} from "../../packages/level-1/core-transport/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

await test("EncryptedChannel: AES-256-GCM seal/open, AAD binding, anti-replay & close zeroize", async () => {
  const key = new Uint8Array(32);
  key.fill(0x5a);
  const ch = new EncryptedChannel(key);
  const aad = {
    version: 1,
    protocol: "wss",
    topic: "orders:create",
    tenantId: "t1",
    messageId: "msg-1",
    sequence: 1n,
    keyId: "k1"
  };

  const pt = new TextEncoder().encode("hello-encrypted");
  const sealed = await ch.seal(pt, aad);
  assert.equal(sealed.ok, true);

  // Tampered AAD fails
  const badAad = await ch.open({ ...sealed.value, aad: { ...aad, tenantId: "t2" } });
  assert.equal(badAad.ok, false);
  assert.equal(badAad.error.code, "CRYPTO_ERROR");

  // Valid open succeeds
  const opened = await ch.open(sealed.value);
  assert.equal(opened.ok, true);
  assert.equal(new TextDecoder().decode(opened.value), "hello-encrypted");

  // Replay rejected
  const replay = await ch.open(sealed.value);
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REPLAY_DETECTED");

  ch.close();
  const afterClose = await ch.seal(pt, aad);
  assert.equal(afterClose.ok, false);
});

await test("TransportRouter & MultiProtocolTransportEngine: tenant isolation & fallback", async () => {
  const router = new TransportRouter();
  router.register({
    tenantId: "t1",
    topicPattern: "events:*",
    preferredProtocols: ["webrtc-dc", "wss"],
    target: "edge-1"
  });

  assert.equal(router.resolve("t2", "events:ping").ok, false);

  const tried = [];
  const engine = new MultiProtocolTransportEngine({
    router,
    maxRetriesPerAdapter: 1,
    adapters: [
      {
        protocol: "webrtc-dc",
        maxFrameBytes: 1024,
        isAvailable: () => true,
        async send() {
          tried.push("webrtc-dc");
          return err({ code: "ADAPTER_ERROR", message: "down", protocol: "webrtc-dc", retryable: true });
        },
        onReceive: () => () => {},
        close: async () => ok(undefined)
      },
      {
        protocol: "wss",
        maxFrameBytes: 1024,
        isAvailable: () => true,
        async send() {
          tried.push("wss");
          return ok(undefined);
        },
        onReceive: () => () => {},
        close: async () => ok(undefined)
      }
    ]
  });

  const res = await engine.send("events:ping", new Uint8Array([1, 2, 3]), {
    context: { tenantId: "t1", correlationId: "c1" }
  });
  assert.equal(res.ok, true);
  assert.equal(res.value, "wss");
  assert.deepEqual(tried, ["webrtc-dc", "wss"]);
});

console.log(`\nTransport Extensions Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
