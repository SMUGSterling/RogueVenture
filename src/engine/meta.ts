import { UPGRADES, UPGRADE_BY_ID, HEAT } from '../data/metaUpgrades';
import { WEAPONS, WEAPON_IDS } from '../data/weapons';
import { RELIC_BY_ID, DUOS } from '../data/relics';
import { noHeat, heatPoints, type Heat, type MetaBonuses } from './player';
import type { RunSummary } from './run';
import { FEATS, FEAT_BY_ID, RELIC_LOCKS } from '../data/feats';
import { RELICS } from '../data/relics';
import { BALANCE } from '../data/balance';

export const SAVE_KEY = 'rogueventure.save.v1';
const EXPORT_PREFIX = 'RV1';

export interface Settings { master: number; sfx: number; music: number; muted: boolean; autoAim: boolean; /** dynamic lighting pass */ lighting?: boolean; /** the first-boot briefing has been read */ seenIntro?: boolean }
export interface SaveData {
  v: 1;
  shards: number; totalShards: number;
  upgrades: Record<string, number>;
  weapons: string[]; selectedWeapon: string;
  heat: Heat; heatUnlocked: boolean; bestHeatCleared: number;
  codex: { relics: string[]; duos: string[] };
  history: RunSummary[];
  stats: { runs: number; wins: number; kills: number; bestBiome: number; fastestWin: number; rooms: number; bosses: number; objectives: number; elites: number; originClears: number };
  /** weapon ids whose Seal is broken (a clear at or above the required Heat) */
  seals: string[];
  /** completed feat ids */
  feats: string[];
  /** once The Origin is open: whether new runs continue into it */
  originRun: boolean;
  settings: Settings;
}
/** Minimal storage surface so the engine never touches `window`. */
export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function defaultSave(): SaveData {
  return {
    v: 1, shards: 0, totalShards: 0, upgrades: {}, weapons: ['rifle'], selectedWeapon: 'rifle',
    heat: noHeat(), heatUnlocked: false, bestHeatCleared: -1,
    codex: { relics: [], duos: [] }, history: [],
    stats: { runs: 0, wins: 0, kills: 0, bestBiome: 0, fastestWin: 0, rooms: 0, bosses: 0, objectives: 0, elites: 0, originClears: 0 },
    seals: [], feats: [], originRun: true,
    settings: { master: 0.8, sfx: 0.8, music: 0.5, muted: false, autoAim: false, lighting: true, seenIntro: false },
  };
}

const num = (v: unknown, d: number, lo = 0, hi = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const int = (v: unknown, d: number, lo = 0, hi = 1e9) => Math.floor(num(v, d, lo, hi));
const strs = (v: unknown, ok: (s: string) => boolean) => (Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === 'string' && ok(s)))] : []);

/** Coerce arbitrary parsed JSON into a valid save. Unknown ids are dropped, numbers clamped. */
export function sanitize(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, any>;
  d.shards = int(r.shards, 0); d.totalShards = int(r.totalShards, 0);
  if (r.upgrades && typeof r.upgrades === 'object') for (const u of UPGRADES) { const k = int(r.upgrades[u.id], 0, 0, u.costs.length); if (k) d.upgrades[u.id] = k; }
  d.weapons = strs(r.weapons, s => s in WEAPONS);
  if (!d.weapons.includes('rifle')) d.weapons.unshift('rifle');
  d.selectedWeapon = typeof r.selectedWeapon === 'string' && d.weapons.includes(r.selectedWeapon) ? r.selectedWeapon : 'rifle';
  d.heatUnlocked = r.heatUnlocked === true;
  d.bestHeatCleared = int(r.bestHeatCleared, -1, -1, 99);
  if (d.heatUnlocked && r.heat && typeof r.heat === 'object') for (const h of HEAT) d.heat[h.id] = int(r.heat[h.id], 0, 0, h.max);
  d.codex.relics = strs(r.codex?.relics, s => s in RELIC_BY_ID);
  d.codex.duos = strs(r.codex?.duos, s => DUOS.some(x => x.id === s));
  if (Array.isArray(r.history)) d.history = r.history.filter((h: any) => h && typeof h === 'object' && typeof h.weapon === 'string' && typeof h.won === 'boolean').slice(0, 20).map((h: any) => ({
    seed: int(h.seed, 0, 0, 2 ** 32), weapon: h.weapon in WEAPONS ? h.weapon : 'rifle', won: h.won, biomeReached: int(h.biomeReached, 1, 1, 4), origin: h.origin === true, objectives: int(h.objectives, 0), elitesCleared: int(h.elitesCleared, 0), hitsTaken: int(h.hitsTaken, 0), roomsCleared: int(h.roomsCleared, 0),
    bossesKilled: int(h.bossesKilled, 0), kills: int(h.kills, 0), shards: int(h.shards, 0), relics: strs(h.relics, s => s in RELIC_BY_ID), duos: strs(h.duos, () => true),
    mods: Array.isArray(h.mods) ? h.mods.filter((m: any) => typeof m === 'string') : [], seconds: int(h.seconds, 0), heat: int(h.heat, 0), dmgDealt: int(h.dmgDealt, 0), dmgTaken: int(h.dmgTaken, 0),
  }));
  const s = r.stats ?? {};
  d.stats = { runs: int(s.runs, 0), wins: int(s.wins, 0), kills: int(s.kills, 0), bestBiome: int(s.bestBiome, 0, 0, 4), fastestWin: int(s.fastestWin, 0), rooms: int(s.rooms, 0), bosses: int(s.bosses, 0), objectives: int(s.objectives, 0), elites: int(s.elites, 0), originClears: int(s.originClears, 0) };
  d.seals = strs(r.seals, x => x in WEAPONS);
  d.feats = strs(r.feats, x => x in FEAT_BY_ID);
  d.originRun = r.originRun !== false;
  const t = r.settings ?? {};
  d.settings = { master: num(t.master, 0.8, 0, 1), sfx: num(t.sfx, 0.8, 0, 1), music: num(t.music, 0.5, 0, 1), muted: t.muted === true, autoAim: t.autoAim === true, lighting: t.lighting !== false, seenIntro: t.seenIntro === true };
  return d;
}

