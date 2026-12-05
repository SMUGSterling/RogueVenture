import { describe, it, expect } from 'vitest';
import { mkWorld, mkEnemy, input, run, fireAt } from './helpers';
import { RELICS, RELIC_BY_ID, DUOS } from '../src/data/relics';
import { WEAPONS, MODS } from '../src/data/weapons';
import { ENEMIES, SPAWNABLE } from '../src/data/enemies';
import { duoActive, Build } from '../src/engine/player';
import type { World } from '../src/engine/world';
import type { FxEvent } from '../src/engine/types';

/** World with given relics, warmed past spawn i-frames, crits disabled unless asked. */
function T(relics: string[] = [], weapon = 'rifle', crit = 0): World {
  const w = mkWorld({ relics, weapon });
  w.build.stats.crit = crit;
  run(w, 40);
  return w;
}
const tough = (w: World, id = 'grunt', dx = 60, dy = 0) => { const e = mkEnemy(w, id, dx, dy); e.hp = e.maxHp = 5000; w.stun(e, 999); return e; };
/** step and collect fx */
function collect(w: World, ticks: number, inp = input()): FxEvent[] {
  const out: FxEvent[] = [];
  for (let i = 0; i < ticks; i++) { w.step(inp); out.push(...w.fx); }
  return out;
}

