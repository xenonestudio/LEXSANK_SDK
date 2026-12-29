// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { OptError } from "./errors.js";

export interface PooledBufferLease {
  readonly blockIndex: number;
  readonly buffer: Uint8Array;
  release(): void;
}

export class FixedBufferPool {
  private readonly blockSize: number;
  private readonly blocks: Uint8Array[] = [];
  private readonly freeIndices: number[] = [];

  public constructor(blockCount: number, blockSize: number) {
    const safeCount = Math.max(1, Math.floor(blockCount));
    const safeSize = Math.max(1, Math.floor(blockSize));
    this.blockSize = safeSize;
    for (let i = 0; i < safeCount; i++) {
      this.blocks.push(new Uint8Array(safeSize));
      this.freeIndices.push(safeCount - 1 - i);
    }
  }

  public get capacity(): number {
    return this.blocks.length;
  }

  public get available(): number {
    return this.freeIndices.length;
  }

  public get blockBytes(): number {
    return this.blockSize;
  }

  public acquire(): Result<PooledBufferLease, OptError> {
    const idx = this.freeIndices.pop();
    if (idx === undefined) {
      return err(
        new OptError("OPT_POOL_EXHAUSTED", "FixedBufferPool has no free blocks", {
          recoverable: true,
          statusCode: 503
        })
      );
    }
    const buf = this.blocks[idx]!;
    let released = false;
    return ok({
      blockIndex: idx,
      buffer: buf,
      release: (): void => {
        if (released) return;
        released = true;
        buf.fill(0);
        this.freeIndices.push(idx);
      }
    });
  }
}
