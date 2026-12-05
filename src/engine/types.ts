import type { World } from './world';

export interface Input {
  /** movement axis, each in [-1,1] */
  mx: number; my: number;
  /** aim point in world space */
  ax: number; ay: number;
  fire: boolean; alt: boolean; dash: boolean;
}
export const emptyInput = (): Input => ({ mx: 0, my: 0, ax: 0, ay: 0, fire: false, alt: false, dash: false });

export type Tag = 'fire' | 'shock' | 'frost' | 'void' | 'dash' | 'crit' | 'kill' | 'proj' | 'shield' | 'summon' | 'blood';

export interface Stats {
  maxHp: number; moveSpeed: number;
  dmg: number; rate: number; crit: number; critMult: number;
  dashCharges: number; dashCd: number;
  armor: number; healMult: number; shardMult: number;
  bounces: number; pierce: number; pickupRange: number;
  // weapon-mod specific
  extraProj: number; arcBonus: number; chargeRate: number; extraDrones: number; magBonus: number;
}

export interface HitInfo {
  dmg: number; crit: boolean; proc: boolean;
  /** damage flavour, used by duo synergies */
  kind: 'weapon' | 'fire' | 'shock' | 'frost' | 'void' | 'phys';
  /** source position (for shields / knockback) */
  sx: number; sy: number;
}

export type RelicState = Record<string, number>;

export interface RelicDef {
  id: string; name: string; desc: string; tags: Tag[]; rarity: 1 | 2 | 3;
  stats?(s: Stats): void;
  /** before damage is applied to an enemy by a weapon hit; may mutate `h` */
  preHit?(w: World, e: Enemy, h: HitInfo, st: RelicState): void;
  onHit?(w: World, e: Enemy, h: HitInfo, st: RelicState): void;
  onCrit?(w: World, e: Enemy, h: HitInfo, st: RelicState): void;
  onKill?(w: World, e: Enemy, st: RelicState): void;
  onDash?(w: World, st: RelicState): void;
  onDashEnd?(w: World, st: RelicState): void;
  /** fired when a dash i-frame avoids damage */
  onDodge?(w: World, st: RelicState): void;
  onAttack?(w: World, st: RelicState): void;
  /** return true to cancel the damage */
  onDamaged?(w: World, dmg: number, st: RelicState): boolean | void;
  /** return true to prevent death */
  onFatal?(w: World, st: RelicState): boolean | void;
  onUpdate?(w: World, st: RelicState): void;
  onRoomStart?(w: World, st: RelicState): void;
  onShard?(w: World, st: RelicState): void;
  onHeal?(w: World, amount: number, overflow: number, st: RelicState): void;
}
export type HookName = 'preHit' | 'onHit' | 'onCrit' | 'onKill' | 'onDash' | 'onDashEnd' | 'onDodge' | 'onAttack' | 'onDamaged' | 'onFatal' | 'onUpdate' | 'onRoomStart' | 'onShard' | 'onHeal';

export interface DuoDef { id: string; name: string; desc: string; tags: [Tag, Tag] }

export interface ModDef {
  id: string; name: string; desc: string;
  /** restrict to one weapon id; undefined = any */
  weapon?: string; max: number;
  apply(s: Stats): void;
}

export type WeaponKind = 'rifle' | 'blade' | 'lance' | 'drones';
export interface WeaponDef {
  id: WeaponKind; name: string; desc: string; altName: string; altDesc: string; unlockCost: number;
  dmg: number; cooldown: number; altCooldown: number; altDmg: number;
  // kind-specific knobs
  magazine?: number; reload?: number; projSpeed?: number; spread?: number;
  arc?: number; range?: number;
  chargeTime?: number; minDmg?: number; beamWidth?: number;
  drones?: number; droneRange?: number;
}

export type AiKind = 'chaser' | 'kiter' | 'sniper' | 'charger' | 'bomber' | 'shield' | 'fabricator' | 'turret' | 'mortar' | 'mender' | 'phantom' | 'lasher' | 'boss' | 'dummy';
export interface EnemyDef {
  id: string; name: string; ai: AiKind;
  hp: number; speed: number; r: number; dmg: number;
  /** spawn budget cost; 0 = never spawned by waves */
  cost: number;
  /** first biome index (0..2) where it appears */
  biome: number;
  range: number; windup: number; cooldown: number;
  projSpeed?: number; shards: number;
  /** on death, spawn `n` of `id` */
  split?: { id: string; n: number };
  color: string; shape: 'tri' | 'dart' | 'square' | 'diamond' | 'hex' | 'circle' | 'star' | 'shield' | 'gear' | 'cross' | 'ghost' | 'blob' | 'eye' | 'boss';
}

