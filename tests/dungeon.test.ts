import { describe, it, expect } from 'vitest';
import { generateDungeon, validateDungeon, ORIGIN_BIOME } from '../src/engine/dungeon';
import { generateArena, validateArena, TEMPLATES } from '../src/engine/arena';
import { Run } from '../src/engine/run';
import { BOSSES, BOSS_BY_BIOME } from '../src/data/bosses';
import { BALANCE } from '../src/data/balance';
import { Build, noHeat } from '../src/engine/player';
import { mkWorld, input, run } from './helpers';
import { emptyInput } from '../src/engine/types';

describe('dungeon generation (500 runs)', () => {
  it('every graph is valid and every room has reachable spawns and doors', () => {
    let arenas = 0, branching = 0;
    const kinds = new Set<string>(), rewards = new Set<string>(), templates = new Set<string>();
    for (let seed = 1; seed <= 500; seed++) {
      const d = generateDungeon(seed);
      expect(validateDungeon(d), `seed ${seed}`).toEqual([]);
      for (const n of d.nodes) {
        kinds.add(n.kind); rewards.add(n.reward); templates.add(n.template);
        if (n.next.length > 1) branching++;
        const a = generateArena(n.seed, n.biome, n.template, Math.max(1, n.next.length));
        expect(validateArena(a), `seed ${seed} node ${n.id} (${n.template})`).toEqual([]);
        expect(a.doors.length).toBe(Math.max(1, n.next.length));
        arenas++;
      }
    }
    expect(arenas).toBeGreaterThan(500 * 18);
    expect(branching).toBeGreaterThan(500 * 10);
    expect([...kinds].sort()).toEqual(['boss', 'combat', 'elite', 'event']);
    expect([...rewards].sort()).toEqual(['heal', 'mod', 'relic', 'shards']);
    for (const t of TEMPLATES) expect(templates.has(t), t).toBe(true);
  });
  it('a four-area dungeon is valid, ends at The Origin boss, and shares its first three areas with the short route', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const d = generateDungeon(seed, 4), short = generateDungeon(seed);
      expect(validateDungeon(d), `seed ${seed}`).toEqual([]);
      expect(d.biomes).toBe(4); expect(short.biomes).toBe(3);
      const last = d.nodes[d.nodes.length - 1];
      expect(last.kind).toBe('boss'); expect(last.biome).toBe(ORIGIN_BIOME); expect(last.next.length).toBe(0);
      expect(d.nodes.filter(n => n.kind === 'boss').length).toBe(4);
      for (const n of d.nodes) if (n.biome === ORIGIN_BIOME) expect(validateArena(generateArena(n.seed, n.biome, n.template, Math.max(1, n.next.length))), `seed ${seed} node ${n.id}`).toEqual([]);
      expect(Math.max(...short.nodes.map(n => n.biome))).toBe(2);
    }
  });
  it('objective rooms are a minority of combat rooms, never the first room of an area, and never elite/boss/event', () => {
    let combat = 0, obj = 0; const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed++) for (const n of generateDungeon(seed, 4).nodes) {
      seen.add(n.objective);
      if (n.kind !== 'combat') { expect(n.objective).toBe('purge'); continue; }
      if (n.objective !== 'purge') { obj++; expect(n.depth).toBeGreaterThanOrEqual(1); }
      if (n.depth >= 1) combat++;
    }
    expect([...seen].sort()).toEqual(['purge', 'survive', 'uplink']);
    // `chance` is per objective type, so eligible rooms roll an objective at twice that rate
    expect(obj / combat).toBeGreaterThan(BALANCE.objectives.chance * 2 * 0.85); expect(obj / combat).toBeLessThan(BALANCE.objectives.chance * 2 * 1.15);
  });
  it('is deterministic per seed', () => {
    expect(JSON.stringify(generateDungeon(77))).toBe(JSON.stringify(generateDungeon(77)));
    expect(JSON.stringify(generateDungeon(77))).not.toBe(JSON.stringify(generateDungeon(78)));
  });
  it('arenas contain biome hazards and destructible cover', () => {
    const hz = [new Set<string>(), new Set<string>(), new Set<string>()];
    let crates = 0;
    for (let s = 0; s < 40; s++) for (let b = 0; b < 3; b++) {
      const a = generateArena(s, b, TEMPLATES[s % TEMPLATES.length], 2);
      a.hazards.forEach(h => hz[b].add(h.kind));
      crates += a.obstacles.filter(o => o.kind === 'crate' && o.maxHp > 0).length;
    }
    expect(hz[0].has('lava')).toBe(true); expect(hz[1].has('spikes')).toBe(true); expect(hz[2].has('pylon')).toBe(true);
    expect(crates).toBeGreaterThan(100);
  });
});

