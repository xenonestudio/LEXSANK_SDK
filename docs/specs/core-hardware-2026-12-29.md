\<\!-- LexSank \- lexsank@lexsank.xyz \- http\://lexsank.xyz \--\> \<\!-- Creado: 2026-12-29 \| Editado: 2026-12-29 \--\>

# Arquitectura, Contratos, Límites de Capa y Plan de Desarrollo: @lexsank/core-hardware

**Fecha:** 2026-12-29 **Proyecto:** LexSank Nexus / LEXSANK\_SDK (`packages/level-1/core-hardware`) **Módulo:** `@lexsank/core-hardware` **Nivel:** Nivel 1 (Dominio Puro — Sin dependencias externas ni módulos nativos) **Firma:** LexSank \- lexsank@lexsank.xyz \- http\://lexsank.xyz  
\---

## 1\. Visión General y Arquitectura

`@lexsank/core-hardware` es el módulo puro de **Nivel 1** dentro de LexSank Nexus encargado de modelar de forma determinista e isomórfica la **abstracción multiplataforma** (Windows, Linux, Android, MikroTik/RouterOS y SBCs ARM/RISC-V), la **introspección normalizada de capacidades**, la **detección y clasificación de aceleradores** (video, IA y NPUs), el **inventario de periféricos** (USB, cámara, audio y buses) y la **gobernanza de hardware** (cuotas, presupuestos térmicos/energéticos, listas de permisos y degradación segura).

### Principios Rectores de Nivel 1

1. **Cero dependencias externas:** Solo ECMAScript 2022+ y primitivas de Nivel 0 (`@lexsank/core-kernel`, `@lexsank/core-time`, `@lexsank/core-canonical`, `@lexsank/core-patterns`, `@lexsank/core-resilience`).  
2. **Cero módulos nativos ni I/O directo:** Prohibido importar `node:os`, `node:fs`, `node:child_process`, bindings N-API/C++, sockets o APIs de sistema operativo. Toda recolección física vive en **Adaptadores de Nivel 2** que implementan los puertos (`HardwareProbePort`, `PeripheralRegistryPort`, `AcceleratorProbePort`).  
3. **Independencia entre hermanos de Nivel 1:** No importa `core-policy`, `core-eval`, `core-store`, `core-stream`, `core-graph` ni `core-transport`.  
4. **Errores explícitos (`Result<T, HardwareError>`):** Ninguna operación de introspección, clasificación o gobernanza lanza excepciones no controladas.  
5. **Determinismo y privacidad:** Marcas temporales inyectadas vía `ClockProvider`, huellas de inventario reproducibles sobre `canonicalJson` (delegando el hashing a `@lexsank/core-crypto` en capas superiores) y saneamiento de identificadores sensibles (números de serie, MACs, UUIDs de hardware) mediante `redactObject`.

### Diagrama de Componentes

`+-------------------------------------------------------------------------+`  
`|                       Nivel 1: @lexsank/core-hardware                   |`  
`|                                                                         |`  
`|  +---------------------------+      +--------------------------------+  |`  
`|  |   Platform Abstraction    | ---> |    Capability Introspector     |  |`  
`|  | (Windows | Linux | Android|      | (CPU, RAM, Storage, Net, Power |  |`  
`|  |  MikroTik | SBCs | Edge)  |      |  Normalizer & Score Engine)    |  |`  
`|  +---------------------------+      +--------------------------------+  |`  
`|               |                                      |                  |`  
`|               v                                      v                  |`  
`|  +---------------------------+      +--------------------------------+  |`  
`|  |   Accelerator Registry    |      |     Peripheral Inventory       |  |`  
`|  | (GPU, Video HW Enc/Dec,   |      | (USB, Camera/V4L2, Audio/ALSA, |  |`  
`|  |  CUDA/ROCm/DirectML/NNAPI |      |  Serial/I2C/SPI/GPIO/PCIe)     |  |`  
`|  |  NPU: RKNN/Hailo/Coral)   |      +--------------------------------+  |`  
`|  +---------------------------+                       |                  |`  
`|               |                                      |                  |`  
`|               +------------------+-------------------+                  |`  
`|                                  v                                      |`  
`|               +-------------------------------------+                   |`  
`|               |       Hardware Governance Engine    |                   |`  
`|               | (Quotas, Thermal/Power Budgets,     |                   |`  
`|               |  Allow/Deny Scopes, Fallback Plan,  |                   |`  
`|               |  Reservation Leases & Audit Events) |                   |`  
`|               +-------------------------------------+                   |`  
`+-------------------------------------------------------------------------+`  
                  `^                                     ^`  
                  `| Puertos (Interfaces Puras)          |`  
