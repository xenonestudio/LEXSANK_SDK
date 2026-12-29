// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  createAdaptiveGpuScheduler,
  isWebGpuAvailable
} from "../../packages/adapters/gpu-webgpu/dist/index.js";

const ctx = { tenantId: "t1", correlationId: "c1" };
assert.equal(isWebGpuAvailable({}), false);
assert.equal(isWebGpuAvailable({ gpu: { async requestAdapter() { return {}; } } }), true);

// 1. Runtime without WebGPU falls back cleanly to CPU
const schedNoGpu = createAdaptiveGpuScheduler({
  maxVramBytes: 1024,
  clock: new FixedClock(1000),
  navigatorRef: {},
  cpuFn: (task) => `${task.input}:cpu`
});
const r1 = await schedNoGpu.dispatch({ taskId: "j1", requiredVramBytes: 128, input: "vec" }, ctx);
assert.equal(r1.ok && r1.value.fellBackToCpu === true && r1.value.output === "vec:cpu", true);

// 2. Runtime with mocked WebGPU executes on GPU within VRAM budget
const fakeNav = { gpu: { async requestAdapter() { return { limits: { maxBufferSize: 1024 } }; } } };
const schedGpu = createAdaptiveGpuScheduler({
  maxVramBytes: 1024,
  reserveSafetyBytes: 128,
  clock: new FixedClock(1000),
  navigatorRef: fakeNav,
  gpuRunner: { async runOnGpu(task) { return `${task.input}:webgpu`; } },
  cpuFn: (task) => `${task.input}:cpu`
});
const r2 = await schedGpu.dispatch({ taskId: "j2", requiredVramBytes: 512, input: "mat" }, ctx);
assert.equal(r2.ok && r2.value.backendUsed === "webgpu" && r2.value.output === "mat:webgpu", true);

// 3. VRAM budget exceeded falls back automatically to CPU
const r3 = await schedGpu.dispatch({ taskId: "j3", requiredVramBytes: 2048, input: "huge" }, ctx);
assert.equal(r3.ok && r3.value.fellBackToCpu === true && r3.value.output === "huge:cpu", true);

console.log("Adapter GPU WebGPU Suite: 1 passed, 0 failed");
