import type { FxEvent } from '../engine/types';
import type { World } from '../engine/world';
import type { FxSink } from '../game';
import { TAU } from '../engine/math';
import { glow, sprite } from './sprites';
import { RELIC_BY_ID } from '../data/relics';
import { MOD_BY_ID } from '../data/weapons';
import { DANGER, FONT, KIND_COLOR, MONO, PLAYER_COLOR, SHARD } from './palette';

/** Particle kinds: 0 spark (velocity streak) · 1 ember (soft dot) · 2 casing (bounces, then stamps a decal) · 3 debris (square chip) */
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: number; drag: number; z: number; vz: number; rot: number }
interface Ring { x: number; y: number; r0: number; r1: number; life: number; max: number; color: string; width: number; fill: boolean }
interface Bolt { pts: number[]; life: number; max: number; color: string; width: number }
interface Arc { x: number; y: number; r: number; ang: number; half: number; life: number; max: number; color: string; full: boolean }
interface Float { x: number; y: number; vy: number; vx: number; life: number; max: number; text: string; color: string; size: number; crit: boolean }
interface Ghost { x: number; y: number; ang: number; life: number }
interface Light { x: number; y: number; r: number; life: number; max: number }

const MAX_PARTICLES = 1400, MAX_FLOATS = 90;
const WEAPON_COLOR = ['#8ff3ff', '#8ff3ff', '#f3a6ff', '#9be24a', '#ffb347'];

/**
 * Render-side juice. Consumes the engine's FxEvent stream and never feeds back into the simulation,
 * so determinism is untouched: hitstop is a number of render-loop ticks the Game chooses to skip.
 */
export class Fx implements FxSink {
  shakeX = 0; shakeY = 0; flash = 0;
  /** scales shake / flash / hitstop; lowered automatically for prefers-reduced-motion */
  intensity = 1;
  private parts: Particle[] = []; private free: Particle[] = [];
  private rings: Ring[] = []; private bolts: Bolt[] = []; private arcs: Arc[] = [];
  private later: { t: number; x: number; y: number }[] = [];
  private floats: Float[] = []; private ghosts: Ghost[] = []; private glows: Light[] = [];
  // shake = damped spring kicked along the hit direction + decaying random trauma
  private sx = 0; private sy = 0; private svx = 0; private svy = 0; private trauma = 0;
  private stopCd = 0; private ghostT = 0; private fadeT = 0; private t = 0;
  private decal: HTMLCanvasElement | null = null; private dc: CanvasRenderingContext2D | null = null;
  private decalFor: unknown = null;
  private seed = 1;

