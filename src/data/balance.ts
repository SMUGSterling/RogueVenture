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
  weaponTuning: { rifle: 1.36, blade: 1.42, lance: 1.07, drones: 0.59 } as Record<string, number>,
  /** per-biome enemy scaling */
  biome: [
    { hp: 1.0, dmg: 0.74, speed: 1.0 },
    { hp: 2.0, dmg: 1.4, speed: 1.06 },
    { hp: 5.0, dmg: 3.2, speed: 1.15 },
    { hp: 9.0, dmg: 8.2, speed: 1.4 },
  ],
  /** global multipliers on every non-boss enemy */
  enemyHpMult: 2.8, enemyDmgMult: 2.4,
  /** extra hp per room depth inside a biome */
  depthHp: 0.06,
  waves: {
    /** budget = base + perDepth*depth + perBiome*biome */
    base: 24, perDepth: 3, perBiome: 9, originBudgetMult: 1.8,
    eliteBudgetMult: 1.25, eliteChance: 0.0, eliteRoomChance: 0.45,
    maxAlive: 22, spawnDelay: 0.7,
  },
  elite: { hp: 1.9, dmg: 1.25, shards: 3 },
  boss: { hpMult: [3.0, 4.5, 5.5, 12.0], dmgMult: [1.6, 2.0, 3.0, 5.0], transitionInvuln: 1.6, potshotEvery: [1.0, 0.8, 0.6], potshotDmg: 8, shards: [30, 45, 70, 120] },
  rewards: {
    healRoomPct: 0.35, shardRoom: [22, 32, 44, 56], clearHealPct: 0.0,
    healthOrbChance: 0.06, healthOrb: 7,
    shop: { relicCost: 70, maxHpCost: 45, maxHpGain: 15 },
    bossHealPct: 0.4,
  },
  hazards: { lavaDps: 14, spikeDmg: 12, pylonDmg: 14, pylonRadius: 105 },
  heat: {
    speedPerRank: 0.1, hpPerRank: 0.15, dmgPerRank: 0.14, healPerRank: -0.25, elitePerRank: 0.2,
    shardPerPoint: 0.06,
  },
  /** frontal damage a Bulwark's guard absorbs before it breaks, and the stagger that follows */
  /** alternate room objectives: hold out on a timer / stand in the uplink zone until it charges */
  objectives: { chance: 0.2, surviveSecs: [32, 36, 40, 44], uplinkSecs: [20, 22, 24, 26], uplinkRadius: 125, pressure: 0.34, spawnEvery: 1.15, bonusShards: 8 },
  /** share of max health a Graft Mender pulse restores */
  menderHeal: 0.08,
  shieldGuard: 45, shieldStagger: 1.8,
  /** what `npm run sim` accepts as a weekend-sized game */
  campaignTarget: { minHours: 8, maxHours: 14, minFinish: 0.9 },
  /** Heat a clear needs to break the 1st..4th Seal */
  sealHeat: [0, 3, 5, 9],
  /** Forge price = listed cost x base x (1 + perRank x rank index); one-rank upgrades use `single`. The main lever on campaign length. */
  forgeCost: { base: 1.6, perRank: 1.6, single: 9 },
  shardsPerKillMult: 1.0,
  /** shards kept on death vs. win */
  deathKeep: 1.0, winBonus: 50,
};