export function loadSave(store: StorageLike): SaveData {
  try {
    const s = store.getItem(SAVE_KEY);
    return s ? sanitize(JSON.parse(s)) : defaultSave();
  } catch { return defaultSave(); }
}
export function persist(store: StorageLike, save: SaveData): boolean {
  try { store.setItem(SAVE_KEY, JSON.stringify(save)); return true; } catch { return false; }
}

function checksum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
/** Portable save string: `RV1.<checksum>.<base64 json>` */
export function exportSave(save: SaveData): string {
  const body = btoa(unescape(encodeURIComponent(JSON.stringify(save))));
  return `${EXPORT_PREFIX}.${checksum(body)}.${body}`;
}
/** Returns null if the string is malformed or fails its checksum. */
export function importSave(str: string): SaveData | null {
  try {
    const [pre, sum, body] = str.trim().split('.');
    if (pre !== EXPORT_PREFIX || !body || checksum(body) !== sum) return null;
    return sanitize(JSON.parse(decodeURIComponent(escape(atob(body)))));
  } catch { return null; }
}

// ---------------------------------------------------------------- upgrades
export const rank = (save: SaveData, id: string) => save.upgrades[id] ?? 0;
/** Actual Shard price of rank `i` (0-based) of an upgrade: later ranks cost progressively more. */
export function forgePrice(costs: number[], i: number): number {
  const F = BALANCE.forgeCost, m = costs.length === 1 ? F.single : F.base * (1 + F.perRank * i);
  return Math.round(costs[i] * m / 5) * 5;
}
/** Cost of the next rank, or null if maxed/unknown. */
export function upgradeCost(save: SaveData, id: string): number | null {
  const u = UPGRADE_BY_ID[id];
  if (!u) return null;
  const r = rank(save, id);
  return r < u.costs.length ? forgePrice(u.costs, r) : null;
}
export function buyUpgrade(save: SaveData, id: string): boolean {
  const c = upgradeCost(save, id);
  if (c === null || save.shards < c) return false;
  save.shards -= c; save.upgrades[id] = rank(save, id) + 1;
  return true;
}
export function unlockWeapon(save: SaveData, id: string): boolean {
  const w = WEAPONS[id];
  if (!w || save.weapons.includes(id) || save.shards < w.unlockCost) return false;
  save.shards -= w.unlockCost; save.weapons.push(id);
  return true;
}
export function selectWeapon(save: SaveData, id: string): boolean {
  if (!save.weapons.includes(id)) return false;
  save.selectedWeapon = id; return true;
}
export function setHeat(save: SaveData, id: keyof Heat, value: number): boolean {
  const h = HEAT.find(x => x.id === id);
  if (!h || !save.heatUnlocked || value < 0 || value > h.max || !Number.isInteger(value)) return false;
  save.heat[id] = value; return true;
}
export function metaBonuses(save: SaveData): MetaBonuses {
  return {
    hp: rank(save, 'vitality') * 8, dmg: rank(save, 'power') * 0.05, armor: rank(save, 'plating') * 0.05,
    dashCharges: rank(save, 'dashcharge'), rerolls: rank(save, 'reroll'), startRelic: rank(save, 'startrelic') > 0,
    shardMult: rank(save, 'magnet') * 0.1, clearHeal: rank(save, 'recovery') * 0.025, revives: rank(save, 'secondwind'),
    crit: rank(save, 'optics') * 0.02, speed: rank(save, 'servos') * 0.03, startShards: rank(save, 'stipend') * 15, startMod: rank(save, 'modkit') > 0,
  };
}
export function totalUpgradeCost(): number { return UPGRADES.reduce((a, u) => a + u.costs.reduce((x, _y, i) => x + forgePrice(u.costs, i), 0), 0); }

