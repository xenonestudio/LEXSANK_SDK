// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { EnvSecretsProvider } from "../../packages/adapters/secrets-env/dist/index.js";

const clock = new ManualClock(1000);
const provider = new EnvSecretsProvider({
  envSource: { API_SECRET: "top-secret-123" },
  clock,
  defaultTtlMs: 5000
});

assert.equal(provider.acquire("MISSING").error.code, "SECRET_NOT_FOUND");
const lease = provider.acquire("API_SECRET");
assert.equal(lease.ok, true);
assert.equal(lease.value.readUtf8(), "top-secret-123");

// TTL expiry zeroizes bytes automatically
clock.advanceBy(6000);
assert.throws(() => lease.value.readUtf8(), /expired/i);
assert.equal(lease.value.bytes.every((b) => b === 0), true);

provider.close();
assert.equal(provider.acquire("API_SECRET").error.code, "SECRET_CLOSED");
console.log("Adapter Secrets Env Suite: 1 passed, 0 failed");
