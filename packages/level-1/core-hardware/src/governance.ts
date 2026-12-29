// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { selectOptimalAccelerator, type AcceleratorRequirement } from "./accelerator-selector.js";
import type {
  HardwareGovernanceDecision,
  HardwareGovernancePolicy,
  HardwareInventory,
  PeripheralDevice
} from "./types.js";

export interface GovernanceRequest {
  readonly workload: AcceleratorRequirement;
  readonly peripheral?: PeripheralDevice;
  readonly requireExclusive?: boolean;
  readonly baseConcurrency?: number;
}

export function evaluateHardwareGovernance(
  inventory: HardwareInventory,
  policy: HardwareGovernancePolicy,
  request: GovernanceRequest,
  clock: ClockProvider = new SystemClock()
): HardwareGovernanceDecision {
  const evaluatedAtMs = clock.nowMs();
  const baseConcurrency = Math.max(1, request.baseConcurrency ?? 2);

  if (request.peripheral) {
    const p = request.peripheral;
    if (p.vendorId && policy.deniedVendorIds.includes(p.vendorId)) {
      return { action: "deny", reason: "VENDOR_ID_DENIED", evaluatedAtMs };
    }
    if (p.kind === "usb" && !policy.allowUsbAccess) {
      return { action: "deny", reason: "USB_ACCESS_DISABLED", evaluatedAtMs };
    }
    if (p.kind === "camera" && request.requireExclusive && !policy.allowExclusiveCamera) {
      return { action: "deny", reason: "EXCLUSIVE_CAMERA_DENIED", evaluatedAtMs };
    }
    if ((p.kind === "audio_input" || p.kind === "audio_output") && request.requireExclusive && !policy.allowExclusiveAudio) {
      return { action: "deny", reason: "EXCLUSIVE_AUDIO_DENIED", evaluatedAtMs };
    }
  }

  // Low battery protection for AI workloads
  if (
    request.workload.workload === "ai" &&
    inventory.power?.onBattery &&
    inventory.power.batteryPercent !== undefined &&
    inventory.power.batteryPercent < policy.minBatteryPercentForAi
  ) {
    return {
      action: "fallback_cpu",
      reason: "LOW_BATTERY_FOR_AI",
      effectiveLimits: { maxConcurrency: 1 },
      evaluatedAtMs
    };
  }

  // Thermal protection
  if (
    inventory.thermal?.throttling ||
    (inventory.thermal?.cpuTempCelsius !== undefined && inventory.thermal.cpuTempCelsius >= policy.maxTempCelsius)
  ) {
    return {
      action: "throttle",
      reason: "THERMAL_PROTECTION",
      effectiveLimits: { maxConcurrency: 1 },
      evaluatedAtMs
    };
  }

  const accRes = selectOptimalAccelerator(inventory.accelerators, request.workload);
  if (!accRes.ok) {
    return {
      action: "fallback_cpu",
      reason: "NO_ELIGIBLE_ACCELERATOR",
      effectiveLimits: { maxConcurrency: baseConcurrency },
      evaluatedAtMs
    };
  }

  const acc = accRes.value;
  const maxVramBytes =
    acc.vramBytes !== undefined ? Math.floor(acc.vramBytes * Math.max(0, Math.min(1, policy.maxGpuMemoryFraction))) : undefined;

  return {
    action: "allow",
    reason: "POLICY_SATISFIED",
    selectedAcceleratorId: acc.id,
    effectiveLimits: {
      maxConcurrency: baseConcurrency,
      ...(maxVramBytes !== undefined ? { maxVramBytes } : {})
    },
    evaluatedAtMs
  };
}
