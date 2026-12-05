import { describe, it, expect } from 'vitest';
import * as M from '../src/engine/meta';
import { UPGRADES, HEAT } from '../src/data/metaUpgrades';
import { FEATS, FEAT_BY_ID, RELIC_LOCKS } from '../src/data/feats';
import { RELICS } from '../src/data/relics';
import { WEAPONS } from '../src/data/weapons';
import { Run } from '../src/engine/run';
import { BALANCE } from '../src/data/balance';
import type { RunSummary } from '../src/engine/run';

const mem = (init: Record<string, string> = {}): M.StorageLike & { data: Record<string, string> } => ({
  data: init, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; },
});
const summary = (o: Partial<RunSummary> = {}): RunSummary => ({ seed: 1, weapon: 'rifle', won: false, biomeReached: 1, roomsCleared: 3, bossesKilled: 0, kills: 20, shards: 55, relics: ['ember'], duos: [], mods: [], seconds: 200, heat: 0, dmgDealt: 1, dmgTaken: 1, origin: false, objectives: 0, elitesCleared: 0, hitsTaken: 60, ...o });

describe('persistence', () => {
  it('round-trips through storage', () => {
    const st = mem(), s = M.defaultSave();
    s.shards = 500; M.buyUpgrade(s, 'vitality'); M.unlockWeapon(s, 'blade'); M.selectWeapon(s, 'blade'); M.applyRun(s, summary({ won: true }));
    expect(M.persist(st, s)).toBe(true);
    expect(M.loadSave(st)).toEqual(s);
  });
  it('falls back to a fresh save on corruption', () => {
    expect(M.loadSave(mem())).toEqual(M.defaultSave());
    expect(M.loadSave(mem({ [M.SAVE_KEY]: '{not json' }))).toEqual(M.defaultSave());
    expect(M.loadSave(mem({ [M.SAVE_KEY]: 'null' }))).toEqual(M.defaultSave());
    expect(M.loadSave(mem({ [M.SAVE_KEY]: '[1,2,3]' }))).toEqual(M.defaultSave());
    const throwing: M.StorageLike = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
    expect(M.loadSave(throwing)).toEqual(M.defaultSave());
    expect(M.persist(throwing, M.defaultSave())).toBe(false);
  });
  it('sanitises hostile or partial data field by field', () => {
    const s = M.sanitize({
      shards: -50, totalShards: 'lots', upgrades: { vitality: 99, bogus: 3, power: -2, plating: 1.9 }, weapons: ['lance', 'railgun', 7, 'lance'],
      selectedWeapon: 'drones', heat: { speed: 3 }, heatUnlocked: false, codex: { relics: ['ember', 'nope', 'ember'], duos: ['thermal', 'x'] },
      history: [{ weapon: 'blade', won: true, shards: 1e99, relics: ['hex', 'zzz'] }, 'junk', null], stats: { runs: NaN, wins: 2 }, settings: { master: 7, muted: 'yes' },
    });
    expect(s.shards).toBe(0);
    expect(s.upgrades).toEqual({ vitality: 8, plating: 1 });
    expect(s.weapons).toEqual(['rifle', 'lance']);
    expect(s.selectedWeapon).toBe('rifle'); // drones not owned
    expect(s.heat.speed).toBe(0); // heat locked
    expect(s.codex).toEqual({ relics: ['ember'], duos: ['thermal'] });
    expect(s.history.length).toBe(1); expect(s.history[0].relics).toEqual(['hex']); expect(s.history[0].shards).toBe(1e9);
    expect(s.stats.runs).toBe(0); expect(s.stats.wins).toBe(2);
    expect(s.settings.master).toBe(1); expect(s.settings.muted).toBe(false);
  });
  it('export/import string survives a round trip and rejects tampering', () => {
    const s = M.defaultSave(); s.shards = 321; s.upgrades.power = 2;
    const str = M.exportSave(s);
    expect(str.startsWith('RV1.')).toBe(true);
    expect(M.importSave(str)).toEqual(s);
    expect(M.importSave('  ' + str + '\n')).toEqual(s);
    const parts = str.split('.');
    expect(M.importSave(`${parts[0]}.${parts[1]}.${parts[2].slice(0, -4)}AAAA`)).toBeNull();
    expect(M.importSave('garbage')).toBeNull(); expect(M.importSave('')).toBeNull(); expect(M.importSave('RV1.x.!!!')).toBeNull();
  });
});

