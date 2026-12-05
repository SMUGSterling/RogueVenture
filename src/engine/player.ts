import type { Stats, RelicDef, RelicState, HookName, Tag } from './types';
import { BALANCE } from '../data/balance';
import { RELIC_BY_ID, DUOS } from '../data/relics';
import { MOD_BY_ID, WEAPONS } from '../data/weapons';

export interface MetaBonuses {
  hp: number; dashCharges: number; dmg: number; armor: number; shardMult: number;
  rerolls: number; revives: number; clearHeal: number; startRelic: boolean;
  crit: number; speed: number; startShards: number; startMod: boolean;
}
export const noMeta = (): MetaBonuses => ({ hp: 0, dashCharges: 0, dmg: 0, armor: 0, shardMult: 0, rerolls: 0, revives: 0, clearHeal: 0, startRelic: false, crit: 0, speed: 0, startShards: 0, startMod: false });

/** Heat modifier ranks. */
export interface Heat { speed: number; hp: number; dmg: number; healing: number; elites: number; extraPhase: number }
export const noHeat = (): Heat => ({ speed: 0, hp: 0, dmg: 0, healing: 0, elites: 0, extraPhase: 0 });
export const heatPoints = (h: Heat) => h.speed + h.hp + h.dmg + h.healing + h.elites + h.extraPhase * 2;

export interface Drone { x: number; y: number; cd: number }

export class Player {
  x = 0; y = 0; r = BALANCE.player.radius;
  vx = 0; vy = 0; kx = 0; ky = 0;
  hp = 100; barrier = 0; alive = true;
  aim = 0; ax = 0; ay = 0;
  iframes = 0; dashIf = 0; dashT = 0; dashDx = 0; dashDy = 0;
  dashCharges = 1; dashRecharge = 0; dashHeld = false; dodgeIcd = 0;
  // weapon
  cd = 0; ammo = 0; reloadT = 0; charge = 0; lastCharge = 0; altCd = 0; attackCount = 0; echoT = 0;
  fireHeld = false;
  drones: Drone[] = [];
  // buffs
  dmgBuffT = 0; dmgBuff = 0; speedBuffT = 0; tempoT = 0;
  revives = 0; flash = 0; moveT = 0;
}

/** Everything about the player's build that persists between rooms of a run. */
export class Build {
  relics: string[] = [];
  mods: string[] = [];
  state: Record<string, RelicState> = {};
  stats!: Stats;
  duos = new Set<string>();
  shards = 0;
  hooks: Record<HookName, [RelicDef, RelicState][]> = {} as any;
  constructor(public weaponId: string = 'rifle', public meta: MetaBonuses = noMeta(), public heat: Heat = noHeat()) {
    this.recompute();
  }
  get weapon() { return WEAPONS[this.weaponId]; }
  has(id: string): boolean { return this.relics.includes(id); }
  addRelic(id: string): void {
    if (this.has(id) || !RELIC_BY_ID[id]) return;
    this.relics.push(id);
    this.state[id] = {};
    this.recompute();
  }
  modCount(id: string): number { let n = 0; for (const m of this.mods) if (m === id) n++; return n; }
  addMod(id: string): void { this.mods.push(id); this.recompute(); }
  recompute(): void {
    const P = BALANCE.player, m = this.meta;
    const s: Stats = {
      maxHp: P.hp + m.hp, moveSpeed: P.speed * (1 + m.speed), dmg: 1 + m.dmg, rate: 1, crit: P.crit + m.crit, critMult: P.critMult,
      dashCharges: P.dashCharges + m.dashCharges, dashCd: P.dashCd * (1 + m.dashCharges * P.extraChargeCd), armor: 1 - m.armor, healMult: 1, shardMult: 1 + m.shardMult,
      bounces: 0, pierce: 0, pickupRange: P.pickupRange, extraProj: 0, arcBonus: 0, chargeRate: 0, extraDrones: 0, magBonus: 0,
    };
    for (const id of this.mods) MOD_BY_ID[id]?.apply(s);
    const names: HookName[] = ['preHit', 'onHit', 'onCrit', 'onKill', 'onDash', 'onDashEnd', 'onDodge', 'onAttack', 'onDamaged', 'onFatal', 'onUpdate', 'onRoomStart', 'onShard', 'onHeal'];
    for (const n of names) this.hooks[n] = [];
    for (const id of this.relics) {
      const def = RELIC_BY_ID[id];
      def.stats?.(s);
      const st = (this.state[id] ??= {});
      for (const n of names) if (def[n]) this.hooks[n].push([def, st]);
    }
    s.healMult *= Math.max(0.1, 1 + this.heat.healing * BALANCE.heat.healPerRank);
    this.stats = s;
    this.duos.clear();
    for (const d of DUOS) if (duoActive(this.relics, d.tags[0], d.tags[1])) this.duos.add(d.id);
  }
}

/** A duo triggers when two *different* relics supply the two tags. */
export function duoActive(relics: string[], a: Tag, b: Tag): boolean {
  for (const ra of relics) {
    if (!RELIC_BY_ID[ra].tags.includes(a)) continue;
    for (const rb of relics) if (rb !== ra && RELIC_BY_ID[rb].tags.includes(b)) return true;
  }
  return false;
}
