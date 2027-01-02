// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-02 | Editado: 2027-01-02

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { ReplayRecorder, verifyReplayChain, type ReplayFrame } from "@lexsank/core-replay";
import { formatHlcStamp, type BoundedHlcClock } from "@lexsank/core-time";

export interface ServerRuntimeError {
  readonly code:
    | "ROOM_ALREADY_EXISTS"
    | "ROOM_NOT_FOUND"
    | "ROOM_FULL"
    | "TENANT_MISMATCH"
    | "PLAYER_NOT_IN_ROOM"
    | "REPLAY_INVALID"
    | "CONTEXT_ABORTED";
  readonly message: string;
}

export interface RoomInputEnvelope<TInput = unknown> {
  readonly playerId: string;
  readonly tick: number;
  readonly input: TInput;
}

interface ManagedRoom<TInput> {
  readonly roomId: string;
  readonly tenantId: string;
  readonly maxPlayers: number;
  readonly players: Set<string>;
  readonly recorder: ReplayRecorder<RoomInputEnvelope<TInput>>;
  stateDigestHex: string;
}

export interface RoomSnapshotSummary<TInput> {
  readonly roomId: string;
  readonly tenantId: string;
  readonly playerCount: number;
  readonly frameCount: number;
  readonly stateDigestHex: string;
  readonly hlcTimestamp: string;
  readonly frames: readonly ReplayFrame<RoomInputEnvelope<TInput>>[];
}

export class NexusServerRuntime<TInput = unknown> {
  private readonly rooms = new Map<string, ManagedRoom<TInput>>();

  public constructor(private readonly hlc: BoundedHlcClock) {}

  public createRoom(
    roomId: string,
    tenantId: string,
    maxPlayers = 16
  ): Result<void, ServerRuntimeError> {
    if (this.rooms.has(roomId)) {
      return err({ code: "ROOM_ALREADY_EXISTS", message: `Room ${roomId} already exists` });
    }
    this.rooms.set(roomId, {
      roomId,
      tenantId,
      maxPlayers: Math.max(1, Math.trunc(maxPlayers)),
      players: new Set(),
      recorder: new ReplayRecorder<RoomInputEnvelope<TInput>>(`${tenantId}:${roomId}`),
      stateDigestHex: "0".repeat(64)
    });
    return ok(undefined);
  }

  public joinRoom(roomId: string, playerId: string, ctx: ExecutionContext): Result<number, ServerRuntimeError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err({ code: "CONTEXT_ABORTED", message: active.error.message });
    const room = this.rooms.get(roomId);
    if (!room) return err({ code: "ROOM_NOT_FOUND", message: `Room ${roomId} not found` });
    if (room.tenantId !== ctx.tenantId) {
      return err({ code: "TENANT_MISMATCH", message: "Cross-tenant room access denied" });
    }
    if (!room.players.has(playerId) && room.players.size >= room.maxPlayers) {
      return err({ code: "ROOM_FULL", message: `Room ${roomId} reached maxPlayers (${room.maxPlayers})` });
    }
    room.players.add(playerId);
    return ok(room.players.size);
  }

  public leaveRoom(roomId: string, playerId: string, ctx: ExecutionContext): Result<number, ServerRuntimeError> {
    const room = this.rooms.get(roomId);
    if (!room) return err({ code: "ROOM_NOT_FOUND", message: `Room ${roomId} not found` });
    if (room.tenantId !== ctx.tenantId) {
      return err({ code: "TENANT_MISMATCH", message: "Cross-tenant room access denied" });
    }
    room.players.delete(playerId);
    return ok(room.players.size);
  }

  public async submitTickInput(
    roomId: string,
    envelope: RoomInputEnvelope<TInput>,
    ctx: ExecutionContext
  ): Promise<Result<ReplayFrame<RoomInputEnvelope<TInput>>, ServerRuntimeError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err({ code: "CONTEXT_ABORTED", message: active.error.message });
    const room = this.rooms.get(roomId);
    if (!room) return err({ code: "ROOM_NOT_FOUND", message: `Room ${roomId} not found` });
    if (room.tenantId !== ctx.tenantId) {
      return err({ code: "TENANT_MISMATCH", message: "Cross-tenant room access denied" });
    }
    if (!room.players.has(envelope.playerId)) {
      return err({ code: "PLAYER_NOT_IN_ROOM", message: `Player ${envelope.playerId} is not in room ${roomId}` });
    }

    const recorded = await room.recorder.record(envelope.tick, envelope);
    if (!recorded.ok) {
      return err({ code: "REPLAY_INVALID", message: recorded.error.message });
    }
    room.stateDigestHex = await digestHex(
      "SHA-256",
      canonicalJson({ roomId, tenantId: room.tenantId, frameDigestHex: recorded.value.frameDigestHex })
    );
    return ok(recorded.value);
  }

  public async exportAndVerifyRoom(
    roomId: string,
    ctx: ExecutionContext
  ): Promise<Result<RoomSnapshotSummary<TInput>, ServerRuntimeError>> {
    const room = this.rooms.get(roomId);
    if (!room) return err({ code: "ROOM_NOT_FOUND", message: `Room ${roomId} not found` });
    if (room.tenantId !== ctx.tenantId) {
      return err({ code: "TENANT_MISMATCH", message: "Cross-tenant room access denied" });
    }
    const frames = room.recorder.getFrames();
    const verified = await verifyReplayChain(`${room.tenantId}:${room.roomId}`, frames);
    if (!verified.ok) {
      return err({ code: "REPLAY_INVALID", message: verified.error.message });
    }
    return ok({
      roomId: room.roomId,
      tenantId: room.tenantId,
      playerCount: room.players.size,
      frameCount: frames.length,
      stateDigestHex: room.stateDigestHex,
      hlcTimestamp: formatHlcStamp(this.hlc.now()),
      frames
    });
  }
}
