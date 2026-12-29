// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { ResilientHttpClient } from "../../packages/adapters/http-client/dist/index.js";

let calls = 0;
const client = new ResilientHttpClient({
  clock: new ManualClock(1000),
  fetchImpl: async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    return {
      ok: true,
      status: 200,
      async text() {
        return '{"ok":true,"n":7}';
      }
    };
  }
});

const ctx = { tenantId: "t1", correlationId: "c1" };
// Rejects cleartext
assert.equal((await client.request({ url: "http://remote.example.test/api" }, ctx)).error.code, "HTTP_INSECURE_URL");

// Coalesces concurrent identical GETs into a single upstream call
const [a, b] = await Promise.all([
  client.request({ url: "https://api.example.test/data" }, ctx),
  client.request({ url: "https://api.example.test/data" }, ctx)
]);
assert.equal(a.ok && b.ok && a.value.n === 7 && calls === 1, true);
console.log("Adapter HTTP Client Suite: 1 passed, 0 failed");
