import type { Arena, Hazard, Obstacle } from './types';
import { Rng } from './rng';
import { Nav, CELL } from './nav';
import { BALANCE } from '../data/balance';

export const ARENA_W = 1440, ARENA_H = 896;
const COLS = ARENA_W / CELL, ROWS = ARENA_H / CELL; // 45 x 28

export const TEMPLATES = ['pillars', 'cross', 'ring', 'lanes', 'scatter', 'bastion'] as const;
export type Template = typeof TEMPLATES[number] | 'boss' | 'open' | 'hub';

const ob = (cx: number, cy: number, cw: number, ch: number, kind: Obstacle['kind'] = 'wall', hp = 0): Obstacle =>
  ({ x: cx * CELL, y: cy * CELL, w: cw * CELL, h: ch * CELL, hp, maxHp: hp, kind, alive: true });

/** mirror a block across the vertical centre line */
const mx = (cx: number, cw: number) => COLS - cx - cw;
const my = (cy: number, ch: number) => ROWS - cy - ch;

function layout(t: Template, rng: Rng): Obstacle[] {
  const o: Obstacle[] = [];
  const sym4 = (cx: number, cy: number, cw: number, ch: number) => {
    o.push(ob(cx, cy, cw, ch), ob(mx(cx, cw), cy, cw, ch), ob(cx, my(cy, ch), cw, ch), ob(mx(cx, cw), my(cy, ch), cw, ch));
  };
  const sym2 = (cx: number, cy: number, cw: number, ch: number) => { o.push(ob(cx, cy, cw, ch), ob(mx(cx, cw), cy, cw, ch)); };
  switch (t) {
    case 'pillars': {
      const ix = rng.int(8, 12), iy = rng.int(6, 8);
      sym4(ix, iy, 2, 2);
      if (rng.chance(0.6)) sym2(rng.int(15, 18), 13, 2, 2);
      if (rng.chance(0.5)) sym4(rng.int(3, 5), 12, 2, 1);
      break;
    }
    case 'cross': {
      const arm = rng.int(4, 6);
      sym2(21 - arm - 3, 13, arm, 2);
      o.push(ob(21, 13 - arm - 1, 3, arm), ob(21, 16, 3, arm - 1));
      if (rng.chance(0.5)) sym4(6, 5, 2, 2);
      break;
    }
    case 'ring': {
      const rx = rng.int(12, 15), ry = rng.int(7, 9);
      sym4(rx, ry, 4, 1); sym4(rx, ry + 1, 1, 2);
      if (rng.chance(0.5)) sym4(5, 4, 2, 2);
      break;
    }
    case 'lanes': {
      const y1 = rng.int(8, 10);
      sym2(5, y1, 9, 1); sym2(17, y1 + 8, 4, 1);
      o.push(ob(20, y1 - 3, 5, 1));
      if (rng.chance(0.5)) sym2(9, y1 + 8, 3, 1);
      break;
    }
    case 'scatter': {
      const n = rng.int(5, 8);
      for (let i = 0; i < n; i++) {
        const cw = rng.int(1, 2), ch = cw === 1 ? rng.int(1, 3) : 1;
        const cx = rng.int(3, 19), cy = rng.int(5, 19);
        sym2(cx, cy, cw, ch);
      }
      break;
    }
    case 'bastion': {
      sym4(9, 7, 1, 4); sym4(9, 7, 4, 1);
      sym2(19, 12, 2, 4);
      break;
    }
    case 'boss': sym4(8, 6, 2, 2); break;
    case 'open': case 'hub': break;
  }
  return o;
}

const inZone = (o: { x: number; y: number; w: number; h: number }, zx: number, zy: number, zr: number) =>
  zx > o.x - zr && zx < o.x + o.w + zr && zy > o.y - zr && zy < o.y + o.h + zr;

/**
 * Build an arena. Guarantees (and `validateArena` re-checks): start, every door and every
 * spawn point lie in one connected walkable region and outside hazards.
 */
