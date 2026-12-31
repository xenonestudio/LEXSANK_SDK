// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { KernelError, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";

export const WORLD_FRAMES_SCHEMA_VERSION = 1 as const;

export type GenreKind = "fps" | "mmorpg" | "isometric_2d" | "adventure";
export type ScaleTier = "S0" | "S1" | "S2" | "S3" | "S4";

export interface GenreFrameDescriptor {
  readonly schemaVersion: typeof WORLD_FRAMES_SCHEMA_VERSION;
  readonly genre: GenreKind;
  readonly tickRateHz: number;
  readonly fixedTimestep: boolean;
  readonly spatialPartition: "bvh_portal" | "hierarchical_grid_aoi" | "quadtree_tilemap" | "octree_bvh";
  readonly replicationMode: "authoritative_rollback" | "sharded_aoi_delta" | "lockstep_or_turn" | "local_or_coop";
  readonly defaultScaleTier: ScaleTier;
}

export const GENRE_FRAME_PROFILES: Readonly<Record<GenreKind, GenreFrameDescriptor>> = {
  fps: {
    schemaVersion: WORLD_FRAMES_SCHEMA_VERSION,
    genre: "fps",
    tickRateHz: 128,
    fixedTimestep: true,
    spatialPartition: "bvh_portal",
    replicationMode: "authoritative_rollback",
    defaultScaleTier: "S0"
  },
  mmorpg: {
    schemaVersion: WORLD_FRAMES_SCHEMA_VERSION,
    genre: "mmorpg",
    tickRateHz: 20,
    fixedTimestep: true,
    spatialPartition: "hierarchical_grid_aoi",
    replicationMode: "sharded_aoi_delta",
    defaultScaleTier: "S2"
  },
  isometric_2d: {
    schemaVersion: WORLD_FRAMES_SCHEMA_VERSION,
    genre: "isometric_2d",
    tickRateHz: 60,
    fixedTimestep: true,
    spatialPartition: "quadtree_tilemap",
    replicationMode: "lockstep_or_turn",
    defaultScaleTier: "S1"
  },
  adventure: {
    schemaVersion: WORLD_FRAMES_SCHEMA_VERSION,
    genre: "adventure",
    tickRateHz: 60,
    fixedTimestep: false,
    spatialPartition: "octree_bvh",
    replicationMode: "local_or_coop",
    defaultScaleTier: "S1"
  }
};

export interface MultiscaleCoord {
  readonly scaleTier: ScaleTier;
  readonly sectorX: number;
  readonly sectorY: number;
  readonly sectorZ: number;
  readonly localX: number;
  readonly localY: number;
  readonly localZ: number;
}

export interface ScaleBudgetPolicy {
  readonly loadRadius: number;
  readonly unloadRadius: number;
  readonly maxLoadedCells: number;
  readonly maxCellMemoryBytes: number;
  readonly maxLoadsPerTick: number;
  readonly rebaseThresholdMeters: number;
}

export interface ChunkStreamingPort {
  loadCell(
    cellId: string,
    targetLod: number,
    ctx: ExecutionContext
  ): Promise<Result<{ readonly byteSize: number; readonly digestHex: string }, KernelError>>;
  unloadCell(cellId: string, ctx: ExecutionContext): Promise<Result<void, KernelError>>;
}

export interface WorldSpatialIndexPort {
  queryRadius(
    origin: MultiscaleCoord,
    radiusMeters: number,
    maxResults: number,
    ctx: ExecutionContext
  ): Promise<Result<readonly string[], KernelError>>;
}

export function rebaseFloatingOrigin(
  coord: MultiscaleCoord,
  sectorSizeMeters = 2048
): { readonly coord: MultiscaleCoord; readonly rebased: boolean } {
  const sx = Math.trunc(coord.localX / sectorSizeMeters);
  const sy = Math.trunc(coord.localY / sectorSizeMeters);
  const sz = Math.trunc(coord.localZ / sectorSizeMeters);
  if (sx === 0 && sy === 0 && sz === 0) {
    return { coord, rebased: false };
  }
  return {
    rebased: true,
    coord: {
      scaleTier: coord.scaleTier,
      sectorX: coord.sectorX + sx,
      sectorY: coord.sectorY + sy,
      sectorZ: coord.sectorZ + sz,
      localX: coord.localX - sx * sectorSizeMeters,
      localY: coord.localY - sy * sectorSizeMeters,
      localZ: coord.localZ - sz * sectorSizeMeters
    }
  };
}

export interface CellCandidate {
  readonly cellId: string;
  readonly distanceMeters: number;
  readonly targetLod: number;
}

export class CellStreamingScheduler {
  private readonly policy: ScaleBudgetPolicy;
  private readonly loaded = new Set<string>();

  public constructor(policy: ScaleBudgetPolicy) {
    this.policy = policy;
  }

  public validatePolicy(): Result<void, KernelError> {
    if (this.policy.unloadRadius <= this.policy.loadRadius) {
      return err(new KernelError({
        code: "INVALID_HYSTERESIS",
        message: "unloadRadius must be strictly greater than loadRadius to prevent thrashing.",
        statusCode: 400
      }));
    }
    return ok(undefined);
  }

  public planTick(candidates: readonly CellCandidate[]): Result<{ readonly toLoad: readonly CellCandidate[]; readonly toUnload: readonly string[] }, KernelError> {
    const valid = this.validatePolicy();
    if (!valid.ok) return valid;

    const toUnload: string[] = [];
    const candidateMap = new Map(candidates.map((c) => [c.cellId, c]));
    for (const id of this.loaded) {
      const c = candidateMap.get(id);
      if (!c || c.distanceMeters > this.policy.unloadRadius) {
        toUnload.push(id);
        this.loaded.delete(id);
      }
    }

    const eligible = candidates
      .filter((c) => !this.loaded.has(c.cellId) && c.distanceMeters <= this.policy.loadRadius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

    const toLoad: CellCandidate[] = [];
    for (const c of eligible) {
      if (toLoad.length >= this.policy.maxLoadsPerTick) break;
      if (this.loaded.size >= this.policy.maxLoadedCells) break;
      this.loaded.add(c.cellId);
      toLoad.push(c);
    }

    return ok({ toLoad, toUnload });
  }

  public loadedCount(): number {
    return this.loaded.size;
  }
}
