export const TAU = Math.PI * 2;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const dist2 = (ax: number, ay: number, bx: number, by: number) => {
  const dx = ax - bx, dy = ay - by;
  return dx * dx + dy * dy;
};
export const dist = (ax: number, ay: number, bx: number, by: number) => Math.sqrt(dist2(ax, ay, bx, by));
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

export interface AABB { x: number; y: number; w: number; h: number }

export function circleCircle(ax: number, ay: number, ar: number, bx: number, by: number, br: number): boolean {
  const r = ar + br;
  return dist2(ax, ay, bx, by) <= r * r;
}

export function circleAABB(cx: number, cy: number, r: number, b: AABB): boolean {
  const nx = clamp(cx, b.x, b.x + b.w), ny = clamp(cy, b.y, b.y + b.h);
  return dist2(cx, cy, nx, ny) <= r * r;
}

export function pointInAABB(px: number, py: number, b: AABB): boolean {
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
}

const _res = { x: 0, y: 0, hit: false, nx: 0, ny: 0 };
/** Push a circle out of an AABB. Returns a shared result object (do not retain). */
export function resolveCircleAABB(cx: number, cy: number, r: number, b: AABB) {
  _res.hit = false; _res.x = cx; _res.y = cy; _res.nx = 0; _res.ny = 0;
  const nx = clamp(cx, b.x, b.x + b.w), ny = clamp(cy, b.y, b.y + b.h);
  let dx = cx - nx, dy = cy - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 > r * r) return _res;
  _res.hit = true;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    dx /= d; dy /= d;
    _res.x = nx + dx * r; _res.y = ny + dy * r; _res.nx = dx; _res.ny = dy;
  } else {
    // centre is inside the box: exit through the nearest face
    const l = cx - b.x, rr = b.x + b.w - cx, t = cy - b.y, bt = b.y + b.h - cy;
    const m = Math.min(l, rr, t, bt);
    if (m === l) { _res.x = b.x - r; _res.nx = -1; }
    else if (m === rr) { _res.x = b.x + b.w + r; _res.nx = 1; }
    else if (m === t) { _res.y = b.y - r; _res.ny = -1; }
    else { _res.y = b.y + b.h + r; _res.ny = 1; }
  }
  return _res;
}

/** Distance from point to segment. */
export function pointSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return dist(px, py, ax + dx * t, ay + dy * t);
}

/** Ray (origin, unit dir) vs AABB slab test. Returns entry distance or -1. Writes hit normal to `n`. */
export function rayAABB(ox: number, oy: number, dx: number, dy: number, b: AABB, maxT: number, n?: { x: number; y: number }): number {
  let tmin = 0, tmax = maxT, nx = 0, ny = 0;
  if (Math.abs(dx) < 1e-9) {
    if (ox < b.x || ox > b.x + b.w) return -1;
  } else {
    let t1 = (b.x - ox) / dx, t2 = (b.x + b.w - ox) / dx, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = s; ny = 0; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < b.y || oy > b.y + b.h) return -1;
  } else {
    let t1 = (b.y - oy) / dy, t2 = (b.y + b.h - oy) / dy, s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; nx = 0; ny = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (n) { n.x = nx; n.y = ny; }
  return tmin;
}

/** Point in cone (apex, facing angle, half-angle, radius), expanded by target radius. */
export function inCone(px: number, py: number, pr: number, ax: number, ay: number, ang: number, half: number, radius: number): boolean {
  const dx = px - ax, dy = py - ay;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d > radius + pr) return false;
  if (d < pr) return true;
  const slack = Math.asin(Math.min(1, pr / d));
  return Math.abs(angleDiff(Math.atan2(dy, dx), ang)) <= half + slack;
}
