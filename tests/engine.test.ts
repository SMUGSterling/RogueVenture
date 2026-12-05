import { describe, it, expect } from 'vitest';
import { Rng } from '../src/engine/rng';
import { SpatialHash } from '../src/engine/spatialHash';
import { Pool } from '../src/engine/pool';
import { FixedLoop, DT } from '../src/engine/loop';
import { circleAABB, circleCircle, resolveCircleAABB, rayAABB, pointSegDist, inCone } from '../src/engine/math';
import { World } from '../src/engine/world';
import { generateArena } from '../src/engine/arena';
import { Build } from '../src/engine/player';
import { ENEMIES } from '../src/data/enemies';
import { BALANCE } from '../src/data/balance';
import { mkWorld, mkEnemy, input, run, randomTape } from './helpers';
import { stressWorld } from '../src/sim/stress';

describe('rng', () => {
  it('is deterministic and uniform-ish', () => {
    const a = new Rng(42), b = new Rng(42);
    let sum = 0;
    for (let i = 0; i < 10000; i++) { const v = a.next(); expect(v).toBe(b.next()); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); sum += v; }
    expect(sum / 10000).toBeGreaterThan(0.48); expect(sum / 10000).toBeLessThan(0.52);
    expect(new Rng(1).next()).not.toBe(new Rng(2).next());
  });
  it('state is restorable', () => {
    const a = new Rng(7); a.next(); a.next();
    const b = new Rng(0); b.state = a.state;
    expect(a.next()).toBe(b.next());
  });
});

describe('fixed loop', () => {
  it('steps at 60Hz regardless of frame time', () => {
    const l = new FixedLoop(10); let n = 0;
    for (let i = 0; i < 100; i++) l.advance(1 / 100, () => n++);
    expect(n).toBeGreaterThanOrEqual(59); expect(n).toBeLessThanOrEqual(60);
    n = 0; l.advance(5, () => n++); // huge hitch is clamped
    expect(n).toBeLessThanOrEqual(10);
  });
});