`+-----------------+-------------------------------------+-----------------+`  
`|         Nivel 2: Adaptadores de Plataforma (Implementaciones)           |`  
`|  windows-probe | linux-probe | android-probe | mikrotik-probe | sbc-    |`  
`|  (WMI/DXGI/    | (sysfs/udev/| (NDK/Camera2/ | (RouterOS REST/| probe   |`  
`|   DirectML)    |  DRM/VA-API)|  NNAPI/Vulkan)|  API/SNMP)     | (DT/RKNN|`  
`+-------------------------------------------------------------------------+`  
\---

## 2\. Estructura de Directorios

`packages/level-1/core-hardware/`  
`├── package.json`  
`├── tsconfig.json`  
`├── README.md`  
`├── src/`  
`│   ├── index.ts                      # Barril público de exportaciones`  
`│   ├── errors.ts                     # HardwareError, códigos tipados y diagnósticos`  
`│   ├── types.ts                      # Tipos base, PlatformKind, ArchKind, límites`  
`│   ├── ports/`  
`│   │   ├── index.ts`  
`│   │   ├── probe-port.ts             # HardwareProbePort (contrato para Nivel 2)`  
`│   │   └── telemetry-port.ts         # HardwareTelemetryPort (snapshots de sensores)`  
`│   ├── platform/`  
`│   │   ├── index.ts`  
`│   │   ├── profile.ts                # PlatformProfile (Windows, Linux, Android, MikroTik, SBC)`  
`│   │   └── normalizer.ts             # Normalización canónica de specs entre SOs`  
`│   ├── capabilities/`  
`│   │   ├── index.ts`  
`│   │   ├── inventory.ts              # HardwareInventory (CPU, RAM, Storage, Net, Thermal)`  
`│   │   └── matcher.ts                # CapabilityRequirement & evaluación de compatibilidad`  
`│   ├── accelerators/`  
`│   │   ├── index.ts`  
`│   │   ├── types.ts                  # GPU, Video Codec (enc/dec), AI/NPU descriptors`  
`│   │   └── selector.ts               # Selección determinista de acelerador óptimo`  
`│   ├── peripherals/`  
`│   │   ├── index.ts`  
`│   │   ├── types.ts                  # USB, Camera, Audio, Serial/GPIO/I2C/SPI`  
`│   │   └── registry.ts               # Registro inmutable, filtros y diff de hotplug`  
`│   └── governance/`  
`│       ├── index.ts`  
`│       ├── budget.ts                 # ThermalBudget, PowerBudget y cuotas de uso`  
`│       ├── leases.ts                 # HardwareLease (reservas exclusivas/compartidas)`  
`│       └── guard.ts                  # HardwareGovernanceGuard (allow/throttle/deny)`  
`└── tests/`  
    `├── normalizer.test.ts`  
    `├── accelerator-selector.test.ts`  
    `├── peripheral-registry.test.ts`  
    `└── governance-guard.test.ts`  
\---

## 3\. Contratos e Interfaces Principales (TypeScript)

`// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`  
`import type { Result, ExecutionContext } from "@lexsank/core-kernel";`  
`import type { ClockProvider } from "@lexsank/core-time";`