describe('weapons', () => {
  it('pulse rifle: fire cadence, magazine and reload', () => {
    const w = T(); const d = WEAPONS.rifle;
    const shots: number[] = [];
    const inp = input({ ax: w.player.x + 300, ay: w.player.y, fire: true });
    for (let i = 0; i < 400; i++) { w.step(inp); if (w.fx.some(f => f.t === 'shoot')) shots.push(i); }
    const gaps = shots.slice(1).map((t, i) => t - shots[i]);
    const cadence = Math.ceil(d.cooldown * 60);
    // within a magazine, gaps equal the cooldown
    expect(gaps.slice(0, d.magazine! - 1).every(g => g === cadence)).toBe(true);
    // the gap after the last round is the reload
    expect(gaps[d.magazine! - 1]).toBeGreaterThanOrEqual(Math.floor(d.reload! * 60));
    expect(gaps[d.magazine! - 1]).toBeLessThanOrEqual(Math.ceil((d.reload! + d.cooldown) * 60) + 1);
    expect(shots.length).toBeGreaterThan(d.magazine!);
  });
  it('pulse rifle alt: shell explodes and respects cooldown', () => {
    const w = T(); const e = tough(w, 'grunt', 200, 0);
    const fx = collect(w, 60, input({ ax: e.x, ay: e.y, alt: true }));
    expect(fx.filter(f => f.t === 'explode').length).toBe(1);
    expect(e.hp).toBeCloseTo(5000 - WEAPONS.rifle.altDmg, 0);
    expect(w.player.altCd).toBeGreaterThan(3.5);
  });
  it('arc blade: cleave cadence and arc', () => {
    const w = T([], 'blade'); const front = tough(w, 'grunt', 60, 0), behind = tough(w, 'grunt', -60, 0);
    const fx0 = front.x; // pin the target so knockback does not carry it out of reach
    for (let i = 0; i < 120; i++) { front.x = fx0; front.kx = 0; w.step(fireAt(w, front)); }
    const hits = (5000 - front.hp) / WEAPONS.blade.dmg;
    expect(hits).toBeGreaterThanOrEqual(5); expect(hits).toBeLessThanOrEqual(6);
    expect(behind.hp).toBe(5000);
  });
  it('arc blade deflects enemy projectiles', () => {
    const w = T([], 'blade'); const p = w.player;
    const shot = w.enemyShot(p.x + 70, p.y, Math.PI, 100, 10)!;
    w.step(input({ ax: p.x + 100, ay: p.y, fire: true }));
    run(w, 14, input({ ax: p.x + 100, ay: p.y, fire: true }));
    expect(shot.alive).toBe(true); expect(shot.team).toBe(0); expect(shot.vx).toBeGreaterThan(0); expect(shot.dmg).toBe(20);
    expect(w.player.hp).toBe(w.build.stats.maxHp);
  });
  it('arc blade alt: cyclone hits all around', () => {
    const w = T([], 'blade'); const a = tough(w, 'grunt', 60, 0), b = tough(w, 'grunt', -60, 0);
    w.step(input({ alt: true, ax: w.player.x, ay: w.player.y - 50 }));
    expect(a.hp).toBeLessThan(5000); expect(b.hp).toBeLessThan(5000);
  });
  it('rail lance: charge scales damage and the beam pierces', () => {
    const w = T([], 'lance'); const d = WEAPONS.lance;
    const e1 = tough(w, 'grunt', 100, 0), e2 = tough(w, 'grunt', 200, 0);
    const aim = { ax: e1.x, ay: e1.y };
    run(w, 3, input({ ...aim, fire: true })); w.step(input(aim)); // tap
    const tap = 5000 - e1.hp;
    expect(tap).toBeGreaterThan(0); expect(tap).toBeLessThan(d.minDmg! + 8);
    expect(5000 - e2.hp).toBeCloseTo(tap, 3); // pierced
    run(w, 30, input(aim));
    run(w, Math.ceil(d.chargeTime! * 60) + 5, input({ ...aim, fire: true }));
    expect(w.player.charge).toBe(1);
    w.step(input(aim));
    expect(5000 - e1.hp - tap).toBeCloseTo(d.dmg, 0);
    expect(w.player.cd).toBeGreaterThan(0);
  });
  it('rail lance alt stuns', () => {
    const w = T([], 'lance'); const e = mkEnemy(w, 'grunt', 60, 0); e.hp = e.maxHp = 5000;
    w.step(input({ alt: true }));
    expect(e.stun).toBeGreaterThan(1);
  });
  it('orbital drones fire autonomously; focus boosts rate', () => {
    const idle = T([], 'drones'); const e1 = tough(idle, 'grunt', 150, 0);
    expect(idle.player.drones.length).toBe(2);
    run(idle, 180);
    const passive = 5000 - e1.hp;
    expect(passive).toBeGreaterThan(0);
    const foc = T([], 'drones'); const e2 = tough(foc, 'grunt', 150, 0);
    run(foc, 180, fireAt(foc, e2));
    expect(5000 - e2.hp).toBeGreaterThan(passive * 1.3);
  });
  it('weapon mods apply only as stat changes and are weapon-gated', () => {
    for (const m of MODS) { const b = new Build(m.weapon ?? 'rifle'); const before = JSON.stringify(b.stats); b.addMod(m.id); expect(JSON.stringify(b.stats)).not.toBe(before); }
    const b = new Build('drones'); b.addMod('wingman');
    const w = mkWorld({ build: b }); run(w, 5);
    expect(w.player.drones.length).toBe(3);
  });
});