  constructor() {
    try { if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) this.intensity = 0.25; } catch { /* no media queries: keep defaults */ }
  }

  /** Cosmetic RNG, deliberately separate from the simulation's. */
  private rnd(): number { let s = this.seed; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; this.seed = s >>> 0; return (s >>> 0) / 4294967296; }
  private range(a: number, b: number): number { return a + (b - a) * this.rnd(); }

  reset(): void {
    for (const p of this.parts) this.free.push(p);
    this.parts.length = 0; this.rings.length = 0; this.bolts.length = 0; this.arcs.length = 0;
    this.floats.length = 0; this.ghosts.length = 0; this.glows.length = 0; this.later.length = 0;
    this.sx = this.sy = this.svx = this.svy = this.trauma = 0; this.shakeX = this.shakeY = 0; this.flash = 0;
    this.decalFor = null;
  }

  // ------------------------------------------------------------------ emitters
  private part(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, kind = 0, drag = 3): Particle | null {
    if (this.parts.length >= MAX_PARTICLES) return null;
    const p = this.free.pop() ?? ({} as Particle);
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = p.max = life; p.size = size; p.color = color; p.kind = kind; p.drag = drag; p.z = 0; p.vz = 0; p.rot = 0;
    this.parts.push(p);
    return p;
  }
  private burst(x: number, y: number, n: number, color: string, speed: number, o: { ang?: number; spread?: number; life?: number; size?: number; kind?: number; drag?: number } = {}): void {
    const spread = o.spread ?? TAU, base = o.ang ?? 0;
    for (let i = 0; i < n; i++) {
      const a = base + (this.rnd() - 0.5) * spread, v = speed * this.range(0.35, 1);
      this.part(x, y, Math.cos(a) * v, Math.sin(a) * v, (o.life ?? 0.35) * this.range(0.6, 1.2), (o.size ?? 2) * this.range(0.7, 1.3), color, o.kind ?? 0, o.drag ?? 3);
    }
  }
  private ring(x: number, y: number, r0: number, r1: number, life: number, color: string, width = 3, fill = false): void {
    if (this.rings.length < 120) this.rings.push({ x, y, r0, r1, life, max: life, color, width, fill });
  }
  private light(x: number, y: number, r: number, life: number): void { if (this.glows.length < 60) this.glows.push({ x, y, r, life, max: life }); }
  private float(x: number, y: number, text: string, color: string, size: number, crit = false): void {
    if (this.floats.length >= MAX_FLOATS) this.floats.shift();
    this.floats.push({ x: x + this.range(-8, 8), y, vy: crit ? -95 : -70, vx: this.range(-18, 18), life: crit ? 0.95 : 0.7, max: crit ? 0.95 : 0.7, text, color, size, crit });
  }
  /** Directional kick: the camera is shoved along `ang` and springs back. */
  private kick(ang: number, power: number, trauma = 0): void {
    this.svx += Math.cos(ang) * power * 60; this.svy += Math.sin(ang) * power * 60;
    this.trauma = Math.min(1, this.trauma + trauma);
  }
  private stop(frames: number): number {
    if (this.stopCd > 0 || this.intensity < 0.5) return 0;
    this.stopCd = 0.09 + frames / 60;
    return frames;
  }
  private scorch(x: number, y: number, r: number, color = '#000'): void {
    const c = this.dc; if (!c) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color === '#000' ? 'rgba(0,0,0,0.55)' : color); g.addColorStop(0.6, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1;
    for (let i = 0; i < 5; i++) { const a = this.rnd() * TAU, l = r * this.range(0.5, 1.15); c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.2, y + Math.sin(a) * r * 0.2); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  }
  private zigzag(x1: number, y1: number, x2: number, y2: number, jitter: number): number[] {
    const d = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.min(12, Math.round(d / 28)));
    const nx = -(y2 - y1) / (d || 1), ny = (x2 - x1) / (d || 1), pts = [x1, y1];
    for (let i = 1; i < n; i++) { const k = i / n, j = (this.rnd() - 0.5) * jitter * 2; pts.push(x1 + (x2 - x1) * k + nx * j, y1 + (y2 - y1) * k + ny * j); }
    pts.push(x2, y2);
    return pts;
  }

  // ------------------------------------------------------------------ event intake
  /** Returns hitstop frames (0, or 2–4 for heavy moments). */
  handle(e: FxEvent, w: World): number {
    const v = e.v ?? 0, a = e.a ?? 0;
    switch (e.t) {
      case 'shoot': {
        if (v === 9) { this.burst(e.x, e.y, 4, DANGER, 120, { ang: a, spread: 0.9, life: 0.2 }); this.light(e.x, e.y, 110, 0.08); return 0; }
        const col = WEAPON_COLOR[v] ?? '#fff';
        const mx = e.x + Math.cos(a) * 18, my = e.y + Math.sin(a) * 18;
        this.burst(mx, my, v === 4 ? 9 : 3, col, v === 4 ? 260 : 180, { ang: a, spread: 0.7, life: 0.14 });
        this.light(mx, my, v === 4 ? 200 : 120, 0.07);
        if (v === 0) this.kick(a + Math.PI, 0.5); else if (v === 4) this.kick(a + Math.PI, 2.2, 0.1);
        return 0;
      }
      case 'casing': {
        const side = a + Math.PI / 2 + this.range(-0.4, 0.4), sp = this.range(70, 130);
        const p = this.part(e.x, e.y, Math.cos(side) * sp, Math.sin(side) * sp, 0.6, 2, '#e8c36a', 2, 2.5);
        if (p) { p.vz = this.range(110, 170); p.rot = this.rnd() * TAU; }
        return 0;
      }
      case 'hit': case 'crit': {
        const crit = e.t === 'crit', col = KIND_COLOR[e.s ?? 'weapon'] ?? '#fff';
        this.burst(e.x, e.y, crit ? 9 : 4, crit ? '#ffe86a' : col, crit ? 300 : 200, { ang: a, spread: 1.3, life: 0.22, size: crit ? 2.6 : 2 });
        if (v >= 1) this.float(e.x, e.y - 14, crit ? `${Math.round(v)}!` : String(Math.round(v)), crit ? '#ffe14a' : col, crit ? 20 : Math.min(17, 11 + v * 0.07), crit);
        if (crit) { this.ring(e.x, e.y, 6, 34, 0.18, '#ffe86a', 2); this.kick(a, 1.6, 0.12); return this.stop(2); }
        if (v >= 40) { this.kick(a, 1.2, 0.06); return this.stop(2); }
        return 0;
      }
      case 'kill': {
        if (e.s === 'player') {
          this.burst(e.x, e.y, 60, PLAYER_COLOR, 420, { life: 0.9, size: 3 }); this.ring(e.x, e.y, 10, 240, 0.6, PLAYER_COLOR, 5);
          this.trauma = 1; this.flash = 0.5 * this.intensity; this.scorch(e.x, e.y, 46);
          return this.stop(4);
        }
        const col = e.c ?? '#fff', big = v >= 20;
        this.burst(e.x, e.y, Math.min(34, 8 + v), col, 150 + v * 9, { life: 0.5, size: 2.4 });
        this.burst(e.x, e.y, Math.min(12, 3 + v / 3), col, 110, { life: 0.7, size: 3.5, kind: 3, drag: 4 });
        this.ring(e.x, e.y, v * 0.6, v * 2.6, 0.26, col, 3);
        this.light(e.x, e.y, 150 + v * 4, 0.16); this.scorch(e.x, e.y, v * 1.25);
        this.trauma = Math.min(1, this.trauma + (big ? 0.3 : 0.12));
        return this.stop(big ? 3 : 2);
      }
      case 'explode': {
        const col = KIND_COLOR[e.s ?? 'fire'] ?? '#ff9a4a', hostile = e.s === 'enemy';
        this.ring(e.x, e.y, v * 0.25, v, 0.28, col, 5); this.ring(e.x, e.y, 0, v * 0.85, 0.16, col, 0, true);
        this.burst(e.x, e.y, Math.min(40, 10 + v / 5), col, 180 + v * 2.2, { life: 0.5, size: 2.6 });
        this.burst(e.x, e.y, 8, '#3a3a48', 70, { life: 0.9, size: 7, kind: 1, drag: 2 });
        this.light(e.x, e.y, v * 2.6, 0.22);
        if (e.s !== 'frost') this.scorch(e.x, e.y, v * 0.6);
        const p = w.player, d = Math.hypot(p.x - e.x, p.y - e.y), near = Math.max(0, 1 - d / 520);
        this.kick(Math.atan2(p.y - e.y, p.x - e.x), 3.2 * near * (v / 100), 0.34 * near * Math.min(1.5, v / 100));
        return hostile || v < 90 ? 0 : this.stop(3);
      }
      case 'dash':
        this.burst(e.x, e.y, 12, PLAYER_COLOR, 240, { ang: a + Math.PI, spread: 1.1, life: 0.3 });
        this.ring(e.x, e.y, 6, 40, 0.2, PLAYER_COLOR, 2); this.ghostT = 0; this.kick(a, 1.1);
        return 0;
      case 'dodge':
        this.ring(e.x, e.y, 14, 70, 0.3, '#ffffff', 2); this.float(e.x, e.y - 26, 'DODGE', '#ffffff', 12);
        return 0;
      case 'hurt':
        this.burst(e.x, e.y, 16, DANGER, 300, { ang: a, spread: 1.6, life: 0.4, size: 2.6 });
        this.float(e.x, e.y - 22, `-${Math.round(v)}`, DANGER, 17, true);
        this.flash = Math.max(this.flash, 0.16 * this.intensity); this.kick(a, 4.2, 0.4);
        return this.stop(4);
      case 'heal':
        if (e.s === 'pulse') { this.ring(e.x, e.y, 10, v, 0.4, '#4aff8a', 3); return 0; }
        this.burst(e.x, e.y, 8, '#5cff8a', 80, { ang: -Math.PI / 2, spread: 1.2, life: 0.6, kind: 1, drag: 1.5 });
        if (e.s !== 'enemy' && v >= 1) this.float(e.x, e.y - 20, `+${Math.round(v)}`, '#5cff8a', 14);
        return 0;
      case 'pickup':
        this.burst(e.x, e.y, 5, v === 1 ? '#5cff8a' : SHARD, 90, { life: 0.3 });
        return 0;
      case 'lightning':
        this.bolts.push({ pts: this.zigzag(e.x, e.y, e.x2 ?? e.x, e.y2 ?? e.y, 14), life: 0.16, max: 0.16, color: '#ffe86a', width: 2.5 });
        this.burst(e.x2 ?? e.x, e.y2 ?? e.y, 5, '#ffe86a', 180, { life: 0.2 }); this.light(e.x2 ?? e.x, e.y2 ?? e.y, 130, 0.1);
        return 0;
      case 'zap':
        this.bolts.push({ pts: this.zigzag(e.x, e.y, e.x2 ?? e.x, e.y2 ?? e.y, 8), life: 0.22, max: 0.22, color: DANGER, width: 5 });
        this.trauma = Math.min(1, this.trauma + 0.12);
        return 0;
      case 'beam': {
        const x2 = e.x2 ?? e.x, y2 = e.y2 ?? e.y;
        this.bolts.push({ pts: [e.x, e.y, x2, y2], life: 0.2 + a * 0.12, max: 0.2 + a * 0.12, color: '#f3a6ff', width: Math.max(3, v) });
        const d = Math.hypot(x2 - e.x, y2 - e.y), n = Math.min(26, d / 22);
        for (let i = 0; i < n; i++) { const k = this.rnd(); this.burst(e.x + (x2 - e.x) * k, e.y + (y2 - e.y) * k, 1, '#f3a6ff', 70, { life: 0.35 }); }
        this.burst(x2, y2, 10, '#ffffff', 240, { life: 0.3 }); this.light(x2, y2, 190, 0.14); this.light(e.x, e.y, 170, 0.1);
        this.kick(Math.atan2(e.y - y2, e.x - x2), 1.5 + a * 2.6, a >= 1 ? 0.22 : 0.06);
        return a >= 1 ? this.stop(3) : 0;
      }
      case 'slash': {
        const hostile = e.s === 'enemy', spin = e.s === 'spin';
        this.arcs.push({ x: e.x, y: e.y, r: v, ang: a, half: spin ? Math.PI : e.x2 ?? 0.75, life: spin ? 0.26 : 0.15, max: spin ? 0.26 : 0.15, color: hostile ? DANGER : e.s === 'echo' ? '#c08bff' : '#8ff3ff', full: spin });
        if (!hostile) this.kick(a, spin ? 1.4 : 0.7);
        return 0;
      }
      case 'shield':
        this.burst(e.x, e.y, 6, '#5cf2c0', 220, { ang: a, spread: 1.4, life: 0.2 }); this.ring(e.x, e.y, 4, 22, 0.14, '#5cf2c0', 2);
        return 0;
      case 'deflect':
        this.burst(e.x, e.y, 8, '#ffffff', 260, { ang: a, spread: 1, life: 0.2 }); this.ring(e.x, e.y, 4, 30, 0.16, '#8ff3ff', 2); this.light(e.x, e.y, 110, 0.08);
        return this.stop(2);
      case 'bossPhase':
        this.ring(e.x, e.y, 20, 620, 0.7, DANGER, 8); this.ring(e.x, e.y, 20, 380, 0.5, '#ffffff', 3);
        this.burst(e.x, e.y, 70, DANGER, 520, { life: 0.9, size: 3 });
        this.trauma = 1; this.flash = Math.max(this.flash, 0.3 * this.intensity); this.light(e.x, e.y, 700, 0.5);
        this.float(e.x, e.y - 70, v >= 3 ? 'FINAL FORM' : 'PHASE 2', DANGER, 24, true);
        return this.stop(4);
      case 'bossRoar':
        this.ring(e.x, e.y, 30, 460, 0.6, DANGER, 5); this.ring(e.x, e.y, 20, 300, 0.45, '#ffffff', 2); this.trauma = Math.min(1, this.trauma + 0.6); this.light(e.x, e.y, 600, 0.5);
        return 0;
      case 'door':
        for (const d of w.arena.doors) { this.ring(d.x, d.y, 10, 120, 0.5, '#ffffff', 3); this.burst(d.x, d.y + 20, 14, '#ffffff', 200, { ang: Math.PI / 2, spread: 1.6, life: 0.5 }); this.light(d.x, d.y, 300, 0.4); }
        return 0;
      case 'bossDie':
        for (let i = 0; i < 5; i++) this.ring(e.x, e.y, 10 + i * 12, 300 + i * 130, 0.5 + i * 0.16, i % 2 ? '#ffffff' : SHARD, 6);
        this.burst(e.x, e.y, 140, '#ffffff', 640, { life: 1.3, size: 3.4 }); this.burst(e.x, e.y, 60, SHARD, 380, { life: 1.6, size: 4, kind: 3 });
        this.trauma = 1; this.flash = Math.max(this.flash, 0.5 * this.intensity); this.light(e.x, e.y, 900, 0.8); this.scorch(e.x, e.y, v * 2.2);
        for (let i = 1; i <= 5; i++) this.later.push({ t: i * 0.16, x: e.x + this.range(-90, 90), y: e.y + this.range(-90, 90) });
        return this.stop(4);
      case 'spawn':
        if (this.rnd() < 0.35) this.part(e.x + this.range(-v, v), e.y + this.range(-v, v), 0, -50, 0.4, 2, DANGER, 1, 0);
        return 0;
      case 'freeze':
        this.burst(e.x, e.y, 10, '#9fe4ff', 150, { life: 0.5, kind: 3 }); this.ring(e.x, e.y, v, v * 2.4, 0.25, '#9fe4ff', 2);
        return 0;
      case 'crate':
        this.burst(e.x, e.y, 14, '#b08a55', 200, { life: 0.6, size: 4, kind: 3, drag: 4 }); this.scorch(e.x, e.y, v * 0.6);
        this.trauma = Math.min(1, this.trauma + 0.08);
        return 0;
      case 'relic': {
        const nm = RELIC_BY_ID[e.s ?? '']?.name ?? MOD_BY_ID[e.s ?? '']?.name;
        if (nm) this.float(e.x, e.y - 44, nm.toUpperCase(), '#ffd23c', 16, true);
        this.ring(e.x, e.y, 10, 130, 0.55, '#ffd23c', 4); this.burst(e.x, e.y, 26, '#ffd23c', 240, { life: 0.8, kind: 1, drag: 2 }); this.light(e.x, e.y, 320, 0.4);
        return 0;
      }
      case 'charge':
        this.ring(e.x, e.y, 46, 12, 0.22, '#f3a6ff', 3);
        return 0;
      case 'reload':
        this.float(e.x, e.y - 28, 'RELOAD', '#8ff3ff', 11);
        return 0;
      case 'telegraph':
        this.burst(e.x, e.y, 6, DANGER, 160, { ang: -Math.PI / 2, spread: 0.7, life: 0.4 });
        return 0;
      case 'text':
        if (e.s === 'ROOM CLEAR' && w.kind === 'boss') return 0; // the boss banner covers it
        this.float(e.x, e.y, e.s ?? '', e.c ?? '#ffffff', 16, true);
        return 0;
      default:
        return 0;
    }
  }

  // ------------------------------------------------------------------ simulation of the cosmetics
  update(dt: number, w: World): void {
    this.ensureDecals(w);
    if (dt <= 0) return;
    this.t += dt; this.stopCd -= dt;
    // staggered secondary blasts after a boss dies
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      if ((l.t -= dt) > 0) continue;
      this.later.splice(i, 1);
      this.ring(l.x, l.y, 8, 150, 0.4, '#ffffff', 4); this.burst(l.x, l.y, 36, SHARD, 420, { life: 0.8, size: 3 }); this.light(l.x, l.y, 380, 0.3); this.trauma = Math.min(1, this.trauma + 0.35);
    }
    // dash afterimages
    const p = w.player;
    if (p.alive && p.dashT > 0) { this.ghostT -= dt; if (this.ghostT <= 0) { this.ghostT = 0.022; if (this.ghosts.length < 24) this.ghosts.push({ x: p.x, y: p.y, ang: p.aim, life: 0.3 }); } }
    for (let i = this.ghosts.length - 1; i >= 0; i--) if ((this.ghosts[i].life -= dt) <= 0) this.ghosts.splice(i, 1);

    for (let i = this.parts.length - 1; i >= 0; i--) {
      const q = this.parts[i];
      q.life -= dt;
      const k = Math.max(0, 1 - q.drag * dt);
      q.vx *= k; q.vy *= k; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind === 2) {
        q.vz -= 620 * dt; q.z += q.vz * dt; q.rot += 14 * dt;
        if (q.z <= 0) { q.z = 0; if (q.vz < -60) { q.vz = -q.vz * 0.4; } else q.life = 0; }
        if (q.life <= 0) this.stampCasing(q);
      }
      if (q.life <= 0) { this.parts[i] = this.parts[this.parts.length - 1]; this.parts.pop(); this.free.push(q); }
    }
    for (const list of [this.rings, this.bolts, this.arcs, this.glows] as { life: number }[][]) for (let i = list.length - 1; i >= 0; i--) if ((list[i].life -= dt) <= 0) list.splice(i, 1);
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt; f.y += f.vy * dt; f.x += f.vx * dt; f.vy += 120 * dt;
      if (f.life <= 0) this.floats.splice(i, 1);
    }
    // decals fade slowly so the floor tells the story of the fight without filling up
    this.fadeT += dt;
    if (this.fadeT > 0.5 && this.dc && this.decal) {
      this.fadeT = 0;
      const c = this.dc; c.globalCompositeOperation = 'destination-out'; c.fillStyle = 'rgba(0,0,0,0.035)'; c.fillRect(0, 0, this.decal.width, this.decal.height); c.globalCompositeOperation = 'source-over';
    }
    // camera shake: critically-damped-ish spring + trauma noise
    const K = 260, D = 17;
    this.svx += (-K * this.sx - D * this.svx) * dt; this.svy += (-K * this.sy - D * this.svy) * dt;
    this.sx += this.svx * dt; this.sy += this.svy * dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const n = this.trauma * this.trauma * 11;
    this.shakeX = (this.sx + (this.rnd() - 0.5) * 2 * n) * this.intensity; this.shakeY = (this.sy + (this.rnd() - 0.5) * 2 * n) * this.intensity;
    this.flash = Math.max(0, this.flash - dt * 1.8);
  }

  private ensureDecals(w: World): void {
    if (this.decalFor === w.arena) return;
    this.decalFor = w.arena;
    if (typeof document === 'undefined') return;
    if (!this.decal) { this.decal = document.createElement('canvas'); this.dc = this.decal.getContext('2d'); }
    this.decal.width = w.arena.w; this.decal.height = w.arena.h; // also clears
  }
  private stampCasing(q: Particle): void {
    const c = this.dc; if (!c) return;
    c.save(); c.translate(q.x, q.y); c.rotate(q.rot);
    c.fillStyle = 'rgba(232,195,106,0.85)'; c.fillRect(-2.5, -1, 5, 2); c.fillStyle = 'rgba(120,90,40,0.9)'; c.fillRect(1.5, -1, 1, 2);
    c.restore();
  }

  // ------------------------------------------------------------------ drawing (world space)
  drawDecals(c: CanvasRenderingContext2D): void { if (this.decal) c.drawImage(this.decal, 0, 0); }

  drawUnder(c: CanvasRenderingContext2D): void {
    // dash afterimages
    if (this.ghosts.length) {
      const img = sprite('player', PLAYER_COLOR, 12, false);
      c.globalCompositeOperation = 'lighter';
      for (const g of this.ghosts) {
        c.globalAlpha = (g.life / 0.3) * 0.55;
        c.save(); c.translate(g.x, g.y); c.rotate(g.ang); c.drawImage(img, -img.width / 2, -img.height / 2); c.restore();
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
    // filled blast cores sit under the actors
    for (const r of this.rings) {
      if (!r.fill) continue;
      const k = 1 - r.life / r.max, rad = r.r0 + (r.r1 - r.r0) * k;
      c.globalAlpha = (1 - k) * 0.4; c.fillStyle = r.color; c.beginPath(); c.arc(r.x, r.y, rad, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
  }

  drawOver(c: CanvasRenderingContext2D): void {
    c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    for (const r of this.rings) {
      if (r.fill) continue;
      const k = 1 - r.life / r.max, e = 1 - (1 - k) * (1 - k), rad = r.r0 + (r.r1 - r.r0) * e;
      c.globalAlpha = 1 - k; c.strokeStyle = r.color; c.lineWidth = Math.max(0.5, r.width * (1 - k));
      c.beginPath(); c.arc(r.x, r.y, Math.max(0.5, rad), 0, TAU); c.stroke();
    }
    for (const a of this.arcs) {
      const k = 1 - a.life / a.max;
      c.globalAlpha = (1 - k) * 0.9;
      const sweep = a.full ? a.ang + k * TAU : a.ang - a.half + k * a.half * 0.4;
      const from = a.full ? sweep - 2.4 : a.ang - a.half, to = a.full ? sweep : a.ang + a.half;
      c.strokeStyle = a.color; c.lineWidth = 10 * (1 - k) + 2; c.beginPath(); c.arc(a.x, a.y, a.r * (0.82 + 0.18 * k), from, to); c.stroke();
      c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.beginPath(); c.arc(a.x, a.y, a.r * (0.86 + 0.16 * k), from, to); c.stroke();
    }
    for (const b of this.bolts) {
      const k = b.life / b.max;
      c.globalAlpha = k;
      for (let pass = 0; pass < 2; pass++) {
        c.strokeStyle = pass ? '#ffffff' : b.color; c.lineWidth = pass ? Math.max(1, b.width * 0.35 * k) : b.width * (0.5 + k);
        c.beginPath(); c.moveTo(b.pts[0], b.pts[1]);
        for (let i = 2; i < b.pts.length; i += 2) c.lineTo(b.pts[i], b.pts[i + 1]);
        c.stroke();
      }
    }
    for (const q of this.parts) {
      const k = q.life / q.max;
      c.globalAlpha = Math.min(1, k * 1.6);
      if (q.kind === 0) {
        c.strokeStyle = q.color; c.lineWidth = q.size * (0.5 + k * 0.5);
        c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x - q.vx * 0.035, q.y - q.vy * 0.035); c.stroke();
      } else if (q.kind === 1) {
        const r = q.size * (1.4 - k * 0.4) * 2, g = glow(q.color, 16);
        c.drawImage(g, q.x - r, q.y - r, r * 2, r * 2);
      } else if (q.kind === 2) {
        c.globalCompositeOperation = 'source-over';
        c.save(); c.translate(q.x, q.y - q.z * 0.5); c.rotate(q.rot); c.fillStyle = q.color; c.fillRect(-2.5, -1, 5, 2); c.restore();
        c.globalCompositeOperation = 'lighter';
      } else {
        c.fillStyle = q.color; const s = q.size * (0.4 + k * 0.6); c.fillRect(q.x - s / 2, q.y - s / 2, s, s);
      }
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    // floating combat text
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const f of this.floats) {
      const k = f.life / f.max, pop = f.crit ? 1 + Math.max(0, k - 0.75) * 2.4 : 1;
      c.globalAlpha = Math.min(1, k * 2.2);
      c.font = `${f.crit ? 800 : 700} ${Math.round(f.size * pop)}px ${/^[-+]?\d/.test(f.text) ? MONO : FONT}`;
      c.lineWidth = 3; c.strokeStyle = 'rgba(4,6,14,0.9)'; c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.color; c.fillText(f.text, f.x, f.y);
    }
    c.globalAlpha = 1; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  }

  lights(add: (x: number, y: number, r: number, color: string) => void): void {
    for (const g of this.glows) add(g.x, g.y, g.r * (g.life / g.max), '#fff');
    for (const b of this.bolts) add(b.pts[b.pts.length - 2], b.pts[b.pts.length - 1], 140 * (b.life / b.max), b.color);
  }

  /** Counts for tests and the debug overlay. */
  get counts(): { particles: number; floats: number; rings: number; ghosts: number } { return { particles: this.parts.length, floats: this.floats.length, rings: this.rings.length, ghosts: this.ghosts.length }; }
}
