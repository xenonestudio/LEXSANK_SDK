// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { InMemoryIdempotencyStore } from "@lexsank/core-resilience";
import type { ClockProvider } from "@lexsank/core-time";
import { createVehicleError, type VehicleError } from "./errors.js";
import { FIXED_SCALE, type ControlInputFrame, type FixedVec3, type MountSocketId, type MountSocketSpec, type SimulationLod, type SurfaceMaterial, type VehicleId, type VehicleKinematicState } from "./types.js";

const SURFACE_GRIP_FP: Readonly<Record<SurfaceMaterial, number>> = {
  asphalt: 10_000,
  gravel: 7_200,
  sand: 5_800,
  mud: 4_200,
  ice: 2_000,
  water: 3_500,
  void: 0
};

function clampFp(v: number, min: number, max: number): number {
  return Math.trunc(Math.max(min, Math.min(max, v)));
}

export function selectSimulationLod(distanceMeters: number): SimulationLod {
  if (distanceMeters <= 80) return "LOD0_FULL";
  if (distanceMeters <= 250) return "LOD1_KINEMATIC";
  if (distanceMeters <= 800) return "LOD2_RAILS";
  return "LOD3_HIBERNATED";
}

export function stepVehicleKinematics(
  state: VehicleKinematicState,
  input: ControlInputFrame,
  fixedDtMs: number,
  ctx: ExecutionContext
): Result<VehicleKinematicState, VehicleError> {
  if (ctx.signal?.aborted) {
    return err(createVehicleError("CONTEXT_ABORTED", "Vehicle step aborted"));
  }
  if (input.tick !== state.tick + 1) {
    return err(createVehicleError("SIMULATION_TICK_REGRESSION", `Expected tick ${state.tick + 1}, got ${input.tick}`));
  }
  if (input.throttle < 0 || input.throttle > FIXED_SCALE || input.brake < 0 || input.brake > FIXED_SCALE || Math.abs(input.steer) > FIXED_SCALE) {
    return err(createVehicleError("INVALID_INPUT_FRAME", "Control input out of fixed-point bounds"));
  }

  const surface: SurfaceMaterial = state.wheels[0]?.surface ?? "asphalt";
  const gripFp = SURFACE_GRIP_FP[surface];
  const accelFp = Math.trunc(((input.throttle - input.brake) * gripFp) / FIXED_SCALE);
  const dtScaled = clampFp(fixedDtMs * 10, 1, 1000); // ms * 10

  const vx = state.linearVelocity.x + Math.trunc((accelFp * dtScaled) / FIXED_SCALE);
  const vz = state.linearVelocity.z + Math.trunc((input.steer * gripFp * dtScaled) / (FIXED_SCALE * 10));
  const damping = input.handbrake ? 7_500 : 9_800;
  const nextVx = Math.trunc((vx * damping) / FIXED_SCALE);
  const nextVz = Math.trunc((vz * damping) / FIXED_SCALE);

  const nextPos: FixedVec3 = {
    x: state.position.x + Math.trunc((nextVx * dtScaled) / FIXED_SCALE),
    y: state.position.y + Math.trunc((state.linearVelocity.y * dtScaled) / FIXED_SCALE),
    z: state.position.z + Math.trunc((nextVz * dtScaled) / FIXED_SCALE)
  };

  const fuelBurn = input.throttle > 0 ? Math.max(1, Math.trunc(input.throttle / 2_500)) : 0;
  const nextFuel = Math.max(0, state.fuelLevel - fuelBurn);
  const speedAbs = Math.abs(nextVx);
  const nextGear = nextVx < -100 ? -1 : speedAbs < 50 ? 0 : Math.min(6, 1 + Math.trunc(speedAbs / 5_000));
  const nextRpm = clampFp(800 * FIXED_SCALE / 100 + speedAbs * 2, 0, 8_000 * FIXED_SCALE / 100);

  return ok({
    ...state,
    tick: input.tick,
    position: nextPos,
    linearVelocity: { x: nextVx, y: state.linearVelocity.y, z: nextVz },
    engineRpm: nextRpm,
    gear: nextGear,
    fuelLevel: nextFuel
  });
}