describe('upgrade economy', () => {
  it('costs follow the table rank by rank and stop at max', () => {
    for (const u of UPGRADES) {
      const s = M.defaultSave(); s.shards = 1e6; let spent = 0;
      for (let r = 0; r < u.costs.length; r++) { const c = M.forgePrice(u.costs, r); expect(M.upgradeCost(s, u.id)).toBe(c); expect(M.buyUpgrade(s, u.id)).toBe(true); spent += c; }
      expect(s.shards).toBe(1e6 - spent); expect(M.upgradeCost(s, u.id)).toBeNull(); expect(M.buyUpgrade(s, u.id)).toBe(false);
      for (let r = 1; r < u.costs.length; r++) expect(M.forgePrice(u.costs, r)).toBeGreaterThan(M.forgePrice(u.costs, r - 1));
      for (let r = 0; r < u.costs.length; r++) { expect(M.forgePrice(u.costs, r) % 5).toBe(0); expect(M.forgePrice(u.costs, r)).toBeGreaterThanOrEqual(u.costs[r]); }
    }
    expect(M.upgradeCost(M.defaultSave(), 'nope')).toBeNull();
  });
  it('refuses purchases you cannot afford, exactly at the boundary', () => {
    const s = M.defaultSave(), c = M.upgradeCost(s, 'vitality')!; s.shards = c - 1;
    expect(M.buyUpgrade(s, 'vitality')).toBe(false); expect(s.shards).toBe(c - 1);
    s.shards = c; expect(M.buyUpgrade(s, 'vitality')).toBe(true); expect(s.shards).toBe(0);
  });
  it('upgrades become run bonuses', () => {
    const s = M.defaultSave(); s.shards = 1e6;
    for (const u of UPGRADES) while (M.buyUpgrade(s, u.id));
    const m = M.metaBonuses(s);
    expect(m.hp).toBe(64); expect(m.dmg).toBeCloseTo(0.4); expect(m.armor).toBeCloseTo(0.25); expect(m.shardMult).toBeCloseTo(0.5); expect(m.clearHeal).toBeCloseTo(0.1);
    expect(m.crit).toBeCloseTo(0.1); expect(m.speed).toBeCloseTo(0.09); expect(m.startShards).toBe(45);
    expect({ d: m.dashCharges, r: m.rerolls, s: m.startRelic, v: m.revives, k: m.startMod }).toEqual({ d: 1, r: 3, s: true, v: 1, k: true });
    const r = new Run({ seed: 1, meta: m });
    expect(r.build.stats.maxHp).toBe(BALANCE.player.hp + 64); expect(r.build.shards).toBe(45); expect(r.player.dashCharges).toBe(2); expect(r.rerolls).toBe(3); expect(r.player.revives).toBe(1);
    expect(r.phase).toBe('choice');
  });
  it('the 50% fixture owns about half the tree', () => {
    const s = M.upgradedSave(0.5);
    const spent = UPGRADES.reduce((a, u) => a + u.costs.slice(0, s.upgrades[u.id] ?? 0).reduce((x, y) => x + y, 0), 0);
    const ranks = UPGRADES.reduce((a, u) => a + (s.upgrades[u.id] ?? 0), 0), max = UPGRADES.reduce((a, u) => a + u.costs.length, 0);
    expect(ranks / max).toBeGreaterThan(0.4); expect(ranks / max).toBeLessThan(0.6);
    expect(spent).toBeLessThan(M.totalUpgradeCost());
    expect(s.weapons.length).toBe(4);
  });
});