`export type PlatformKind =`  
  `| "windows"`  
  `| "linux"`  
  `| "android"`  
  `| "mikrotik"`  
  `| "sbc"`  
  `| "unknown";`

`export type ArchKind =`  
  `| "x86_64"`  
  `| "arm64"`  
  `| "armv7"`  
  `| "riscv64"`  
  `| "mips"`  
  `| "mips64"`  
  `| "tile"`  
  `| "unknown";`

`export type HardwareErrorCode =`  
  `| "HW_PROBE_UNAVAILABLE"`  
  `| "HW_PROBE_TIMEOUT"`  
  `| "HW_INVALID_INVENTORY"`  
  `| "HW_CAPABILITY_MISSING"`  
  `| "HW_ACCELERATOR_NOT_FOUND"`  
  `| "HW_PERIPHERAL_NOT_FOUND"`  
  `| "HW_GOVERNANCE_DENIED"`  
  `| "HW_THERMAL_THROTTLE"`  
  `| "HW_QUOTA_EXCEEDED"`  
  `| "HW_LEASE_CONFLICT"`  
  `| "HW_ABORTED";`

`export interface HardwareError {`  
  `readonly code: HardwareErrorCode;`  
  `readonly message: string;`  
  `readonly recoverable: boolean;`  
  `readonly details?: Readonly<Record<string, unknown>>;`  
`}`

`export interface HardwareBounds {`  
  `readonly maxAccelerators: number;      // Default: 32`  
  `readonly maxPeripherals: number;       // Default: 256`  
  `readonly maxNetworkInterfaces: number; // Default: 64`  
  `readonly maxStorageDevices: number;    // Default: 64`  
  `readonly maxLeases: number;            // Default: 128`  
  `readonly probeTimeoutMs: number;       // Default: 3000`  
`}`

`export interface PlatformProfile {`  
  `readonly kind: PlatformKind;`  
  `readonly arch: ArchKind;`  
  `readonly osName: string;`  
  `readonly osVersion?: string;`  
  `readonly kernelVersion?: string;`  
  `readonly boardModel?: string;          // Ej: Raspberry Pi 5, Jetson Orin Nano, RB5009`  
  `readonly routerOsMajor?: number;       // Solo MikroTik (ej. 7)`  
  `readonly virtualization?: "none" | "vm" | "container" | "wsl" | "unknown";`  
  `readonly endianness: "le" | "be";`  
`}`

`export type AcceleratorKind =`  
  `| "gpu_discrete"`  
  `| "gpu_integrated"`  
  `| "npu"`  
  `| "tpu"`  
  `| "dsp"`  
  `| "video_engine"`  
  `| "fpga";`

`export type AcceleratorBackend =`  
  `| "cuda"`  
  `| "rocm"`  
  `| "directml"`  
  `| "vulkan"`  
  `| "opencl"`  
  `| "vaapi"`  
  `| "nvenc"`  
  `| "qsv"`  
  `| "mediacodec"`  
  `| "nnapi"`  
  `| "rknn"`  
  `| "hailort"`  
  `| "edgetpu"`  
  `| "tensorrt"`  
  `| "none";`

`export interface VideoCodecCapability {`  
  `readonly codec: "h264" | "hevc" | "av1" | "vp9" | "vp8" | "mjpeg";`  
  `readonly encode: boolean;`  
  `readonly decode: boolean;`  
  `readonly maxWidth?: number;`  
  `readonly maxHeight?: number;`  
  `readonly maxFps?: number;`  
`}`

