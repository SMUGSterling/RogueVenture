import type { SimResult } from './runner';
import { WEAPON_IDS, WEAPONS } from '../data/weapons';
import { RELICS, DUOS } from '../data/relics';
import { BOSSES, BOSS_BY_BIOME, BIOMES } from '../data/bosses';
import { BALANCE } from '../data/balance';
import { HUB_OVERHEAD_SECONDS, type CampaignStats } from './campaign';

export interface ProfileStats {
  name: string; runs: number; crashes: number; stalls: number;
  winRate: number; avgBiome: number; avgRooms: number; avgSeconds: number; avgShards: number;
  /** per biome: fraction of all runs that killed that boss, and kill rate among runs that reached it */
  bossKill: { id: string; ofRuns: number; ofAttempts: number; attempts: number }[];
  weapons: { id: string; runs: number; winRate: number; avgBiome: number; avgRooms: number }[];
  relics: { id: string; picks: number; winRate: number; avgRooms: number; delta: number }[];
  duos: { id: string; runs: number; winRate: number }[];
  deathDepth: number[];
  /** share of all damage taken, by source */
  dmgSources: { id: string; share: number }[];
  firstCrash: string | null;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function aggregate(name: string, rs: SimResult[]): ProfileStats {
  const n = rs.length || 1;
  const bossKill = BOSS_BY_BIOME.map((id, b) => {
    const attempts = rs.filter(r => r.biomeReached > b + 1 || (r.biomeReached === b + 1 && (r.endKind === 'boss' || r.bossesKilled > b))).length;
    const kills = rs.filter(r => r.bossesKilled > b).length;
    return { id, ofRuns: kills / n, ofAttempts: attempts ? kills / attempts : 0, attempts };
  });
  const weapons = WEAPON_IDS.map(id => {
    const w = rs.filter(r => r.weapon === id);
    return { id, runs: w.length, winRate: mean(w.map(r => +r.won)), avgBiome: mean(w.map(r => r.biomeReached)), avgRooms: mean(w.map(r => r.roomsCleared)) };
  });
  const avgRooms = mean(rs.map(r => r.roomsCleared));
  const relics = RELICS.map(d => {
    const w = rs.filter(r => r.relics.includes(d.id));
    const without = rs.filter(r => !r.relics.includes(d.id));
    // compare against runs of similar length is hard headlessly; use rooms cleared with vs. without as the signal
    return { id: d.id, picks: w.length, winRate: mean(w.map(r => +r.won)), avgRooms: mean(w.map(r => r.roomsCleared)), delta: mean(w.map(r => r.roomsCleared)) - mean(without.map(r => r.roomsCleared)) };
  });
  const duos = DUOS.map(d => { const w = rs.filter(r => r.duos.includes(d.id)); return { id: d.id, runs: w.length, winRate: mean(w.map(r => +r.won)) }; });
  const deathDepth = Array(BIOMES.length * 6).fill(0);
  for (const r of rs) if (!r.won) deathDepth[(r.biomeReached - 1) * 6 + r.endDepth]++;
  const by: Record<string, number> = {};
  let tot = 0;
  for (const r of rs) for (const k in r.dmgBy) { by[k] = (by[k] ?? 0) + r.dmgBy[k]; tot += r.dmgBy[k]; }
  const dmgSources = Object.entries(by).map(([id, v]) => ({ id, share: v / (tot || 1) })).sort((a, b) => b.share - a.share);
  return {
    name, runs: rs.length, crashes: rs.filter(r => r.crashed).length, stalls: rs.filter(r => r.stalled).length,
    winRate: mean(rs.map(r => +r.won)), avgBiome: mean(rs.map(r => r.biomeReached)), avgRooms, avgSeconds: mean(rs.map(r => r.seconds)), avgShards: mean(rs.map(r => r.shards)),
    bossKill, weapons, relics, duos, deathDepth, dmgSources, firstCrash: rs.find(r => r.crashed)?.crashed ?? null,
  };
}

export interface Target { label: string; value: string; pass: boolean }
export function targets(fresh: ProfileStats, up: ProfileStats, camp?: CampaignStats | null): Target[] {
  const wr = up.weapons.map(w => w.winRate), spread = Math.max(...wr) - Math.min(...wr);
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const C = BALANCE.campaignTarget;
  const extra: Target[] = camp ? [
    { label: `Campaign: median time to beat the game ${C.minHours}–${C.maxHours} hours`, value: `${camp.hours.median.toFixed(1)} h (${camp.runs.median} runs)`, pass: camp.hours.median >= C.minHours && camp.hours.median <= C.maxHours },
    { label: `Campaign: at least ${Math.round(C.minFinish * 100)}% of saves reach the ending, none crash or stall`, value: `${camp.beaten}/${camp.n} finished, ${camp.crashes} crashes, ${camp.stalls} stalls`, pass: camp.beaten / camp.n >= C.minFinish && camp.crashes + camp.stalls === 0 },
  ] : [];
  return [
    { label: 'Zero crashes or stalled runs', value: `${fresh.crashes + up.crashes} crashes, ${fresh.stalls + up.stalls} stalls`, pass: fresh.crashes + up.crashes + fresh.stalls + up.stalls === 0 },
    { label: 'Fresh saves average reaching Biome 2 (mean 1.75–2.35)', value: fresh.avgBiome.toFixed(2), pass: fresh.avgBiome >= 1.75 && fresh.avgBiome <= 2.35 },
    { label: 'Upgraded-save win rate 25%–45%', value: pct(up.winRate), pass: up.winRate >= 0.25 && up.winRate <= 0.45 },
    { label: 'All 4 weapons within 10 points of win rate (upgraded)', value: `spread ${pct(spread)}`, pass: spread <= 0.10 },
    ...extra,
  ];
}

export function renderReport(fresh: ProfileStats, up: ProfileStats, meta: { seconds: number; workers: number }, camp?: CampaignStats | null): string {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const L: string[] = [];
  const T = targets(fresh, up, camp);
  L.push('# Balance Report', '', `Generated by \`npm run sim\`: ${fresh.runs} bot runs on fresh saves (0 meta-upgrades) and ${up.runs} on upgraded saves (50% of the upgrade tree).`,
    `Weapons rotate evenly across runs; both profiles use the same seeds. Sim wall time ${meta.seconds.toFixed(0)}s on ${meta.workers} workers.`, '',
    '## Targets', '', '| Target | Result | |', '|---|---|---|', ...T.map(t => `| ${t.label} | ${t.value} | ${t.pass ? 'PASS' : '**FAIL**'} |`), '');
  for (const p of [fresh, up]) {
    L.push(`## ${p.name}`, '', `- Runs: ${p.runs} · crashes: ${p.crashes} · stalls: ${p.stalls}`, `- Win rate: **${pct(p.winRate)}**`,
      `- Average biome reached: **${p.avgBiome.toFixed(2)}** (rooms cleared: ${p.avgRooms.toFixed(1)} of 18)`, `- Average run length: ${(p.avgSeconds / 60).toFixed(1)} min · average Shards banked: ${p.avgShards.toFixed(0)}`, '',
      '### Boss kill rates', '', '| Boss | Biome | Reached by | Killed (of attempts) | Killed (of all runs) |', '|---|---|---|---|---|',
      ...p.bossKill.map((b, i) => (i < 3 || b.attempts ? `| ${BOSSES[b.id].name} | ${BIOMES[i].name} | ${b.attempts} | ${pct(b.ofAttempts)} | ${pct(b.ofRuns)} |` : '')).filter(Boolean), '',
      '### Weapons', '', '| Weapon | Runs | Win rate | Avg biome | Avg rooms |', '|---|---|---|---|---|',
      ...p.weapons.map(w => `| ${WEAPONS[w.id].name} | ${w.runs} | ${pct(w.winRate)} | ${w.avgBiome.toFixed(2)} | ${w.avgRooms.toFixed(1)} |`),
      `| *Spread* | | ${pct(Math.max(...p.weapons.map(w => w.winRate)) - Math.min(...p.weapons.map(w => w.winRate)))} | | |`, '');
    const rel = p.relics.filter(r => r.picks >= 8).sort((a, b) => b.delta - a.delta);
    const name = (id: string) => RELICS.find(r => r.id === id)!.name;
    const row = (r: (typeof rel)[number]) => `| ${name(r.id)} | ${r.picks} | ${pct(r.winRate)} | ${r.avgRooms.toFixed(1)} | ${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(2)} |`;
    L.push('### Relics', '', 'Effectiveness = rooms cleared in runs holding the relic minus runs without it. Later-drafted relics skew positive (survivorship), so read this as a ranking, not an absolute.', '',
      '**Most effective**', '', '| Relic | Held in | Win rate | Avg rooms | Δ rooms |', '|---|---|---|---|---|', ...rel.slice(0, 6).map(row), '',
      '**Least effective**', '', '| Relic | Held in | Win rate | Avg rooms | Δ rooms |', '|---|---|---|---|---|', ...rel.slice(-6).reverse().map(row), '',
      '### Duo synergies', '', '| Duo | Active in | Win rate |', '|---|---|---|', ...p.duos.map(d => `| ${DUOS.find(x => x.id === d.id)!.name} | ${d.runs} | ${d.runs ? pct(d.winRate) : '—'} |`), '',
      '### Where runs end', '', '| Biome | R1 | R2 | R3 | R4 | R5 | Boss |', '|---|---|---|---|---|---|---|',
      ...BIOMES.map((b, i) => (i < 3 || p.deathDepth.slice(i * 6, i * 6 + 6).some(x => x) ? `| ${b.name} | ${p.deathDepth.slice(i * 6, i * 6 + 6).join(' | ')} |` : '')).filter(Boolean), '');
    L.push('### What hurts', '', 'Share of all damage taken, by source.', '', '| Source | Share |', '|---|---|', ...p.dmgSources.slice(0, 12).map(d => `| ${d.id} | ${pct(d.share)} |`), '');
    if (p.firstCrash) L.push('### First crash', '', '```', p.firstCrash, '```', '');
  }
  if (camp) {
    L.push('## Campaign: how long the game takes to beat', '',
      `${camp.n} simulated saves, each played from nothing until The Origin is defeated. The player buys the cheapest upgrade it can afford between runs, chases each Seal at the Heat it requires, and falls back to a Heat 0 run after three straight failures.`,
      `Hours are bot play time plus ${HUB_OVERHEAD_SECONDS}s per run for the Hub and draft screens. A person new to the game will be slower.`, '',
      `- Reached the ending: **${camp.beaten} of ${camp.n}**`,
      `- Runs to beat: **${camp.runs.median}** median (${camp.runs.p10}–${camp.runs.p90} for the middle 80%)`,
      `- Hours to beat: **${camp.hours.median.toFixed(1)}** median (${camp.hours.p10.toFixed(1)}–${camp.hours.p90.toFixed(1)})`,
      `- Average run: ${camp.avgRunMinutes.toFixed(1)} min · win rate across the campaign: ${pct(camp.winRate)}`,
      `- At the ending, the median save holds ${camp.upgradeRanks} upgrade ranks and ${camp.feats} feats`, '',
      '| Milestone | Median run # | Median hours in | Saves that got there |', '|---|---|---|---|',
      ...camp.milestones.map(m => `| ${m.label} | ${m.run} | ${m.hours.toFixed(1)} | ${m.reached}/${camp.n} |`), '');
  }
  L.push('## Tuning knobs in effect', '', '```json', JSON.stringify({ weaponTuning: BALANCE.weaponTuning, biome: BALANCE.biome, waves: BALANCE.waves, boss: BALANCE.boss, rewards: BALANCE.rewards, sealHeat: BALANCE.sealHeat, objectives: BALANCE.objectives }, null, 1), '```', '');
  return L.join('\n');
}
