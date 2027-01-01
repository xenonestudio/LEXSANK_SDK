// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { VehicleError } from "./errors.js";

export const VEHICLES_SCHEMA_VERSION = 1 as const;
export const FIXED_SCALE = 10_000 as const;

export type FixedInt = number;
export type VehicleId = string;
export type MountSocketId = string;
export type EntityRefId = string;

export interface FixedVec3 {
  readonly x: FixedInt;
  readonly y: FixedInt;
  readonly z: FixedInt;
}

export interface FixedQuat {
  readonly x: FixedInt;
  readonly y: FixedInt;
  readonly z: FixedInt;
  readonly w: FixedInt;
}

export type VehicleDomain = "ground" | "amphibious" | "naval" | "aerial" | "orbital";
export type SimulationLod = "LOD0_FULL" | "LOD1_KINEMATIC" | "LOD2_RAILS" | "LOD3_HIBERNATED";
export type SurfaceMaterial = "asphalt" | "gravel" | "sand" | "mud" | "ice" | "water" | "void";
export type MountRole = "driver" | "passenger" | "turret" | "cargo_bay" | "hangar_dock";

export interface ControlInputFrame {
  readonly tick: number;
  readonly throttle: FixedInt;
  readonly brake: FixedInt;
  readonly steer: FixedInt;
  readonly handbrake: boolean;
  readonly pitch: FixedInt;
  readonly roll: FixedInt;
  readonly yaw: FixedInt;
}

export interface WheelContactState {
  readonly wheelIndex: number;
  readonly grounded: boolean;
  readonly compression: FixedInt;
  readonly slipRatio: FixedInt;
  readonly slipAngle: FixedInt;
  readonly surface: SurfaceMaterial;
  readonly normal: FixedVec3;
}

export interface MountSocketSpec {
  readonly socketId: MountSocketId;
  readonly role: MountRole;
  readonly localOffset: FixedVec3;
  readonly localRotation: FixedQuat;
  readonly maxChildScaleClass: number;
  readonly inheritsParentVelocity: boolean;
  readonly allowInputPassthrough: boolean;
}

export interface VehicleKinematicState {
  readonly vehicleId: VehicleId;
  readonly domain: VehicleDomain;
  readonly tick: number;
  readonly position: FixedVec3;
  readonly rotation: FixedQuat;
  readonly linearVelocity: FixedVec3;
  readonly angularVelocity: FixedVec3;
  readonly engineRpm: FixedInt;
  readonly gear: number;
  readonly fuelLevel: FixedInt;
  readonly scaleClass: number;
  readonly parentMountRef: {
    readonly parentVehicleId: VehicleId;
    readonly socketId: MountSocketId;
  } | null;
  readonly wheels: readonly WheelContactState[];
  readonly lod: SimulationLod;
}

export interface TerrainQueryPort {
  sampleContacts(
    vehicleId: VehicleId,
    position: FixedVec3,
    ctx: ExecutionContext
  ): Result<readonly WheelContactState[], VehicleError>;
}

export interface VehicleTelemetryPort {
  record(event: Readonly<Record<string, unknown>>, ctx: ExecutionContext): void;
}