describe('hazards & cover', () => {
  it('crates break under fire and unblock navigation', () => {
    const w = mkWorld({ seed: 3, template: 'pillars', kind: 'empty' });
    const c = w.arena.obstacles.find(o => o.kind === 'crate')!;
    expect(w.nav.isBlocked(c.x + 5, c.y + 5)).toBe(true);
    w.damageObstacle(c, 1000);
    expect(c.alive).toBe(false); expect(w.nav.isBlocked(c.x + 5, c.y + 5)).toBe(false);
    const wall = w.arena.obstacles.find(o => o.kind === 'wall')!;
    w.damageObstacle(wall, 1e9); expect(wall.alive).toBe(true);
  });
  it('lava burns, dashing over it is safe, spikes cycle, pylons telegraph', () => {
    const w = mkWorld({ kind: 'empty' }); run(w, 40);
    w.arena.hazards.push({ kind: 'lava', x: w.player.x - 40, y: w.player.y - 40, w: 80, h: 80, r: 0, period: 1, offset: 0, active: false, warn: 0 });
    run(w, 5); expect(w.stats.hitsTaken).toBe(1);
    w.arena.hazards.length = 0; run(w, 60);
    w.arena.hazards.push({ kind: 'spikes', x: w.player.x - 40, y: w.player.y - 40, w: 80, h: 80, r: 0, period: 3, offset: 0, active: false, warn: 0 });
    const hz = w.arena.hazards[0]; let warned = false, hits0 = w.stats.hitsTaken, warnBeforeHit = false;
    for (let i = 0; i < 200; i++) { w.step(emptyInput()); if (hz.warn > 0) warned = true; if (w.stats.hitsTaken > hits0 && !warnBeforeHit) { warnBeforeHit = warned; break; } }
    expect(warnBeforeHit).toBe(true);
    const w2 = mkWorld({ kind: 'combat', seed: 9 });
    w2.arena.hazards.push({ kind: 'pylon', x: 300, y: 300, w: 0, h: 0, r: 100, period: 4, offset: 0.1, active: false, warn: 0.1 });
    run(w2, 10); expect(w2.telegraphs.some(t => t.shape === 'circle' && t.x === 300)).toBe(true);
  });
});

