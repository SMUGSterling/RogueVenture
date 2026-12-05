import { describe, it, expect } from 'vitest';
import { Fx } from '../src/render/fx';
import { mkWorld } from './helpers';
import type { FxEvent } from '../src/engine/types';

const ev = (t: FxEvent['t'], o: Partial<FxEvent> = {}): FxEvent => ({ t, x: 400, y: 300, ...o });
const settle = (fx: Fx, w: ReturnType<typeof mkWorld>, s: number) => { for (let i = 0; i < s * 60; i++) fx.update(1 / 60, w); };

describe('juice layer', () => {
  it('hitstop is 0 for chip damage and 2–4 frames for heavy moments', () => {
    const w = mkWorld();
    const cases: [FxEvent, number, number][] = [
      [ev('hit', { v: 6, a: 0, s: 'weapon' }), 0, 0], [ev('crit', { v: 30, a: 0 }), 2, 2], [ev('kill', { v: 12, s: 'grunt', c: '#f00' }), 2, 3],
      [ev('hurt', { v: 15, a: 1 }), 4, 4], [ev('bossPhase', { v: 2 }), 4, 4], [ev('bossDie', { v: 40 }), 4, 4], [ev('shoot', { v: 0, a: 0 }), 0, 0],
    ];
    for (const [e, lo, hi] of cases) {
      const fx = new Fx();
      const f = fx.handle(e, w);
      expect(f, e.t).toBeGreaterThanOrEqual(lo); expect(f, e.t).toBeLessThanOrEqual(hi);
    }
  });
  it('hitstop cannot chain: a burst of kills freezes once', () => {
    const fx = new Fx(), w = mkWorld();
    let total = 0;
    for (let i = 0; i < 10; i++) total += fx.handle(ev('kill', { v: 12, s: 'grunt' }), w);
    expect(total).toBeLessThanOrEqual(3);
  });
  it('screen shake is directional and settles back to rest', () => {
    const fx = new Fx(), w = mkWorld();
    fx.handle(ev('shoot', { v: 4, a: 0 }), w); // heavy shot aimed +x kicks the camera toward -x
    let minX = 0, maxAbsY = 0;
    for (let i = 0; i < 8; i++) { fx.update(1 / 60, w); minX = Math.min(minX, fx.shakeX); maxAbsY = Math.max(maxAbsY, Math.abs(fx.shakeY)); }
    expect(minX).toBeLessThan(-0.5); expect(Math.abs(minX)).toBeGreaterThan(maxAbsY);
    settle(fx, w, 2);
    expect(Math.abs(fx.shakeX)).toBeLessThan(0.05); expect(Math.abs(fx.shakeY)).toBeLessThan(0.05); expect(fx.flash).toBe(0);
  });
  it('spawns damage numbers, particles and dash afterimages, and all of them expire', () => {
    const fx = new Fx(), w = mkWorld();
    fx.handle(ev('hit', { v: 12, a: 0 }), w); fx.handle(ev('crit', { v: 40, a: 0 }), w); fx.handle(ev('explode', { v: 120, s: 'fire' }), w);
    expect(fx.counts.floats).toBe(2); expect(fx.counts.particles).toBeGreaterThan(20); expect(fx.counts.rings).toBeGreaterThan(0);
    fx.handle(ev('dash', { a: 0 }), w); w.player.dashT = 0.17;
    for (let i = 0; i < 9; i++) fx.update(1 / 60, w);
    expect(fx.counts.ghosts).toBeGreaterThanOrEqual(3);
    w.player.dashT = 0; settle(fx, w, 3);
    expect(fx.counts).toEqual({ particles: 0, floats: 0, rings: 0, ghosts: 0 });
  });
  it('particle count is capped under event spam and reset clears everything', () => {
    const fx = new Fx(), w = mkWorld();
    for (let i = 0; i < 400; i++) fx.handle(ev('bossDie', { v: 40 }), w);
    expect(fx.counts.particles).toBeLessThanOrEqual(1400);
    fx.reset();
    expect(fx.counts.particles).toBe(0); expect(fx.shakeX).toBe(0);
  });
  it('never touches the simulation', () => {
    const w = mkWorld(), fx = new Fx(), before = w.digest();
    fx.handle(ev('explode', { v: 200 }), w); fx.handle(ev('hurt', { v: 20, a: 0 }), w); settle(fx, w, 1);
    expect(w.digest()).toBe(before);
  });
});
