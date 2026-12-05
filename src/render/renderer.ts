import type { World } from '../engine/world';
import type { Run } from '../engine/run';
import type { Arena, Enemy, Telegraph } from '../engine/types';
import { BIOMES } from '../data/bosses';
import { RELIC_BY_ID, DUOS } from '../data/relics';
import { sprite, glow } from './sprites';
import { DANGER, FONT, KIND_COLOR, MONO, PLAYER_COLOR, REWARD_COLOR, REWARD_LABEL, SHARD, TAG_COLOR } from './palette';

const TAU = Math.PI * 2;
export const VIEW_W = 1280, VIEW_H = 720;

export interface Station { id: string; name: string; hint: string; x: number; y: number; color: string; glyph: string }
export interface Scene {
  world: World; run: Run | null;
  stations: Station[] | null; near: Station | null;
  /** real seconds, for ambient animation */
  time: number;
  autoAim: boolean; shards: number;
  /** station id → short badge text (something to buy, something new) */
  badges?: Record<string, string>;
}
/** Optional juice layer (particles, decals, shake). Implemented in render/fx.ts. */
export interface FxLayer {
  shakeX: number; shakeY: number; flash: number;
  drawDecals(c: CanvasRenderingContext2D): void;
  drawUnder(c: CanvasRenderingContext2D): void;
  drawOver(c: CanvasRenderingContext2D): void;
  lights(add: (x: number, y: number, r: number, color: string) => void): void;
}

type DoorNode = { kind: string; reward: string; objective: string };
const doorGlyph = (n: DoorNode): string => n.kind === 'boss' ? '☠' : n.kind === 'event' ? '?' : n.reward === 'relic' ? '◈' : n.reward === 'mod' ? '⚙' : n.reward === 'heal' ? '✚' : '◆';
/** Second line under a door: what kind of fight is behind it. */
const doorSub = (n: DoorNode): { text: string; color: string } | null =>
  n.kind === 'elite' ? { text: '★ ELITE', color: '#ffd23c' } : n.objective === 'survive' ? { text: '⧖ SURVIVAL · +◆', color: '#ffd23c' } : n.objective === 'uplink' ? { text: '◎ UPLINK · +◆', color: '#5cff8a' } : null;
const PROJ_COLOR = ['#8ff3ff', SHARD, '#ffb347', DANGER, '#9be24a', '#ffd9a0', '#f3a6ff', '#8ff3ff', '#ffffff'];

export class Renderer {
  c: CanvasRenderingContext2D;
  camX = VIEW_W / 2; camY = VIEW_H / 2;
  fx: FxLayer | null = null;
  lighting = true;
  private floor: HTMLCanvasElement | null = null;
  private floorFor: Arena | null = null;
  private lightCv: HTMLCanvasElement;
  // presentation-only state: banner, room fade, eased boss bar
  private bn: { text: string; sub: string; color: string; t: number; dur: number } | null = null;
  private fade = 0; private lastT = 0; private bossK = 0;

  /** Full-width announcement (boss names, new areas, victory). */
  banner(text: string, sub = '', color = '#ffffff', dur = 2.4): void { this.bn = { text, sub, color, t: 0, dur }; }
  clearBanner(): void { this.bn = null; }
  private lc: CanvasRenderingContext2D;