`export interface AcceleratorDevice {`  
  `readonly id: string;`  
  `readonly kind: AcceleratorKind;`  
  `readonly vendor: string;`  
  `readonly model: string;`  
  `readonly backend: AcceleratorBackend;`  
  `readonly vramBytes?: number;`  
  `readonly unifiedMemory?: boolean;`  
  `readonly topsInt8?: number;            // Capacidad estimada IA (INT8 TOPS)`  
  `readonly supportedPrecisions: readonly ("fp32" | "fp16" | "bf16" | "int8" | "int4")[];`  
  `readonly videoCodecs: readonly VideoCodecCapability[];`  
  `readonly maxPowerWatts?: number;`  
  `readonly available: boolean;`  
`}`

`export type PeripheralKind =`  
  `| "usb"`  
  `| "camera"`  
  `| "audio_input"`  
  `| "audio_output"`  
  `| "serial"`  
  `| "gpio"`  
  `| "i2c"`  
  `| "spi"`  
  `| "storage"`  
  `| "sensor";`

`export interface PeripheralDevice {`  
  `readonly id: string;`  
  `readonly kind: PeripheralKind;`  
  `readonly name: string;`  
  `readonly busPath?: string;             // Saneado por redactObject en logs`  
  `readonly vendorId?: string;            // Ej: "0x046d"`  
  `readonly productId?: string;           // Ej: "0x082d"`  
  `readonly capabilities: readonly string[];`  
  `readonly removable: boolean;`  
  `readonly connected: boolean;`  
  `readonly permissionState: "granted" | "denied" | "prompt" | "not_applicable";`  
`}`

`export interface HardwareInventory {`  
  `readonly schemaVersion: 1;`  
  `readonly capturedAtMs: number;`  
  `readonly platform: PlatformProfile;`  
  `readonly cpu: {`  
    `readonly logicalCores: number;`  
    `readonly physicalCores?: number;`  
    `readonly architecture: ArchKind;`  
    `readonly features: readonly string[]; // Ej: ["avx2", "neon", "aes"]`  
  `};`  
  `readonly memory: {`  
    `readonly totalBytes: number;`  
    `readonly availableBytes: number;`  
  `};`  
  `readonly accelerators: readonly AcceleratorDevice[];`  
  `readonly peripherals: readonly PeripheralDevice[];`  
  `readonly thermal?: {`  
    `readonly cpuTempCelsius?: number;`  
    `readonly maxSafeTempCelsius?: number;`  
    `readonly throttling: boolean;`  
  `};`  
  `readonly power?: {`  
    `readonly onBattery: boolean;`  
    `readonly batteryPercent?: number;`  
    `readonly currentWatts?: number;`  
  `};`  
`}`

`export interface HardwareProbePort {`  
  `probeInventory(`  
    `ctx: ExecutionContext,`  
    `options?: { readonly clock?: ClockProvider; readonly bounds?: Partial<HardwareBounds> }`  
  `): Promise<Result<HardwareInventory, HardwareError>>;`  
`}`

`export type GovernanceAction = "allow" | "throttle" | "fallback_cpu" | "deny";`

`export interface HardwareGovernancePolicy {`  
  `readonly allowExclusiveCamera: boolean;`  
  `readonly allowExclusiveAudio: boolean;`  
  `readonly allowUsbAccess: boolean;`  
  `readonly maxGpuMemoryFraction: number;     // 0.0 - 1.0`  
  `readonly maxTempCelsius: number;           // Umbral térmico de protección`  
  `readonly minBatteryPercentForAi: number;   // Ej: 20`  
  `readonly deniedVendorIds: readonly string[];`  
`}`

`export interface HardwareGovernanceDecision {`  
  `readonly action: GovernanceAction;`  
  `readonly reason: string;`  
  `readonly selectedAcceleratorId?: string;`  
  `readonly effectiveLimits?: {`  
    `readonly maxConcurrency: number;`  
    `readonly maxVramBytes?: number;`  
  `};`  
  `readonly evaluatedAtMs: number;`  
`}`  
\---

## 4\. Límites de Capa y Delimitación sin Solapamientos

