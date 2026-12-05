/**
 * Central tuning table. `npm run sim` reads these; adjust here, not in engine code.
 */
export const BALANCE = {
  player: {
    hp: 100, speed: 225, radius: 12,
    dashSpeed: 720, dashTime: 0.17, dashIframes: 0.26, dashCd: 1.15, dashCharges: 1, extraChargeCd: 0.3,
    hurtIframes: 0.55, crit: 0.08, critMult: 2, pickupRange: 110,
  },
  /** per-weapon outgoing damage multiplier — the knob used for weapon parity */
  weaponTuning: { rifle: 1.3, blade: 1.38, lance: 0.99, drones: 0.69 } as Record<string, number>,
  /** per-biome enemy scaling */
  biome: [
    { hp: 1.0, dmg: 0.8, speed: 1.0 },
    { hp: 2.0, dmg: 1.4, speed: 1.06 },
    { hp: 4.4, dmg: 2.95, speed: 1.15 },
  ],
  /** global multipliers on every non-boss enemy */
  enemyHpMult: 2.8, enemyDmgMult: 2.4,
  /** extra hp per room depth inside a biome */
  depthHp: 0.06,
  waves: {
    /** budget = base + perDepth*depth + perBiome*biome */
    base: 24, perDepth: 3, perBiome: 9,
    eliteBudgetMult: 1.25, eliteChance: 0.0, eliteRoomChance: 0.45,
    maxAlive: 22, spawnDelay: 0.7,
  },
  elite: { hp: 1.9, dmg: 1.25, shards: 3 },
  boss: { hpMult: [3.0, 4.5, 5.5], dmgMult: [1.6, 2.0, 3.0], transitionInvuln: 1.6, potshotEvery: [1.0, 0.8, 0.6], potshotDmg: 8, shards: [30, 45, 70] },
  rewards: {
    healRoomPct: 0.35, shardRoom: [22, 32, 44], clearHealPct: 0.0,
    healthOrbChance: 0.06, healthOrb: 7,
    shop: { relicCost: 70, maxHpCost: 45, maxHpGain: 15 },
    bossHealPct: 0.4,
  },
  hazards: { lavaDps: 14, spikeDmg: 12, pylonDmg: 14, pylonRadius: 105 },
  heat: {
    speedPerRank: 0.1, hpPerRank: 0.15, dmgPerRank: 0.14, healPerRank: -0.25, elitePerRank: 0.2,
    shardPerPoint: 0.15,
  },
  /** frontal damage a Bulwark's guard absorbs before it breaks, and the stagger that follows */
  /** share of max health a Graft Mender pulse restores */
  menderHeal: 0.08,
  shieldGuard: 45, shieldStagger: 1.8,
  shardsPerKillMult: 1.0,
  /** shards kept on death vs. win */
  deathKeep: 1.0, winBonus: 50,
};
