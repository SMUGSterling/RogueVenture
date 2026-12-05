/** Fixed-capacity object pool with a dense active list (swap-remove). No allocation after warm-up. */
export class Pool<T extends { alive: boolean }> {
  readonly items: T[] = [];
  count = 0;
  constructor(private factory: () => T, public capacity: number) {
    for (let i = 0; i < capacity; i++) this.items.push(factory());
  }
  /** Returns a recycled object, or null if the pool is exhausted. */
  spawn(): T | null {
    if (this.count >= this.capacity) return null;
    const o = this.items[this.count++];
    o.alive = true;
    return o;
  }
  /** Compact dead entries out of the active range. Call once per tick. */
  sweep(): void {
    let i = 0;
    while (i < this.count) {
      const o = this.items[i];
      if (!o.alive) {
        const last = --this.count;
        this.items[i] = this.items[last];
        this.items[last] = o;
      } else i++;
    }
  }
  clear(): void {
    for (let i = 0; i < this.count; i++) this.items[i].alive = false;
    this.count = 0;
  }
}
