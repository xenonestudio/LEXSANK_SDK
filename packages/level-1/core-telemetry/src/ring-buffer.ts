// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

function nextPowerOfTwo(n: number): number {
  let p = 1;
  const target = Math.max(2, Math.floor(n));
  while (p < target && p < 1_048_576) p <<= 1;
  return p;
}

export class LockFreeRingBuffer {
  public readonly capacity: number;
  private readonly mask: number;
  private readonly values: Float64Array;
  private readonly timestamps: Float64Array;
  private readonly tags: Uint32Array;
  private writeSeq = 0;
  private readSeq = 0;
  private dropped = 0;

  public constructor(capacityPowerOfTwo = 4096) {
    this.capacity = nextPowerOfTwo(capacityPowerOfTwo);
    this.mask = this.capacity - 1;
    this.values = new Float64Array(this.capacity);
    this.timestamps = new Float64Array(this.capacity);
    this.tags = new Uint32Array(this.capacity);
  }

  public get droppedSamplesCount(): number {
    return this.dropped;
  }

  public get size(): number {
    return (this.writeSeq - this.readSeq) >>> 0;
  }

  public push(value: number, timestampMs: number, tag = 0): void {
    const currentSize = (this.writeSeq - this.readSeq) >>> 0;
    if (currentSize >= this.capacity) {
      this.readSeq = (this.readSeq + 1) >>> 0;
      this.dropped += 1;
    }
    const slot = this.writeSeq & this.mask;
    this.values[slot] = value;
    this.timestamps[slot] = timestampMs;
    this.tags[slot] = tag >>> 0;
    this.writeSeq = (this.writeSeq + 1) >>> 0;
  }

  public drain(visitor: (value: number, timestampMs: number, tag: number) => void, maxItems = this.capacity): number {
    let count = 0;
    while (this.readSeq !== this.writeSeq && count < maxItems) {
      const slot = this.readSeq & this.mask;
      visitor(this.values[slot]!, this.timestamps[slot]!, this.tags[slot]!);
      this.readSeq = (this.readSeq + 1) >>> 0;
      count += 1;
    }
    return count;
  }
}
