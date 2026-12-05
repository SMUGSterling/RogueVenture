import { World, type RoomKind } from '../src/engine/world';
import { generateArena, type Template } from '../src/engine/arena';
import { Build } from '../src/engine/player';
import { Rng } from '../src/engine/rng';
import { emptyInput, type Input } from '../src/engine/types';
import { ENEMIES } from '../src/data/enemies';
import { BALANCE } from '../src/data/balance';

// Mechanics tests assert exact numbers, so they run with the per-weapon parity knob neutralised.
for (const k in BALANCE.weaponTuning) BALANCE.weaponTuning[k] = 1;

export function mkWorld(o: { seed?: number; kind?: RoomKind; weapon?: string; relics?: string[]; biome?: number; template?: Template; bossId?: string; build?: Build; objective?: 'purge' | 'survive' | 'uplink' } = {}): World {
  const build = o.build ?? new Build(o.weapon ?? 'rifle');
  for (const r of o.relics ?? []) build.addRelic(r);
  const arena = generateArena(o.seed ?? 1, o.biome ?? 0, o.template ?? 'open', 2);
  return new World({ seed: o.seed ?? 1, arena, build, kind: o.kind ?? 'empty', biome: o.biome ?? 0, bossId: o.bossId, objective: o.objective });
}
/** Spawn an active enemy near the player (default 60 units to the right). */
export function mkEnemy(w: World, id = 'grunt', dx = 60, dy = 0) {
  const e = w.spawnEnemy(ENEMIES[id], w.player.x + dx, w.player.y + dy, {});
  e.cd = 99; // keep it passive unless a test wants otherwise
  return e;
}
export function input(p: Partial<Input> = {}): Input { return { ...emptyInput(), ...p }; }
export function run(w: World, ticks: number, inp: Input | ((t: number) => Input) = emptyInput()): void {
  for (let i = 0; i < ticks; i++) w.step(typeof inp === 'function' ? inp(i) : inp);
}
/** Aim at an enemy and hold fire. */
export const fireAt = (w: World, e: { x: number; y: number }, extra: Partial<Input> = {}): Input => input({ ax: e.x, ay: e.y, fire: true, ...extra });

export function randomTape(seed: number, n: number): Input[] {
  const r = new Rng(seed), tape: Input[] = [];
  let cur = emptyInput();
  for (let i = 0; i < n; i++) {
    if (i % 12 === 0) cur = { mx: r.int(-1, 1), my: r.int(-1, 1), ax: r.range(100, 1300), ay: r.range(100, 800), fire: r.chance(0.8), alt: r.chance(0.2), dash: r.chance(0.3) };
    else cur = { ...cur, dash: false };
    tape.push(cur);
  }
  return tape;
}