describe('unlock state transitions', () => {
  it('weapons: locked -> unlocked -> selectable', () => {
    const s = M.defaultSave();
    expect(M.selectWeapon(s, 'blade')).toBe(false);
    expect(M.unlockWeapon(s, 'blade')).toBe(false);
    s.shards = WEAPONS.blade.unlockCost;
    expect(M.unlockWeapon(s, 'blade')).toBe(true); expect(s.shards).toBe(0);
    expect(M.unlockWeapon(s, 'blade')).toBe(false); // already owned
    expect(M.selectWeapon(s, 'blade')).toBe(true); expect(s.selectedWeapon).toBe('blade');
    expect(M.unlockWeapon(s, 'nonexistent')).toBe(false);
  });
  it('heat stays locked until the first clear, then clamps to rank limits', () => {
    const s = M.defaultSave();
    expect(M.setHeat(s, 'speed', 1)).toBe(false);
    expect(M.applyRun(s, summary()).heatJustUnlocked).toBe(false); expect(s.heatUnlocked).toBe(false);
    expect(M.applyRun(s, summary({ won: true, biomeReached: 3, seconds: 700 })).heatJustUnlocked).toBe(true);
    expect(M.applyRun(s, summary({ won: true, seconds: 900, heat: 3 })).heatJustUnlocked).toBe(false);
    expect(s.stats).toMatchObject({ runs: 3, wins: 2, bestBiome: 3, fastestWin: 700 }); expect(s.bestHeatCleared).toBe(3);
    for (const h of HEAT) { expect(M.setHeat(s, h.id, h.max)).toBe(true); expect(M.setHeat(s, h.id, h.max + 1)).toBe(false); expect(M.setHeat(s, h.id, -1)).toBe(false); expect(M.setHeat(s, h.id, 0.5)).toBe(false); }
    expect(M.heatPoints(s.heat)).toBe(15);
  });
  it('runs bank shards, extend the codex and cap history at 20', () => {
    const s = M.defaultSave();
    const r = M.applyRun(s, summary({ relics: ['ember', 'cryo'], duos: ['thermal'] }), ['hex', 'ember']);
    expect(r.newRelics).toEqual(['ember', 'cryo', 'hex']); expect(s.codex.duos).toEqual(['thermal']);
    expect(r.newFeats).toEqual(['duo']); expect(s.shards).toBe(55 + FEAT_BY_ID.duo.shards);
    expect(M.applyRun(s, summary({ relics: ['ember'] })).newRelics).toEqual([]);
    for (let i = 0; i < 30; i++) M.applyRun(s, summary({ seed: i }));
    expect(s.history.length).toBe(20); expect(s.history[0].seed).toBe(29);
    expect(s.totalShards).toBe(55 * 32 + s.feats.reduce((x, id) => x + FEAT_BY_ID[id].shards, 0)); expect(s.feats).toContain('runs30');
  });
  it('heat raises the shard multiplier of a run', () => {
    const base = new Run({ seed: 3 }), hot = new Run({ seed: 3, heat: { speed: 2, hp: 0, dmg: 0, healing: 0, elites: 0, extraPhase: 1 } });
    base.build.shards = hot.build.shards = 100;
    expect(base.shardsEarned()).toBe(100);
    expect(hot.shardsEarned()).toBe(Math.floor(100 * (1 + 4 * BALANCE.heat.shardPerPoint)));
    expect(hot.world.enemySpeed).toBeGreaterThan(base.world.enemySpeed);
  });
});

