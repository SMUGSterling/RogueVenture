import type { BossDef, Enemy } from '../engine/types';
import type { World } from '../engine/world';
import { ENEMIES } from './enemies';

const TAU = Math.PI * 2;
const aimAt = (w: World, b: Enemy) => Math.atan2(w.player.y - b.y, w.player.x - b.x);
const fan = (w: World, b: Enemy, n: number, spread: number, speed: number, dmg: number) => {
  const p = w.player, t = Math.hypot(p.x - b.x, p.y - b.y) / speed * 0.6;
  const a = Math.atan2(p.y + p.vy * t - b.y, p.x + p.vx * t - b.x); // lead the target
  for (let i = 0; i < n; i++) w.enemyShot(b.x, b.y, a + (i - (n - 1) / 2) * spread, speed, dmg * b.dmgMult, 7);
  w.emit('shoot', b.x, b.y, 9, a);
};
const ring = (w: World, b: Enemy, n: number, off: number, speed: number, dmg: number) => {
  for (let i = 0; i < n; i++) w.enemyShot(b.x, b.y, off + i * TAU / n, speed, dmg * b.dmgMult, 7);
  w.emit('shoot', b.x, b.y, 9, 0);
};
const charge = (w: World, b: Enemy, f: number, wind: number, speed: number) => {
  if (f === 0) { b.b = aimAt(w, b); w.teleLine(b.x, b.y, b.b, 520, b.r * 2 + 10, wind / 60, 0, b.id, true); }
  if (f === wind) { b.dvx = Math.cos(b.b) * speed; b.dvy = Math.sin(b.b) * speed; b.dashT = 0.62; w.emit('bossRoar', b.x, b.y); }
};
const summon = (w: World, b: Enemy, id: string, n: number) => {
  let alive = 0;
  for (const e of w.enemies) if (e.alive && e !== b) alive++;
  if (alive >= 7) return;
  for (let i = 0; i < n; i++) {
    const a = w.rng.range(0, TAU), r = w.rng.range(90, 170);
    const e = w.spawnEnemy(ENEMIES[id], b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, { delay: 0.8 });
    w.collideBody(e, e.r);
  }
};

/**
 * Three bosses. Each has two phases (transition at 50% HP); the "Extra Phase" heat
 * modifier adds a third at 25% which uses the last phase list at a faster cadence.
 */