export function generateArena(seed: number, biome: number, template: Template, doorCount: number): Arena {
  const rng = new Rng(seed);
  const start = { x: ARENA_W / 2, y: ARENA_H - 100 };
  const doors: { x: number; y: number }[] = [];
  for (let i = 0; i < doorCount; i++) doors.push({ x: Math.round(ARENA_W * (i + 1) / (doorCount + 1)), y: 56 });
  const keepClear = (o: { x: number; y: number; w: number; h: number }) =>
    inZone(o, start.x, start.y, 110) || doors.some(d => inZone(o, d.x, d.y, 90)) || (template === 'boss' && inZone(o, ARENA_W / 2, ARENA_H * 0.3, 120));

  for (let attempt = 0; attempt < 12; attempt++) {
    const t: Template = attempt < 10 ? template : 'open';
    let obstacles = layout(t, rng).filter(o => !keepClear(o));
    const hazards: Hazard[] = [];
    const combat = t !== 'hub' && t !== 'open';
    const free = (cx: number, cy: number, cw: number, ch: number, pad = 0) => {
      const r = { x: (cx - pad) * CELL, y: (cy - pad) * CELL, w: (cw + pad * 2) * CELL, h: (ch + pad * 2) * CELL };
      if (keepClear(r)) return false;
      for (const o of obstacles) if (r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y) return false;
      for (const h of hazards) if (r.x < h.x + h.w && r.x + r.w > h.x && r.y < h.y + h.h && r.y + r.h > h.y) return false;
      return true;
    };
    if (combat) {
      // destructible cover
      const crates = t === 'boss' ? 0 : rng.int(4, 8);
      for (let i = 0, g = 0; i < crates && g < 60; g++) {
        const cx = rng.int(3, COLS - 4), cy = rng.int(4, ROWS - 5);
        if (!free(cx, cy, 1, 1, 1)) continue;
        obstacles.push(ob(cx, cy, 1, 1, 'crate', 40)); i++;
      }
      const hz = (kind: Hazard['kind'], n: number) => {
        for (let i = 0, g = 0; i < n && g < 80; g++) {
          if (kind === 'pylon') {
            const cx = rng.int(6, COLS - 7), cy = rng.int(6, ROWS - 7);
            if (!free(cx, cy, 1, 1, 2)) continue;
            obstacles.push(ob(cx, cy, 1, 1, 'pylon'));
            hazards.push({ kind, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, w: 0, h: 0, r: BALANCE.hazards.pylonRadius, period: 4.2, offset: rng.range(1.5, 4), active: false, warn: 0 });
          } else {
            const cw = rng.int(2, 4), ch = rng.int(2, 3);
            const cx = rng.int(3, COLS - 3 - cw), cy = rng.int(4, ROWS - 5 - ch);
            if (!free(cx, cy, cw, ch, 1)) continue;
            hazards.push({ kind, x: cx * CELL, y: cy * CELL, w: cw * CELL, h: ch * CELL, r: 0, period: 3.4, offset: rng.range(0, 3.4), active: false, warn: 0 });
          }
          i++;
        }
      };
      const few = t === 'boss' ? 1 : 0;
      if (biome === 0) hz('lava', rng.int(2, 3) - few);
      else if (biome === 1) { hz('spikes', rng.int(3, 4) - few); if (rng.chance(0.4)) hz('lava', 1); }
      else if (biome === 2) { hz('pylon', rng.int(2, 3) - few); hz('spikes', rng.int(1, 2)); }
      else { hz('pylon', rng.int(1, 2)); hz('lava', rng.int(1, 2) - few); hz('spikes', rng.int(1, 2)); }
    }
    const arena: Arena = { template: t, biome, w: ARENA_W, h: ARENA_H, obstacles, hazards, spawns: [], start, doors };
    const nav = new Nav(arena);
    const reach = nav.reachable(start.x, start.y);
    if (!doors.every(d => reach[nav.cellOf(d.x, d.y)])) continue;
    // candidate spawn cells: reachable, 1-cell clearance, outside hazards, away from start
    const cands: { x: number; y: number }[] = [];
    let freeCells = 0, reachCells = 0;
    for (let cy = 1; cy < ROWS - 1; cy++) for (let cx = 1; cx < COLS - 1; cx++) {
      const c = cx + cy * COLS;
      if (nav.blocked[c]) continue;
      freeCells++;
      if (!reach[c]) continue;
      reachCells++;
      const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
      if (Math.hypot(x - start.x, y - start.y) < 260) continue;
      if (nav.blocked[c - 1] || nav.blocked[c + 1] || nav.blocked[c - COLS] || nav.blocked[c + COLS]) continue;
      if (hazards.some(h => h.kind !== 'pylon' && x > h.x - 8 && x < h.x + h.w + 8 && y > h.y - 8 && y < h.y + h.h + 8)) continue;
      cands.push({ x, y });
    }
    if (reachCells < freeCells * 0.9 || cands.length < 20) continue;
    rng.shuffle(cands);
    arena.spawns = cands.slice(0, 16);
    return arena;
  }
  throw new Error('arena generation failed');
}

/** Independent re-check used by tests: returns a list of problems (empty = valid). */
export function validateArena(a: Arena): string[] {
  const errs: string[] = [];
  const nav = new Nav(a);
  const reach = nav.reachable(a.start.x, a.start.y);
  if (nav.isBlocked(a.start.x, a.start.y)) errs.push('start blocked');
  a.doors.forEach((d, i) => { if (!reach[nav.cellOf(d.x, d.y)]) errs.push(`door ${i} unreachable`); });
  a.spawns.forEach((s, i) => {
    if (!reach[nav.cellOf(s.x, s.y)]) errs.push(`spawn ${i} unreachable`);
    for (const o of a.obstacles) if (s.x > o.x - 10 && s.x < o.x + o.w + 10 && s.y > o.y - 10 && s.y < o.y + o.h + 10) errs.push(`spawn ${i} inside obstacle`);
    for (const h of a.hazards) if (h.kind !== 'pylon' && s.x > h.x && s.x < h.x + h.w && s.y > h.y && s.y < h.y + h.h) errs.push(`spawn ${i} inside hazard`);
  });
  if (a.spawns.length < 8 && a.template !== 'hub') errs.push('too few spawns');
  return errs;
}