describe('relic hooks', () => {
  it('there are at least 30 relics, all with behaviour and tags', () => {
    expect(RELICS.length).toBeGreaterThanOrEqual(30);
    const hooks = ['stats', 'preHit', 'onHit', 'onCrit', 'onKill', 'onDash', 'onDashEnd', 'onDodge', 'onAttack', 'onDamaged', 'onFatal', 'onUpdate', 'onRoomStart', 'onShard'];
    for (const r of RELICS) { expect(hooks.some(h => (r as any)[h]), r.id).toBe(true); expect(r.tags.length, r.id).toBeGreaterThan(0); }
    expect(new Set(RELICS.map(r => r.id)).size).toBe(RELICS.length);
  });
  const tested = new Set<string>();
  const R = (id: string, fn: () => void) => { tested.add(id); it(id, fn); };

  R('ricochet', () => {
    const w = T(['ricochet']); expect(w.build.stats.bounces).toBe(2);
    const s = w.spawnShot(0, 60, 400, Math.PI, 600, 5, { bounces: w.build.stats.bounces, life: 3 })!;
    run(w, 20);
    expect(s.alive).toBe(true); expect(s.vx).toBeGreaterThan(0); expect(s.bounces).toBe(1);
  });
  R('decoy', () => {
    const w = T(['decoy']); const e = tough(w, 'grunt', 50, 0);
    w.step(input({ mx: -1, dash: true }));
    expect(w.fields.some(f => f.kind === 'decoy')).toBe(true);
    run(w, 80);
    expect(e.hp).toBeLessThan(5000); expect(w.fields.length).toBe(0);
  });
  R('storm', () => {
    const w = T(['storm'], 'rifle', 1); const a = tough(w, 'grunt', 100, 0), b = tough(w, 'grunt', 160, 40), c = tough(w, 'grunt', 160, -40);
    w.hitEnemy(a, 10);
    expect(b.hp).toBeLessThan(5000); expect(c.hp).toBeLessThan(5000);
  });
  R('shardspawn', () => {
    const w = T(['shardspawn']); const e = mkEnemy(w); w.killEnemy(e);
    const ps = w.projectiles.items.slice(0, w.projectiles.count);
    expect(ps.filter(p => p.kind === 1 && p.homing > 0).length).toBe(2);
  });
  R('ember', () => {
    const w = T(['ember']); const e = tough(w); w.hitEnemy(e, 1);
    expect(e.burn).toBeGreaterThan(0);
    const hp = e.hp; run(w, 120); expect(e.hp).toBeLessThan(hp);
  });
  R('cryo', () => {
    const w = T(['cryo']); const e = tough(w);
    for (let i = 0; i < 3; i++) w.hitEnemy(e, 1);
    expect(e.chill).toBeGreaterThan(0); expect(e.freeze).toBe(0);
    w.hitEnemy(e, 1); expect(e.freeze).toBeGreaterThan(0);
  });
  R('voidbrand', () => {
    const w = T(['voidbrand']); const e = tough(w);
    for (let i = 0; i < 6; i++) w.hitEnemy(e, 1);
    expect(w.fields.length).toBe(0);
    w.hitEnemy(e, 1); expect(w.fields[0].kind).toBe('gravity');
  });
  R('phasecloak', () => {
    const w = T(['phasecloak']); const e = tough(w, 'grunt', 60, 0);
    run(w, 14, t => input({ mx: 1, dash: t === 0 }));
    expect(e.hp).toBeLessThan(5000); expect(w.player.dmgBuffT).toBeGreaterThan(0);
    const before = e.hp; w.hitEnemy(e, 10); expect(before - e.hp).toBeCloseTo(13);
  });
  R('bloodpact', () => {
    const w = T(['bloodpact']); w.player.hp = 50;
    w.killEnemy(mkEnemy(w)); expect(w.player.hp).toBeCloseTo(51.5);
    w.healPlayer(10); expect(w.player.hp).toBeCloseTo(56.5);
  });
  R('berserker', () => {
    const w = T(['berserker']); const e = tough(w);
    w.hitEnemy(e, 10); expect(5000 - e.hp).toBeCloseTo(10);
    w.player.hp = w.build.stats.maxHp * 0.5; const b = e.hp; w.hitEnemy(e, 10); expect(b - e.hp).toBeCloseTo(13);
  });
  R('aegis', () => {
    const w = T(['aegis']); const e = tough(w, 'grunt', 50, 0);
    expect(w.hurtPlayer(10, 0, 0)).toBe(false); expect(e.hp).toBeLessThan(5000);
    run(w, 40); expect(w.hurtPlayer(10, 0, 0)).toBe(true);
    run(w, 8 * 60 + 5); expect(w.hurtPlayer(10, 0, 0)).toBe(false);
  });
  R('overkill', () => {
    const w = T(['overkill']); const a = mkEnemy(w, 'grunt', 100, 0), b = tough(w, 'grunt', 140, 0);
    w.killEnemy(a); expect(5000 - b.hp).toBeCloseTo(a.maxHp * 0.2);
  });
  R('staticdash', () => {
    const w = T(['staticdash']); const e = tough(w, 'grunt', 100, 0);
    w.step(input({ mx: -1, dash: true })); expect(e.hp).toBeLessThan(5000);
  });
  R('executioner', () => {
    const w = T(['executioner'], 'rifle', 1); const e = mkEnemy(w); e.maxHp = 1000; e.hp = 290;
    w.hitEnemy(e, 5); expect(e.alive).toBe(false);
    const h = mkEnemy(w); h.maxHp = 1000; h.hp = 900; w.hitEnemy(h, 5); expect(h.alive).toBe(true);
  });
  R('timedilation', () => {
    const w = T(['timedilation']);
    w.step(input({ mx: 1, dash: true }));
    expect(w.hurtPlayer(10, 0, 0)).toBe(false); expect(w.slowT).toBeGreaterThan(2);
    w.step(input()); expect(w.edt).toBeLessThan(1 / 60);
  });
  R('echo', () => {
    const w = T(['echo']); let shots = 0;
    for (let i = 0; i < 40 && w.player.attackCount < 4; i++) w.step(input({ ax: w.player.x + 500, ay: w.player.y, fire: true }));
    run(w, 9);
    shots = w.projectiles.count;
    expect(w.player.attackCount).toBe(4); expect(shots).toBe(5);
  });
  R('gravwell', () => {
    const w = T(['gravwell']); const a = mkEnemy(w, 'grunt', 100, 0), b = tough(w, 'grunt', 190, 0);
    w.killEnemy(a); const x0 = b.x; run(w, 40);
    expect(b.x).toBeLessThan(x0 - 5);
  });
  R('moltentrail', () => {
    const w = T(['moltentrail']); run(w, 10, t => input({ mx: 1, dash: t === 0 }));
    expect(w.fields.filter(f => f.kind === 'fire').length).toBeGreaterThanOrEqual(3);
  });
  R('frostnova', () => {
    const w = T(['frostnova']); const e = mkEnemy(w, 'grunt', 100, 0);
    expect(w.hurtPlayer(5, 0, 0)).toBe(true); expect(e.freeze).toBeGreaterThan(1);
    expect(w.build.state.frostnova.cd).toBeGreaterThan(5);
  });
  R('critmass', () => {
    const w = T(['critmass'], 'rifle', 1); const e = tough(w);
    let booms = 0;
    for (let i = 0; i < 5; i++) { w.fx.length = 0; w.hitEnemy(e, 1); booms += w.fx.filter(f => f.t === 'explode').length; }
    expect(booms).toBe(1);
  });
  R('leech', () => {
    const w = T(['leech']); const e = tough(w, 'grunt', 70, 0); w.player.hp = 50;
    run(w, 61); expect(e.hp).toBeLessThan(5000); expect(w.player.hp).toBeGreaterThan(50);
  });
  R('wisp', () => {
    const w = T(['wisp']); w.step(input());
    const st = w.build.state.wisp; const s = w.enemyShot(st.x, st.y, 0, 0, 5)!;
    w.step(input()); w.step(input());
    expect(s.alive).toBe(false);
  });
  R('spore', () => {
    const w = T(['spore']);
    for (let i = 0; i < 30; i++) w.killEnemy(mkEnemy(w, 'swarmer', 300, 0));
    const n = w.projectiles.items.slice(0, w.projectiles.count).filter(p => p.kind === 4).length;
    expect(n).toBeGreaterThan(3); expect(n).toBeLessThan(20);
  });
  R('tesla', () => {
    const w = T(['tesla']); const e = tough(w); let n = 0;
    for (let i = 0; i < 10; i++) { w.fx.length = 0; w.hitEnemy(e, 1); n += w.fx.filter(f => f.t === 'lightning').length; }
    expect(n).toBe(2);
  });
  R('kinetic', () => {
    const w = T(['kinetic']); const e = tough(w, 'grunt', 400, 0);
    run(w, 160, t => input({ mx: t % 60 < 30 ? 1 : -1 }));
    w.hitEnemy(e, 10); expect(5000 - e.hp).toBeCloseTo(18, 0);
    const b = e.hp; w.hitEnemy(e, 10); expect(b - e.hp).toBeCloseTo(10, 0);
  });
  R('laststand', () => {
    const w = T(['laststand']);
    w.hurtPlayer(9999, 0, 0); expect(w.player.alive).toBe(true); expect(w.player.hp).toBe(1);
    run(w, 130); w.hurtPlayer(9999, 0, 0); expect(w.player.alive).toBe(false);
  });
  R('shrapnel', () => {
    const w = T(['shrapnel']); w.killEnemy(mkEnemy(w, 'grunt', 200, 0));
    expect(w.projectiles.items.slice(0, w.projectiles.count).filter(p => p.kind === 5).length).toBe(6);
  });
  R('plating', () => {
    const w = T(['plating']); w.dropPickup(w.player.x + 30, w.player.y, 0, 1);
    run(w, 60); expect(w.player.barrier).toBe(1); expect(w.build.shards).toBe(1);
  });
  R('hex', () => {
    const w = T(['hex']); const e = tough(w);
    w.hitEnemy(e, 10); expect(5000 - e.hp).toBeCloseTo(20);
    w.hitEnemy(e, 10); expect(5000 - e.hp).toBeCloseTo(30);
  });
  R('prism', () => {
    const w = T(['prism']); const e = tough(w), o = tough(w, 'grunt', 200, -100);
    w.hitEnemy(e, 5);
    expect(w.projectiles.items.slice(0, w.projectiles.count).filter(p => p.kind === 6).length).toBe(2);
    run(w, 30); expect(o.hp).toBeLessThan(5000);
  });
  R('adrenal', () => {
    const w = T(['adrenal']); w.step(input({ mx: 1, dash: true }));
    run(w, 15); const before = w.player.dashRecharge;
    w.killEnemy(mkEnemy(w, 'grunt', 300, 0));
    expect(w.player.speedBuffT).toBeGreaterThan(0); expect(w.player.dashRecharge).toBeLessThan(before - 0.3);
  });
  R('shatter', () => {
    const w = T(['shatter']); const a = mkEnemy(w, 'grunt', 100, 0), b = tough(w, 'grunt', 150, 0);
    w.applyChill(a); w.killEnemy(a);
    expect(b.hp).toBeLessThan(5000); expect(b.chill).toBeGreaterThan(0);
  });
  R('pyre', () => {
    const w = T(['pyre']); const a = mkEnemy(w, 'grunt', 100, 0), b = tough(w, 'grunt', 150, 0); w.player.hp = 50;
    w.applyBurn(a, 5, 3); w.killEnemy(a);
    expect(b.burn).toBeGreaterThan(0); expect(w.player.hp).toBe(51);
  });
  R('reflect', () => {
    const w = T(['reflect']); const s = w.enemyShot(w.player.x + 50, w.player.y, Math.PI, 50, 5)!;
    w.step(input({ my: 1, dash: true }));
    expect(s.team).toBe(0); expect(s.vx).toBeGreaterThan(0);
  });
  it('every relic has a dedicated behaviour test', () => {
    expect(RELICS.map(r => r.id).filter(id => !tested.has(id))).toEqual([]);
  });
});

