import { World } from '../engine/world';
import { generateArena } from '../engine/arena';
import { Build } from '../engine/player';
import { emptyInput } from '../engine/types';
import { ENEMIES } from '../data/enemies';
import { Rng } from '../engine/rng';

export interface StressResult { avgMs: number; p95Ms: number; maxMs: number; minProjectiles: number; minEnemies: number; ticks: number }

/**
 * Entity stress test: keeps `nProj` live projectiles and `nEnemies` live enemies in one arena
 * and measures wall-clock cost per fixed tick. A 60fps frame has 16.6ms; the budget here is 4ms.
 */
export function stressWorld(nProj: number, nEnemies: number, ticks: number): StressResult {
  const rng = new Rng(5);
  const build = new Build('rifle');
  build.meta.hp = 1e9; build.recompute();
  const w = new World({ seed: 5, arena: generateArena(5, 0, 'pillars', 2), build, kind: 'empty' });
  w.player.hp = 1e9;
  const types = ['grunt', 'swarmer', 'gunner', 'charger', 'shield', 'lasher', 'mortar'];
  const top = () => {
    for (let n = w.aliveCount(); n < nEnemies; n++) {
      const s = rng.pick(w.arena.spawns);
      const e = w.spawnEnemy(ENEMIES[rng.pick(types)], s.x + rng.range(-10, 10), s.y + rng.range(-10, 10), {});
      e.hp = e.maxHp = 1e7;
    }
    while (w.projectiles.count < nProj + 60) {
      const team = rng.chance(0.5) ? 0 : 1;
      w.spawnShot(team, rng.range(80, w.arena.w - 80), rng.range(80, w.arena.h - 80), rng.range(0, 6.283), rng.range(120, 420), 1, { life: 30, bounces: 1e6, pierce: 1e6 });
    }
  };
  const inp = emptyInput();
  top();
  for (let i = 0; i < 60; i++) { top(); w.step(inp); } // warm-up / JIT
  const times: number[] = [];
  let minP = 1e9, minE = 1e9;
  for (let i = 0; i < ticks; i++) {
    top();
    inp.mx = Math.sin(i * 0.03); inp.my = Math.cos(i * 0.02); inp.ax = w.player.x + 100; inp.ay = w.player.y; inp.fire = true;
    minP = Math.min(minP, w.projectiles.count); minE = Math.min(minE, w.aliveCount());
    const t0 = performance.now();
    w.step(inp);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return {
    avgMs: times.reduce((a, b) => a + b, 0) / times.length, p95Ms: times[Math.floor(times.length * 0.95)], maxMs: times[times.length - 1],
    minProjectiles: minP, minEnemies: minE, ticks,
  };
}