describe('collision', () => {
  it('circle vs circle touching edge counts', () => {
    expect(circleCircle(0, 0, 5, 10, 0, 5)).toBe(true);
    expect(circleCircle(0, 0, 5, 10.01, 0, 5)).toBe(false);
  });
  it('circle vs AABB corners and containment', () => {
    const b = { x: 0, y: 0, w: 10, h: 10 };
    expect(circleAABB(5, 5, 1, b)).toBe(true);
    expect(circleAABB(-3, -3, 4, b)).toBe(false); // corner distance 4.24
    expect(circleAABB(-3, -3, 4.3, b)).toBe(true);
    expect(circleAABB(15, 5, 5, b)).toBe(true);
    expect(circleAABB(15.1, 5, 5, b)).toBe(false);
  });
  it('resolves penetration along the face normal, including centre-inside', () => {
    const b = { x: 0, y: 0, w: 10, h: 10 };
    let r = resolveCircleAABB(-2, 5, 4, b);
    expect(r.hit).toBe(true); expect(r.x).toBeCloseTo(-4); expect(r.y).toBeCloseTo(5);
    r = resolveCircleAABB(9, 5, 2, b); // centre inside, nearest face is +x
    expect(r.hit).toBe(true); expect(r.x).toBeCloseTo(12);
    r = resolveCircleAABB(-10, 5, 2, b);
    expect(r.hit).toBe(false);
  });
  it('ray vs AABB reports distance and normal', () => {
    const n = { x: 0, y: 0 };
    expect(rayAABB(-10, 5, 1, 0, { x: 0, y: 0, w: 10, h: 10 }, 100, n)).toBeCloseTo(10);
    expect(n.x).toBe(-1);
    expect(rayAABB(-10, 50, 1, 0, { x: 0, y: 0, w: 10, h: 10 }, 100)).toBe(-1);
    expect(rayAABB(-10, 5, -1, 0, { x: 0, y: 0, w: 10, h: 10 }, 100)).toBe(-1);
  });
  it('segment distance and cones', () => {
    expect(pointSegDist(5, 5, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(pointSegDist(-3, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(inCone(10, 0, 1, 0, 0, 0, 0.5, 20)).toBe(true);
    expect(inCone(-10, 0, 1, 0, 0, 0, 0.5, 20)).toBe(false);
    expect(inCone(30, 0, 1, 0, 0, 0, 0.5, 20)).toBe(false);
  });
  it('spatial hash finds neighbours across cell borders and nothing else', () => {
    const h = new SpatialHash(1000, 1000, 64);
    h.insert(0, 63, 63, 5); h.insert(1, 65, 65, 5); h.insert(2, 500, 500, 5);
    const out: number[] = [];
    const n = h.query(64, 64, 4, out);
    expect(out.slice(0, n).sort()).toEqual([0, 1]);
    h.clear();
    expect(h.query(64, 64, 100, out)).toBe(0);
  });
  it('pool recycles without growing', () => {
    const p = new Pool(() => ({ alive: false, v: 0 }), 4);
    const a = p.spawn()!; p.spawn(); p.spawn(); p.spawn();
    expect(p.spawn()).toBeNull();
    a.alive = false; p.sweep();
    expect(p.count).toBe(3);
    expect(p.spawn()).toBe(a);
  });
});

describe('player physics', () => {
  it('cannot leave the arena or pass through obstacles', () => {
    const w = mkWorld({ template: 'pillars' });
    run(w, 600, input({ mx: -1, my: -1 }));
    expect(w.player.x).toBeGreaterThanOrEqual(32 + w.player.r - 0.01);
    expect(w.player.y).toBeGreaterThanOrEqual(32 + w.player.r - 0.01);
    for (const o of w.arena.obstacles) expect(circleAABB(w.player.x, w.player.y, w.player.r - 0.5, o)).toBe(false);
  });
  it('dash grants i-frames, spends a charge and recharges', () => {
    const w = mkWorld();
    run(w, 60);
    const x0 = w.player.x;
    w.step(input({ mx: 1, dash: true }));
    expect(w.player.dashCharges).toBe(0);
    expect(w.hurtPlayer(10, 0, 0)).toBe(false); // i-frames
    run(w, 10, input({ mx: 1 }));
    expect(w.player.x - x0).toBeGreaterThan(100);
    run(w, 30);
    expect(w.hurtPlayer(10, 0, 0)).toBe(true); // i-frames over
    run(w, Math.ceil(BALANCE.player.dashCd * 60));
    expect(w.player.dashCharges).toBe(1);
  });
  it('holding dash does not re-trigger', () => {
    const w = mkWorld(); w.build.meta.dashCharges = 1; w.build.recompute(); w.player.dashCharges = 2;
    run(w, 30, input({ mx: 1, dash: true }));
    expect(w.player.dashCharges).toBe(1);
  });
  it('knockback pushes enemies and decays', () => {
    const w = mkWorld(); run(w, 40);
    const e = mkEnemy(w, 'grunt', 80, 0); w.step(input());
    const x0 = e.x;
    w.stun(e, 5); // isolate knockback from AI steering
    w.hitEnemy(e, 1, { knock: 400 });
    run(w, 30);
    expect(e.x).toBeGreaterThan(x0 + 20);
    const x1 = e.x; e.cd = 99;
    expect(Math.abs(e.kx)).toBeLessThan(20);
    expect(x1).toBeLessThan(w.arena.w);
  });
});

describe('determinism', () => {
  const simulate = (seed: number) => {
    const build = new Build('rifle');
    for (const r of ['storm', 'shardspawn', 'ember', 'ricochet', 'decoy']) build.addRelic(r);
    const w = new World({ seed, arena: generateArena(seed, 1, 'pillars', 2), build, kind: 'combat', biome: 1, depth: 3 });
    const tape = randomTape(99, 1500);
    const digests: number[] = [];
    for (let i = 0; i < tape.length; i++) { w.step(tape[i]); if (i % 100 === 99) digests.push(w.digest()); }
    return { digests, kills: w.stats.kills, hp: w.player.hp };
  };
  it('same seed + same input tape = identical state', () => {
    const a = simulate(1234), b = simulate(1234);
    expect(a.digests).toEqual(b.digests);
    expect(a.kills).toBe(b.kills); expect(a.hp).toBe(b.hp);
    expect(a.digests.length).toBe(15);
  });
  it('different seeds diverge', () => {
    expect(simulate(1).digests).not.toEqual(simulate(2).digests);
  });
});

describe('benchmark', () => {
  it('1000 projectiles + 100 enemies simulate under 4ms/tick', () => {
    const r = stressWorld(1000, 100, 600);
    expect(r.minProjectiles).toBeGreaterThanOrEqual(1000);
    expect(r.minEnemies).toBeGreaterThanOrEqual(100);
    console.log(`stress: avg ${r.avgMs.toFixed(3)}ms, p95 ${r.p95Ms.toFixed(3)}ms per tick`);
    expect(r.avgMs).toBeLessThan(4);
    expect(r.p95Ms).toBeLessThan(4);
  });
});
