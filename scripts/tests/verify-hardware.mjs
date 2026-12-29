// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  evaluateHardwareGovernance,
  PeripheralRegistry,
  selectOptimalAccelerator
} from "../../packages/level-1/core-hardware/dist/index.js";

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

const sampleInventory = {
  schemaVersion: 1,
  capturedAtMs: 1_000,
  platform: { kind: "linux", arch: "arm64", osName: "Linux", endianness: "le" },
  cpu: { logicalCores: 8, architecture: "arm64", features: ["neon", "aes"] },
  memory: { totalBytes: 8e9, availableBytes: 4e9 },
  accelerators: [
    {
      id: "npu-0",
      kind: "npu",
      vendor: "rockchip",
      model: "RK3588 NPU",
      backend: "rknn",
      topsInt8: 6,
      unifiedMemory: true,
      supportedPrecisions: ["int8", "fp16"],
      videoCodecs: [],
      available: true
    },
    {
      id: "vdec-0",
      kind: "video_engine",
      vendor: "rockchip",
      model: "VPU",
      backend: "vaapi",
      supportedPrecisions: ["fp32"],
      videoCodecs: [{ codec: "h264", encode: true, decode: true }],
      available: true
    }
  ],
  peripherals: [],
  thermal: { cpuTempCelsius: 55, maxSafeTempCelsius: 85, throttling: false },
  power: { onBattery: false, batteryPercent: 100 }
};

await test("Accelerator selector picks NPU for AI & video engine for H.264 encode", async () => {
  const ai = selectOptimalAccelerator(sampleInventory.accelerators, { workload: "ai", precision: "int8" });
  assert.equal(ai.ok && ai.value.id, "npu-0");

  const vid = selectOptimalAccelerator(sampleInventory.accelerators, { workload: "video", videoCodec: "h264", requireEncode: true });
  assert.equal(vid.ok && vid.value.id, "vdec-0");
});

await test("PeripheralRegistry hotplug diff & busPath redaction", async () => {
  const reg = new PeripheralRegistry([
    { id: "cam-1", kind: "camera", name: "Webcam", busPath: "/dev/video0", vendorId: "0x046d", capabilities: [], removable: true, connected: true, permissionState: "granted" }
  ]);
  const diff = reg.applySnapshot([
    { id: "cam-1", kind: "camera", name: "Webcam", busPath: "/dev/video0", vendorId: "0x046d", capabilities: [], removable: true, connected: false, permissionState: "denied" },
    { id: "usb-2", kind: "usb", name: "Coral", vendorId: "0x18d1", capabilities: [], removable: true, connected: true, permissionState: "granted" }
  ]);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.updated.length, 1);
  assert.equal(reg.toRedactedSnapshot()[0].busPath, undefined);
});

await test("HardwareGovernance: allow, thermal throttle, low battery & vendor deny", async () => {
  const clock = new FixedClock(5_000);
  const policy = {
    allowExclusiveCamera: false,
    allowExclusiveAudio: true,
    allowUsbAccess: true,
    maxGpuMemoryFraction: 0.75,
    maxTempCelsius: 80,
    minBatteryPercentForAi: 20,
    deniedVendorIds: ["0xdead"]
  };

  assert.equal(evaluateHardwareGovernance(sampleInventory, policy, { workload: { workload: "ai" } }, clock).action, "allow");
  assert.equal(evaluateHardwareGovernance({ ...sampleInventory, thermal: { cpuTempCelsius: 85, throttling: true } }, policy, { workload: { workload: "ai" } }, clock).action, "throttle");
  assert.equal(evaluateHardwareGovernance({ ...sampleInventory, power: { onBattery: true, batteryPercent: 10 } }, policy, { workload: { workload: "ai" } }, clock).action, "fallback_cpu");
  assert.equal(evaluateHardwareGovernance(sampleInventory, policy, { workload: { workload: "compute" }, peripheral: { id: "u", kind: "usb", name: "Bad", vendorId: "0xdead", capabilities: [], removable: true, connected: true, permissionState: "granted" } }, clock).action, "deny");
});

console.log(`\nHardware Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