describe('duo synergies', () => {
  it('defines at least 6 duos and needs two different relics', () => {
    expect(DUOS.length).toBeGreaterThanOrEqual(6);
    expect(RELIC_BY_ID.hex.tags).toEqual(['void', 'crit']);
    expect(duoActive(['hex'], 'void', 'crit')).toBe(false);
    expect(duoActive(['hex', 'storm'], 'void', 'crit')).toBe(true);
    for (const d of DUOS) {
      const a = RELICS.find(r => r.tags.includes(d.tags[0]))!, b = RELICS.find(r => r.tags.includes(d.tags[1]) && r.id !== a.id)!;
      const bd = new Build(); bd.addRelic(a.id); expect(bd.duos.has(d.id) && !duoActive([a.id], d.tags[0], d.tags[1])).toBe(false);
      bd.addRelic(b.id); expect(bd.duos.has(d.id), d.id).toBe(true);
    }
  });
  it('thermal: burn + chill detonate', () => {
    const w = T(['ember', 'cryo']); expect(w.build.duos.has('thermal')).toBe(true);
    const e = tough(w); w.fx.length = 0; w.hitEnemy(e, 1);
    expect(w.fx.some(f => f.t === 'explode')).toBe(true); expect(e.burn).toBe(0); expect(e.chill).toBe(0);
  });
  it('superconductor: lightning jumps further', () => {
    const count = (relics: string[]) => {
      const w = T(relics, 'rifle', 1); const es = [0, 1, 2, 3, 4, 5].map(i => tough(w, 'grunt', 100 + i * 50, 0));
      w.hitEnemy(es[0], 10);
      return es.filter(e => e.hp < 5000).length;
    };
    expect(count(['storm'])).toBe(3); expect(count(['storm', 'frostnova'])).toBe(5);
  });
  it('tempo: first hit after a dash crits', () => {
    const w = T(['phasecloak', 'critmass']); const e = tough(w, 'grunt', 300, 0);
    run(w, 14, t => input({ mx: -1, dash: t === 0 }));
    expect(w.player.tempoT).toBeGreaterThan(0);
    w.fx.length = 0; w.hitEnemy(e, 10); expect(w.fx.some(f => f.t === 'crit')).toBe(true);
    w.fx.length = 0; w.hitEnemy(e, 10); expect(w.fx.some(f => f.t === 'crit')).toBe(false);
  });
  it('horizon: every 8th kill implodes', () => {
    const w = T(['adrenal', 'voidbrand']);
    for (let i = 0; i < 7; i++) w.killEnemy(mkEnemy(w, 'swarmer', 300, 0));
    expect(w.fields.length).toBe(0);
    w.killEnemy(mkEnemy(w, 'swarmer', 300, 0));
    expect(w.fields[0].kind).toBe('gravity'); expect(w.fields[0].dps).toBeGreaterThan(0);
  });
  it('plasma: burn ticks arc lightning', () => {
    const w = T(['ember', 'tesla']); const a = tough(w), b = tough(w, 'grunt', 120, 0);
    let arcs = 0;
    for (let i = 0; i < 30; i++) { w.applyBurn(a, 5, 3); arcs += collect(w, 60).filter(f => f.t === 'lightning').length; }
    expect(arcs).toBeGreaterThan(2); expect(b.hp).toBeLessThan(5000);
  });
  it('bulwark: overheal becomes barrier', () => {
    const w = T(['berserker', 'aegis']); w.healPlayer(10); expect(w.player.barrier).toBe(10);
    w.healPlayer(100); expect(w.player.barrier).toBe(25);
  });
  it('swarm: emits free shards and buffs homing procs', () => {
    const w = T(['echo', 'ricochet']); tough(w, 'grunt', 200, 0);
    run(w, 30);
    const shard = w.projectiles.items.slice(0, w.projectiles.count).find(p => p.kind === 1)!;
    expect(shard).toBeTruthy(); expect(shard.dmg).toBe(18);
  });
  it('nullbrand: crits apply vulnerable', () => {
    const w = T(['voidbrand', 'critmass'], 'rifle', 1); const e = tough(w);
    w.hitEnemy(e, 10); expect(e.vuln).toBeGreaterThan(0);
    const b = e.hp; w.hitEnemy(e, 10); expect(b - e.hp).toBeCloseTo(25);
  });
});

