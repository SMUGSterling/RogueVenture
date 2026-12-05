import { simulateRun } from './runner';
import * as Meta from '../engine/meta';
import { UPGRADES, HEAT } from '../data/metaUpgrades';
import { WEAPONS, WEAPON_IDS } from '../data/weapons';
import { Rng } from '../engine/rng';
import { heatPoints, type Heat } from '../engine/player';

/**
 * Plays one save from nothing to the ending the way a goal-directed player would:
 * spend Shards between runs, chase the next Seal at the Heat it demands, then go for The Origin.
 * The output is the number of runs and the play time it took, which is how "length of the game" is measured.
 */
export interface CampaignResult {
  seed: number; beaten: boolean; runs: number; seconds: number; wins: number; crashes: number; stalls: number;
  /** run number (1-based) at which each milestone happened; 0 = never */
  firstClear: number; seals: number[]; originOpen: number; credits: number;
  feats: number; upgradeRanks: number; shardsEarned: number;
  /** cumulative play seconds at each milestone, same order as above */
  secondsAt: { firstClear: number; seals: number[]; credits: number };
}

/** Order in which the campaign player turns on Heat: the modifiers that cost it the least first. */
const HEAT_ORDER: (keyof Heat)[] = ['elites', 'hp', 'healing', 'speed', 'dmg', 'extraPhase'];
export function setHeatTo(save: Meta.SaveData, points: number): void {
  for (const h of HEAT) save.heat[h.id] = 0;
  if (!save.heatUnlocked) return;
  for (const id of HEAT_ORDER) {
    const h = HEAT.find(x => x.id === id)!;
    while (heatPoints(save.heat) + h.points <= points && save.heat[id] < h.max) save.heat[id]++;
  }
}

/** Spend Shards: weapons the Seals need come first once the game has been cleared, otherwise cheapest thing first. */
export function shop(save: Meta.SaveData): void {
  for (let guard = 0; guard < 200; guard++) {
    let best: { cost: number; buy: () => boolean } | null = null;
    for (const u of UPGRADES) { const c = Meta.upgradeCost(save, u.id); if (c !== null && c <= save.shards && (!best || c < best.cost)) best = { cost: c, buy: () => Meta.buyUpgrade(save, u.id) }; }
    for (const id of WEAPON_IDS) {
      if (save.weapons.includes(id)) continue;
      const c = WEAPONS[id].unlockCost, need = save.stats.wins > 0 && !save.weapons.some(w => !save.seals.includes(w));
      if (c <= save.shards && (need || !best || c < best.cost)) { best = { cost: need ? -1 : c, buy: () => Meta.unlockWeapon(save, id) }; if (need) break; }
    }
    if (!best || !best.buy()) return;
  }
}

function pickWeapon(save: Meta.SaveData, rng: Rng): string {
  const open = save.weapons.filter(w => !save.seals.includes(w));
  // before the first clear, and once every Seal is broken, play whatever has won most recently; otherwise chase a Seal
  if (open.length && save.stats.wins > 0 && !Meta.originUnlocked(save)) return open[0];
  const lastWin = save.history.find(h => h.won);
  return lastWin && save.weapons.includes(lastWin.weapon) ? lastWin.weapon : rng.pick(save.weapons);
}

