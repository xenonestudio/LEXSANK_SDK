// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { err, ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { GpuComputeScheduler, GpuError, VramBudgetManager } from "../../packages/level-1/core-gpu/dist/index.js";

const vram = new VramBudgetManager(1024, 128, new FixedClock(1000));
assert.equal(vram.availableBytes, 896);
const r1 = vram.reserve(512, "tensor-a");
assert.equal(r1.ok, true);
assert.equal(vram.reserve(512, "tensor-b").error.code, "GPU_VRAM_EXHAUSTED");
r1.value.release();
r1.value.release();
assert.equal(vram.availableBytes, 896);

const ctx = { tenantId: "t1", correlationId: "c1" };
const sched = new GpuComputeScheduler({
  vram,
  gpu: {
    backend: "webgpu",
    async execute(task) {
      if (task.input === "fail-gpu") return err(new GpuError("GPU_DISPATCH_FAILED", "boom"));
      return ok(task.input + ":gpu");
    }
  },
  cpuFallback: {
    async executeOnCpu(task) {
      return ok(task.input + ":cpu");
    }
  }
});

const okGpu = await sched.dispatch({ taskId: "j1", requiredVramBytes: 256, input: "img" }, ctx);
assert.equal(okGpu.ok && okGpu.value.backendUsed === "webgpu" && okGpu.value.fellBackToCpu === false, true);

const fallbackErr = await sched.dispatch({ taskId: "j2", requiredVramBytes: 256, input: "fail-gpu" }, ctx);
assert.equal(fallbackErr.ok && fallbackErr.value.fellBackToCpu === true && fallbackErr.value.output === "fail-gpu:cpu", true);

const fallbackOom = await sched.dispatch({ taskId: "j3", requiredVramBytes: 4096, input: "huge" }, ctx);
assert.equal(fallbackOom.ok && fallbackOom.value.fellBackToCpu === true && fallbackOom.value.output === "huge:cpu", true);
assert.equal(vram.allocatedBytes, 0);
console.log("Gpu Suite: 1 passed, 0 failed");
