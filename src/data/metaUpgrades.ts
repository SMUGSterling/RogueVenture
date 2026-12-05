export interface UpgradeDef { id: string; name: string; desc: string; costs: number[]; glyph: string }

/** Permanent upgrades bought with Shards in the Hub. `costs.length` is the max rank. */
export const UPGRADES: UpgradeDef[] = [
  { id: 'vitality', name: 'Vitality Weave', desc: '+8 max health per rank.', costs: [40, 70, 110, 160, 220, 300, 400, 520], glyph: '✚' },
  { id: 'power', name: 'Core Tuning', desc: '+5% weapon damage per rank.', costs: [50, 90, 140, 200, 270, 360, 470, 600], glyph: '✦' },
  { id: 'plating', name: 'Ablative Plating', desc: '-5% damage taken per rank.', costs: [60, 120, 200, 300, 420], glyph: '⬢' },
  { id: 'dashcharge', name: 'Twin Thrusters', desc: '+1 dash charge. Charges refill 30% slower.', costs: [450], glyph: '➤' },
  { id: 'reroll', name: 'Reroll Tokens', desc: '+1 draft reroll per run, per rank.', costs: [60, 120, 200], glyph: '⟳' },
  { id: 'startrelic', name: 'Heirloom Cache', desc: 'Begin each run with a relic draft.', costs: [300], glyph: '◈' },
  { id: 'magnet', name: 'Shard Resonance', desc: '+10% Shards collected per rank.', costs: [50, 100, 170, 260, 380], glyph: '◆' },
  { id: 'recovery', name: 'Nanite Recovery', desc: 'Heal 2.5% max health per rank after each room.', costs: [90, 180, 300, 440], glyph: '❖' },
  { id: 'optics', name: 'Precision Optics', desc: '+2% critical chance per rank.', costs: [80, 140, 220, 320, 440], glyph: '✸' },
  { id: 'servos', name: 'Servo Tuning', desc: '+3% movement speed per rank.', costs: [100, 200, 320], glyph: '≫' },
  { id: 'stipend', name: 'Salvage Stipend', desc: 'Begin each run with 15 Shards per rank to spend at Waystations.', costs: [70, 140, 240], glyph: '¤' },
  { id: 'modkit', name: 'Prototype Kit', desc: 'Begin each run with a weapon mod draft.', costs: [500], glyph: '⚙' },
  { id: 'secondwind', name: 'Second Wind', desc: 'Once per run, revive at half health.', costs: [350], glyph: '♥' },
];
export const UPGRADE_BY_ID: Record<string, UpgradeDef> = Object.fromEntries(UPGRADES.map(u => [u.id, u]));

export interface HeatDef { id: 'speed' | 'hp' | 'dmg' | 'healing' | 'elites' | 'extraPhase'; name: string; desc: string; max: number; points: number }
/** Ascension modifiers. Unlocked by clearing a run; each point adds +15% Shards. */
export const HEAT: HeatDef[] = [
  { id: 'speed', name: 'Overclock', desc: 'Enemies move and act 10% faster per rank.', max: 3, points: 1 },
  { id: 'hp', name: 'Reinforced', desc: 'Enemies have 15% more health per rank.', max: 3, points: 1 },
  { id: 'dmg', name: 'Lethality', desc: 'Enemies deal 14% more damage per rank.', max: 3, points: 1 },
  { id: 'healing', name: 'Scarcity', desc: 'All healing reduced by 25% per rank.', max: 2, points: 1 },
  { id: 'elites', name: 'Elite Surge', desc: 'Any enemy may spawn as an elite.', max: 2, points: 1 },
  { id: 'extraPhase', name: 'Final Form', desc: 'Two-phase bosses gain a third, enraged phase at 25% health.', max: 1, points: 2 },
];