export function simulateCampaign(seed: number, maxRuns = 160): CampaignResult {
  const save = Meta.defaultSave(), rng = new Rng(seed ^ 0xca39a16);
  const res: CampaignResult = { seed, beaten: false, runs: 0, seconds: 0, wins: 0, crashes: 0, stalls: 0, firstClear: 0, seals: [], originOpen: 0, credits: 0, feats: 0, upgradeRanks: 0, shardsEarned: 0, secondsAt: { firstClear: 0, seals: [], credits: 0 } };
  let streak = 0; // consecutive failed Seal attempts at the current requirement
  while (res.runs < maxRuns && !Meta.gameBeaten(save)) {
    shop(save);
    const weapon = pickWeapon(save, rng);
    Meta.selectWeapon(save, weapon);
    const chasing = save.stats.wins > 0 && !Meta.originUnlocked(save) && !save.seals.includes(weapon);
    // after three straight failures, take one run at Heat 0 to bank Shards, then try again
    const farm = chasing && streak >= 3;
    setHeatTo(save, chasing && !farm ? Meta.sealHeat(save) : 0);
    save.originRun = true;
    const r = simulateRun((seed * 9973 + res.runs * 7919) >>> 0, weapon, save);
    res.runs++; res.seconds += r.seconds;
    if (r.crashed) res.crashes++;
    if (r.stalled) res.stalls++;
    const out = Meta.applyRun(save, r, r.relics);
    if (r.won) { res.wins++; if (!res.firstClear) { res.firstClear = res.runs; res.secondsAt.firstClear = res.seconds; } }
    if (out.sealBroken) { res.seals.push(res.runs); res.secondsAt.seals.push(res.seconds); streak = 0; }
    else if (chasing) streak = farm ? 0 : streak + 1;
    if (out.originJustUnlocked) res.originOpen = res.runs;
    if (out.gameJustBeaten) { res.credits = res.runs; res.secondsAt.credits = res.seconds; }
  }
  res.beaten = Meta.gameBeaten(save);
  res.feats = save.feats.length; res.upgradeRanks = UPGRADES.reduce((a, u) => a + Meta.rank(save, u.id), 0); res.shardsEarned = save.totalShards;
  return res;
}

export interface CampaignStats {
  n: number; beaten: number; crashes: number; stalls: number;
  runs: { p10: number; median: number; p90: number }; hours: { p10: number; median: number; p90: number };
  /** median run number and median cumulative hours for each milestone */
  milestones: { label: string; run: number; hours: number; reached: number }[];
  avgRunMinutes: number; winRate: number; feats: number; upgradeRanks: number;
}
const q = (xs: number[], p: number) => { if (!xs.length) return 0; const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))]; };
/** Seconds a person spends in the Hub between runs (shopping, reading drafts); added to bot play time for the estimate. */
export const HUB_OVERHEAD_SECONDS = 60;

export function aggregateCampaigns(cs: CampaignResult[]): CampaignStats {
  const done = cs.filter(c => c.beaten);
  const hrs = (c: CampaignResult, secs: number, runs: number) => (secs + runs * HUB_OVERHEAD_SECONDS) / 3600;
  const ms = (label: string, run: (c: CampaignResult) => number, secs: (c: CampaignResult) => number) => {
    const got = cs.filter(c => run(c) > 0);
    return { label, run: q(got.map(run), 0.5), hours: q(got.map(c => hrs(c, secs(c), run(c))), 0.5), reached: got.length };
  };
  const total = cs.reduce((a, c) => a + c.runs, 0) || 1;
  return {
    n: cs.length, beaten: done.length, crashes: cs.reduce((a, c) => a + c.crashes, 0), stalls: cs.reduce((a, c) => a + c.stalls, 0),
    runs: { p10: q(done.map(c => c.runs), 0.1), median: q(done.map(c => c.runs), 0.5), p90: q(done.map(c => c.runs), 0.9) },
    hours: { p10: q(done.map(c => hrs(c, c.seconds, c.runs)), 0.1), median: q(done.map(c => hrs(c, c.seconds, c.runs)), 0.5), p90: q(done.map(c => hrs(c, c.seconds, c.runs)), 0.9) },
    milestones: [
      ms('First clear (Seal 1)', c => c.firstClear, c => c.secondsAt.firstClear),
      ...[1, 2, 3].map(i => ms(`Seal ${i + 1}`, c => c.seals[i] ?? 0, c => c.secondsAt.seals[i] ?? 0)),
      ms('The Origin defeated', c => c.credits, c => c.secondsAt.credits),
    ],
    avgRunMinutes: cs.reduce((a, c) => a + c.seconds, 0) / total / 60, winRate: cs.reduce((a, c) => a + c.wins, 0) / total,
    feats: q(cs.map(c => c.feats), 0.5), upgradeRanks: q(cs.map(c => c.upgradeRanks), 0.5),
  };
}