  constructor(public canvas: HTMLCanvasElement) {
    this.c = canvas.getContext('2d', { alpha: false })!;
    this.lightCv = document.createElement('canvas');
    this.lightCv.width = VIEW_W / 2; this.lightCv.height = VIEW_H / 2;
    this.lc = this.lightCv.getContext('2d')!;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: sx + this.camX - VIEW_W / 2, y: sy + this.camY - VIEW_H / 2 };
  }

  private updateCamera(w: World, snap: boolean): void {
    const p = w.player, a = w.arena;
    let tx = p.x + (p.ax - p.x) * 0.14, ty = p.y + (p.ay - p.y) * 0.14;
    tx = Math.max(VIEW_W / 2, Math.min(a.w - VIEW_W / 2, tx));
    ty = Math.max(VIEW_H / 2, Math.min(a.h - VIEW_H / 2, ty));
    if (snap) { this.camX = tx; this.camY = ty; } else { this.camX += (tx - this.camX) * 0.12; this.camY += (ty - this.camY) * 0.12; }
  }

  private buildFloor(a: Arena): void {
    const cv = document.createElement('canvas');
    cv.width = a.w; cv.height = a.h;
    const c = cv.getContext('2d')!;
    const B = BIOMES[Math.min(a.biome, BIOMES.length - 1)], hub = a.template === 'hub';
    const col = hub ? '#4de8ff' : B.color;
    c.fillStyle = hub ? '#080b12' : B.floor; c.fillRect(0, 0, a.w, a.h);
    c.strokeStyle = col; c.lineWidth = 1;
    if (hub) {
      c.globalAlpha = 0.07;
      for (let r = 80; r < 1000; r += 80) { c.beginPath(); c.arc(a.w / 2, a.h / 2, r, 0, TAU); c.stroke(); }
      for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(a.w / 2, a.h / 2); c.lineTo(a.w / 2 + Math.cos(i * TAU / 12) * 1000, a.h / 2 + Math.sin(i * TAU / 12) * 1000); c.stroke(); }
    } else if (a.biome === 0) {
      // foundry: riveted plates with diagonal hazard seams
      c.globalAlpha = 0.09;
      for (let x = 0; x <= a.w; x += 96) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, a.h); c.stroke(); }
      for (let y = 0; y <= a.h; y += 96) { c.beginPath(); c.moveTo(0, y); c.lineTo(a.w, y); c.stroke(); }
      c.globalAlpha = 0.05;
      for (let i = -a.h; i < a.w; i += 48) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + a.h, a.h); c.stroke(); }
      c.globalAlpha = 0.25; c.fillStyle = col;
      for (let x = 0; x <= a.w; x += 96) for (let y = 0; y <= a.h; y += 96) c.fillRect(x - 1.5, y - 1.5, 3, 3);
    } else if (a.biome === 1) {
      // spire: honeycomb overgrowth
      c.globalAlpha = 0.08;
      const s = 34;
      for (let row = 0; row * s * 0.87 < a.h + s; row++) for (let q = 0; q * s * 1.5 < a.w + s; q++) {
        const cx = q * s * 1.5 + (row % 2 ? s * 0.75 : 0), cy = row * s * 0.87;
        c.beginPath();
        for (let i = 0; i < 6; i++) { const x = cx + Math.cos(i * TAU / 6) * s * 0.5, y = cy + Math.sin(i * TAU / 6) * s * 0.5; i ? c.lineTo(x, y) : c.moveTo(x, y); }
        c.closePath(); c.stroke();
      }
      c.globalAlpha = 0.07; c.lineWidth = 3;
      for (let i = 0; i < 9; i++) { c.beginPath(); const x0 = (i * 173) % a.w; c.moveTo(x0, 0); c.bezierCurveTo(x0 + 120, a.h * 0.3, x0 - 140, a.h * 0.6, x0 + 60, a.h); c.stroke(); }
    } else if (a.biome >= 3) {
      // origin: a sunburst of signal rays over broken orbits
      const cx = a.w / 2, cy = a.h * 0.42;
      c.globalAlpha = 0.07;
      for (let i = 0; i < 48; i++) { const an = i * TAU / 48, r0 = i % 2 ? 150 : 70; c.beginPath(); c.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0); c.lineTo(cx + Math.cos(an) * 1300, cy + Math.sin(an) * 1300); c.stroke(); }
      c.globalAlpha = 0.11; c.lineWidth = 2;
      for (let k = 0; k < 7; k++) { c.setLineDash([40 + k * 22, 26 + k * 9]); c.beginPath(); c.arc(cx, cy, 110 + k * 95, k * 0.7, k * 0.7 + TAU); c.stroke(); }
      c.setLineDash([]); c.lineWidth = 1;
      c.globalAlpha = 0.55; c.fillStyle = B.accent;
      for (let i = 0; i < 120; i++) { const x = (i * 7919) % a.w, y = (i * 104729) % a.h; if (i % 5 === 0) { c.fillRect(x - 3, y, 7, 1); c.fillRect(x, y - 3, 1, 7); } else c.fillRect(x, y, 1, 1); }
    } else {
      // void: concentric lattice + starfield
      c.globalAlpha = 0.08;
      for (let r = 60; r < 1100; r += 60) { c.beginPath(); c.arc(a.w / 2, a.h / 2, r, 0, TAU); c.stroke(); }
      for (let x = 0; x <= a.w; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(a.w - x, a.h); c.stroke(); }
      c.globalAlpha = 0.5; c.fillStyle = B.accent;
      for (let i = 0; i < 160; i++) { const x = (i * 7919) % a.w, y = (i * 104729) % a.h; c.fillRect(x, y, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1); }
    }
    c.globalAlpha = 1;
    // vignette
    const g = c.createRadialGradient(a.w / 2, a.h / 2, a.h * 0.25, a.w / 2, a.h / 2, a.w * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = g; c.fillRect(0, 0, a.w, a.h);
    // boundary walls
    c.fillStyle = '#05050a';
    c.fillRect(0, 0, a.w, 32); c.fillRect(0, a.h - 32, a.w, 32); c.fillRect(0, 0, 32, a.h); c.fillRect(a.w - 32, 0, 32, a.h);
    c.shadowColor = col; c.shadowBlur = 16; c.strokeStyle = col; c.lineWidth = 3;
    c.strokeRect(32, 32, a.w - 64, a.h - 64);
    c.shadowBlur = 0;
    this.floor = cv; this.floorFor = a;
  }

  draw(s: Scene): void {
    const c = this.c, w = s.world, a = w.arena, p = w.player, fx = this.fx;
    const snap = this.floorFor !== a;
    const dt = Math.max(0, Math.min(0.1, s.time - this.lastT)); this.lastT = s.time;
    if (snap) { this.buildFloor(a); this.fade = 0.3; this.bossK = 0; }
    this.updateCamera(w, snap);
    const ox = Math.round(VIEW_W / 2 - this.camX + (fx?.shakeX ?? 0)), oy = Math.round(VIEW_H / 2 - this.camY + (fx?.shakeY ?? 0));
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000'; c.fillRect(0, 0, VIEW_W, VIEW_H);
    c.setTransform(1, 0, 0, 1, ox, oy);
    c.drawImage(this.floor!, 0, 0);
    const B = BIOMES[Math.min(a.biome, BIOMES.length - 1)];
    fx?.drawDecals(c);

    // hazards
    for (const h of a.hazards) {
      if (h.kind === 'lava') {
        const pulse = 0.55 + 0.15 * Math.sin(s.time * 3 + h.x);
        c.fillStyle = `rgba(255,90,20,${pulse * 0.55})`; c.fillRect(h.x, h.y, h.w, h.h);
        // drifting hazard stripes, so a pool never reads as a wall
        c.save(); c.beginPath(); c.rect(h.x, h.y, h.w, h.h); c.clip();
        c.strokeStyle = 'rgba(255,200,90,0.16)'; c.lineWidth = 6;
        const off = (s.time * 18) % 28;
        for (let x = h.x - h.h - 28 + off; x < h.x + h.w; x += 28) { c.beginPath(); c.moveTo(x, h.y + h.h); c.lineTo(x + h.h, h.y); c.stroke(); }
        c.restore();
        c.strokeStyle = '#ffb347'; c.lineWidth = 2; c.shadowColor = '#ff5a14'; c.shadowBlur = 14; c.strokeRect(h.x + 1, h.y + 1, h.w - 2, h.h - 2); c.shadowBlur = 0;
        c.fillStyle = 'rgba(255,220,120,0.5)';
        for (let i = 0; i < 4; i++) { const bx = h.x + ((i * 53 + s.time * 14) % h.w), by = h.y + ((i * 31 + Math.sin(s.time * 2 + i) * 8 + h.h) % h.h); c.fillRect(bx, by, 3, 3); }
      } else if (h.kind === 'spikes') {
        c.fillStyle = h.active ? 'rgba(255,45,69,0.5)' : h.warn > 0 ? `rgba(255,45,69,${0.12 + h.warn * 0.25})` : 'rgba(160,170,190,0.07)';
        c.fillRect(h.x, h.y, h.w, h.h);
        c.strokeStyle = h.active || h.warn > 0 ? DANGER : 'rgba(160,170,190,0.35)'; c.lineWidth = 1.5; c.setLineDash([6, 5]); c.strokeRect(h.x, h.y, h.w, h.h); c.setLineDash([]);
        const up = h.active ? 9 : h.warn > 0 ? 3 + h.warn * 2 : 2;
        c.fillStyle = h.active ? '#ffffff' : 'rgba(200,210,230,0.5)';
        for (let x = h.x + 10; x < h.x + h.w - 4; x += 16) for (let y = h.y + 12; y < h.y + h.h - 2; y += 16) { c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x, y - up); c.lineTo(x + 3, y); c.fill(); }
      } else {
        c.strokeStyle = 'rgba(160,107,255,0.18)'; c.lineWidth = 1; c.setLineDash([3, 7]); c.beginPath(); c.arc(h.x, h.y, h.r, 0, TAU); c.stroke(); c.setLineDash([]);
      }
    }
    // fields
    for (const f of w.fields) {
      const al = Math.min(1, f.life / 0.4);
      if (f.kind === 'fire' || f.kind === 'lavaPool') {
        const hostile = f.kind === 'lavaPool';
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 * al;
        c.drawImage(glow(hostile ? '#ff2d45' : '#ff7a3c', f.r * 1.4), f.x - f.r * 1.4, f.y - f.r * 1.4, f.r * 2.8, f.r * 2.8);
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = al;
        if (hostile) { c.strokeStyle = DANGER; c.lineWidth = 2; c.beginPath(); c.arc(f.x, f.y, f.r, 0, TAU); c.stroke(); }
        c.globalAlpha = 1;
      } else if (f.kind === 'gravity') {
        c.strokeStyle = '#b06bff'; c.lineWidth = 2;
        for (let i = 0; i < 3; i++) { const rr = f.r * (((s.time * 1.5 + i / 3) % 1)); c.globalAlpha = 0.6 * (rr / f.r) * al; c.beginPath(); c.arc(f.x, f.y, f.r - rr, 0, TAU); c.stroke(); }
        c.globalAlpha = 1; c.fillStyle = '#000'; c.beginPath(); c.arc(f.x, f.y, 9, 0, TAU); c.fill(); c.stroke();
      } else if (f.kind === 'decoy') {
        const blink = Math.sin(s.time * 30) > 0 || f.life > 0.5;
        c.globalAlpha = 0.5; c.drawImage(sprite('player', '#ff7a3c', 12), f.x - 33, f.y - 33); c.globalAlpha = 1;
        c.strokeStyle = blink ? '#ff7a3c' : '#fff'; c.lineWidth = 2; c.beginPath(); c.arc(f.x, f.y, f.r * (1 - f.life / f.maxLife), 0, TAU); c.stroke();
      }
    }
    // telegraphs
    for (const t of w.telegraphs) this.drawTelegraph(t);
    // doors
    if (s.run && s.run.phase === 'doors') this.drawDoors(s);
    else if (s.run) for (const d of a.doors) { c.fillStyle = '#0a0a12'; c.fillRect(d.x - 34, 22, 68, 14); c.strokeStyle = 'rgba(255,255,255,0.15)'; c.strokeRect(d.x - 34, 22, 68, 14); }
    if (s.stations) this.drawStations(s);
    // pickups
    c.globalCompositeOperation = 'lighter';
    for (const k of w.pickups) {
      const col = k.kind === 0 ? SHARD : '#5cff8a', sz = k.kind === 0 ? 4 + Math.min(4, k.value) : 7;
      c.drawImage(glow(col, 14), k.x - 14, k.y - 14);
      c.fillStyle = col; c.save(); c.translate(k.x, k.y); c.rotate(k.kind === 0 ? k.life * 4 : 0);
      if (k.kind === 0) c.fillRect(-sz / 2, -sz / 2, sz, sz); else { c.fillRect(-sz / 2, -1.5, sz, 3); c.fillRect(-1.5, -sz / 2, 3, sz); }
      c.restore();
    }
    c.globalCompositeOperation = 'source-over';
    // obstacles
    for (const o of a.obstacles) {
      if (!o.alive) continue;
      if (o.kind === 'crate') {
        const dmg = o.hp / o.maxHp;
        c.fillStyle = '#15120c'; c.fillRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
        c.strokeStyle = B.accent; c.globalAlpha = 0.45 + 0.4 * dmg; c.lineWidth = 2; c.strokeRect(o.x + 3, o.y + 3, o.w - 6, o.h - 6);
        c.beginPath(); c.moveTo(o.x + 3, o.y + 3); c.lineTo(o.x + o.w - 3, o.y + o.h - 3); c.moveTo(o.x + o.w - 3, o.y + 3); c.lineTo(o.x + 3, o.y + o.h - 3); c.stroke(); c.globalAlpha = 1;
      } else if (o.kind === 'pylon') {
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        c.fillStyle = '#0a0714'; c.fillRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
        c.shadowColor = '#a06bff'; c.shadowBlur = 12; c.strokeStyle = '#c9a8ff'; c.lineWidth = 2; c.strokeRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
        c.beginPath(); c.arc(cx, cy, 5 + 2 * Math.sin(s.time * 6), 0, TAU); c.stroke(); c.shadowBlur = 0;
      } else {
        c.fillStyle = '#07070c'; c.fillRect(o.x, o.y, o.w, o.h);
        c.shadowColor = B.color; c.shadowBlur = 10; c.strokeStyle = B.color; c.lineWidth = 2; c.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2); c.shadowBlur = 0;
        c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 1; c.strokeRect(o.x + 6, o.y + 6, o.w - 12, o.h - 12);
      }
    }
    const ob = w.objective;
    if (ob && ob.kind === 'uplink' && !w.cleared) {
      // uplink pad: ring fills clockwise with progress, pulses while the player is inside
      const k = ob.t / ob.total, col = ob.inside ? '#5cff8a' : '#ffd23c';
      c.globalAlpha = ob.inside ? 0.16 + 0.06 * Math.sin(s.time * 8) : 0.13 + 0.05 * Math.sin(s.time * 3); c.fillStyle = col; c.beginPath(); c.arc(ob.x, ob.y, ob.r, 0, TAU); c.fill();
      c.globalAlpha = 0.5; c.strokeStyle = col; c.lineWidth = 2; c.setLineDash([10, 8]); c.beginPath(); c.arc(ob.x, ob.y, ob.r, 0, TAU); c.stroke(); c.setLineDash([]);
      c.globalAlpha = 1; c.lineWidth = 6; c.beginPath(); c.arc(ob.x, ob.y, ob.r - 6, -Math.PI / 2, -Math.PI / 2 + TAU * k); c.stroke();
      if (!ob.inside) { const q = 1 - ((s.time * 0.8) % 1); c.globalAlpha = 0.5 * (1 - q); c.lineWidth = 2; c.beginPath(); c.arc(ob.x, ob.y, ob.r * (0.35 + 0.65 * q), 0, TAU); c.stroke(); c.globalAlpha = 1; }
      c.fillStyle = col; c.font = `700 13px ${FONT}`; c.textAlign = 'center'; c.fillText('UPLINK', ob.x, ob.y - 2);
      c.font = `700 16px ${MONO}`; c.fillText(`${Math.floor(k * 100)}%`, ob.x, ob.y + 18); c.textAlign = 'left';
    }
    if (w.kind === 'event') this.drawShrine(a.w / 2, a.h / 2, s.time);
    fx?.drawUnder(c);
    for (const e of w.enemies) if (e.alive) this.drawEnemy(e, s);
    this.drawPlayer(s);
    // projectiles
    c.globalCompositeOperation = 'lighter';
    const ps = w.projectiles;
    for (let i = 0; i < ps.count; i++) {
      const q = ps.items[i];
      if (!q.alive) continue;
      const col = PROJ_COLOR[q.kind] ?? '#fff';
      if (q.team === 1) {
        c.drawImage(glow(DANGER, q.r * 3), q.x - q.r * 3, q.y - q.r * 3);
        c.fillStyle = '#ffd0d6'; c.beginPath(); c.arc(q.x, q.y, q.r * 0.7, 0, TAU); c.fill();
        c.strokeStyle = DANGER; c.lineWidth = 2; c.beginPath(); c.arc(q.x, q.y, q.r, 0, TAU); c.stroke();
      } else {
        const sp = Math.hypot(q.vx, q.vy) || 1, len = q.kind === 2 || q.kind === 4 ? 0 : Math.min(22, sp * 0.028);
        c.drawImage(glow(col, q.r * 3.5), q.x - q.r * 3.5, q.y - q.r * 3.5);
        c.strokeStyle = col; c.lineWidth = q.r * 0.9; c.lineCap = 'round';
        c.beginPath(); c.moveTo(q.x - q.vx / sp * len, q.y - q.vy / sp * len); c.lineTo(q.x, q.y); c.stroke();
        if (len === 0) { c.fillStyle = col; c.beginPath(); c.arc(q.x, q.y, q.r, 0, TAU); c.fill(); }
      }
    }
    c.globalCompositeOperation = 'source-over';
    fx?.drawOver(c);
    if (this.lighting) this.drawLighting(s, ox, oy);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (fx && fx.flash > 0) { c.fillStyle = `rgba(255,255,255,${Math.min(0.5, fx.flash)})`; c.fillRect(0, 0, VIEW_W, VIEW_H); }
    if (p.hp / w.build.stats.maxHp < 0.3 && p.alive && s.run) {
      const g = c.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.6);
      g.addColorStop(0, 'rgba(255,0,30,0)'); g.addColorStop(1, `rgba(255,0,30,${0.22 + 0.1 * Math.sin(s.time * 6)})`);
      c.fillStyle = g; c.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    this.drawHud(s, dt);
  }

  private drawLighting(s: Scene, ox: number, oy: number): void {
    const lc = this.lc, w = s.world, p = w.player;
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, VIEW_W / 2, VIEW_H / 2);
    lc.fillStyle = s.stations ? 'rgba(0,0,8,0.25)' : 'rgba(0,0,8,0.40)'; lc.fillRect(0, 0, VIEW_W / 2, VIEW_H / 2);
    lc.globalCompositeOperation = 'destination-out';
    const add = (x: number, y: number, r: number) => {
      const sx = (x + ox) / 2, sy = (y + oy) / 2, rr = r / 2;
      if (sx < -rr || sy < -rr || sx > VIEW_W / 2 + rr || sy > VIEW_H / 2 + rr) return;
      const g = lc.createRadialGradient(sx, sy, 0, sx, sy, rr);
      g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g; lc.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
    };
    add(p.x, p.y, 440);
    for (const e of w.enemies) if (e.alive) add(e.x, e.y, e.boss ? 320 : 90 + e.r * 3);
    for (const f of w.fields) add(f.x, f.y, f.r * 2.2);
    for (const t of w.telegraphs) if (t.shape === 'circle') add(t.x, t.y, t.r * 1.8);
    for (const h of w.arena.hazards) if (h.kind === 'lava') add(h.x + h.w / 2, h.y + h.h / 2, Math.max(h.w, h.h) * 1.5); else if (h.kind === 'pylon') add(h.x, h.y, 120);
    for (const k of w.pickups) add(k.x, k.y, 50);
    const ps = w.projectiles;
    for (let i = 0; i < ps.count; i += ps.count > 300 ? 3 : 1) { const q = ps.items[i]; if (q.alive) add(q.x, q.y, 60); }
    if (s.stations) for (const st of s.stations) add(st.x, st.y, 260);
    if (s.run && s.run.phase === 'doors') for (const d of w.arena.doors) add(d.x, d.y, 240);
    this.fx?.lights((x, y, r) => add(x, y, r));
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = true;
    c.drawImage(this.lightCv, 0, 0, VIEW_W, VIEW_H);
    c.setTransform(1, 0, 0, 1, ox, oy);
  }

  private drawTelegraph(t: Telegraph): void {
    const c = this.c, k = Math.min(1, t.t / t.dur), urgent = k > 0.75;
    c.save();
    c.fillStyle = DANGER; c.strokeStyle = urgent ? '#ffffff' : DANGER; c.lineWidth = urgent ? 3 : 2;
    if (t.shape === 'circle') {
      c.globalAlpha = 0.13; c.beginPath(); c.arc(t.x, t.y, t.r, 0, TAU); c.fill();
      c.globalAlpha = 0.32; c.beginPath(); c.arc(t.x, t.y, t.r * k, 0, TAU); c.fill();
      c.globalAlpha = 0.9; c.beginPath(); c.arc(t.x, t.y, t.r, 0, TAU); c.stroke();
    } else if (t.shape === 'line') {
      c.translate(t.x, t.y); c.rotate(t.ang);
      c.globalAlpha = 0.13; c.fillRect(0, -t.w / 2, t.r, t.w);
      c.globalAlpha = 0.34; c.fillRect(0, -t.w / 2 * k, t.r, t.w * k);
      c.globalAlpha = 0.9; c.strokeRect(0, -t.w / 2, t.r, t.w);
    } else {
      c.globalAlpha = 0.14; c.beginPath(); c.moveTo(t.x, t.y); c.arc(t.x, t.y, t.r, t.ang - t.w, t.ang + t.w); c.closePath(); c.fill();
      c.globalAlpha = 0.34; c.beginPath(); c.moveTo(t.x, t.y); c.arc(t.x, t.y, t.r * k, t.ang - t.w, t.ang + t.w); c.closePath(); c.fill();
      c.globalAlpha = 0.9; c.beginPath(); c.moveTo(t.x, t.y); c.arc(t.x, t.y, t.r, t.ang - t.w, t.ang + t.w); c.closePath(); c.stroke();
    }
    c.restore();
  }

  private drawEnemy(e: Enemy, s: Scene): void {
    const c = this.c, d = e.def;
    if (e.state === 'spawn') {
      const k = Math.max(0, Math.min(1, e.timer / 0.85));
      c.strokeStyle = d.color; c.lineWidth = e.boss ? 4 : 2; c.globalAlpha = 0.9 - k * 0.5;
      c.beginPath(); c.arc(e.x, e.y, e.r + k * (e.boss ? 150 : 34), 0, TAU); c.stroke();
      if (e.boss) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 * (1 - k); const g = glow(d.color, 150); c.drawImage(g, e.x - g.width / 2, e.y - g.height / 2); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 0.9 - k * 0.5; c.beginPath(); c.arc(e.x, e.y, e.r + k * 80, 0, TAU); c.stroke(); }
      c.setLineDash([4, 6]); c.beginPath(); c.arc(e.x, e.y, e.r + 4, s.time * 4, s.time * 4 + TAU); c.stroke(); c.setLineDash([]);
      c.globalAlpha = 1; return;
    }
    if (d.ai === 'phantom' && e.state === 'attack') return;
    const shape = e.boss ? e.boss.id : d.shape;
    // bosses keep their silhouette under fire: the hit flash is an additive pulse, not a white swap
    const img = sprite(shape, d.color, e.r, e.flash > 0 && !e.boss);
    c.save(); c.translate(e.x, e.y);
    if (e.elite) { c.strokeStyle = '#ffd23c'; c.lineWidth = 2; c.setLineDash([5, 4]); c.beginPath(); c.arc(0, 0, e.r + 9, -s.time * 2, -s.time * 2 + TAU); c.stroke(); c.setLineDash([]); }
    if (e.boss && e.invuln > 0) { c.strokeStyle = '#ffffff'; c.lineWidth = 3; c.globalAlpha = 0.5 + 0.5 * Math.sin(s.time * 30); c.beginPath(); c.arc(0, 0, e.r + 16 + 20 * (1 - e.invuln / 1.6), 0, TAU); c.stroke(); c.globalAlpha = 1; }
    let sc = 1;
    if (e.state === 'windup') sc = 1 + 0.1 * Math.abs(Math.sin(s.time * 22));
    c.rotate(d.ai === 'fabricator' ? s.time : e.boss?.id === 'origin' ? s.time * 0.35 : e.facing); c.scale(sc, sc);
    c.drawImage(img, -img.width / 2, -img.height / 2);
    if (e.boss && e.flash > 0) { c.globalAlpha = Math.min(1, e.flash / 0.1) * 0.55; c.globalCompositeOperation = 'lighter'; const wi = sprite(shape, d.color, e.r, true); c.drawImage(wi, -wi.width / 2, -wi.height / 2); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    if (e.state === 'windup' && (e.flash <= 0 || e.boss)) { c.globalAlpha = 0.35 + 0.3 * Math.sin(s.time * 22); c.globalCompositeOperation = 'lighter'; const wi = sprite(shape, d.color, e.r, true); c.drawImage(wi, -wi.width / 2, -wi.height / 2); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    if (d.ai === 'shield' && e.stun <= 0 && e.freeze <= 0) { c.strokeStyle = '#d8fff2'; c.lineWidth = 4; c.shadowColor = '#5cf2c0'; c.shadowBlur = 10; c.beginPath(); c.arc(0, 0, e.r + 7, -1.05, 1.05); c.stroke(); c.shadowBlur = 0; }
    c.restore();
    if (e.freeze > 0) { c.fillStyle = 'rgba(140,220,255,0.45)'; c.strokeStyle = '#d6f4ff'; c.lineWidth = 2; c.beginPath(); c.arc(e.x, e.y, e.r + 4, 0, TAU); c.fill(); c.stroke(); }
    else if (e.chill > 0) { c.strokeStyle = 'rgba(140,220,255,0.7)'; c.lineWidth = 2; c.beginPath(); c.arc(e.x, e.y, e.r + 4, 0, TAU * Math.min(1, e.chillStacks / 4 + 0.15)); c.stroke(); }
    if (e.burn > 0) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.7; const g = glow('#ff7a3c', e.r * 1.6); c.drawImage(g, e.x - g.width / 2, e.y - g.height / 2 - 3 + Math.sin(s.time * 20 + e.id) * 2); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
    if (e.stun > 0) { c.fillStyle = '#ffe14a'; for (let i = 0; i < 3; i++) { const a = s.time * 6 + i * TAU / 3; c.fillRect(e.x + Math.cos(a) * (e.r + 4) - 2, e.y - e.r - 8 + Math.sin(a) * 3, 4, 4); } }
    if (e.vuln > 0) { c.strokeStyle = '#c08bff'; c.lineWidth = 1.5; c.strokeRect(e.x - e.r - 5, e.y - e.r - 5, e.r * 2 + 10, e.r * 2 + 10); }
    if (d.ai === 'dummy' && s.stations) { c.fillStyle = 'rgba(255,255,255,0.55)'; c.font = `600 10px ${FONT}`; c.textAlign = 'center'; c.fillText(d.name.toUpperCase(), e.x, e.y + e.r + 18); c.textAlign = 'left'; }
    if (!e.boss && e.hp < e.maxHp && d.ai !== 'dummy') {
      const bw = Math.max(24, e.r * 2.2), k = Math.max(0, e.hp / e.maxHp);
      c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillRect(e.x - bw / 2 - 1, e.y - e.r - 13, bw + 2, 5);
      c.fillStyle = e.elite ? '#ffd23c' : d.color; c.fillRect(e.x - bw / 2, e.y - e.r - 12, bw * k, 3);
    }
  }

  private drawPlayer(s: Scene): void {
    const c = this.c, w = s.world, p = w.player, b = w.build;
    if (!p.alive) return;
    // drones & wisp
    for (const d of p.drones) {
      const img = sprite('drone', '#8ff3ff', 7);
      c.save(); c.translate(d.x, d.y); c.rotate(s.time * 5); c.drawImage(img, -img.width / 2, -img.height / 2); c.restore();
      c.strokeStyle = 'rgba(143,243,255,0.18)'; c.lineWidth = 1; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(d.x, d.y); c.stroke();
    }
    const wisp = b.state.wisp;
    if (b.has('wisp') && wisp && wisp.x) { c.globalCompositeOperation = 'lighter'; const g = glow('#6aa8ff', 18); c.drawImage(g, wisp.x - 18, wisp.y - 18); c.fillStyle = '#e8f2ff'; c.beginPath(); c.arc(wisp.x, wisp.y, 5, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over'; }
    // aim line
    if (s.run || s.stations) {
      c.strokeStyle = 'rgba(77,232,255,0.16)'; c.lineWidth = 1; c.setLineDash([2, 8]);
      c.beginPath(); c.moveTo(p.x + Math.cos(p.aim) * 22, p.y + Math.sin(p.aim) * 22); c.lineTo(p.x + Math.cos(p.aim) * 140, p.y + Math.sin(p.aim) * 140); c.stroke(); c.setLineDash([]);
    }
    const blink = p.iframes > 0 && p.dashIf <= 0 && Math.floor(s.time * 24) % 2 === 0;
    const img = sprite('player', PLAYER_COLOR, p.r, p.flash > 0);
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.3; { const g = glow(PLAYER_COLOR, 28); c.drawImage(g, p.x - g.width / 2, p.y - g.height / 2); } c.globalCompositeOperation = 'source-over';
    c.save(); c.translate(p.x, p.y); c.rotate(p.aim);
    c.globalAlpha = blink ? 0.6 : p.dashT > 0 ? 0.75 : 1;
    if (p.dashT > 0) c.scale(1.35, 0.75);
    c.drawImage(img, -img.width / 2, -img.height / 2);
    c.restore(); c.globalAlpha = 1;
    if (p.barrier > 0) { c.strokeStyle = '#6aa8ff'; c.lineWidth = 2; c.globalAlpha = 0.4 + 0.5 * Math.min(1, p.barrier / 20); c.beginPath(); c.arc(p.x, p.y, p.r + 7, 0, TAU); c.stroke(); c.globalAlpha = 1; }
    if (b.state.aegis?.charge) { c.strokeStyle = '#ffe14a'; c.lineWidth = 1.5; c.setLineDash([3, 4]); c.beginPath(); c.arc(p.x, p.y, p.r + 11, s.time * 2, s.time * 2 + TAU); c.stroke(); c.setLineDash([]); }
    if (p.charge > 0) {
      c.strokeStyle = p.charge >= 1 ? '#ffffff' : '#8ff3ff'; c.lineWidth = 3;
      c.beginPath(); c.arc(p.x, p.y, p.r + 9, -Math.PI / 2, -Math.PI / 2 + TAU * p.charge); c.stroke();
      c.globalCompositeOperation = 'lighter'; const g = glow('#8ff3ff', 10 + 22 * p.charge); c.drawImage(g, p.x + Math.cos(p.aim) * 16 - g.width / 2, p.y + Math.sin(p.aim) * 16 - g.height / 2); c.globalCompositeOperation = 'source-over';
    }
    if (p.reloadT > 0) {
      const k = 1 - p.reloadT / (b.weapon.reload ?? 1);
      c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(p.x - 16, p.y + 20, 32, 4); c.fillStyle = '#fff'; c.fillRect(p.x - 16, p.y + 20, 32 * Math.max(0, k), 4);
    }
  }

  private drawDoors(s: Scene): void {
    const c = this.c, run = s.run!, doors = s.world.arena.doors, next = run.nextNodes;
    c.textAlign = 'center';
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i], n = next[i];
      if (!n) continue;
      const boss = n.kind === 'boss';
      const col = boss ? DANGER : n.kind === 'event' ? '#c08bff' : REWARD_COLOR[n.reward];
      const pulse = 0.6 + 0.4 * Math.sin(s.time * 4 + i);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 * pulse; c.drawImage(glow(col, 90), d.x - 90, d.y - 90); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#05050a'; c.fillRect(d.x - 36, 20, 72, 60);
      c.strokeStyle = col; c.lineWidth = 3; c.shadowColor = col; c.shadowBlur = 14; c.strokeRect(d.x - 36, 20, 72, 60); c.shadowBlur = 0;
      c.fillStyle = col; c.font = `700 26px ${FONT}`;
      c.fillText(boss ? '☠' : n.kind === 'event' ? '?' : n.reward === 'relic' ? '◈' : n.reward === 'mod' ? '⚙' : n.reward === 'heal' ? '✚' : '◆', d.x, 60);
      c.font = `700 13px ${FONT}`;
      c.fillStyle = '#fff'; c.fillText(boss ? 'BOSS' : n.kind === 'event' ? 'SHRINE' : REWARD_LABEL[n.reward], d.x, 102);
      const sub = doorSub(n);
      if (sub) { c.fillStyle = sub.color; c.font = `700 11px ${FONT}`; c.fillText(sub.text, d.x, 118); }
    }
    c.textAlign = 'left';
  }

  private drawStations(s: Scene): void {
    const c = this.c;
    c.textAlign = 'center';
    for (const st of s.stations!) {
      const near = s.near === st, pulse = 0.5 + 0.5 * Math.sin(s.time * 3 + st.x);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = near ? 0.9 : 0.35 + 0.2 * pulse; c.drawImage(glow(st.color, 110), st.x - 110, st.y - 110); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      c.strokeStyle = st.color; c.lineWidth = near ? 4 : 2; c.shadowColor = st.color; c.shadowBlur = 16;
      c.fillStyle = '#070a12';
      c.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + s.time * 0.2, x = st.x + Math.cos(a) * 38, y = st.y + Math.sin(a) * 38; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath(); c.fill(); c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = st.color; c.font = `700 30px ${FONT}`; c.fillText(st.glyph, st.x, st.y + 11);
      c.fillStyle = '#fff'; c.font = `700 14px ${FONT}`; c.fillText(st.name.toUpperCase(), st.x, st.y + 66);
      if (near) { c.fillStyle = st.color; c.font = `600 13px ${FONT}`; c.fillText(`[E] ${st.hint}`, st.x, st.y - 54); }
      const badge = s.badges?.[st.id];
      if (badge) {
        c.font = `700 11px ${FONT}`;
        const bw = c.measureText(badge).width + 14, bx = st.x + 30, by = st.y - 40 + Math.sin(s.time * 4 + st.x) * 2;
        c.fillStyle = '#ffd23c'; c.fillRect(bx - bw / 2, by - 9, bw, 18); c.fillStyle = '#10131c'; c.fillText(badge, bx, by + 4);
      }
    }
    c.textAlign = 'left';
  }

  private bar(x: number, y: number, w: number, h: number, k: number, col: string, back = 'rgba(0,0,0,0.6)'): void {
    const c = this.c;
    c.fillStyle = back; c.fillRect(x - 2, y - 2, w + 4, h + 4);
    c.fillStyle = col; c.fillRect(x, y, w * Math.max(0, Math.min(1, k)), h);
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 1; c.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
  }

  /** Off-screen pointer: an arrow on the screen edge toward a world position. */
  private edgeArrow(wx: number, wy: number, col: string, label: string): void {
    const c = this.c, sx = wx - this.camX + VIEW_W / 2, sy = wy - this.camY + VIEW_H / 2;
    if (sx > 40 && sx < VIEW_W - 40 && sy > 40 && sy < VIEW_H - 40) return;
    const x = Math.max(46, Math.min(VIEW_W - 46, sx)), y = Math.max(120, Math.min(sx < 340 ? VIEW_H - 120 : VIEW_H - 90, sy)), an = Math.atan2(sy - y, sx - x);
    c.save(); c.translate(x, y); c.rotate(an); c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 10;
    c.beginPath(); c.moveTo(16, 0); c.lineTo(-8, 10); c.lineTo(-3, 0); c.lineTo(-8, -10); c.closePath(); c.fill(); c.restore();
    c.fillStyle = col; c.font = `700 10px ${FONT}`; c.textAlign = 'center'; c.fillText(label, x, y > VIEW_H - 140 ? y - 16 : y + 24);
  }

  /** Doors are above the view: show each one's reward as a chip on the top edge. */
  private drawDoorChips(s: Scene): void {
    const c = this.c, run = s.run!, doors = s.world.arena.doors, next = run.nextNodes;
    c.textAlign = 'center';
    for (let i = 0; i < doors.length; i++) {
      const n = next[i]; if (!n) continue;
      const boss = n.kind === 'boss', col = boss ? DANGER : n.kind === 'event' ? '#c08bff' : REWARD_COLOR[n.reward];
      const x = VIEW_W / 2 + (i - (doors.length - 1) / 2) * 172, sub = doorSub(n); // a centred row, in door order, clear of the corner HUD
      c.fillStyle = 'rgba(4,6,14,0.8)'; c.fillRect(x - 78, 12, 156, sub ? 58 : 44);
      c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(x - 77, 13, 154, sub ? 56 : 42);
      c.fillStyle = col; c.font = `700 12px ${FONT}`; c.fillText('▲', x, 26 - 2 * Math.abs(Math.sin(s.time * 4 + i)));
      c.fillStyle = '#fff'; c.font = `700 13px ${FONT}`; c.fillText(`${doorGlyph(n)} ${boss ? 'BOSS' : n.kind === 'event' ? 'SHRINE' : REWARD_LABEL[n.reward]}`, x, 46);
      if (sub) { c.fillStyle = sub.color; c.font = `700 11px ${FONT}`; c.fillText(sub.text, x, 62); }
    }
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = `600 13px ${FONT}`; c.fillText('Room clear. Head up to a door.', VIEW_W / 2, 92);
  }

  private drawShrine(x: number, y: number, t: number): void {
    const c = this.c, col = '#c08bff';
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5 + 0.2 * Math.sin(t * 2); c.drawImage(glow(col, 150), x - 150, y - 150); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.strokeStyle = col; c.lineWidth = 2; c.shadowColor = col; c.shadowBlur = 16; c.fillStyle = '#0a0714';
    for (let k = 0; k < 2; k++) { c.save(); c.translate(x, y); c.rotate(t * (k ? -0.4 : 0.25)); const r = k ? 34 : 58; c.setLineDash(k ? [] : [14, 10]); c.beginPath(); for (let i = 0; i < 4; i++) { const a = i * TAU / 4; i ? c.lineTo(Math.cos(a) * r, Math.sin(a) * r) : c.moveTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); if (k) c.fill(); c.stroke(); c.restore(); }
    c.setLineDash([]); c.shadowBlur = 0;
    c.fillStyle = col; c.font = `700 30px ${FONT}`; c.textAlign = 'center'; c.fillText('?', x, y + 11);
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = `700 12px ${FONT}`; c.fillText('FORGOTTEN SHRINE', x, y + 86); c.textAlign = 'left';
  }

  private drawHud(s: Scene, dt: number): void {
    const c = this.c, w = s.world, p = w.player, b = w.build, st = b.stats, wd = b.weapon;
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    // health
    const hpK = p.hp / st.maxHp;
    this.bar(24, 24, 260, 16, hpK, hpK < 0.3 ? DANGER : '#5cff8a');
    if (p.barrier > 0) { c.fillStyle = '#6aa8ff'; c.fillRect(24, 36, 260 * Math.min(1, p.barrier / st.maxHp), 4); }
    c.fillStyle = '#fff'; c.font = `700 12px ${MONO}`;
    c.fillText(`${Math.ceil(Math.max(0, p.hp))} / ${st.maxHp}${p.barrier > 0 ? `  +${Math.ceil(p.barrier)}` : ''}`, 30, 37);
    // dash pips
    for (let i = 0; i < st.dashCharges; i++) {
      const full = i < p.dashCharges, x = 24 + i * 34;
      c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(x, 50, 28, 8);
      c.fillStyle = full ? '#5cf2c0' : 'rgba(92,242,192,0.35)';
      c.fillRect(x, 50, 28 * (full ? 1 : i === p.dashCharges ? 1 - p.dashRecharge / st.dashCd : 0), 8);
    }
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = `600 10px ${FONT}`; c.fillText('DASH', 24 + st.dashCharges * 34 + 4, 58);
    // shards
    c.fillStyle = SHARD; c.font = `700 16px ${MONO}`;
    c.fillText(`◆ ${Math.floor(s.run ? b.shards : s.shards)}`, 24, 84);
    if (s.run && s.run.rerolls > 0) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = `600 12px ${FONT}`; c.fillText(`⟳ ${s.run.rerolls}`, 110, 84); }
    // weapon panel
    const wy = VIEW_H - 62;
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(20, wy - 22, 300, 64);
    c.strokeStyle = 'rgba(77,232,255,0.4)'; c.strokeRect(20.5, wy - 21.5, 300, 64);
    c.fillStyle = PLAYER_COLOR; c.font = `700 15px ${FONT}`; c.fillText(wd.name.toUpperCase(), 32, wy);
    c.font = `600 12px ${MONO}`; c.fillStyle = '#fff';
    if (wd.id === 'rifle') {
      const mag = wd.magazine! + st.magBonus;
      c.fillText(p.reloadT > 0 ? 'RELOADING' : `${p.ammo} / ${mag}`, 32, wy + 20);
      this.bar(120, wy + 11, 100, 8, p.reloadT > 0 ? 1 - p.reloadT / wd.reload! : p.ammo / mag, '#8ff3ff');
    } else if (wd.id === 'lance') { c.fillText('CHARGE', 32, wy + 20); this.bar(120, wy + 11, 100, 8, p.charge, p.charge >= 1 ? '#fff' : '#8ff3ff'); }
    else if (wd.id === 'blade') { c.fillText('EDGE', 32, wy + 20); this.bar(120, wy + 11, 100, 8, 1 - Math.max(0, p.cd) / (wd.cooldown / st.rate), '#8ff3ff'); }
    else c.fillText(`${p.drones.length} DRONES · ${w.input?.fire ? 'FOCUS' : 'ORBIT'}`, 32, wy + 20);
    // alt cooldown
    const altK = 1 - Math.max(0, p.altCd) / wd.altCooldown;
    c.fillStyle = altK >= 1 ? '#ffd23c' : 'rgba(255,255,255,0.55)'; c.font = `600 11px ${FONT}`;
    c.fillText(`RMB ${wd.altName.toUpperCase()}`, 32, wy + 36);
    this.bar(236, wy - 6, 72, 8, altK, altK >= 1 ? '#ffd23c' : '#8a7a3a');
    if (s.autoAim) { c.fillStyle = '#ffd23c'; c.font = `700 11px ${FONT}`; c.fillText('AUTO-AIM', 236, wy + 20); }
    // relics
    c.textAlign = 'center';
    // fade the corner chips while the doors are on screen underneath them
    const dim = !!s.run && s.run.phase === 'doors' && 120 + Math.round(VIEW_H / 2 - this.camY) > 0;
    if (dim) c.globalAlpha = 0.25;
    let rx = VIEW_W - 34, ry = 34;
    for (let i = 0; i < b.relics.length; i++) {
      const r = RELIC_BY_ID[b.relics[i]], col = TAG_COLOR[r.tags[0]];
      c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillRect(rx - 14, ry - 14, 28, 28);
      c.strokeStyle = col; c.lineWidth = 1.5; c.strokeRect(rx - 13.5, ry - 13.5, 27, 27);
      c.fillStyle = col; c.font = `700 11px ${FONT}`;
      c.fillText(r.name.split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase(), rx, ry + 4);
      rx -= 32; if ((i + 1) % 9 === 0) { rx = VIEW_W - 34; ry += 32; }
    }
    c.textAlign = 'right';
    let dy = ry + (b.relics.length % 9 === 0 ? 0 : 32) + 2;
    for (const d of DUOS) if (b.duos.has(d.id)) { c.fillStyle = '#ffd23c'; c.font = `700 11px ${FONT}`; c.fillText(`✦ ${d.name.toUpperCase()}`, VIEW_W - 22, dy); dy += 15; }
    c.globalAlpha = 1;
    // top-centre strip: area + room pips, then one of boss bar / objective / door prompt
    c.textAlign = 'center';
    if (s.run) {
      const run = s.run, n = run.node, B = BIOMES[Math.min(n.biome, BIOMES.length - 1)], doors = run.phase === 'doors';
      const boss = w.boss && w.boss.alive ? w.boss : null, o = w.objective && !w.cleared ? w.objective : null;
      const oy = Math.round(VIEW_H / 2 - this.camY);
      const doorsVisible = doors && 120 + oy > 0;
      if (!doorsVisible) {
        const ph = boss ? 84 : o ? 92 : doors ? 0 : 46, pw = boss ? 580 : o ? 330 : 240;
        if (ph) {
          c.fillStyle = 'rgba(4,6,14,0.62)'; c.fillRect(VIEW_W / 2 - pw / 2, 10, pw, ph);
          c.globalAlpha = 0.35; c.strokeStyle = B.color; c.lineWidth = 1; c.strokeRect(VIEW_W / 2 - pw / 2 + 0.5, 10.5, pw - 1, ph - 1); c.globalAlpha = 1;
          c.fillStyle = B.color; c.font = `700 14px ${FONT}`;
          c.fillText(B.name.toUpperCase(), VIEW_W / 2, 30);
          for (let i = 0; i < 6; i++) {
            const x = VIEW_W / 2 - 50 + i * 20;
            c.fillStyle = i < n.depth ? B.color : i === n.depth ? '#fff' : 'rgba(255,255,255,0.25)';
            if (i === 5) { c.font = `700 12px ${FONT}`; c.fillText('☠', x, 50); } else { c.beginPath(); c.arc(x, 46, i === n.depth ? 5 : 3.5, 0, TAU); c.fill(); }
            if (i === n.depth && i < 5) { c.strokeStyle = '#fff'; c.lineWidth = 1; c.beginPath(); c.arc(x, 46, 8, 0, TAU); c.stroke(); }
          }
        }
      }
      if (boss) {
        const bw = 520, bx = VIEW_W / 2 - bw / 2, by = 74;
        const target = boss.state === 'spawn' ? 1 : boss.hp / boss.maxHp;
        this.bossK += (target - this.bossK) * (boss.state === 'spawn' ? 0.04 : 0.25);
        this.bar(bx, by, bw, 12, this.bossK, boss.invuln > 0 ? '#ffffff' : boss.def.color);
        const marks = boss.boss && boss.boss.phases.length >= 3 ? [0.66, 0.33] : b.heat.extraPhase > 0 ? [0.5, 0.25] : [0.5];
        c.fillStyle = '#000'; for (const m of marks) c.fillRect(bx + bw * m - 1, by - 2, 2, 16);
        c.fillStyle = '#fff'; c.font = `700 13px ${FONT}`; c.fillText(`${boss.boss!.name.toUpperCase()} · PHASE ${boss.phase}`, VIEW_W / 2, by - 8);
      } else if (o) {
        const left = Math.ceil(o.total - o.t), k = o.t / o.total, bw = 280, bx = VIEW_W / 2 - bw / 2;
        const urgent = o.kind === 'survive' && left <= 5;
        const label = o.kind === 'survive' ? `SURVIVE · ${left}s` : o.inside ? `UPLINK · ${Math.floor(k * 100)}%` : o.t <= 0 ? 'UPLINK · STAND ON THE PAD' : 'UPLINK · RETURN TO THE PAD';
        this.bar(bx, 62, bw, 10, k, o.kind === 'survive' ? '#ffd23c' : o.inside ? '#5cff8a' : '#ff7a3c');
        c.fillStyle = urgent ? '#5cff8a' : '#fff'; c.font = `700 ${urgent ? 16 + Math.round(2 * Math.abs(Math.sin(s.time * 6))) : 14}px ${MONO}`; c.fillText(label, VIEW_W / 2, 93);
        if (o.kind === 'uplink' && !o.inside) this.edgeArrow(o.x, o.y, '#ffd23c', 'PAD');
      }
      if (doors) {
        if (doorsVisible) { c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = `600 14px ${FONT}`; c.fillText('Walk into a door to choose your next room', VIEW_W / 2, 150 + Math.max(0, oy)); }
        else this.drawDoorChips(s);
      }
    }
    // banner
    const bn = this.bn;
    if (bn) {
      bn.t += dt;
      if (bn.t >= bn.dur) this.bn = null;
      else {
        const k = Math.min(1, bn.t / 0.25) * Math.min(1, (bn.dur - bn.t) / 0.4), y = 250;
        c.globalAlpha = k * 0.78; c.fillStyle = '#04060e'; c.fillRect(0, y - 62, VIEW_W, bn.sub ? 112 : 92);
        c.globalAlpha = k; c.fillStyle = bn.color; c.fillRect(VIEW_W / 2 - 300 * k, y - 62, 600 * k, 2); c.fillRect(VIEW_W / 2 - 300 * k, y + (bn.sub ? 48 : 28), 600 * k, 2);
        c.textAlign = 'center'; c.shadowColor = bn.color; c.shadowBlur = 18;
        c.font = `800 40px ${FONT}`; c.fillStyle = '#fff';
        const txt = bn.text.toUpperCase().split('').join(' '), slide = (1 - Math.min(1, bn.t / 0.25)) * 30;
        c.fillText(txt, VIEW_W / 2 - slide, y);
        c.shadowBlur = 0;
        if (bn.sub) { c.font = `600 15px ${FONT}`; c.fillStyle = bn.color; c.fillText(bn.sub.toUpperCase().split('').join(' '), VIEW_W / 2 + slide, y + 30); }
        c.globalAlpha = 1;
      }
    }
    // room fade-in
    if (this.fade > 0) { c.fillStyle = `rgba(0,0,0,${Math.min(1, this.fade / 0.3)})`; c.fillRect(0, 0, VIEW_W, VIEW_H); this.fade -= dt; }
    c.textAlign = 'left';
  }
}