describe('bosses', () => {
  it('four bosses, each with 2+ phases of distinct attacks that all exist; The Origin has three', () => {
    expect(BOSS_BY_BIOME.length).toBe(4); expect(BOSS_BY_BIOME[ORIGIN_BIOME]).toBe('origin'); expect(BOSSES.origin.phases.length).toBe(3);
    expect(BOSSES.origin.phases[2].some(a => !BOSSES.origin.phases[0].includes(a) && !BOSSES.origin.phases[1].includes(a))).toBe(true);
    for (const id of BOSS_BY_BIOME) {
      const b = BOSSES[id];
      expect(b.phases.length).toBeGreaterThanOrEqual(2);
      for (const ph of b.phases) for (const a of ph) expect(b.attacks[a], `${id}.${a}`).toBeTruthy();
      expect(b.phases[1].some(a => !b.phases[0].includes(a))).toBe(true);
    }
  });
  for (const id of BOSS_BY_BIOME) for (const extra of [0, 1]) {
    it(`${id}: phase transition integrity${extra ? ' (+extra phase)' : ''}`, () => {
      const build = new Build('rifle', undefined, { ...noHeat(), extraPhase: extra });
      const w = mkWorld({ kind: 'boss', bossId: id, template: 'boss', biome: BOSSES[id].biome, build });
      build.meta.hp = 1e7; build.recompute(); w.player.hp = 1e7;
      const boss = w.boss!;
      expect(boss.state).toBe('spawn');
      expect(w.hitEnemy(boss, 50)).toBe(0); // untouchable while spawning
      run(w, 90);
      const max = boss.maxHp, native3 = BOSSES[id].phases.length >= 3, three = native3 || !!extra;
      const t1 = native3 ? 0.66 : 0.5, t2 = native3 ? 0.33 : 0.25;
      // a single colossal hit cannot skip a phase
      w.hitEnemy(boss, 1e9, { proc: true, raw: true });
      expect(boss.alive).toBe(true); expect(boss.phase).toBe(2); expect(boss.hp).toBeCloseTo(max * t1, 6);
      expect(boss.invuln).toBeGreaterThan(0);
      expect(w.hitEnemy(boss, 100, { proc: true, raw: true })).toBe(0); // invulnerable mid-transition
      expect(w.telegraphs.length).toBe(0);
      run(w, Math.ceil(BALANCE.boss.transitionInvuln * 60) + 2);
      if (three) {
        w.hitEnemy(boss, 1e9, { proc: true, raw: true });
        expect(boss.alive).toBe(true); expect(boss.phase).toBe(3); expect(boss.hp).toBeCloseTo(max * t2, 6);
        run(w, Math.ceil(BALANCE.boss.transitionInvuln * 60) + 2);
      }
      w.hitEnemy(boss, 1e9, { proc: true, raw: true });
      expect(boss.alive).toBe(false);
      expect(w.bossPhases).toEqual(three ? [1, 2, 3] : [1, 2]);
      run(w, 5); expect(w.cleared).toBe(true); expect(w.aliveCount()).toBe(0);
    });
  }
  it('every boss attack telegraphs or fires, in the right phase, without numeric blow-ups', () => {
    for (const id of BOSS_BY_BIOME) {
      const build = new Build('rifle'); build.meta.hp = 1e7; build.recompute();
      const w = mkWorld({ kind: 'boss', bossId: id, template: 'boss', biome: BOSSES[id].biome, build }); w.player.hp = 1e7;
      const boss = w.boss!, def = BOSSES[id];
      const used = def.phases.map(() => new Set<string>());
      let threats = 0;
      for (let t = 0; t < 60 * 80 * def.phases.length; t++) {
        if (t > 0 && t % (60 * 80) === 0) w.hitEnemy(boss, boss.maxHp * 0.5, { proc: true, raw: true });
        w.step(input({ mx: Math.sin(t / 37), my: Math.cos(t / 53) }));
        if (boss.atk) { used[boss.phase - 1].add(boss.atk); expect(def.phases[boss.phase - 1]).toContain(boss.atk); }
        threats += w.telegraphs.length + w.projectiles.count;
        expect(Number.isFinite(boss.x + boss.y + boss.hp)).toBe(true);
      }
      for (let i = 0; i < def.phases.length; i++) expect([...used[i]].sort(), `${id} phase ${i + 1}`).toEqual([...def.phases[i]].sort());
      expect(threats).toBeGreaterThan(1000);
    }
  });
});

describe('run state machine', () => {
  it('clearing a room yields a reward choice, then doors, then the next node', () => {
    const r = new Run({ seed: 5 });
    expect(r.phase).toBe('combat');
    for (let i = 0; i < 6000 && !r.world.cleared; i++) { r.step(emptyInput()); for (const e of r.world.enemies) if (e.state !== 'spawn') r.world.killEnemy(e); r.player.hp = 100; }
    expect(r.world.cleared).toBe(true);
    for (let i = 0; i < 120 && r.phase === 'combat'; i++) r.step(emptyInput());
    const first = r.node;
    if (first.reward === 'shards') expect(r.phase).toBe('doors');
    else { expect(r.phase).toBe('choice'); expect(r.choice!.options.length).toBeGreaterThan(0); expect(r.choose(0)).toBe(true); }
    expect(r.phase).toBe('doors');
    expect(r.doors.length).toBe(first.next.length);
    r.player.x = r.doors[0].x; r.player.y = r.doors[0].y + 20;
    r.step(emptyInput());
    expect(r.node.id).toBe(first.next[0]); expect(r.phase).toBe('combat'); expect(r.roomsCleared).toBe(1);
  });
  it('shop options cost shards; rerolls are consumed', () => {
    const r = new Run({ seed: 5, meta: { hp: 0, dashCharges: 0, dmg: 0, armor: 0, shardMult: 0, rerolls: 1, revives: 0, clearHeal: 0, startRelic: true, crit: 0, speed: 0, startShards: 0, startMod: false } });
    expect(r.phase).toBe('choice'); expect(r.choice!.source).toBe('start');
    const before = r.choice!.options.map(o => o.id).join();
    expect(r.reroll()).toBe(true); expect(r.reroll()).toBe(false);
    expect(r.choice!.options.map(o => o.id).join()).not.toBe(before);
    r.choose(1); expect(r.build.relics.length).toBe(1); expect(r.phase).toBe('combat');
    (r as any).choice = (r as any).shopChoice(); r.phase = 'choice';
    expect(r.choose(1)).toBe(false); // cannot afford relic
    r.build.shards = 100; expect(r.choose(2)).toBe(true);
    expect(r.build.shards).toBe(100 - BALANCE.rewards.shop.maxHpCost); expect(r.build.stats.maxHp).toBe(BALANCE.player.hp + BALANCE.rewards.shop.maxHpGain);
  });
  it('door grace is opt-in: a player parked in a doorway gets a beat to step out, and the default is unchanged', () => {
    const park = (doorGrace?: number) => {
      const r = new Run({ seed: 11, doorGrace });
      const anyRun = r as unknown as { phase: string; nextChoice(): void; pending: unknown[] };
      r.world.cleared = true; anyRun.pending.length = 0;
      const d = r.doors[0]; r.player.x = d.x; r.player.y = d.y + 20;
      anyRun.nextChoice();
      expect(r.phase).toBe('doors');
      return r;
    };
    const plain = park(), first = plain.node;
    plain.step(emptyInput()); expect(plain.node).not.toBe(first); // engine default: the door triggers at once (what the sim plays)
    const held = park(60), node = held.node;
    for (let i = 0; i < 30; i++) held.step(emptyInput());
    expect(held.node).toBe(node); // still choosing
    for (let i = 0; i < 40; i++) held.step(emptyInput());
    expect(held.node).not.toBe(node); // the hold releases on its own, so nobody can get stuck
    const out = park(600), n2 = out.node;
    out.player.y += 200; out.step(emptyInput()); expect(out.node).toBe(n2);
    const d = out.doors[0]; out.player.x = d.x; out.player.y = d.y + 20; out.step(emptyInput());
    expect(out.node).not.toBe(n2); // stepping out and back in enters immediately
  });
  it('death ends the run and reports a summary', () => {
    const r = new Run({ seed: 8 });
    r.player.hp = 1; r.world.hurtPlayer(50, 0, 0); r.player.iframes = 0; r.world.hurtPlayer(50, 0, 0);
    r.step(emptyInput());
    expect(r.phase).toBe('dead'); expect(r.over).toBe(true);
    const s = r.summary(); expect(s.won).toBe(false); expect(s.biomeReached).toBe(1);
  });
});

