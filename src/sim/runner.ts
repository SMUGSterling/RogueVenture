import { Run, type RunSummary } from '../engine/run';
import { emptyInput } from '../engine/types';
import { metaBonuses, type SaveData } from '../engine/meta';
import { Bot } from './bot';

export interface SimResult extends RunSummary {
  crashed: string | null; stalled: boolean; ticks: number;
  /** depth (0..5) of the node where the run ended */
  endDepth: number; endKind: string;
  /** phases each boss reached: index = biome */
  bossPhases: number[][];
  /** damage taken by source id */
  dmgBy: Record<string, number>;
}
const MAX_TICKS = 60 * 60 * 30;
const ROOM_TICKS = 60 * 60 * 4;

/** Play one full run headlessly with the bot. Never throws: crashes are captured in the result. */
export function simulateRun(seed: number, weaponId: string, save: SaveData, trace = false): SimResult {
  let run: Run | null = null;
  let crashed: string | null = null, stalled = false, ticks = 0;
  const bossPhases: number[][] = [];
  try {
    run = new Run({ seed, weaponId, meta: metaBonuses(save), heat: { ...save.heat } });
    const bot = new Bot(seed);
    const inp = emptyInput();
    let roomStart = 0, node = run.node.id;
    while (!run.over) {
      if (run.phase === 'choice') { bot.choose(run); continue; }
      bot.act(run, inp);
      const w = run.world;
      run.step(inp);
      ticks++;
      if (w.kind === 'boss' && w.bossPhases.length) bossPhases[w.biome] = w.bossPhases.slice();
      if (run.node.id !== node) {
        if (trace) console.log(`   prev room: ${((ticks - roomStart) / 60).toFixed(0)}s kills=${w.stats.kills} hits=${w.stats.hitsTaken} dmgTaken=${w.stats.dmgTaken.toFixed(0)} waves=${w.waves.map(x => x.length).join('+')}`);
        if (trace) console.log(`t=${(ticks / 60).toFixed(0)}s -> b${run.node.biome} d${run.node.depth} ${run.node.kind}/${run.node.reward} ${run.node.template} hp=${run.player.hp.toFixed(0)}/${run.build.stats.maxHp} relics=${run.build.relics.join(',')}`);
        node = run.node.id; roomStart = ticks;
      }
      if (trace && ticks - roomStart === ROOM_TICKS) {
        const p = run.player;
        console.log(`STALL phase=${run.phase} cleared=${w.cleared} player=(${p.x.toFixed(0)},${p.y.toFixed(0)}) ammo=${p.ammo} reload=${p.reloadT} wave=${w.waveIdx}/${w.waves.length} queue=${w.queue.length}`);
        for (const e of w.enemies) console.log(`  enemy ${e.def.id} (${e.x.toFixed(0)},${e.y.toFixed(0)}) hp=${e.hp.toFixed(0)} state=${e.state} los=${w.nav.los(p.x, p.y, e.x, e.y)}`);
        console.log('  doors', JSON.stringify(run.doors), 'obstacles near player', JSON.stringify(w.arena.obstacles.filter(o => o.alive && Math.abs(o.x - p.x) < 80 && Math.abs(o.y - p.y) < 80)));
      }
      if (ticks > MAX_TICKS || ticks - roomStart > ROOM_TICKS) { stalled = true; break; }
    }
  } catch (e) {
    crashed = String((e as Error)?.stack ?? e);
  }
  const base: RunSummary = run ? run.summary() : { seed, weapon: weaponId, won: false, biomeReached: 1, roomsCleared: 0, bossesKilled: 0, kills: 0, shards: 0, relics: [], duos: [], mods: [], seconds: 0, heat: 0, dmgDealt: 0, dmgTaken: 0 };
  const dmgBy: Record<string, number> = {};
  if (run) for (const src of [run.dmgBy, run.world.dmgBy]) for (const k in src) dmgBy[k] = Math.round((dmgBy[k] ?? 0) + src[k]);
  return { ...base, crashed, stalled, ticks, endDepth: run ? run.node.depth : 0, endKind: run ? run.node.kind : '', bossPhases, dmgBy };
}