interface MountNode {
  readonly vehicleId: VehicleId;
  readonly scaleClass: number;
  readonly sockets: Map<MountSocketId, MountSocketSpec>;
  readonly occupants: Map<MountSocketId, VehicleId>;
  parentRef: { readonly parentVehicleId: VehicleId; readonly socketId: MountSocketId } | null;
}

export class DynamicMountGraph {
  private readonly nodes = new Map<VehicleId, MountNode>();
  private readonly idempotency: InMemoryIdempotencyStore<string>;

  constructor(clock: ClockProvider, idempotencyTtlMs = 60_000, maxEntries = 10_000) {
    this.idempotency = new InMemoryIdempotencyStore<string>({
      maxEntries,
      defaultTtlMs: idempotencyTtlMs,
      clock
    });
  }

  registerVehicle(vehicleId: VehicleId, scaleClass: number, sockets: readonly MountSocketSpec[]): Result<void, VehicleError> {
    if (this.nodes.has(vehicleId)) {
      return err(createVehicleError("VEHICLE_ALREADY_EXISTS", `Vehicle ${vehicleId} already registered`));
    }
    const socketMap = new Map<MountSocketId, MountSocketSpec>();
    for (const s of sockets) socketMap.set(s.socketId, s);
    this.nodes.set(vehicleId, {
      vehicleId,
      scaleClass,
      sockets: socketMap,
      occupants: new Map(),
      parentRef: null
    });
    return ok(undefined);
  }

  attach(childId: VehicleId, parentId: VehicleId, socketId: MountSocketId, idempotencyKey?: string): Result<void, VehicleError> {
    if (idempotencyKey !== undefined && this.idempotency.get(idempotencyKey) !== undefined) {
      return ok(undefined);
    }
    const child = this.nodes.get(childId);
    const parent = this.nodes.get(parentId);
    if (child === undefined || parent === undefined) {
      return err(createVehicleError("VEHICLE_NOT_FOUND", "Child or parent vehicle not found"));
    }
    const socket = parent.sockets.get(socketId);
    if (socket === undefined) {
      return err(createVehicleError("SOCKET_NOT_FOUND", `Socket ${socketId} not found`));
    }
    if (parent.occupants.has(socketId)) {
      return err(createVehicleError("SOCKET_OCCUPIED", `Socket ${socketId} is occupied`));
    }
    if (child.scaleClass > socket.maxChildScaleClass) {
      return err(createVehicleError("SCALE_MISMATCH", "Child scale class exceeds socket limit"));
    }
    if (this.wouldCreateCycle(childId, parentId)) {
      return err(createVehicleError("MOUNT_CYCLE_DETECTED", "Attach operation would create a mount cycle"));
    }
    if (child.parentRef !== null) {
      const prevParent = this.nodes.get(child.parentRef.parentVehicleId);
      prevParent?.occupants.delete(child.parentRef.socketId);
    }
    parent.occupants.set(socketId, childId);
    child.parentRef = { parentVehicleId: parentId, socketId };
    if (idempotencyKey !== undefined) {
      this.idempotency.set(idempotencyKey, "attached");
    }
    return ok(undefined);
  }

  detach(childId: VehicleId): Result<{ readonly inheritsParentVelocity: boolean }, VehicleError> {
    const child = this.nodes.get(childId);
    if (child === undefined) {
      return err(createVehicleError("VEHICLE_NOT_FOUND", `Vehicle ${childId} not found`));
    }
    if (child.parentRef === null) {
      return ok({ inheritsParentVelocity: false });
    }
    const parent = this.nodes.get(child.parentRef.parentVehicleId);
    const socket = parent?.sockets.get(child.parentRef.socketId);
    parent?.occupants.delete(child.parentRef.socketId);
    child.parentRef = null;
    return ok({ inheritsParentVelocity: socket?.inheritsParentVelocity ?? false });
  }

  private wouldCreateCycle(childId: VehicleId, parentId: VehicleId): boolean {
    if (childId === parentId) return true;
    let cursor: VehicleId | null = parentId;
    const seen = new Set<VehicleId>();
    while (cursor !== null) {
      if (cursor === childId) return true;
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      cursor = this.nodes.get(cursor)?.parentRef?.parentVehicleId ?? null;
    }
    return false;
  }
}
