import { describe, it, expect } from 'vitest';
import * as M from '../src/engine/meta';
import { UPGRADES, HEAT } from '../src/data/metaUpgrades';
import { WEAPONS } from '../src/data/weapons';
import { Run } from '../src/engine/run';
import { BALANCE } from '../src/data/balance';
import type { RunSummary } from '../src/engine/run';

const mem = (init: Record<string, string> = {}): M.StorageLike & { data: Record<string, string> } => ({
  data: init, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; },
});
const summary = (o: Partial<RunSummary> = {}): RunSummary => ({ seed: 1, weapon: 'rifle', won: false, biomeReached: 1, roomsCleared: 3, bossesKilled: 0, kills: 20, shards: 55, relics: ['ember'], duos: [], mods: [], seconds: 200, heat: 0, dmgDealt: 1, dmgTaken: 1, ...o });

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
    expect(s.upgrades).toEqual({ vitality: 5, plating: 1 });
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
      for (let r = 0; r < u.costs.length; r++) { expect(M.upgradeCost(s, u.id)).toBe(u.costs[r]); expect(M.buyUpgrade(s, u.id)).toBe(true); spent += u.costs[r]; }
      expect(s.shards).toBe(1e6 - spent); expect(M.upgradeCost(s, u.id)).toBeNull(); expect(M.buyUpgrade(s, u.id)).toBe(false);
      for (let r = 1; r < u.costs.length; r++) expect(u.costs[r]).toBeGreaterThan(u.costs[r - 1]);
    }
    expect(M.upgradeCost(M.defaultSave(), 'nope')).toBeNull();
  });
  it('refuses purchases you cannot afford, exactly at the boundary', () => {
    const s = M.defaultSave(); s.shards = 39;
    expect(M.buyUpgrade(s, 'vitality')).toBe(false); expect(s.shards).toBe(39);
    s.shards = 40; expect(M.buyUpgrade(s, 'vitality')).toBe(true); expect(s.shards).toBe(0);
  });
  it('upgrades become run bonuses', () => {
    const s = M.defaultSave(); s.shards = 1e6;
    for (const u of UPGRADES) while (M.buyUpgrade(s, u.id));
    const m = M.metaBonuses(s);
    expect(m).toEqual({ hp: 50, dmg: 0.25, armor: 0.15000000000000002, dashCharges: 1, rerolls: 3, startRelic: true, shardMult: 0.30000000000000004, clearHeal: 0.08, revives: 1 });
    const r = new Run({ seed: 1, meta: m });
    expect(r.build.stats.maxHp).toBe(BALANCE.player.hp + 50); expect(r.player.dashCharges).toBe(2); expect(r.rerolls).toBe(3); expect(r.player.revives).toBe(1);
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
    expect(r.newRelics).toEqual(['ember', 'cryo', 'hex']); expect(s.codex.duos).toEqual(['thermal']); expect(s.shards).toBe(55);
    expect(M.applyRun(s, summary({ relics: ['ember'] })).newRelics).toEqual([]);
    for (let i = 0; i < 30; i++) M.applyRun(s, summary({ seed: i }));
    expect(s.history.length).toBe(20); expect(s.history[0].seed).toBe(29); expect(s.totalShards).toBe(55 * 32);
  });
  it('heat raises the shard multiplier of a run', () => {
    const base = new Run({ seed: 3 }), hot = new Run({ seed: 3, heat: { speed: 2, hp: 0, dmg: 0, healing: 0, elites: 0, extraPhase: 1 } });
    base.build.shards = hot.build.shards = 100;
    expect(base.shardsEarned()).toBe(100);
    expect(hot.shardsEarned()).toBe(Math.floor(100 * (1 + 4 * BALANCE.heat.shardPerPoint)));
    expect(hot.world.enemySpeed).toBeGreaterThan(base.world.enemySpeed);
  });
});