describe('campaign: seals, The Origin, feats', () => {
  const win = (weapon: string, heat = 0, o: Partial<RunSummary> = {}) => summary({ won: true, weapon, heat, biomeReached: 3, bossesKilled: 3, seconds: 900, ...o });
  it('a Seal breaks only on a clear with an unsealed weapon at the required Heat', () => {
    const s = M.defaultSave(), H = BALANCE.sealHeat;
    expect(M.sealHeat(s)).toBe(H[0]);
    expect(M.applyRun(s, summary({ weapon: 'rifle' })).sealBroken).toBeNull(); // a loss breaks nothing
    expect(M.applyRun(s, win('rifle')).sealBroken).toBe('rifle');
    expect(M.sealHeat(s)).toBe(H[1]);
    expect(M.applyRun(s, win('rifle', 99)).sealBroken).toBeNull(); // same weapon again
    expect(M.applyRun(s, win('blade', H[1] - 1)).sealBroken).toBeNull(); // not hot enough
    expect(M.applyRun(s, win('railgun', 99)).sealBroken).toBeNull(); // unknown weapon
    expect(M.applyRun(s, win('blade', H[1])).sealBroken).toBe('blade');
    expect(s.feats).toContain('seal2');
    expect(M.originUnlocked(s)).toBe(false); expect(M.runOptions({ ...s, originRun: true }).origin).toBe(false);
    expect(M.applyRun(s, win('lance', H[2])).originJustUnlocked).toBe(false);
    const last = M.applyRun(s, win('drones', H[3]));
    expect(last.sealBroken).toBe('drones'); expect(last.originJustUnlocked).toBe(true); expect(last.newFeats).toContain('seal4');
    expect(s.seals).toEqual(['rifle', 'blade', 'lance', 'drones']); expect(M.originUnlocked(s)).toBe(true);
    s.originRun = true; expect(M.runOptions(s).origin).toBe(true);
    s.originRun = false; expect(M.runOptions(s).origin).toBe(false);
  });
  it('the game is beaten by a clear that includes The Origin, once', () => {
    const s = M.defaultSave();
    expect(M.applyRun(s, win('rifle')).gameJustBeaten).toBe(false); expect(M.gameBeaten(s)).toBe(false);
    const a = M.applyRun(s, win('rifle', 0, { origin: true, biomeReached: 4, bossesKilled: 4 }));
    expect(a.gameJustBeaten).toBe(true); expect(a.newFeats).toContain('origin'); expect(M.gameBeaten(s)).toBe(true);
    expect(M.applyRun(s, win('rifle', 0, { origin: true })).gameJustBeaten).toBe(false); expect(s.stats.originClears).toBe(2);
    // dying inside The Origin is not an ending
    const d = M.defaultSave(); M.applyRun(d, summary({ origin: true, biomeReached: 4, bossesKilled: 3 })); expect(M.gameBeaten(d)).toBe(false); expect(d.feats).not.toContain('origin');
  });
  it('feat table is consistent and every locked relic has exactly one feat', () => {
    expect(new Set(FEATS.map(f => f.id)).size).toBe(FEATS.length);
    const locked = FEATS.filter(f => f.relic).map(f => f.relic!);
    expect(new Set(locked).size).toBe(locked.length); expect(Object.keys(RELIC_LOCKS).sort()).toEqual([...locked].sort());
    for (const id of locked) { expect(RELICS.some(r => r.id === id), id).toBe(true); expect(FEAT_BY_ID[RELIC_LOCKS[id]].relic).toBe(id); }
    for (const f of FEATS) { expect(f.shards).toBeGreaterThan(0); expect(f.name.length * f.desc.length).toBeGreaterThan(0); }
  });
  it('feats pay once, unlock relics into the pool, and cumulative feats use save totals', () => {
    const s = M.defaultSave(), n0 = M.relicPool(s).length;
    expect(n0).toBe(RELICS.length - Object.keys(RELIC_LOCKS).length); expect(M.relicPool(s)).not.toContain('prism');
    const a = M.applyRun(s, summary({ bossesKilled: 1, shards: 0 }));
    expect(a.newFeats).toEqual(['warden']); expect(s.shards).toBe(FEAT_BY_ID.warden.shards); expect(M.relicPool(s)).toContain('prism'); expect(M.relicPool(s).length).toBe(n0 + 1);
    expect(M.applyRun(s, summary({ bossesKilled: 1, shards: 0 })).newFeats).toEqual([]); expect(s.shards).toBe(FEAT_BY_ID.warden.shards);
    for (let i = 0; i < 4; i++) M.applyRun(s, summary({ objectives: 2, elitesCleared: 3, kills: 250 }));
    expect(s.feats).not.toContain('objectives');
    const b = M.applyRun(s, summary({ objectives: 2, elitesCleared: 0, kills: 0 }));
    expect(b.newFeats).toContain('objectives'); expect(s.feats).toEqual(expect.arrayContaining(['elites', 'kills1k'])); expect(M.relicPool(s)).toEqual(expect.arrayContaining(['wisp', 'voidbrand']));
    const pool = M.relicPool(M.upgradedSave(1)); expect(pool.length).toBe(RELICS.length);
  });
  it('a run only drafts relics from its pool', () => {
    const pool = ['ember', 'cryo', 'hex', 'prism'];
    for (let seed = 1; seed <= 30; seed++) {
      const r = new Run({ seed, relicPool: pool, meta: M.metaBonuses(Object.assign(M.defaultSave(), { upgrades: { startrelic: 1 } })) });
      expect(r.phase).toBe('choice');
      for (const o of r.choice!.options) expect(pool).toContain(o.id);
    }
  });
  it('Heirloom Cache and Prototype Kit queue two start-of-run drafts before the first fight', () => {
    const s = Object.assign(M.defaultSave(), { upgrades: { startrelic: 1, modkit: 1, stipend: 2 } });
    const r = new Run({ seed: 5, ...M.runOptions(s) });
    expect(r.build.shards).toBe(30);
    expect(r.phase).toBe('choice'); expect(r.choice!.source).toBe('start'); expect(r.choice!.options[0].kind).toBe('relic');
    expect(r.choose(0)).toBe(true);
    expect(r.phase).toBe('choice'); expect(r.choice!.title).toBe('Prototype Kit'); expect(r.choice!.source).toBe('start');
    expect(r.choose(0)).toBe(true);
    expect(r.phase).toBe('combat'); expect(r.build.relics.length).toBe(1); expect(r.build.mods.length).toBe(1); expect(r.roomsCleared).toBe(0);
  });
  it('new save fields survive a round trip and hostile values are scrubbed', () => {
    const s = M.defaultSave(); s.seals = ['rifle', 'blade']; s.feats = ['warden', 'clear']; s.originRun = false; s.stats.originClears = 1; s.stats.objectives = 7;
    const st = mem(); M.persist(st, s); expect(M.loadSave(st)).toEqual(s);
    const h = M.sanitize({ seals: ['rifle', 'rifle', 'railgun', 3], feats: ['warden', 'nope', 'warden', null], originRun: 'yes', stats: { originClears: -4, objectives: 'many', elites: 2.5 } });
    expect(h.seals).toEqual(['rifle']); expect(h.feats).toEqual(['warden']); expect(typeof h.originRun).toBe('boolean');
    expect(h.stats.originClears).toBe(0); expect(h.stats.objectives).toBe(0); expect(Number.isInteger(h.stats.elites)).toBe(true);
  });
  it('counted feats report progress that agrees with their check', () => {
    const s = M.defaultSave();
    for (const f of FEATS) if (f.progress) { const [n, N] = f.progress(s); expect(N, f.id).toBeGreaterThan(0); expect(n, f.id).toBeLessThan(N); expect(f.check(s, summary()), f.id).toBe(false); }
    // each counted feat: one short of its target fails, the target itself passes, and progress tracks both
    const fill = (k: number): typeof s => {
      const x = M.defaultSave(), w = ['rifle', 'blade', 'lance', 'drones'];
      x.seals = w.slice(0, Math.min(4, k)); x.weapons = w.slice(0, Math.max(1, Math.min(4, k))); x.codex.relics = RELICS.slice(0, k).map(r => r.id);
      x.stats.objectives = x.stats.elites = x.stats.runs = x.stats.kills = x.stats.bosses = k;
      return x;
    };
    for (const f of FEATS) if (f.progress) {
      const N = f.progress(s)[1], lo = fill(N - 1), hi = fill(N);
      expect(f.progress(lo), f.id).toEqual([N - 1, N]); expect(f.check(lo, summary()), f.id).toBe(false);
      expect(f.progress(hi), f.id).toEqual([N, N]); expect(f.check(hi, summary()), f.id).toBe(true);
    }
    expect(FEAT_BY_ID.codexAll.progress!(s)[1]).toBe(RELICS.length);
  });
  it('display settings persist and default sensibly on older saves', () => {
    const d = M.defaultSave(); expect(d.settings.lighting).toBe(true); expect(d.settings.seenIntro).toBe(false);
    const old = M.sanitize({ settings: { master: 0.4 } }); expect(old.settings.lighting).toBe(true); expect(old.settings.seenIntro).toBe(false); expect(old.settings.master).toBe(0.4);
    d.settings.lighting = false; d.settings.seenIntro = true;
    const st = mem(); M.persist(st, d); expect(M.loadSave(st).settings).toEqual(d.settings);
  });
  it('forge prices rise with rank and the whole tree costs several clears', () => {
    const c = [40, 60, 80];
    expect(M.forgePrice(c, 0)).toBe(Math.round(40 * BALANCE.forgeCost.base / 5) * 5);
    expect(M.forgePrice(c, 2) / c[2]).toBeGreaterThan(M.forgePrice(c, 0) / c[0]);
    expect(M.forgePrice([100], 0)).toBe(100 * BALANCE.forgeCost.single);
    expect(M.totalUpgradeCost()).toBeGreaterThan(20000);
  });
});
