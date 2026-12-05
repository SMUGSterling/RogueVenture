/** Uniform grid over a bounded world. Stores integer handles; rebuilt each tick (linked-list buckets, zero alloc). */
export class SpatialHash {
  readonly cols: number;
  readonly rows: number;
  private heads: Int32Array;
  private next: Int32Array;
  private xs: Float32Array;
  private ys: Float32Array;
  private rs: Float32Array;
  maxR = 0;
  constructor(public width: number, public height: number, public cell: number, public capacity = 2048) {
    this.cols = Math.ceil(width / cell) + 1;
    this.rows = Math.ceil(height / cell) + 1;
    this.heads = new Int32Array(this.cols * this.rows).fill(-1);
    this.next = new Int32Array(capacity).fill(-1);
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
    this.rs = new Float32Array(capacity);
  }
  clear(): void {
    this.heads.fill(-1);
    this.maxR = 0;
  }
  private ci(v: number, max: number): number {
    const c = Math.floor(v / this.cell);
    return c < 0 ? 0 : c >= max ? max - 1 : c;
  }
  insert(handle: number, x: number, y: number, r: number): void {
    if (handle >= this.capacity) return;
    const c = this.ci(x, this.cols) + this.ci(y, this.rows) * this.cols;
    this.next[handle] = this.heads[c];
    this.heads[c] = handle;
    this.xs[handle] = x; this.ys[handle] = y; this.rs[handle] = r;
    if (r > this.maxR) this.maxR = r;
  }
  /** Collect handles whose circle overlaps the query circle. Returns the number written to `out`. */
  query(x: number, y: number, r: number, out: number[]): number {
    let n = 0;
    const reach = r + this.maxR;
    const x0 = this.ci(x - reach, this.cols), x1 = this.ci(x + reach, this.cols);
    const y0 = this.ci(y - reach, this.rows), y1 = this.ci(y + reach, this.rows);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        let h = this.heads[cx + cy * this.cols];
        while (h !== -1) {
          const dx = this.xs[h] - x, dy = this.ys[h] - y, rr = this.rs[h] + r;
          if (dx * dx + dy * dy <= rr * rr) out[n++] = h;
          h = this.next[h];
        }
      }
    }
    return n;
  }
}