| Capa | Paquete / Rol | Responsabilidad Exclusiva | Prohibido / Delegado |
| :---- | :---- | :---- | :---- |
| **Nivel 0** | `@lexsank/core-kernel`, `core-time`, `core-canonical`, `core-patterns`, `core-resilience` | `Result<T, E>`, `ExecutionContext`, `ClockProvider`, `canonicalJson`, `redactObject`. | Sin conocimiento de hardware. |
| **Nivel 1** | `@lexsank/core-hardware` (este módulo) | Contratos puros multiplataforma, normalización de capacidades, selector de aceleradores, registro de periféricos y `HardwareGovernanceGuard`. | Sin I/O, sin módulos nativos, sin hashing criptográfico (delegado a `core-crypto`), sin motor ABAC genérico (delegado a `core-policy`), sin persistencia (delegada a `core-store`). |
| **Nivel 2** | Adaptadores de plataforma (`hw-windows`, `hw-linux`, `hw-android`, `hw-mikrotik`, `hw-sbc`) | Implementación de `HardwareProbePort` con APIs nativas (WMI/DXGI, sysfs/udev/DRM/V4L2/ALSA, NDK/Camera2/NNAPI, RouterOS REST/API, Device Tree/RKNN/Hailo). | No duplicar lógica de selección ni reglas de gobernanza. |
| **Nivel 3** | LexSank Nexus / Orquestadores de IA y Media | Consumo de decisiones de gobernanza, reservas (`HardwareLease`) y ejecución real de inferencia o transcodificación. | No leer `/sys`, `/dev` ni APIs de SO directamente saltando la capa de puertos. |

\---

## 5\. Soporte Multiplataforma (Matriz de Mapeo para Nivel 2\)

| Plataforma | Introspección Base | Aceleradores (Video / IA / NPU) | Periféricos |
| :---- | :---- | :---- | :---- |
| **Windows** | WMI / CIM / PDH | DXGI, NVENC/NVDEC, QSV, DirectML, CUDA | SetupAPI / PnP USB, MediaFoundation (cámara), WASAPI (audio) |
| **Linux** | `/proc`, `/sys`, `uname` | DRM, VA-API, NVENC, ROCm, CUDA, OpenCL | `udev`, `lsusb`, V4L2 (cámara), ALSA/PipeWire (audio) |
| **Android** | NDK / SystemProperties | Vulkan, MediaCodec, NNAPI, Hexagon DSP | USB Manager, Camera2, AudioManager / AAudio |
| **MikroTik (RouterOS)** | REST API / RouterOS API / SNMP | Normalmente `none` (CPU/ASIC de red) | USB storage/modem, interfaces seriales, sensores térmicos/voltaje |
| **SBCs (RPi, Jetson, Orange Pi)** | Device Tree (`/proc/device-tree`), `/sys` | V4L2 M2M, TensorRT, RKNN, HailoRT, EdgeTPU | USB, CSI/V4L2, ALSA, GPIO/I2C/SPI |

\---

## 6\. Cotas de Rendimiento y Seguridad por Defecto

| Parámetro | Valor por defecto | Propósito |
| :---- | :---- | :---- |
| `maxAccelerators` | `32` | Evita saturación de memoria en inventarios anómalos |
| `maxPeripherals` | `256` | Límite duro de enumeración USB/cámara/audio/buses |
| `maxNetworkInterfaces` | `64` | Acota entornos virtuales o routers con VLANs masivas |
| `maxStorageDevices` | `64` | Límite de discos/particiones reportadas |
| `maxLeases` | `128` | Límite de reservas concurrentes en `HardwareLease` |
| `probeTimeoutMs` | `3000 ms` | Timeout cooperativo con `AbortSignal` para probes de Nivel 2 |

\---

## 7\. Plan de Desarrollo por Fases

