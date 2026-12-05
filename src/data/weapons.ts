import type { WeaponDef, ModDef } from '../engine/types';

export const WEAPONS: Record<string, WeaponDef> = {
  rifle: {
    id: 'rifle', name: 'Pulse Rifle', unlockCost: 0,
    desc: 'Rapid-fire energy bolts. 24-round cell, short reload.',
    altName: 'Overcharge Shell', altDesc: 'Lob an explosive shell that detonates on impact.',
    dmg: 9, cooldown: 0.12, magazine: 24, reload: 1.0, projSpeed: 760, spread: 0.05,
    altCooldown: 5, altDmg: 48,
  },
  blade: {
    id: 'blade', name: 'Arc Blade', unlockCost: 120,
    desc: 'Wide melee cleave. Swings deflect enemy projectiles back at double damage.',
    altName: 'Cyclone', altDesc: 'Spin in a full circle, knocking enemies away.',
    dmg: 30, cooldown: 0.36, arc: 2.2, range: 86,
    altCooldown: 4, altDmg: 42,
  },
  lance: {
    id: 'lance', name: 'Rail Lance', unlockCost: 220,
    desc: 'Hold to charge, release a piercing beam that punches through everything in line.',
    altName: 'Anchor Pulse', altDesc: 'Point-blank shockwave that stuns and shoves.',
    dmg: 105, minDmg: 20, cooldown: 0.22, chargeTime: 0.85, beamWidth: 13, range: 900,
    altCooldown: 6, altDmg: 26,
  },
  drones: {
    id: 'drones', name: 'Orbital Drones', unlockCost: 350,
    desc: 'Two autonomous drones orbit and fire on their own. Hold fire to station them at your cursor with boosted fire rate.',
    altName: 'Overdrive Burst', altDesc: 'Each drone detonates a shockwave at its position.',
    dmg: 7, cooldown: 0.3, drones: 2, droneRange: 270, projSpeed: 700,
    altCooldown: 7, altDmg: 34,
  },
};
export const WEAPON_IDS = ['rifle', 'blade', 'lance', 'drones'] as const;

export const MODS: ModDef[] = [
  { id: 'overclock', name: 'Overclocked Cycler', desc: '+18% attack speed.', max: 4, apply: s => { s.rate += 0.18; } },
  { id: 'caliber', name: 'Dense Core', desc: '+20% weapon damage.', max: 4, apply: s => { s.dmg += 0.2; } },
  { id: 'honed', name: 'Honed Emitters', desc: '+10% crit chance, +25% crit damage.', max: 3, apply: s => { s.crit += 0.1; s.critMult += 0.25; } },
  { id: 'split', name: 'Split Barrel', desc: 'Pulse Rifle fires +1 bolt per shot.', weapon: 'rifle', max: 2, apply: s => { s.extraProj += 1; } },
  { id: 'drum', name: 'Drum Cell', desc: '+12 magazine and bolts pierce +1 enemy.', weapon: 'rifle', max: 2, apply: s => { s.magBonus += 12; s.pierce += 1; } },
  { id: 'widearc', name: 'Crescent Edge', desc: 'Arc Blade swings 35% wider and reach further.', weapon: 'blade', max: 2, apply: s => { s.arcBonus += 0.35; } },
  { id: 'whet', name: 'Resonant Edge', desc: 'Arc Blade: +30% damage, deflected shots pierce.', weapon: 'blade', max: 2, apply: s => { s.dmg += 0.3; s.pierce += 1; } },
  { id: 'capacitor', name: 'Fast Capacitor', desc: 'Rail Lance charges 30% faster.', weapon: 'lance', max: 3, apply: s => { s.chargeRate += 0.3; } },
  { id: 'prismlens', name: 'Refraction Lens', desc: 'Rail Lance beam reflects off one extra wall.', weapon: 'lance', max: 2, apply: s => { s.bounces += 1; } },
  { id: 'wingman', name: 'Wingman Chassis', desc: 'Deploy +1 Orbital Drone.', weapon: 'drones', max: 2, apply: s => { s.extraDrones += 1; } },
  { id: 'targeting', name: 'Targeting Mesh', desc: 'Drones: +25% damage and shots pierce +1.', weapon: 'drones', max: 2, apply: s => { s.dmg += 0.25; s.pierce += 1; } },
];
export const MOD_BY_ID: Record<string, ModDef> = Object.fromEntries(MODS.map(m => [m.id, m]));