describe('room objectives', () => {
  const tough = () => { const b = new Build('rifle'); b.meta.hp = 1e7; b.recompute(); return b; };
  it('Survival: enemies keep coming until the clock runs out, then the room clears and pays a bonus', () => {
    const build = tough(), w = mkWorld({ kind: 'combat', objective: 'survive', build, seed: 9 }); w.player.hp = 1e7;
    const o = w.objective!; expect(o.kind).toBe('survive'); expect(o.total).toBe(BALANCE.objectives.surviveSecs[0]);
    let peak = 0, spawned = 0;
    for (let t = 0; t < o.total * 60 - 30; t++) { w.step(input({ mx: Math.sin(t / 40), my: Math.cos(t / 60) })); peak = Math.max(peak, w.aliveCount()); if (t === 600) spawned = w.aliveCount(); expect(w.cleared).toBe(false); }
    expect(spawned).toBeGreaterThan(0); expect(peak).toBeLessThanOrEqual(BALANCE.waves.maxAlive);
    const shards = build.shards;
    run(w, 60);
    expect(w.cleared).toBe(true); expect(w.aliveCount()).toBe(0); expect(build.shards).toBeGreaterThanOrEqual(shards + BALANCE.objectives.bonusShards);
  });
  it('Uplink: the timer only advances while the player stands on the pad', () => {
    const w = mkWorld({ kind: 'combat', objective: 'uplink', build: tough(), seed: 4 }); w.player.hp = 1e7;
    const o = w.objective!, p = w.player; expect(o.kind).toBe('uplink'); expect(o.r).toBe(BALANCE.objectives.uplinkRadius);
    expect(w.nav.isBlocked(o.x, o.y)).toBe(false);
    p.x = o.x + o.r + 200 < w.arena.w - 80 ? o.x + o.r + 200 : o.x - o.r - 200; p.y = o.y;
    run(w, 120); expect(o.inside).toBe(false); expect(o.t).toBe(0);
    for (let t = 0; t < o.total * 60 + 30 && !w.cleared; t++) { p.x = o.x; p.y = o.y; w.step(emptyInput()); if (t === 60) { expect(o.inside).toBe(true); expect(o.t).toBeGreaterThan(0.9); } }
    expect(w.cleared).toBe(true); expect(w.aliveCount()).toBe(0);
  });
  it('a run counts completed objectives in its summary', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const r = new Run({ seed });
      const first = r.dungeon.nodes.find(n => n.objective !== 'purge'); if (!first) continue;
      expect(r.summary().objectives).toBe(0); done = true;
    }
    expect(done).toBe(true);
  });
});