export interface BossAttack {
  /** seconds */
  dur: number;
  /** boss holds still while attacking */
  rooted?: boolean;
  /** called every tick with frame index f (0-based) */
  run(w: World, b: Enemy, f: number): void;
}
export interface BossDef {
  id: string; name: string; title: string; biome: number;
  hp: number; r: number; speed: number; contact: number;
  /** attack ids per phase (index 0 = phase 1). Phase 3 only exists with the Extra Phase heat modifier. */
  phases: string[][];
  /** seconds between attacks per phase */
  rest: number[];
  attacks: Record<string, BossAttack>;
  color: string;
}

export interface Enemy {
  id: number; def: EnemyDef; alive: boolean;
  x: number; y: number; r: number;
  /** knockback velocity */
  kx: number; ky: number;
  hp: number; maxHp: number; dmgMult: number; speedMult: number;
  state: 'spawn' | 'move' | 'windup' | 'attack' | 'recover';
  timer: number; cd: number; facing: number;
  elite: boolean;
  // statuses (seconds)
  burn: number; burnDps: number; burnTick: number;
  chill: number; chillStacks: number; freeze: number; freezeImmune: number;
  vuln: number; stun: number; hexed: boolean; lastHitTick: number;
  flash: number;
  // AI scratch
  tx: number; ty: number; a: number; b: number; ownerId: number; strafe: number;
  // boss
  boss: BossDef | null; phase: number; invuln: number; atk: string; atkF: number; rest: number; lastAtk: string;
  dvx: number; dvy: number; dashT: number;
}

export interface Telegraph {
  shape: 'circle' | 'line' | 'cone';
  x: number; y: number;
  /** circle radius / cone radius / line length */
  r: number;
  ang: number;
  /** line width or cone half-angle */
  w: number;
  t: number; dur: number;
  dmg: number;
  /** owner enemy id (0 = none); telegraph is cancelled if owner dies. follow = stick to owner position */
  owner: number; follow: boolean;
  /** 1 = hurts player, 0 = hurts enemies */
  team: number;
  /** also hurts enemies (bomber blast) */
  ff: boolean;
  /** leave a hostile fire field (seconds) */
  burnField: number;
  done: boolean;
}

export interface Field {
  kind: 'fire' | 'gravity' | 'decoy' | 'lavaPool';
  x: number; y: number; r: number; life: number; maxLife: number;
  dps: number; team: number; tick: number;
}

export interface Pickup { x: number; y: number; vx: number; vy: number; kind: 0 | 1; value: number; life: number; alive: boolean }

export interface Obstacle { x: number; y: number; w: number; h: number; hp: number; maxHp: number; kind: 'wall' | 'crate' | 'pylon'; alive: boolean }
export interface Hazard {
  kind: 'lava' | 'spikes' | 'pylon';
  x: number; y: number; w: number; h: number;
  /** pylon zap radius */
  r: number;
  period: number; offset: number;
  /** runtime: is currently dealing damage */
  active: boolean; warn: number;
}
export interface Arena {
  template: string; biome: number;
  w: number; h: number;
  obstacles: Obstacle[]; hazards: Hazard[];
  spawns: { x: number; y: number }[];
  start: { x: number; y: number };
  doors: { x: number; y: number }[];
}

export interface FxEvent {
  t: 'shoot' | 'hit' | 'crit' | 'kill' | 'explode' | 'dash' | 'hurt' | 'pickup' | 'lightning' | 'beam' | 'slash' | 'shield' | 'deflect'
    | 'bossPhase' | 'bossRoar' | 'bossDie' | 'spawn' | 'text' | 'heal' | 'casing' | 'telegraph' | 'freeze' | 'relic' | 'crate' | 'zap' | 'reload' | 'charge' | 'dodge' | 'door';
  x: number; y: number;
  x2?: number; y2?: number;
  /** generic magnitude: damage, radius, weapon index... */
  v?: number;
  a?: number;
  s?: string;
  c?: string;
}
