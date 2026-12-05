import { describe, it, expect } from 'vitest';
import { simulateRun } from '../src/sim/runner';
import { aggregate, targets } from '../src/sim/report';
import { defaultSave, upgradedSave, metaBonuses } from '../src/engine/meta';
import { stressWorld } from '../src/sim/stress';
import { Build } from '../src/engine/player';
import { BALANCE } from '../src/data/balance';
import { WEAPON_IDS } from '../src/data/weapons';
import { simulateCampaign, aggregateCampaigns, shop, setHeatTo } from '../src/sim/campaign';
import { heatPoints } from '../src/engine/meta';

describe('headless bot', () => {
  it('plays a full run to a terminal state with every weapon, without crashing or stalling', () => {
    for (const [i, wpn] of WEAPON_IDS.entries()) {
      const r = simulateRun(4242 + i, wpn, upgradedSave(0.5));
      expect(r.crashed).toBeNull(); expect(r.stalled).toBe(false);
      expect(r.roomsCleared).toBeGreaterThan(0); expect(r.kills).toBeGreaterThan(10);
      expect(r.biomeReached).toBeGreaterThanOrEqual(1); expect(r.biomeReached).toBeLessThanOrEqual(3);
    }
  });
  it('is deterministic: same seed, weapon and save give the same run', () => {
    const a = simulateRun(777, 'rifle', defaultSave()), b = simulateRun(777, 'rifle', defaultSave());
    expect(a.ticks).toBe(b.ticks); expect(a.kills).toBe(b.kills); expect(a.dmgTaken).toBe(b.dmgTaken); expect(a.relics).toEqual(b.relics);
  });
  it('aggregates results into a report with the four tuning targets', () => {
    const rs = [0, 1, 2, 3].map(i => simulateRun(100 + i, WEAPON_IDS[i], defaultSave()));
    const p = aggregate('t', rs);
    expect(p.runs).toBe(4); expect(p.weapons.length).toBe(4); expect(p.crashes).toBe(0);
    expect(targets(p, p).length).toBe(4);
    expect(targets(p, p, aggregateCampaigns([simulateCampaign(3, 2)])).length).toBe(6);
  });
  it('campaign simulator carries one save across runs: shards, upgrades, feats and time all accumulate', () => {
    const c = simulateCampaign(11, 5);
    expect(c.runs).toBe(5); expect(c.crashes).toBe(0); expect(c.stalls).toBe(0); expect(c.beaten).toBe(false);
    expect(c.seconds).toBeGreaterThan(60); expect(c.shardsEarned).toBeGreaterThan(0); expect(c.feats).toBeGreaterThan(0);
    expect(simulateCampaign(11, 5)).toEqual(c);
    const st = aggregateCampaigns([c, simulateCampaign(12, 3)]);
    expect(st.n).toBe(2); expect(st.beaten).toBe(0); expect(st.hours.median).toBe(0); expect(st.avgRunMinutes).toBeGreaterThan(1); expect(st.milestones.length).toBeGreaterThanOrEqual(5);
  });
  it('the campaign shopper and heat picker stay within the rules', () => {
    const s = upgradedSave(0); s.shards = 5000; shop(s);
    expect(s.shards).toBeGreaterThanOrEqual(0); expect(Object.values(s.upgrades).reduce((a, b) => a + b, 0)).toBeGreaterThan(5);
    s.heatUnlocked = true;
    for (const pts of [0, 1, 3, 5, 9, 15, 40]) { setHeatTo(s, pts); expect(heatPoints(s.heat)).toBe(Math.min(pts, 15)); }
  });
  it('stress harness measures per-tick cost', () => {
    const r = stressWorld(300, 30, 60);
    expect(r.avgMs).toBeGreaterThan(0); expect(r.maxMs).toBeGreaterThanOrEqual(r.avgMs);
  });
  it('the extra dash charge refills slower', () => {
    const base = new Build('rifle'), up = new Build('rifle', metaBonuses(upgradedSave(1)));
    expect(up.stats.dashCharges).toBe(base.stats.dashCharges + 1);
    expect(up.stats.dashCd).toBeCloseTo(base.stats.dashCd * (1 + BALANCE.player.extraChargeCd), 6);
  });
});
