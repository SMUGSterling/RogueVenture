import type { Arena } from './types';
import { clamp } from './math';

export const CELL = 32;
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];

/** Coarse walkability grid with BFS flow fields. */
export class Nav {
  cols: number; rows: number;
  /** cells a body cannot path through */
  blocked: Uint8Array;
  /** cells overlapping any obstacle (projectile broad-phase) */
  solid: Uint8Array;
  field: Int16Array;
  private queue: Int32Array;
  fieldCell = -1;
  constructor(public arena: Arena) {
    this.cols = Math.ceil(arena.w / CELL);
    this.rows = Math.ceil(arena.h / CELL);
    const n = this.cols * this.rows;
    this.blocked = new Uint8Array(n);
    this.solid = new Uint8Array(n);
    this.field = new Int16Array(n);
    this.queue = new Int32Array(n);
    this.rebuild();
  }
  rebuild(): void {
    const { cols, rows } = this;
    this.blocked.fill(0); this.solid.fill(0);
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
      if (cx === 0 || cy === 0 || cx === cols - 1 || cy === rows - 1) { this.blocked[cx + cy * cols] = 1; this.solid[cx + cy * cols] = 1; }
    }
    for (const o of this.arena.obstacles) {
      if (!o.alive) continue;
      const x0 = clamp(Math.floor(o.x / CELL), 0, cols - 1), x1 = clamp(Math.floor((o.x + o.w - 0.01) / CELL), 0, cols - 1);
      const y0 = clamp(Math.floor(o.y / CELL), 0, rows - 1), y1 = clamp(Math.floor((o.y + o.h - 0.01) / CELL), 0, rows - 1);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) { this.blocked[cx + cy * cols] = 1; this.solid[cx + cy * cols] = 1; }
    }
    this.fieldCell = -1;
  }
  cellOf(x: number, y: number): number {
    return clamp(Math.floor(x / CELL), 0, this.cols - 1) + clamp(Math.floor(y / CELL), 0, this.rows - 1) * this.cols;
  }
  isBlocked(x: number, y: number): boolean { return this.blocked[this.cellOf(x, y)] === 1; }
  isSolid(x: number, y: number): boolean { return this.solid[this.cellOf(x, y)] === 1; }

  /** BFS distance field toward (tx,ty). Cached by target cell. */
  computeField(tx: number, ty: number, out: Int16Array = this.field, blocked: Uint8Array = this.blocked): void {
    const { cols, rows, queue } = this;
    let start = this.cellOf(tx, ty);
    if (out === this.field) { if (start === this.fieldCell) return; this.fieldCell = start; }
    out.fill(-1);
    if (blocked[start]) {
      // nudge to nearest free neighbour
      for (let i = 0; i < 8; i++) {
        const c = start + DX[i] + DY[i] * cols;
        if (c >= 0 && c < blocked.length && !blocked[c]) { start = c; break; }
      }
    }
    let head = 0, tail = 0;
    queue[tail++] = start; out[start] = 0;
    while (head < tail) {
      const c = queue[head++];
      const cx = c % cols, cy = (c / cols) | 0, d = out[c] + 1;
      for (let i = 0; i < 4; i++) {
        const nx = cx + DX[i], ny = cy + DY[i];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const nc = nx + ny * cols;
        if (blocked[nc] || out[nc] !== -1) continue;
        out[nc] = d; queue[tail++] = nc;
      }
    }
  }
  /** Unit direction descending the field from (x,y). Writes to `o`. Returns false if no path. */
  dirAt(x: number, y: number, o: { x: number; y: number }, field: Int16Array = this.field, blocked: Uint8Array = this.blocked): boolean {
    const { cols, rows } = this;
    const cx = clamp(Math.floor(x / CELL), 0, cols - 1), cy = clamp(Math.floor(y / CELL), 0, rows - 1);
    const here = field[cx + cy * cols];
    let best = here < 0 ? 32767 : here, bi = -1;
    for (let i = 0; i < 8; i++) {
      const nx = cx + DX[i], ny = cy + DY[i];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const v = field[nx + ny * cols];
      if (v < 0) continue;
      // no corner cutting on diagonals
      if (i >= 4 && (blocked[cx + DX[i] + cy * cols] || blocked[cx + (cy + DY[i]) * cols])) continue;
      if (v < best) { best = v; bi = i; }
    }
    if (bi < 0) { o.x = 0; o.y = 0; return false; }
    const gx = (cx + DX[bi] + 0.5) * CELL - x, gy = (cy + DY[bi] + 0.5) * CELL - y;
    const l = Math.hypot(gx, gy) || 1;
    o.x = gx / l; o.y = gy / l;
    return true;
  }
  /** Sampled line of sight against solid cells. */
  los(ax: number, ay: number, bx: number, by: number): boolean {
    const dx = bx - ax, dy = by - ay;
    const steps = Math.ceil(Math.hypot(dx, dy) / 14);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.solid[this.cellOf(ax + dx * t, ay + dy * t)]) return false;
    }
    return true;
  }
  /** Flood fill from a point; returns reachability mask. */
  reachable(x: number, y: number): Uint8Array {
    const f = new Int16Array(this.cols * this.rows);
    this.computeField(x, y, f);
    const m = new Uint8Array(f.length);
    for (let i = 0; i < f.length; i++) m[i] = f[i] >= 0 ? 1 : 0;
    return m;
  }
}
