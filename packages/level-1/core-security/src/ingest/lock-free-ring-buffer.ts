// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

/**
 * Buffer circular MPSC con padding de linea de cache (64 bytes = 16 Int32)
 * sobre SharedArrayBuffer + Atomics para evitar false sharing entre productores/consumidor.
 */
const CACHE_LINE_INTS = 16;
const HEAD_OFFSET = 0;
const TAIL_OFFSET = CACHE_LINE_INTS;

export class LockFreeSecurityRingBuffer<T> {
  readonly #capacity: number;
  readonly #mask: number;
  readonly #slots: Array<T | undefined>;
  readonly #control: Int32Array;

  constructor(capacity: number) {
    // Asegurar potencia de 2 en [2, 2^30] evitando overflow de 32 bits
    const clamped = Number.isFinite(capacity) ? Math.min(Math.max(Math.trunc(capacity), 2), 0x40000000) : 2;
    let pow2 = 2;
    while (pow2 < clamped && pow2 < 0x40000000) pow2 <<= 1;
    this.#capacity = pow2;
    this.#mask = pow2 - 1;
    this.#slots = new Array<T | undefined>(pow2);
    const sab =
      typeof SharedArrayBuffer !== "undefined"
        ? new SharedArrayBuffer(CACHE_LINE_INTS * 2 * Int32Array.BYTES_PER_ELEMENT)
        : new ArrayBuffer(CACHE_LINE_INTS * 2 * Int32Array.BYTES_PER_ELEMENT);
    this.#control = new Int32Array(sab);
  }

  public get capacity(): number {
    return this.#capacity;
  }

  public get size(): number {
    const head = this.#load(HEAD_OFFSET);
    const tail = this.#load(TAIL_OFFSET);
    return (tail - head) & 0x7fffffff;
  }

  public tryPush(item: T): boolean {
    const head = this.#load(HEAD_OFFSET);
    const tail = this.#load(TAIL_OFFSET);
    if (((tail - head) & 0x7fffffff) >= this.#capacity) {
      return false;
    }
    this.#slots[tail & this.#mask] = item;
    this.#store(TAIL_OFFSET, (tail + 1) & 0x7fffffff);
    return true;
  }

  public tryPop(): T | undefined {
    const head = this.#load(HEAD_OFFSET);
    const tail = this.#load(TAIL_OFFSET);
    if (head === tail) return undefined;
    const idx = head & this.#mask;
    const item = this.#slots[idx];
    this.#slots[idx] = undefined;
    this.#store(HEAD_OFFSET, (head + 1) & 0x7fffffff);
    return item;
  }

  #load(offset: number): number {
    if (typeof Atomics !== "undefined" && this.#control.buffer instanceof SharedArrayBuffer) {
      return Atomics.load(this.#control, offset);
    }
    return this.#control[offset] ?? 0;
  }

  #store(offset: number, value: number): void {
    if (typeof Atomics !== "undefined" && this.#control.buffer instanceof SharedArrayBuffer) {
      Atomics.store(this.#control, offset, value);
      return;
    }
    this.#control[offset] = value;
  }
}