| Fase | Hito | Entregable | Estado |
| :---- | :---- | :---- | :---- |
| **Fase 1** | Especificación y Contratos Base | Interfaces inmutables, `PlatformProfile`, `HardwareInventory`, `HardwareProbePort`, cotas y límites de capa. | Completado (2026-12-29) |
| **Fase 2** | Normalizador y Selector de Aceleradores | Motor determinista para clasificar GPUs, codecs de video (encode/decode) y NPUs con ranking reproducible. | Planeado |
| **Fase 3** | Registro de Periféricos y Hotplug Diff | Inventario inmutable USB/cámara/audio/buses con cálculo puro de eventos `added` / `removed` / `changed`. | Planeado |
| **Fase 4** | Gobernanza y Reservas (`HardwareLease`) | `HardwareGovernanceGuard` (térmico, batería, cuotas, fallback CPU) y gestor de exclusividad de cámara/audio/NPU. | Planeado |
| **Fase 5** | Suite de Pruebas Unitarias y Auditoría | Tests en Node/Edge verificando cero dependencias externas, determinismo y saneamiento con `redactObject`. | Planeado |

\---  
LexSank \- lexsank@lexsank.xyz \- http\://lexsank.xyz  
\---

## 8\. Actualización Arquitectónica: Motor de Gobernanza Adaptativa por Perfiles de Energía (2026-12-29)

### 8.1 Propósito y Principios de Nivel 1

Se formaliza dentro de `src/governance/` el **Motor de Gobernanza Adaptativa por Perfiles de Energía** (`AdaptivePowerGovernor`), encargado de vincular de forma pura, determinista y sin efectos secundarios la **telemetría de saturación** (CPU, GPU, NPU, memoria, temperatura, batería y eventos hotplug) con **límites dinámicos de cómputo** y **control de concurrencia**.

* **Módulos añadidos en `src/governance/`:**  
  * `profiles.ts` — Definición canónica de los 5 perfiles de energía y sus matrices de límites.  
  * `saturation.ts` — Evaluación normalizada de saturación e histéresis anti-oscilación (*anti-flapping*).  
  * `adaptive-governor.ts` — Transición determinista de estado (`evaluateTransition`), cálculo de cuotas dinámicas CPU/GPU/NPU y plan de concurrencia.  
* **Restricción de Nivel 1 preservada:** No lee sensores ni ejecuta llamadas de SO; consume snapshots inmutables entregados por `HardwareTelemetryPort` (Nivel 2), usa `ClockProvider` para ventanas de enfriamiento (*cooldown*) y devuelve `Result<AdaptiveGovernanceDecision, HardwareError>`.

### 8.2 Contratos TypeScript (`src/governance/profiles.ts` y `saturation.ts`)

`// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz`  
`import type { Result } from "@lexsank/core-kernel";`  
`import type { ClockProvider } from "@lexsank/core-time";`  
`import type { HardwareError, AcceleratorKind } from "../types.js";`

`export type PowerProfileKind =`  
  `| "max_performance"    // Max Performance: máximo rendimiento sostenido (AC / térmico holgado)`  
  `| "balanced"           // Balanced: equilibrio rendimiento/eficiencia (perfil por defecto)`  
  `| "power_save"         // Power Save: ahorro energético / batería media-baja`  
  `| "extreme_low_power"  // Extreme Low Power: supervivencia térmica o batería crítica`  
  `| "hotplug_dynamic";   // Hotplug dynamic: modo reactivo a conexión/desconexión de periféricos o aceleradores`

`export type SaturationLevel = "nominal" | "elevated" | "saturated" | "critical";`

`export interface SubsystemSaturation {`  
  `readonly utilizationRatio: number; // 0.0 - 1.0`  
  `readonly tempCelsius?: number;`  
  `readonly queueDepth?: number;`  
  `readonly throttling: boolean;`  
`}`

