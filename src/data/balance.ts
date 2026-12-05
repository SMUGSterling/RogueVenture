/**
 * Central tuning table. `npm run sim` reads these; adjust here, not in engine code.
 */
export const BALANCE = {
  player: {
    hp: 100, speed: 235, radius: 12,
    dashSpeed: 720, dashTime: 0.17, dashIframes: 0.26, dashCd: 1.15, dashCharges: 1,
    hurtIframes: 0.55, crit: 0.08, critMult: 2, pickupRange: 110,
  },
  /** per-weapon outgoing damage multiplier — the knob used for weapon parity */
  weaponTuning: { rifle: 1.0, blade: 1.0, lance: 1.0, drones: 1.0 } as Record<string, number>,
  /** per-biome enemy scaling */
  biome: [
    { hp: 1.0, dmg: 1.0, speed: 1.0 },
    { hp: 1.55, dmg: 1.25, speed: 1.05 },
    { hp: 2.2, dmg: 1.5, speed: 1.1 },
  ],
  /** extra hp per room depth inside a biome */
  depthHp: 0.06,
  waves: {
    /** budget = base + perDepth*depth + perBiome*biome */
    base: 9, perDepth: 1.6, perBiome: 5,
    eliteBudgetMult: 1.25, eliteChance: 0.0, eliteRoomChance: 0.45,
    maxAlive: 16, spawnDelay: 0.85,
  },
  elite: { hp: 1.9, dmg: 1.25, shards: 3 },
  boss: { hpMult: [1.0, 1.0, 1.0], dmgMult: [1.0, 1.0, 1.0], transitionInvuln: 1.6, shards: [30, 45, 70] },
  rewards: {
    healRoomPct: 0.35, shardRoom: [22, 32, 44], clearHealPct: 0.0,
    healthOrbChance: 0.06, healthOrb: 7,
    shop: { relicCost: 30, maxHpCost: 20, maxHpGain: 15 },
    bossHealPct: 0.4,
  },
  hazards: { lavaDps: 14, spikeDmg: 12, pylonDmg: 14, pylonRadius: 105 },
  heat: {
    speedPerRank: 0.1, hpPerRank: 0.15, dmgPerRank: 0.14, healPerRank: -0.25, elitePerRank: 0.2,
    shardPerPoint: 0.15,
  },
  shardsPerKillMult: 1.0,
  /** shards kept on death vs. win */
  deathKeep: 1.0, winBonus: 50,
};
