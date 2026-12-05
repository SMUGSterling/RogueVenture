import type { Run } from '../engine/run';
import type { World } from '../engine/world';
import type { Enemy, Input } from '../engine/types';
import { Rng } from '../engine/rng';
import { CELL } from '../engine/nav';
import { BALANCE } from '../data/balance';

/** Preferred fighting distance per weapon. */
const IDEAL: Record<string, number> = { rifle: 250, blade: 58, lance: 290, drones: 250 };

/** Human-ish limits: seconds before the bot reacts to a new telegraph / projectile. */
export const BOT_SKILL = {
  telegraphReact: [0.2, 0.45], shotReact: [0.12, 0.3],
  /** ticks between movement re-decisions (motor latency); the held direction is replayed in between */
  moveEvery: 8,
  /** tunnel vision: how many incoming shots the bot can track at once */
  shotsTracked: 3,
};

/**
 * Headless playtester. It only reads what a player can see (positions, telegraphs, projectiles,
 * hazards) and produces the same Input a human would. Deliberately imperfect: it reacts after a
 * human-scale delay (BOT_SKILL) and has no lookahead beyond straight-line projectile prediction.
 */
export class Bot {
  rng: Rng;
  private field: Int16Array | null = null;
  private blocked: Uint8Array | null = null;
  private fieldFor: World | null = null;
  private fieldKey = -1; private fieldTick = -999;
  private doorPick = -1; private doorNode = -1;
  private strafe = 1; private strafeT = 0;
  private dashLatch = false;
  private holdX = 0; private holdY = 0; private holdT = 0;
  private _d = { x: 0, y: 0 };
  /** anti-dither: if soft steering forces cancel the route for too long, commit to the route */
  private ancX = 0; private ancY = 0; private ancT = 0; private commit = 0;
  private lastTarget = -1; private lockT = 0;
  private routeX = 0; private routeY = 0; private hasRoute = false;
  /** per-threat reaction time, rolled once when the bot first sees it */
  private react = new WeakMap<object, number>();
  private reactTo(o: object, range: number[]): number {
    let r = this.react.get(o);
    if (r === undefined) { r = this.rng.range(range[0], range[1]); this.react.set(o, r); }
    return r;
  }

  constructor(seed: number) { this.rng = new Rng(seed ^ 0xb07); }

  /** Resolve a draft / shop / shrine choice. */
  choose(run: Run): void {
    const c = run.choice!;
    const p = run.player, hpK = p.hp / run.build.stats.maxHp;
    let pick = 0;
    if (c.source === 'shop') {
      if (hpK < 0.7) pick = 0;
      else if (c.options[1]?.kind === 'relic' && run.canAfford(c.options[1])) pick = 1;
      else { const i = c.options.findIndex(o => o.kind === 'maxhp'); pick = i >= 0 && run.canAfford(c.options[i]) ? i : 0; }
    } else if (c.source === 'event') pick = hpK > 0.65 ? 0 : hpK < 0.45 ? 2 : 1;
    else pick = this.rng.int(0, c.options.length - 1);
    if (!run.choose(pick)) run.choose(0);
  }

  private pickDoor(run: Run): number {
    if (this.doorNode === run.node.id && this.doorPick >= 0) return this.doorPick;
    const hpK = run.player.hp / run.build.stats.maxHp;
    let best = 0, bs = -1e9;
    run.nextNodes.forEach((n, i) => {
      let s = n.reward === 'relic' ? 3 : n.reward === 'mod' ? 2.6 : n.reward === 'heal' ? (hpK < 0.6 ? 6 : hpK < 0.85 ? 2.8 : 0.8) : 1.2;
      if (n.kind === 'elite') s -= hpK < 0.55 ? 2 : 0.3;
      if (n.kind === 'event') s = hpK > 0.65 ? 2.9 : 1.5;
      s += this.rng.range(0, 0.6);
      if (s > bs) { bs = s; best = i; }
    });
    this.doorNode = run.node.id; this.doorPick = best;
    return best;
  }

