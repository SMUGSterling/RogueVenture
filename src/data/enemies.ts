import type { EnemyDef } from '../engine/types';

const E = (d: EnemyDef) => d;
/** 14 spawnable archetypes + 2 spawned-only helpers + training dummy. */
export const ENEMIES: Record<string, EnemyDef> = {
  grunt: E({ id: 'grunt', name: 'Slag Grunt', ai: 'chaser', hp: 42, speed: 165, r: 14, dmg: 11, cost: 1, biome: 0, range: 46, windup: 0.42, cooldown: 0.9, shards: 1, color: '#ff7a3c', shape: 'tri' }),
  swarmer: E({ id: 'swarmer', name: 'Rivet Mite', ai: 'chaser', hp: 13, speed: 255, r: 8, dmg: 6, cost: 0.5, biome: 0, range: 26, windup: 0.3, cooldown: 0.7, shards: 1, color: '#ffd23c', shape: 'dart' }),
  gunner: E({ id: 'gunner', name: 'Bolt Thrower', ai: 'kiter', hp: 30, speed: 105, r: 13, dmg: 8, cost: 1.5, biome: 0, range: 330, windup: 0.4, cooldown: 1.7, projSpeed: 340, shards: 2, color: '#ff4f7a', shape: 'diamond' }),
  bomber: E({ id: 'bomber', name: 'Cinder Runner', ai: 'bomber', hp: 22, speed: 235, r: 11, dmg: 20, cost: 1.5, biome: 0, range: 58, windup: 0.62, cooldown: 0, shards: 2, color: '#ff3030', shape: 'circle' }),
  charger: E({ id: 'charger', name: 'Ram Hauler', ai: 'charger', hp: 70, speed: 105, r: 17, dmg: 17, cost: 2.5, biome: 0, range: 330, windup: 0.72, cooldown: 2.2, shards: 3, color: '#ff9d1c', shape: 'square' }),
  fabricator: E({ id: 'fabricator', name: 'Fabricator', ai: 'fabricator', hp: 78, speed: 55, r: 18, dmg: 0, cost: 3.5, biome: 0, range: 0, windup: 1.0, cooldown: 6.5, shards: 4, color: '#c58bff', shape: 'gear' }),
  shield: E({ id: 'shield', name: 'Bulwark', ai: 'shield', hp: 95, speed: 98, r: 17, dmg: 14, cost: 3, biome: 1, range: 54, windup: 0.5, cooldown: 1.1, shards: 3, color: '#5cf2c0', shape: 'shield' }),
  splitter: E({ id: 'splitter', name: 'Sap Clot', ai: 'chaser', hp: 58, speed: 120, r: 16, dmg: 11, cost: 2, biome: 1, range: 44, windup: 0.45, cooldown: 1.0, shards: 2, split: { id: 'splitling', n: 2 }, color: '#9be24a', shape: 'blob' }),
  mortar: E({ id: 'mortar', name: 'Spore Lobber', ai: 'mortar', hp: 40, speed: 80, r: 14, dmg: 15, cost: 2.5, biome: 1, range: 480, windup: 1.0, cooldown: 2.8, shards: 3, color: '#e2c84a', shape: 'hex' }),
  mender: E({ id: 'mender', name: 'Graft Mender', ai: 'mender', hp: 46, speed: 112, r: 13, dmg: 0, cost: 2.5, biome: 1, range: 170, windup: 0.8, cooldown: 4.2, shards: 3, color: '#4aff8a', shape: 'cross' }),
  phantom: E({ id: 'phantom', name: 'Null Phantom', ai: 'phantom', hp: 48, speed: 130, r: 13, dmg: 15, cost: 2.5, biome: 2, range: 70, windup: 0.55, cooldown: 3.2, shards: 3, color: '#b06bff', shape: 'ghost' }),
  sniper: E({ id: 'sniper', name: 'Void Lancer', ai: 'sniper', hp: 34, speed: 90, r: 13, dmg: 19, cost: 2.5, biome: 2, range: 620, windup: 1.0, cooldown: 3.0, projSpeed: 900, shards: 3, color: '#6bb4ff', shape: 'eye' }),
  lasher: E({ id: 'lasher', name: 'Flux Lasher', ai: 'lasher', hp: 66, speed: 70, r: 16, dmg: 9, cost: 3, biome: 2, range: 300, windup: 0.6, cooldown: 3.0, projSpeed: 220, shards: 3, color: '#ff6bf0', shape: 'star' }),
  // spawned-only
  turret: E({ id: 'turret', name: 'Auto-Turret', ai: 'turret', hp: 34, speed: 0, r: 12, dmg: 7, cost: 0, biome: 0, range: 460, windup: 0.5, cooldown: 2.3, projSpeed: 350, shards: 1, color: '#d8a0ff', shape: 'square' }),
  splitling: E({ id: 'splitling', name: 'Sap Bud', ai: 'chaser', hp: 18, speed: 230, r: 9, dmg: 7, cost: 0, biome: 1, range: 28, windup: 0.32, cooldown: 0.8, shards: 1, color: '#c4f27a', shape: 'blob' }),
  dummy: E({ id: 'dummy', name: 'Training Dummy', ai: 'dummy', hp: 100000, speed: 0, r: 16, dmg: 0, cost: 0, biome: 9, range: 0, windup: 0, cooldown: 0, shards: 0, color: '#8899aa', shape: 'hex' }),
};
export const SPAWNABLE = Object.values(ENEMIES).filter(e => e.cost > 0);