`export interface HardwareTelemetrySnapshot {`  
  `readonly capturedAtMs: number;`  
  `readonly cpu: SubsystemSaturation;`  
  `readonly gpu?: SubsystemSaturation;`  
  `readonly npu?: SubsystemSaturation;`  
  `readonly memoryUtilizationRatio: number; // 0.0 - 1.0`  
  `readonly onBattery: boolean;`  
  `readonly batteryPercent?: number;        // 0 - 100`  
  `readonly powerWatts?: number;`  
  `readonly hotplugEvent?: {`  
    `readonly kind: "added" | "removed" | "changed";`  
    `readonly resourceType: "accelerator" | "peripheral" | "power_source";`  
    `readonly resourceId: string;`  
  `};`  
`}`

`export interface DynamicResourceLimits {`  
  `readonly cpuMaxUtilizationRatio: number; // 0.0 - 1.0`  
  `readonly cpuMaxThreads: number;`  
  `readonly gpuMaxUtilizationRatio: number; // 0.0 - 1.0`  
  `readonly gpuMaxVramFraction: number;     // 0.0 - 1.0`  
  `readonly npuMaxUtilizationRatio: number; // 0.0 - 1.0`  
  `readonly allowedAccelerators: readonly AcceleratorKind[];`  
  `readonly maxPrecision: "fp32" | "fp16" | "bf16" | "int8" | "int4";`  
`}`

`export interface ConcurrencyControlPlan {`  
  `readonly maxConcurrency: number;`  
  `readonly maxQueueDepth: number;`  
  `readonly admissionPolicy: "accept_all" | "priority_only" | "shed_background" | "freeze_new";`  
  `readonly backpressureSignal: "none" | "slow_down" | "pause_non_critical";`  
  `readonly cooldownMs: number;`  
`}`

`export interface AdaptiveGovernanceState {`  
  `readonly activeProfile: PowerProfileKind;`  
  `readonly saturationLevel: SaturationLevel;`  
  `readonly lastTransitionAtMs: number;`  
  `readonly consecutiveHighSamples: number;`  
  `readonly consecutiveLowSamples: number;`  
`}`

`export interface AdaptiveGovernancePolicy {`  
  `readonly defaultProfile: PowerProfileKind;`  
  `readonly minHoldTimeMs: number;          // Histéresis mínima antes de escalar/reducir (ej. 5000 ms)`  
  `readonly escalationSamples: number;      // Muestras consecutivas altas para degradar (ej. 3)`  
  `readonly recoverySamples: number;        // Muestras consecutivas bajas para recuperar (ej. 5)`  
  `readonly thermalThrottleCelsius: number; // Ej. 82 °C`  
  `readonly thermalCriticalCelsius: number; // Ej. 92 °C`  
  `readonly batterySavePercent: number;     // Ej. 35 %`  
  `readonly batteryExtremePercent: number;  // Ej. 15 %`  
`}`

`export interface AdaptiveGovernanceDecision {`  
  `readonly previousProfile: PowerProfileKind;`  
  `readonly nextProfile: PowerProfileKind;`  
  `readonly saturationLevel: SaturationLevel;`  
  `readonly reason: string;`  
  `readonly limits: DynamicResourceLimits;`  
  `readonly concurrency: ConcurrencyControlPlan;`  
  `readonly transitionApplied: boolean;`  
  `readonly evaluatedAtMs: number;`  
`}`

`export interface AdaptivePowerGovernor {`  
  `evaluate(`  
    `state: AdaptiveGovernanceState,`  
    `snapshot: HardwareTelemetrySnapshot,`  
    `policy: AdaptiveGovernancePolicy,`  
    `options?: { readonly clock?: ClockProvider }`  
  `): Result<`  
    `{ readonly state: AdaptiveGovernanceState; readonly decision: AdaptiveGovernanceDecision },`  
    `HardwareError`  
  `>;`  
`}`

### 8.3 Matriz de Perfiles de Energía y Límites Dinámicos