  /** BFS field toward a point, treating floor hazards as walls when possible. */
  private pathDir(w: World, tx: number, ty: number, key: number): boolean {
    const nav = w.nav, n = nav.cols * nav.rows;
    if (this.fieldFor !== w || !this.field || this.field.length !== n) { this.field = new Int16Array(n); this.blocked = new Uint8Array(n); this.fieldFor = w; this.fieldKey = -1; }
    if (this.fieldKey !== key || w.tick - this.fieldTick > 20) {
      const b = this.blocked!;
      b.set(nav.blocked);
      for (const h of w.arena.hazards) {
        if (h.kind === 'pylon') continue;
        for (let cy = Math.floor(h.y / CELL); cy <= Math.floor((h.y + h.h - 1) / CELL); cy++) for (let cx = Math.floor(h.x / CELL); cx <= Math.floor((h.x + h.w - 1) / CELL); cx++) b[cx + cy * nav.cols] = 1;
      }
      b[nav.cellOf(w.player.x, w.player.y)] = 0;
      nav.computeField(tx, ty, this.field, b);
      if (this.field[nav.cellOf(w.player.x, w.player.y)] < 0) { b.set(nav.blocked); nav.computeField(tx, ty, this.field, b); }
      this.fieldKey = key; this.fieldTick = w.tick;
    }
    return nav.dirAt(w.player.x, w.player.y, this._d, this.field, this.blocked!);
  }

  private setRoute(): void { this.routeX = this._d.x; this.routeY = this._d.y; this.hasRoute = true; }

