// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import assert from "node:assert/strict";
import { BoundedHlcClock, FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { NexusAiEdgeRuntime } from "../../packages/level-3/nexus-ai-edge-runtime/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "l3-ai-1" };
const clock = new FixedClock(20_000_000);
const hlc = new BoundedHlcClock("nexus-ai", clock);
const rt = new NexusAiEdgeRuntime(hlc);

const nominal = await rt.planModalityExecution({ modality: "slm", thermalState: "nominal", requestedMaxTokens: 512 }, ctx);
assert.equal(nominal.ok, true);
assert.equal(nominal.value.allowed, true);
assert.equal(nominal.value.maxTokensHint, 512);

const throttled = await rt.planModalityExecution({ modality: "vlm", thermalState: "throttled", requestedMaxTokens: 400 }, ctx);
assert.equal(throttled.ok, true);
assert.equal(throttled.value.degraded, true);
assert.equal(throttled.value.maxTokensHint, 200);

const emergency = await rt.planModalityExecution({ modality: "slm", thermalState: "emergency", requestedMaxTokens: 512 }, ctx);
assert.equal(emergency.ok, true);
assert.equal(emergency.value.allowed, false);
assert.equal(emergency.value.mitigationReason, "emergency_thermal_halt");

const mcpAllowed = await rt.planModalityExecution({ modality: "mcp_tool", thermalState: "emergency", attributes: { token: "secret" } }, ctx);
assert.equal(mcpAllowed.ok, true);
assert.equal(mcpAllowed.value.allowed, true);
assert.equal(mcpAllowed.value.auditDigestHex.length, 64);

console.log("PASS: nexus-ai-edge-runtime L3 composition (thermal governance + redaction + digest)");
