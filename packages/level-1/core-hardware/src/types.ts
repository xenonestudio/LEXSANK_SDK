// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { HardwareError } from "./errors.js";

export type PlatformKind = "windows" | "linux" | "android" | "mikrotik" | "sbc" | "unknown";
export type ArchKind = "x86_64" | "arm64" | "armv7" | "riscv64" | "mips" | "mips64" | "tile" | "unknown";

export interface HardwareBounds {
  readonly maxAccelerators: number;
  readonly maxPeripherals: number;
  readonly maxNetworkInterfaces: number;
  readonly maxStorageDevices: number;
  readonly maxLeases: number;
  readonly probeTimeoutMs: number;
}

export const DEFAULT_HARDWARE_BOUNDS: HardwareBounds = {
  maxAccelerators: 32,
  maxPeripherals: 256,
  maxNetworkInterfaces: 64,
  maxStorageDevices: 64,
  maxLeases: 128,
  probeTimeoutMs: 3_000
};

export interface PlatformProfile {
  readonly kind: PlatformKind;
  readonly arch: ArchKind;
  readonly osName: string;
  readonly osVersion?: string;
  readonly kernelVersion?: string;
  readonly boardModel?: string;
  readonly routerOsMajor?: number;
  readonly virtualization?: "none" | "vm" | "container" | "wsl" | "unknown";
  readonly endianness: "le" | "be";
}

export type AcceleratorKind =
  | "gpu_discrete"
  | "gpu_integrated"
  | "npu"
  | "tpu"
  | "dsp"
  | "video_engine"
  | "fpga";

export type AcceleratorBackend =
  | "cuda"
  | "rocm"
  | "directml"
  | "vulkan"
  | "opencl"
  | "vaapi"
  | "nvenc"
  | "qsv"
  | "mediacodec"
  | "nnapi"
  | "rknn"
  | "hailort"
  | "edgetpu"
  | "tensorrt"
  | "none";

export interface VideoCodecCapability {
  readonly codec: "h264" | "hevc" | "av1" | "vp9" | "vp8" | "mjpeg";
  readonly encode: boolean;
  readonly decode: boolean;
  readonly maxWidth?: number;
  readonly maxHeight?: number;
  readonly maxFps?: number;
}

export interface AcceleratorDevice {
  readonly id: string;
  readonly kind: AcceleratorKind;
  readonly vendor: string;
  readonly model: string;
  readonly backend: AcceleratorBackend;
  readonly vramBytes?: number;
  readonly unifiedMemory?: boolean;
  readonly topsInt8?: number;
  readonly supportedPrecisions: readonly ("fp32" | "fp16" | "bf16" | "int8" | "int4")[];
  readonly videoCodecs: readonly VideoCodecCapability[];
  readonly maxPowerWatts?: number;
  readonly available: boolean;
}

export type PeripheralKind =
  | "usb"
  | "camera"
  | "audio_input"
  | "audio_output"
  | "serial"
  | "gpio"
  | "i2c"
  | "spi"
  | "storage"
  | "sensor";

export interface PeripheralDevice {
  readonly id: string;
  readonly kind: PeripheralKind;
  readonly name: string;
  readonly busPath?: string;
  readonly vendorId?: string;
  readonly productId?: string;
  readonly capabilities: readonly string[];
  readonly removable: boolean;
  readonly connected: boolean;
  readonly permissionState: "granted" | "denied" | "prompt" | "not_applicable";
}

export interface HardwareInventory {
  readonly schemaVersion: 1;
  readonly capturedAtMs: number;
  readonly platform: PlatformProfile;
  readonly cpu: {
    readonly logicalCores: number;
    readonly physicalCores?: number;
    readonly architecture: ArchKind;
    readonly features: readonly string[];
  };
  readonly memory: {
    readonly totalBytes: number;
    readonly availableBytes: number;
  };
  readonly accelerators: readonly AcceleratorDevice[];
  readonly peripherals: readonly PeripheralDevice[];
  readonly thermal?: {
    readonly cpuTempCelsius?: number;
    readonly maxSafeTempCelsius?: number;
    readonly throttling: boolean;
  };
  readonly power?: {
    readonly onBattery: boolean;
    readonly batteryPercent?: number;
    readonly currentWatts?: number;
  };
}

export interface HardwareProbePort {
  probeInventory(
    ctx: ExecutionContext,
    options?: { readonly clock?: ClockProvider; readonly bounds?: Partial<HardwareBounds> }
  ): Promise<Result<HardwareInventory, HardwareError>>;
}

export type GovernanceAction = "allow" | "throttle" | "fallback_cpu" | "deny";

export interface HardwareGovernancePolicy {
  readonly allowExclusiveCamera: boolean;
  readonly allowExclusiveAudio: boolean;
  readonly allowUsbAccess: boolean;
  readonly maxGpuMemoryFraction: number;
  readonly maxTempCelsius: number;
  readonly minBatteryPercentForAi: number;
  readonly deniedVendorIds: readonly string[];
}

export interface HardwareGovernanceDecision {
  readonly action: GovernanceAction;
  readonly reason: string;
  readonly selectedAcceleratorId?: string;
  readonly effectiveLimits?: {
    readonly maxConcurrency: number;
    readonly maxVramBytes?: number;
  };
  readonly evaluatedAtMs: number;
}