// ---------------------------------------------------------------- campaign: seals, The Origin, feats
/** Heat a clear needs for the next Seal to break. */
export function sealHeat(save: SaveData): number { const H = BALANCE.sealHeat; return H[Math.min(save.seals.length, H.length - 1)]; }
export const originUnlocked = (save: SaveData): boolean => save.seals.length >= WEAPON_IDS.length;
export const gameBeaten = (save: SaveData): boolean => save.stats.originClears > 0;
/** Relic ids that can currently be drafted. */
export function relicPool(save: SaveData): string[] {
  return RELICS.filter(r => !(r.id in RELIC_LOCKS) || save.feats.includes(RELIC_LOCKS[r.id])).map(r => r.id);
}
/** Options a new run should start with for this save. */
export function runOptions(save: SaveData): { meta: MetaBonuses; heat: Heat; origin: boolean; relicPool: string[] } {
  return { meta: metaBonuses(save), heat: { ...save.heat }, origin: originUnlocked(save) && save.originRun, relicPool: relicPool(save) };
}
/** Award any feats whose condition now holds. Pays their Shards. Returns the newly earned ids. */
export function checkFeats(save: SaveData, s: RunSummary): string[] {
  const out: string[] = [];
  let again = true;
  while (again) { // a feat can satisfy another (codex growth, seals), so settle to a fixed point
    again = false;
    for (const f of FEATS) if (!save.feats.includes(f.id) && f.check(save, s)) { save.feats.push(f.id); save.shards += f.shards; save.totalShards += f.shards; out.push(f.id); again = true; }
  }
  return out;
}

export interface RunOutcome { newRelics: string[]; heatJustUnlocked: boolean; newFeats: string[]; sealBroken: string | null; originJustUnlocked: boolean; gameJustBeaten: boolean }
/** Fold a finished run into the save: bank shards, log history, grow the codex, break Seals, award feats. */
export function applyRun(save: SaveData, s: RunSummary, seen: Iterable<string> = []): RunOutcome {
  save.shards += s.shards; save.totalShards += s.shards;
  save.stats.runs++; save.stats.kills += s.kills; save.stats.bestBiome = Math.max(save.stats.bestBiome, s.biomeReached);
  save.stats.rooms += s.roomsCleared; save.stats.bosses += s.bossesKilled; save.stats.objectives += s.objectives ?? 0; save.stats.elites += s.elitesCleared ?? 0;
  const newRelics: string[] = [];
  for (const id of [...s.relics, ...seen]) if (id in RELIC_BY_ID && !save.codex.relics.includes(id)) { save.codex.relics.push(id); newRelics.push(id); }
  for (const d of s.duos) if (DUOS.some(x => x.id === d) && !save.codex.duos.includes(d)) save.codex.duos.push(d);
  let heatJustUnlocked = false, sealBroken: string | null = null, gameJustBeaten = false;
  const hadOrigin = originUnlocked(save);
  if (s.won) {
    if (s.weapon in WEAPONS && !save.seals.includes(s.weapon) && s.heat >= sealHeat(save)) { save.seals.push(s.weapon); sealBroken = s.weapon; }
    if (s.origin) { gameJustBeaten = save.stats.originClears === 0; save.stats.originClears++; }
    save.stats.wins++;
    if (!save.stats.fastestWin || s.seconds < save.stats.fastestWin) save.stats.fastestWin = s.seconds;
    if (!save.heatUnlocked) { save.heatUnlocked = true; heatJustUnlocked = true; }
    save.bestHeatCleared = Math.max(save.bestHeatCleared, s.heat);
  }
  save.history.unshift(s);
  if (save.history.length > 20) save.history.length = 20;
  const newFeats = checkFeats(save, s);
  return { newRelics, heatJustUnlocked, newFeats, sealBroken, originJustUnlocked: !hadOrigin && originUnlocked(save), gameJustBeaten };
}

/**
 * Sim fixture: a save with ~`frac` of the upgrade tree bought (multi-rank upgrades at max*frac, rounded half-down,
 * single-rank upgrades cheapest-first until that fraction of them is owned) and all weapons unlocked.
 */
export function upgradedSave(frac: number): SaveData {
  const s = defaultSave();
  s.weapons = [...WEAPON_IDS];
  const singles = UPGRADES.filter(u => u.costs.length === 1).sort((a, b) => a.costs[0] - b.costs[0]);
  for (const u of UPGRADES) if (u.costs.length > 1) { const r = Math.round(u.costs.length * frac - 0.01); if (r) s.upgrades[u.id] = r; }
  singles.slice(0, Math.round(singles.length * frac)).forEach(u => { s.upgrades[u.id] = 1; });
  const locks = FEATS.filter(f => f.relic);
  s.feats = locks.slice(0, Math.round(locks.length * frac)).map(f => f.id);
  return s;
}
export { heatPoints };