| Perfil | Condición de Activación | Límite CPU | Límite GPU / VRAM | Límite NPU / Precisión | Concurrencia / Admisión |
| :---- | :---- | :---- | :---- | :---- | :---- |
| **Max Performance** (`max_performance`) | AC conectado, batería \>= 80%, térmico nominal (\< 75 °C), saturación \< `critical` | `1.00` (100% hilos) | `0.95` / `0.90` VRAM | `1.00` / `fp32` | `maxConcurrency` 100%, `accept_all`, backpressure `none` |
| **Balanced** (`balanced`) | Operación estándar o recuperación sostenida | `0.80` (75% hilos) | `0.75` / `0.70` VRAM | `0.85` / `fp16` | `maxConcurrency` 70%, `accept_all` (cola acotada), `slow_down` si `elevated` |
| **Power Save** (`power_save`) | Batería \<= `batterySavePercent` (35%), o saturación `saturated` sostenida, o térmico \>= `thermalThrottleCelsius` | `0.55` (50% hilos) | `0.45` / `0.45` VRAM | `0.60` / `int8` | `maxConcurrency` 40%, `priority_only`, `slow_down` |
| **Extreme Low Power** (`extreme_low_power`) | Batería \<= `batteryExtremePercent` (15%) o térmico \>= `thermalCriticalCelsius` (92 °C) | `0.25` (mín. 1 hilo) | `0.00` (offload a CPU/NPU baja potencia) | `0.30` / `int4` o `int8` | `maxConcurrency` 1–2, `shed_background` / `freeze_new`, `pause_non_critical` |
| **Hotplug Dynamic** (`hotplug_dynamic`) | Evento `hotplugEvent` (`added`/`removed`/`changed`) en acelerador, periférico o fuente de energía | Recalculado según nuevo inventario | Reevaluado tras probe | Reevaluado tras probe | Transitorio: `priority_only` durante ventana de estabilización (`cooldownMs`) |

### 8.4 Reglas de Transición, Histéresis y Control de Concurrencia

1. **Prioridad de seguridad térmica/energética (inmediata):** Si `tempCelsius >= thermalCriticalCelsius` o `batteryPercent <= batteryExtremePercent`, la transición a `extreme_low_power` ignora `minHoldTimeMs` y se aplica en el mismo ciclo.  
2. **Histéresis anti-flapping:** Fuera de condiciones críticas, una transición entre perfiles requiere cumplir `elapsedMs >= minHoldTimeMs` **y** acumular `escalationSamples` (para degradar) o `recoverySamples` (para recuperar).  
3. **Reacción a Hotplug:** Ante `hotplugEvent`, el gobernador entra transitoriamente en `hotplug_dynamic`, congela nuevas reservas no críticas durante `cooldownMs`, emite la señal `slow_down` hacia capas superiores y recalcula el perfil objetivo (`max_performance`, `balanced`, `power_save` o `extreme_low_power`) una vez normalizado el inventario.  
4. **Degradación determinista de concurrencia:** Cuando el subsistema activo entra en `saturated`, `maxConcurrency` se reduce proporcionalmente (evitando *thrashing* de cola) y la admisión pasa a `priority_only`.  
5. **Auditoría sin fugas:** Toda transición emite un registro inmutable saneado con `redactObject` (omitiendo `busPath` o identificadores sensibles de periféricos).

### 8.5 Ajuste al Plan de Desarrollo (Fase 4\)

* **Fase 4 (Ampliada — Gobernanza Adaptativa y Reservas):** Incorpora `profiles.ts`, `saturation.ts` y `adaptive-governor.ts` junto con `HardwareGovernanceGuard` y `HardwareLease`.  
* **Criterios de verificación (Fase 5):** Pruebas deterministas con `ManualClock` cubriendo: (a) escalado/recuperación con histéresis, (b) corte térmico inmediato a `extreme_low_power`, (c) transiciones `hotplug_dynamic` al conectar/desconectar GPU/NPU o fuente AC, y (d) límites efectivos de CPU/GPU/NPU y concurrencia.

\--- LexSank \- lexsank@lexsank.xyz \- http\://lexsank.xyz