export const BOSSES: Record<string, BossDef> = {
  warden: {
    id: 'warden', name: 'Forge Warden', title: 'Keeper of the Sunken Foundry', biome: 0,
    hp: 1250, r: 38, speed: 85, contact: 20, color: '#ff8a2a',
    phases: [['slam', 'fan', 'charge'], ['slam3', 'fan2', 'charge', 'moltenRing']],
    rest: [1.25, 0.95],
    attacks: {
      slam: { dur: 1.3, rooted: true, run(w, b, f) { if (f === 0) w.teleCircle(w.player.x, w.player.y, 105, 0.85, 20 * b.dmgMult, b.id); } },
      slam3: { dur: 2.2, rooted: true, run(w, b, f) { if (f % 34 === 0 && f < 100) { const t = w.teleCircle(w.player.x, w.player.y, 100, 0.8, 20 * b.dmgMult, b.id); t.burnField = 3.5; } } },
      fan: { dur: 1.5, run(w, b, f) { if (f === 24 || f === 54) fan(w, b, 5, 0.2, 290, 10); } },
      fan2: { dur: 1.9, run(w, b, f) { if (f === 20 || f === 46 || f === 72) fan(w, b, 7, 0.17, 310, 10); } },
      charge: { dur: 1.9, rooted: true, run(w, b, f) { charge(w, b, f, 48, 640); } },
      moltenRing: { dur: 1.8, rooted: true, run(w, b, f) { if (f === 30) ring(w, b, 16, 0, 230, 10); if (f === 62) ring(w, b, 16, TAU / 32, 230, 10); } },
    },
  },
  matriarch: {
    id: 'matriarch', name: 'Thorn Matriarch', title: 'Heart of the Overgrown Spire', biome: 1,
    hp: 1900, r: 40, speed: 70, contact: 22, color: '#6dff5a',
    phases: [['vines', 'spores', 'brood'], ['vines2', 'spores2', 'brood', 'spiral']],
    rest: [1.2, 0.9],
    attacks: {
      vines: { dur: 1.6, rooted: true, run(w, b, f) {
        if (f === 0) { const a = aimAt(w, b); for (let i = -1; i <= 1; i++) w.teleLine(b.x, b.y, a + i * 0.42, 900, 30, 0.9, 20 * b.dmgMult, b.id); }
      } },
      vines2: { dur: 2.3, rooted: true, run(w, b, f) {
        if (f === 0 || f === 50) { const a = aimAt(w, b) + (f ? 0.21 : 0); for (let i = -2; i <= 2; i++) w.teleLine(b.x, b.y, a + i * 0.42, 900, 28, 0.85, 20 * b.dmgMult, b.id); }
      } },
      spores: { dur: 1.9, run(w, b, f) {
        if (f % 18 === 0 && f < 72) w.teleCircle(w.player.x + w.rng.range(-70, 70), w.player.y + w.rng.range(-70, 70), 66, 0.95, 17 * b.dmgMult, b.id);
      } },
      spores2: { dur: 2.2, run(w, b, f) {
        if (f % 13 === 0 && f < 92) w.teleCircle(w.player.x + w.rng.range(-110, 110), w.player.y + w.rng.range(-110, 110), 66, 0.9, 17 * b.dmgMult, b.id);
      } },
      brood: { dur: 1.2, rooted: true, run(w, b, f) { if (f === 20) { summon(w, b, 'swarmer', b.phase >= 2 ? 4 : 3); w.emit('bossRoar', b.x, b.y); } } },
      spiral: { dur: 2.8, rooted: true, run(w, b, f) {
        if (f > 20 && f % 5 === 0) { const a = f * 0.09; w.enemyShot(b.x, b.y, a, 215, 9 * b.dmgMult, 6); w.enemyShot(b.x, b.y, a + Math.PI, 215, 9 * b.dmgMult, 6); }
      } },
    },
  },
  architect: {
    id: 'architect', name: 'Null Architect', title: 'Mind of the Void Core', biome: 2,
    hp: 2500, r: 36, speed: 95, contact: 24, color: '#b46bff',
    phases: [['blink', 'cross', 'rifts'], ['blink', 'cross2', 'rifts2', 'collapse', 'echoes']],
    rest: [1.1, 0.8],
    attacks: {
      blink: { dur: 1.7, rooted: true, run(w, b, f) {
        if (f === 0) { b.invuln = 0.5; w.emit('spawn', b.x, b.y, b.r, 0.4); }
        if (f === 26) {
          for (let k = 0; k < 10; k++) {
            const x = w.rng.range(140, w.arena.w - 140), y = w.rng.range(140, w.arena.h - 140);
            if (!w.nav.isBlocked(x, y) && Math.hypot(x - w.player.x, y - w.player.y) > 220) { b.x = x; b.y = y; break; }
          }
          w.emit('spawn', b.x, b.y, b.r, 0.3);
        }
        if (f === 52) ring(w, b, 12, w.rng.range(0, TAU), 240, 10);
        if (f === 76 && b.phase >= 2) ring(w, b, 12, w.rng.range(0, TAU), 190, 10);
      } },
      cross: { dur: 1.7, rooted: true, run(w, b, f) {
        if (f === 0) { const a = aimAt(w, b); for (let i = 0; i < 4; i++) w.teleLine(b.x, b.y, a + i * TAU / 4, 1100, 34, 0.95, 22 * b.dmgMult, b.id); }
      } },
      cross2: { dur: 2.6, rooted: true, run(w, b, f) {
        if (f === 0 || f === 56) { const a = aimAt(w, b) + (f ? TAU / 8 : 0); for (let i = 0; i < 4; i++) w.teleLine(b.x, b.y, a + i * TAU / 4, 1100, 34, 0.9, 22 * b.dmgMult, b.id); }
      } },
      rifts: { dur: 1.8, run(w, b, f) {
        if (f === 0) { w.teleCircle(w.player.x, w.player.y, 80, 0.9, 19 * b.dmgMult, b.id); for (let i = 0; i < 4; i++) w.teleCircle(w.player.x + w.rng.range(-220, 220), w.player.y + w.rng.range(-220, 220), 70, 1.1, 19 * b.dmgMult, b.id); }
      } },
      rifts2: { dur: 2.4, run(w, b, f) {
        if (f === 0 || f === 45) { w.teleCircle(w.player.x, w.player.y, 84, 0.85, 19 * b.dmgMult, b.id); for (let i = 0; i < 5; i++) w.teleCircle(w.player.x + w.rng.range(-240, 240), w.player.y + w.rng.range(-240, 240), 72, 1.05, 19 * b.dmgMult, b.id); }
      } },
      collapse: { dur: 2.6, rooted: true, run(w, b, f) {
        if (f % 40 === 0 && f < 100) {
          const horiz = (f / 40) % 2 === 0;
          const n = 4, off = w.rng.range(0, 1);
          for (let i = 0; i < n; i++) {
            if (horiz) w.teleLine(32, 80 + (i + off) * (w.arena.h - 160) / n, 0, w.arena.w - 64, 40, 1.0, 20 * b.dmgMult, b.id);
            else w.teleLine(100 + (i + off) * (w.arena.w - 200) / n, 32, Math.PI / 2, w.arena.h - 64, 40, 1.0, 20 * b.dmgMult, b.id);
          }
        }
      } },
      echoes: { dur: 1.2, rooted: true, run(w, b, f) { if (f === 20) { summon(w, b, 'phantom', 2); w.emit('bossRoar', b.x, b.y); } } },
    },
  },
  origin: {
    id: 'origin', name: 'The Origin', title: 'First Signal, Last Guardian', biome: 3,
    hp: 3000, r: 42, speed: 100, contact: 26, color: '#ff5ad1',
    // the only boss with three native phases (66% / 33%); each phase adds to the previous vocabulary
    phases: [['helix', 'lances', 'starfall'], ['helix2', 'lances', 'nova', 'rush', 'legion'], ['helix2', 'eclipse', 'nova', 'rush', 'starfall2', 'grid']],
    rest: [1.1, 0.85, 1.1],
    attacks: {
      helix: { dur: 2.4, rooted: true, run(w, b, f) {
        if (f === 0) b.b = aimAt(w, b);
        if (f % 7 === 0 && f < 126) { for (let k = 0; k < 2; k++) w.enemyShot(b.x, b.y, b.b + f * 0.075 + k * Math.PI, 250, 11 * b.dmgMult, 7); if (f % 21 === 0) w.emit('shoot', b.x, b.y, 9, 0); }
      } },
      helix2: { dur: 2.8, rooted: true, run(w, b, f) {
        if (f === 0) b.b = aimAt(w, b);
        if (f % 7 === 0 && f < 150) { for (let k = 0; k < 4; k++) w.enemyShot(b.x, b.y, b.b - f * 0.07 + k * TAU / 4, 265, 11 * b.dmgMult, 7); if (f % 21 === 0) w.emit('shoot', b.x, b.y, 9, 0); }
      } },
      lances: { dur: 2.2, run(w, b, f) {
        if (f === 0 || f === 32 || f === 64) { const p = w.player, t = 0.35; w.teleLine(b.x, b.y, Math.atan2(p.y + p.vy * t - b.y, p.x + p.vx * t - b.x), 1200, 38, 0.75, 22 * b.dmgMult, b.id); }
      } },
      starfall: { dur: 2.2, run(w, b, f) {
        if (f % 36 === 0 && f < 100) { w.teleCircle(w.player.x, w.player.y, 82, 0.9, 20 * b.dmgMult, b.id); for (let i = 0; i < 4; i++) w.teleCircle(w.player.x + w.rng.range(-260, 260), w.player.y + w.rng.range(-260, 260), 70, 1.05, 20 * b.dmgMult, b.id); }
      } },
      starfall2: { dur: 2.6, run(w, b, f) {
        if (f % 30 === 0 && f < 130) { w.teleCircle(w.player.x, w.player.y, 86, 0.8, 20 * b.dmgMult, b.id); for (let i = 0; i < 5; i++) w.teleCircle(w.player.x + w.rng.range(-280, 280), w.player.y + w.rng.range(-280, 280), 72, 1.0, 20 * b.dmgMult, b.id); }
      } },
      nova: { dur: 1.9, rooted: true, run(w, b, f) {
        if (f === 0) { b.b = w.rng.range(0, TAU); w.teleCircle(b.x, b.y, 150, 0.7, 24 * b.dmgMult, b.id, true); }
        if (f === 42 || f === 66 || f === 90) ring(w, b, 14, b.b + (f / 24) * TAU / 28, 230, 12);
      } },
      rush: { dur: 2.4, run(w, b, f) { charge(w, b, f, 30, 880); if (f >= 70) charge(w, b, f - 70, 26, 920); } },
      legion: { dur: 1.3, rooted: true, run(w, b, f) { if (f === 20) { summon(w, b, 'phantom', 1); summon(w, b, 'lasher', 1); w.emit('bossRoar', b.x, b.y); } } },
      eclipse: { dur: 3.0, rooted: true, run(w, b, f) {
        if (f === 0) { b.b = aimAt(w, b); w.emit('bossRoar', b.x, b.y); }
        if (f === 0 || f === 50 || f === 100) { const a = b.b + (f / 50) * TAU / 12; for (let i = 0; i < 6; i++) w.teleLine(b.x, b.y, a + i * TAU / 6, 1200, 36, 0.85, 24 * b.dmgMult, b.id); }
      } },
      grid: { dur: 2.6, rooted: true, run(w, b, f) {
        if (f % 40 === 0 && f < 100) {
          const horiz = (f / 40) % 2 === 0, n = 5, off = w.rng.range(0, 1);
          for (let i = 0; i < n; i++) {
            if (horiz) w.teleLine(32, 80 + (i + off) * (w.arena.h - 160) / n, 0, w.arena.w - 64, 38, 1.0, 22 * b.dmgMult, b.id);
            else w.teleLine(100 + (i + off) * (w.arena.w - 200) / n, 32, Math.PI / 2, w.arena.h - 64, 38, 1.0, 22 * b.dmgMult, b.id);
          }
        }
      } },
    },
  },
};
export const BOSS_BY_BIOME = ['warden', 'matriarch', 'architect', 'origin'];
export const BIOMES = [
  { id: 'foundry', name: 'Sunken Foundry', color: '#ff7a2a', accent: '#ffd23c', floor: '#140c0a' },
  { id: 'spire', name: 'Overgrown Spire', color: '#4dff7a', accent: '#c8ff5a', floor: '#07120b' },
  { id: 'void', name: 'Void Core', color: '#a06bff', accent: '#5ad4ff', floor: '#0a0714' },
  { id: 'origin', name: 'The Origin', color: '#ff5ad1', accent: '#ffffff', floor: '#12060f' },
];