describe('enemy archetypes & telegraphs', () => {
  it('has 12+ distinct spawnable archetypes', () => {
    expect(SPAWNABLE.length).toBeGreaterThanOrEqual(12);
    expect(new Set(SPAWNABLE.map(e => e.ai)).size).toBeGreaterThanOrEqual(10);
  });
  /** returns [tick telegraph appeared, tick player was hurt] */
  function timing(id: string, dx: number, stay = true, max = 400): { tele: number; hurt: number; w: World } {
    const w = T(); const e = mkEnemy(w, id, dx, 0); e.cd = 0;
    let tele = -1, hurt = -1;
    for (let i = 0; i < max && hurt < 0; i++) {
      w.step(stay || tele < 0 ? input() : input({ my: -1 }));
      if (tele < 0 && w.telegraphs.length) tele = i;
      if (w.fx.some(f => f.t === 'hurt')) hurt = i;
    }
    return { tele, hurt, w };
  }
  const frames = (s: number) => Math.round(s * 60);
  it('grunt swipe lands exactly one windup after its telegraph', () => {
    const r = timing('grunt', 40);
    expect(r.tele).toBeGreaterThanOrEqual(0);
    expect(r.hurt - r.tele).toBeGreaterThanOrEqual(frames(ENEMIES.grunt.windup) - 1);
    expect(r.hurt - r.tele).toBeLessThanOrEqual(frames(ENEMIES.grunt.windup) + 1);
  });
  it('walking out of a telegraph avoids the hit', () => {
    // only the first swing counts: the grunt will chase and try again later
    const r = timing('grunt', 40, false, frames(ENEMIES.grunt.windup) + 20);
    expect(r.tele).toBeGreaterThanOrEqual(0); expect(r.hurt).toBe(-1);
  });
  it('charger telegraphs a line, then charges after its windup', () => {
    const w = T(); const e = mkEnemy(w, 'charger', 250, 0); e.cd = 0;
    w.step(input());
    expect(w.telegraphs[0].shape).toBe('line'); expect(e.state).toBe('windup');
    run(w, frames(ENEMIES.charger.windup) - 2); expect(e.state).toBe('windup');
    const x0 = e.x; run(w, 4); expect(e.state).toBe('attack');
    let hurt = false;
    for (let i = 0; i < 40; i++) { w.step(input()); hurt ||= w.fx.some(f => f.t === 'hurt'); }
    expect(e.x).toBeLessThan(x0 - 100); expect(hurt).toBe(true);
  });
  it('bomber fuse: explodes after windup; killing it cancels the blast', () => {
    const r = timing('bomber', 40);
    expect(r.hurt - r.tele).toBeGreaterThanOrEqual(frames(ENEMIES.bomber.windup) - 1);
    expect(r.hurt - r.tele).toBeLessThanOrEqual(frames(ENEMIES.bomber.windup) + 1);
    expect(r.w.aliveCount()).toBe(0);
    const w = T(); const e = mkEnemy(w, 'bomber', 40, 0);
    run(w, 10); expect(w.telegraphs.length).toBe(1);
    w.killEnemy(e); run(w, 60);
    expect(w.player.hp).toBe(w.build.stats.maxHp);
  });
  it('mortar marks the ground for its full windup', () => {
    const r = timing('mortar', 300);
    expect(r.w.stats.hitsTaken).toBe(1);
    expect(r.hurt - r.tele).toBeGreaterThanOrEqual(frames(ENEMIES.mortar.windup) - 1);
    expect(r.hurt - r.tele).toBeLessThanOrEqual(frames(ENEMIES.mortar.windup) + 1);
    expect(timing('mortar', 300, false, frames(ENEMIES.mortar.windup) + 30).hurt).toBe(-1);
  });
  it('sniper beam tracks, then locks before firing', () => {
    const r = timing('sniper', 400);
    expect(r.hurt - r.tele).toBeGreaterThanOrEqual(frames(ENEMIES.sniper.windup) - 1);
    expect(r.hurt - r.tele).toBeLessThanOrEqual(frames(ENEMIES.sniper.windup) + 1);
    // sidestepping during the final lock window dodges it
    const w = T(); const e = mkEnemy(w, 'sniper', 400, 0); e.cd = 0;
    run(w, frames(ENEMIES.sniper.windup) - 14);
    run(w, 30, input({ my: -1 }));
    expect(w.stats.hitsTaken).toBe(0);
  });
  it('gunner fires two 3-way fans after its windup', () => {
    const w = T(); const e = mkEnemy(w, 'gunner', 240, 0); e.cd = 0;
    w.step(input()); expect(e.state).toBe('windup');
    run(w, frames(ENEMIES.gunner.windup) - 3); expect(w.projectiles.count).toBe(0);
    run(w, 5); expect(w.projectiles.count).toBe(3);
    run(w, 12); expect(w.projectiles.count).toBe(6);
  });
  it('bulwark shield blocks frontal shots but not flanks', () => {
    const w = T(); const e = mkEnemy(w, 'shield', 200, 0); e.hp = e.maxHp = 5000; e.facing = Math.PI; w.stun(e, 0);
    e.state = 'recover'; e.timer = 99; // hold facing toward the player
    w.spawnShot(0, e.x - 60, e.y, 0, 600, 10); run(w, 10);
    expect(e.hp).toBe(5000);
    w.spawnShot(0, e.x + 60, e.y, Math.PI, 600, 10); run(w, 10);
    expect(e.hp).toBe(4990);
  });
  it('fabricator builds at most two turrets, which fire bursts', () => {
    const w = T(); const e = mkEnemy(w, 'fabricator', 350, 0); e.cd = 0; e.hp = e.maxHp = 5000;
    w.build.meta.hp = 1e6; w.build.recompute(); w.player.hp = 1e6;
    let maxTurrets = 0, shots = 0;
    for (let i = 0; i < 60 * 30; i++) { w.step(input()); maxTurrets = Math.max(maxTurrets, w.enemies.filter(o => o.def.id === 'turret').length); shots += w.fx.filter(f => f.t === 'shoot').length; }
    expect(maxTurrets).toBe(2); expect(shots).toBeGreaterThan(6);
  });
  it('splitter splits, mender heals, phantom blinks, lasher rings', () => {
    let w = T(); w.killEnemy(mkEnemy(w, 'splitter', 300, 0));
    expect(w.enemies.filter(e => e.alive && e.def.id === 'splitling').length).toBe(2);

    w = T(); const hurt = tough(w, 'grunt', 420, 0); hurt.hp = 100; const m = mkEnemy(w, 'mender', 400, 30); m.cd = 0;
    run(w, frames(ENEMIES.mender.windup) + 5); expect(hurt.hp).toBeGreaterThan(100);

    w = T(); const ph = mkEnemy(w, 'phantom', 400, 0); ph.cd = 0;
    run(w, 40); expect(Math.hypot(ph.x - w.player.x, ph.y - w.player.y)).toBeLessThan(120);
    expect(w.telegraphs.some(t => t.shape === 'cone')).toBe(true);

    w = T(); const la = mkEnemy(w, 'lasher', 200, 0); la.cd = 0;
    let rings = 0;
    for (let i = 0; i < frames(ENEMIES.lasher.windup) + 3; i++) { w.step(input()); rings += w.fx.filter(f => f.t === 'shoot' && f.v === 9).length; }
    expect(rings).toBe(1); expect(w.projectiles.count).toBe(12);
    for (let i = 0; i < 24; i++) { w.step(input()); rings += w.fx.filter(f => f.t === 'shoot' && f.v === 9).length; }
    expect(rings).toBe(2); expect(w.projectiles.count).toBeGreaterThan(12); // some of ring one has already landed
  });
  it('stun cancels a windup and its telegraph', () => {
    const w = T(); const e = mkEnemy(w, 'grunt', 40, 0); e.cd = 0;
    run(w, 5); expect(w.telegraphs.length).toBe(1);
    w.stun(e, 1); run(w, 60);
    expect(w.telegraphs.length).toBe(0); expect(w.player.hp).toBe(w.build.stats.maxHp);
  });
  it('every archetype runs 20s of combat without error', () => {
    for (const d of Object.values(ENEMIES)) {
      const w = T(); w.build.meta.hp = 1e6; w.build.recompute(); w.player.hp = 1e6;
      for (let i = 0; i < 3; i++) { const e = mkEnemy(w, d.id, 150 + i * 40, -100); e.cd = 0; }
      run(w, 1200, t => input({ mx: Math.sin(t / 40), my: Math.cos(t / 50), ax: w.player.x + 100, ay: w.player.y, fire: true }));
      expect(Number.isFinite(w.player.x + w.player.y)).toBe(true);
    }
  });
});
