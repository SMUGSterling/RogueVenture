import type { SaveData } from '../engine/meta';
import type { RunSummary } from '../engine/run';

/**
 * Feats: long-term goals checked when a run ends. Each pays Shards once; some also add a relic to
 * the draft pool, which starts at 22 of 34 and grows as feats are earned.
 */
export interface FeatDef {
  id: string; name: string; desc: string; shards: number;
  /** relic id added to the draft pool */
  relic?: string;
  /** evaluated after the run has been folded into `save.stats` */
  check(save: SaveData, run: RunSummary): boolean;
  /** [current, target] for feats that count across runs; display only */
  progress?(save: SaveData): [number, number];
}
const won = (r: RunSummary) => r.won;

export const FEATS: FeatDef[] = [
  // ---- the main path
  { id: 'warden', name: 'Forge Breaker', desc: 'Defeat the Forge Warden.', shards: 40, relic: 'prism', check: (_s, r) => r.bossesKilled >= 1 },
  { id: 'matriarch', name: 'Root and Branch', desc: 'Defeat the Thorn Matriarch.', shards: 60, relic: 'frostnova', check: (_s, r) => r.bossesKilled >= 2 },
  { id: 'clear', name: 'Core Breach', desc: 'Clear a run.', shards: 120, relic: 'laststand', check: (_s, r) => won(r) },
  { id: 'seal2', name: 'Second Seal', desc: 'Break two Seals.', shards: 150, relic: 'timedilation', check: s => s.seals.length >= 2, progress: s => [s.seals.length, 2] },
  { id: 'seal4', name: 'The Way Opens', desc: 'Break all four Seals.', shards: 300, relic: 'aegis', check: s => s.seals.length >= 4, progress: s => [s.seals.length, 4] },
  { id: 'origin', name: 'Last Signal', desc: 'Defeat The Origin.', shards: 500, check: (_s, r) => won(r) && r.origin === true },
  // ---- builds
  { id: 'duo', name: 'Resonance', desc: 'Activate a Duo Synergy.', shards: 30, relic: 'storm', check: (_s, r) => r.duos.length >= 1 },
  { id: 'duo3', name: 'Harmonic Stack', desc: 'Have three Duo Synergies active in one run.', shards: 120, relic: 'hex', check: (_s, r) => r.duos.length >= 3 },
  { id: 'relics8', name: 'Hoarder', desc: 'Hold 8 relics in one run.', shards: 60, relic: 'echo', check: (_s, r) => r.relics.length >= 8 },
  { id: 'mods5', name: 'Gunsmith', desc: 'Install 5 weapon mods in one run.', shards: 60, relic: 'reflect', check: (_s, r) => r.mods.length >= 5 },
  { id: 'codex20', name: 'Archivist', desc: 'Discover 20 relics.', shards: 80, check: s => s.codex.relics.length >= 20, progress: s => [s.codex.relics.length, 20] },
  { id: 'codexAll', name: 'Completionist', desc: 'Discover every relic.', shards: 300, check: s => s.codex.relics.length >= 34, progress: s => [s.codex.relics.length, 34] },
  // ---- skill
  { id: 'objectives', name: 'Mission Specialist', desc: 'Complete 10 Survival or Uplink rooms.', shards: 80, relic: 'wisp', check: s => s.stats.objectives >= 10, progress: s => [s.stats.objectives, 10] },
  { id: 'elites', name: 'Headhunter', desc: 'Clear 12 elite rooms.', shards: 80, relic: 'voidbrand', check: s => s.stats.elites >= 12, progress: s => [s.stats.elites, 12] },
  { id: 'fast', name: 'Overclocked', desc: 'Clear a run in under 11 minutes.', shards: 150, check: (_s, r) => won(r) && r.seconds < 660 },
  { id: 'clean', name: 'Untouchable', desc: 'Clear a run taking 25 hits or fewer.', shards: 200, check: (_s, r) => won(r) && (r.hitsTaken ?? 99) <= 25 },
  { id: 'heat4', name: 'Tempered', desc: 'Clear a run at Heat 4 or higher.', shards: 150, relic: 'kinetic', check: (_s, r) => won(r) && r.heat >= 4 },
  { id: 'heat8', name: 'White Hot', desc: 'Clear a run at Heat 8 or higher.', shards: 300, check: (_s, r) => won(r) && r.heat >= 8 },
  // ---- persistence: progress even when runs go badly
  { id: 'runs10', name: 'Regular', desc: 'Finish 10 runs, win or lose.', shards: 60, check: s => s.stats.runs >= 10, progress: s => [s.stats.runs, 10] },
  { id: 'runs30', name: 'Veteran', desc: 'Finish 30 runs, win or lose.', shards: 150, check: s => s.stats.runs >= 30, progress: s => [s.stats.runs, 30] },
  { id: 'kills1k', name: 'Scrapper', desc: 'Destroy 1,000 enemies.', shards: 60, check: s => s.stats.kills >= 1000, progress: s => [s.stats.kills, 1000] },
  { id: 'kills5k', name: 'Annihilator', desc: 'Destroy 5,000 enemies.', shards: 200, check: s => s.stats.kills >= 5000, progress: s => [s.stats.kills, 5000] },
  { id: 'bosses15', name: 'Kingslayer', desc: 'Defeat 15 bosses.', shards: 120, check: s => s.stats.bosses >= 15, progress: s => [s.stats.bosses, 15] },
  { id: 'arsenal', name: 'Full Arsenal', desc: 'Unlock every weapon.', shards: 100, check: s => s.weapons.length >= 4, progress: s => [s.weapons.length, 4] },
];
export const FEAT_BY_ID: Record<string, FeatDef> = Object.fromEntries(FEATS.map(f => [f.id, f]));
/** relic id -> feat id that unlocks it */
export const RELIC_LOCKS: Record<string, string> = Object.fromEntries(FEATS.filter(f => f.relic).map(f => [f.relic!, f.id]));