  act(run: Run, out: Input): void {
    const w = run.world, p = w.player, wid = run.build.weaponId, st = run.build.stats;
    out.fire = false; out.alt = false; out.dash = false;
    this.hasRoute = false;
    let vx = 0, vy = 0;
    let urgent = 0; // seconds until a hit we are currently inside of / on course for
    let ex = 0, ey = 0; // escape direction for the most urgent threat

    // ---- target selection
    let target: Enemy | null = null, td = 1e9, near = 0, veryNear = 0;
    for (const e of w.enemies) {
      if (!e.alive || e.state === 'spawn' || e.invuln > 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y) - e.r;
      if (d < 110) near++;
      if (d < 78) veryNear++;
      let score = d * (w.nav.los(p.x, p.y, e.x, e.y) ? 1 : 2.5);
      if (e.def.ai === 'mender') score *= 0.45; else if (e.def.ai === 'fabricator') score *= 0.75;
      if (e.def.ai === 'bomber' && d < 220) score *= 0.5;
      // commit to a target instead of flip-flopping between equals (line of sight flickers as we move)
      if (e.id === this.lastTarget) score *= this.lockT > 0 && d > 200 ? 0.3 : 0.7;
      if (score < td) { td = score; target = e; }
    }
    const tid = target ? target.id : -1;
    if (tid !== this.lastTarget) this.lockT = 180; else if (this.lockT > -240) this.lockT--; else this.lockT = 180;
    this.lastTarget = tid;

    if (run.phase === 'doors') {
      const door = run.doors[this.pickDoor(run)];
      if (this.pathDir(w, door.x, door.y, 10000 + this.doorPick)) { vx = this._d.x * 2; vy = this._d.y * 2; this.setRoute(); }
      else { vx = door.x - p.x; vy = door.y - p.y; }
      if (Math.hypot(door.x - p.x, door.y - p.y) < 90) { vx = door.x - p.x; vy = door.y - p.y; }
      out.ax = door.x; out.ay = door.y;
    } else if (target) {
      const dx = target.x - p.x, dy = target.y - p.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const los = w.nav.los(p.x, p.y, target.x, target.y);
      let ideal = IDEAL[wid] ?? 240;
      if (wid === 'blade') ideal = 40 + target.r;
      if (--this.strafeT <= 0) { this.strafeT = this.rng.int(40, 140); this.strafe = -this.strafe; }
      if (!los || d > ideal + 25) {
        // approach along a path that routes around walls *and* floor hazards
        if ((!los || d > 110) && this.pathDir(w, target.x, target.y, target.id)) { vx += this._d.x * 1.2; vy += this._d.y * 1.2; this.setRoute(); } else { vx += ux; vy += uy; }
      }
      else if (d < ideal - 35) { vx -= ux * 1.1; vy -= uy * 1.1; vx += -uy * 0.5 * this.strafe; vy += ux * 0.5 * this.strafe; }
      else { vx += -uy * 0.8 * this.strafe; vy += ux * 0.8 * this.strafe; }
      // keep other bodies at arm's length
      const keep = wid === 'blade' ? 0 : 150;
      for (const e of w.enemies) {
        if (!e.alive || e.state === 'spawn') continue;
        const ox = p.x - e.x, oy = p.y - e.y, od = Math.hypot(ox, oy) || 1;
        if (e !== target && od < keep) { const k = (keep - od) / keep * 1.3; vx += ox / od * k; vy += oy / od * k; }
        if (e.def.ai === 'charger' && e.state === 'attack' && od < 260) {
          const side = Math.sign(Math.cos(e.facing) * oy - Math.sin(e.facing) * ox) || 1;
          vx += -Math.sin(e.facing) * side * 3; vy += Math.cos(e.facing) * side * 3;
          if (od < 110) { urgent = Math.min(urgent || 9, 0.1); ex = -Math.sin(e.facing) * side; ey = Math.cos(e.facing) * side; }
        }
      }
      // ---- attack
      out.ax = target.x; out.ay = target.y;
      const reach = (run.build.weapon.range ?? 80) * (1 + st.arcBonus * 0.4) + target.r;
      if (wid === 'rifle') out.fire = los || d < 140;
      else if (wid === 'blade') out.fire = d < reach + 6;
      else if (wid === 'drones') out.fire = true;
      else if (wid === 'lance') {
        const want = d < 130 || near >= 2 ? 0.55 : 1;
        out.fire = !(p.charge >= want && (los || d < 140)) && p.cd <= 0.05;
        if (p.charge >= 1 && !los) out.fire = true;
      }
      if (p.altCd <= 0) {
        if (wid === 'rifle') out.alt = los && d < 480 && d > 100;
        else if (wid === 'blade') out.alt = veryNear >= 2 || (veryNear >= 1 && target.hp > 40);
        else if (wid === 'lance') out.alt = near >= 2 || veryNear >= 1;
        else out.alt = p.drones.some(dr => Math.hypot(dr.x - target!.x, dr.y - target!.y) < 70 + target!.r);
      }
    } else {
      // between waves: drift to the room centre, clear of spawn pads
      const cx = w.arena.w / 2, cy = w.arena.h * 0.62;
      if (Math.hypot(cx - p.x, cy - p.y) > 80 && this.pathDir(w, cx, cy, 20000)) { vx = this._d.x * 0.6; vy = this._d.y * 0.6; }
      out.ax = p.x; out.ay = p.y - 100;
    }

    // ---- uplink rooms: the pad is the job; fight from inside it
    const ob = w.objective;
    if (ob && ob.kind === 'uplink' && run.phase === 'combat' && !w.cleared) {
      const od = Math.hypot(ob.x - p.x, ob.y - p.y);
      if (od > ob.r * 0.55) {
        const k = od > ob.r ? 3 : 1.6;
        if (od > ob.r * 1.2 && this.pathDir(w, ob.x, ob.y, 30000)) { vx = this._d.x * k; vy = this._d.y * k; this.setRoute(); }
        else { vx = vx * 0.3 + (ob.x - p.x) / od * k; vy = vy * 0.3 + (ob.y - p.y) / od * k; }
      }
    }
    // ---- threat avoidance (applies in every phase)
    const speed = st.moveSpeed * (p.charge > 0 ? 0.62 : 1);
    for (const t of w.telegraphs) {
      if ((t.dmg <= 0 && t.shape !== 'line') || t.t < this.reactTo(t, BOT_SKILL.telegraphReact)) continue;
      const left = t.dur - t.t;
      let ax = 0, ay = 0, depth = 0; // escape dir + how far inside
      if (t.shape === 'circle') {
        const ox = p.x - t.x, oy = p.y - t.y, od = Math.hypot(ox, oy);
        depth = t.r + p.r + 16 - od;
        if (od > 1) { ax = ox / od; ay = oy / od; } else { ax = 1; ay = 0; }
      } else if (t.shape === 'line') {
        const cx = Math.cos(t.ang), cy = Math.sin(t.ang);
        const along = (p.x - t.x) * cx + (p.y - t.y) * cy, perp = (p.x - t.x) * -cy + (p.y - t.y) * cx;
        if (along > -30 && along < t.r + 30) { depth = t.w / 2 + p.r + 18 - Math.abs(perp); const sgn = perp >= 0 ? 1 : -1; ax = -cy * sgn; ay = cx * sgn; }
      } else {
        const ox = p.x - t.x, oy = p.y - t.y, od = Math.hypot(ox, oy) || 1;
        let da = Math.atan2(oy, ox) - t.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) < t.w + 0.35) { depth = t.r + p.r + 14 - od; ax = ox / od; ay = oy / od; }
      }
      if (depth <= 0) continue;
      const k = left < 0.6 ? 5 : 2.2;
      vx += ax * k; vy += ay * k;
      const need = depth / speed;
      if (t.dmg > 0 && need > left - 0.03 && (!urgent || left < urgent)) { urgent = Math.max(0.01, left); ex = ax; ey = ay; }
    }
    const ps = w.projectiles;
    let tracked = 0;
    for (let i = 0; i < ps.count; i++) {
      const q = ps.items[i];
      if (!q.alive || q.team !== 1) continue;
      if (q.age < 0.02) this.react.delete(q); // pooled object reused for a new shot
      if (q.age < this.reactTo(q, BOT_SKILL.shotReact)) continue;
      const rx = p.x - q.x, ry = p.y - q.y;
      if (rx * rx + ry * ry > 300 * 300) continue;
      const v2 = q.vx * q.vx + q.vy * q.vy;
      if (v2 < 1) continue;
      const tc = (rx * q.vx + ry * q.vy) / v2;
      if (tc < 0 || tc > 0.9) continue;
      const cx = rx - q.vx * tc, cy = ry - q.vy * tc, miss = Math.hypot(cx, cy);
      const safe = p.r + q.r + 16;
      if (miss > safe) continue;
      const vl = Math.sqrt(v2);
      let sx = -q.vy / vl, sy = q.vx / vl;
      if (sx * cx + sy * cy < 0) { sx = -sx; sy = -sy; }
      if (++tracked > BOT_SKILL.shotsTracked) break;
      const k = 3.2 * (1 - tc / 0.9) + 0.6;
      vx += sx * k; vy += sy * k;
      if (tc < 0.13 && (safe - miss) / speed > tc && (!urgent || tc < urgent)) { urgent = Math.max(0.01, tc); ex = sx; ey = sy; }
    }
    // floor hazards, hostile pools, walls
    for (const h of w.arena.hazards) {
      if (h.kind === 'pylon') continue;
      const nx = Math.max(h.x, Math.min(p.x, h.x + h.w)), ny = Math.max(h.y, Math.min(p.y, h.y + h.h));
      const ox = p.x - nx, oy = p.y - ny, od = Math.hypot(ox, oy);
      if (od < 1) { const cx = p.x - (h.x + h.w / 2), cy = p.y - (h.y + h.h / 2), cl = Math.hypot(cx, cy) || 1; vx += cx / cl * 4; vy += cy / cl * 4; }
      else if (od < 34) { const k = (34 - od) / 34 * 2.5; vx += ox / od * k; vy += oy / od * k; }
    }
    for (const f of w.fields) {
      if (f.team !== 1) continue;
      const ox = p.x - f.x, oy = p.y - f.y, od = Math.hypot(ox, oy) || 1;
      if (od < f.r + 30) { const k = 3 * (1 - od / (f.r + 30)) + 0.5; vx += ox / od * k; vy += oy / od * k; }
    }
    if (run.phase !== 'doors') {
      const m = 70, a = w.arena;
      if (p.x < 32 + m) vx += (32 + m - p.x) / m * 1.5; else if (p.x > a.w - 32 - m) vx -= (p.x - (a.w - 32 - m)) / m * 1.5;
      if (p.y < 32 + m) vy += (32 + m - p.y) / m * 1.5; else if (p.y > a.h - 32 - m) vy -= (p.y - (a.h - 32 - m)) / m * 1.5;
      for (const o of a.obstacles) {
        if (!o.alive) continue;
        const nx = Math.max(o.x, Math.min(p.x, o.x + o.w)), ny = Math.max(o.y, Math.min(p.y, o.y + o.h));
        const ox = p.x - nx, oy = p.y - ny, od = Math.hypot(ox, oy);
        if (od > 0.5 && od < 30) { const k = (30 - od) / 30 * 0.9; vx += ox / od * k; vy += oy / od * k; }
      }
    }
    // stuck detection: wanted to travel, went nowhere for 2.5s -> follow the route alone for a while
    if (Math.hypot(p.x - this.ancX, p.y - this.ancY) > 48 || !this.hasRoute) { this.ancX = p.x; this.ancY = p.y; this.ancT = 0; }
    else if (++this.ancT > 150) { this.commit = 90; this.ancT = 0; }
    if (this.commit > 0) { this.commit--; if (this.hasRoute && !urgent) { vx = this.routeX; vy = this.routeY; } }
    const l = Math.hypot(vx, vy);
    if (--this.holdT <= 0) {
      this.holdT = BOT_SKILL.moveEvery;
      if (l > 0.05) { this.holdX = vx / l; this.holdY = vy / l; } else { this.holdX = 0; this.holdY = 0; }
    }
    out.mx = this.holdX; out.my = this.holdY;
    // ---- dash: only when walking cannot save us
    if (urgent > 0 && urgent < 0.2 && p.dashCharges > 0 && p.dashT <= 0 && p.dashIf <= 0 && p.iframes <= 0 && !this.dashLatch) {
      out.dash = true; out.mx = ex; out.my = ey;
      this.dashLatch = true;
    } else this.dashLatch = false;
    void BALANCE;
  }
}
