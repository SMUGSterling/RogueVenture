import { Rng, hash32 } from './rng';
import { World, type RoomKind } from './world';
import { generateArena } from './arena';
import { generateDungeon, type Dungeon, type DNode, BIOME_COUNT } from './dungeon';
import type { RelicDef } from './types';
import { Build, Player, heatPoints, noHeat, noMeta, type Heat, type MetaBonuses } from './player';
import type { Input } from './types';
import { RELICS, RELIC_BY_ID } from '../data/relics';
import { MODS, MOD_BY_ID } from '../data/weapons';
import { BOSS_BY_BIOME } from '../data/bosses';
import { BALANCE } from '../data/balance';
import { dist2 } from './math';

export type RunPhase = 'combat' | 'choice' | 'doors' | 'dead' | 'victory';
export interface ChoiceOption {
  kind: 'relic' | 'mod' | 'heal' | 'shards' | 'maxhp' | 'sacrifice';
  id?: string; name: string; desc: string; cost: number; tags?: string[]; rarity?: number;
}
export interface Choice { title: string; subtitle: string; source: 'relic' | 'mod' | 'shop' | 'event' | 'start' | 'boss'; options: ChoiceOption[]; rerollable: boolean }
export interface RunOpts {
  seed: number; weaponId?: string; meta?: MetaBonuses; heat?: Heat;
  /** continue past the Void Core into The Origin (the true final area) */
  origin?: boolean;
  /** relic ids that may be offered; omitted = every relic */
  relicPool?: readonly string[];
  /** ticks a player already standing in a doorway when doors open must wait (or step out) before it triggers; 0 = none */
  doorGrace?: number;
}
export interface RunSummary {
  seed: number; weapon: string; won: boolean;
  /** 1..3, or 4 inside The Origin */
  biomeReached: number;
  /** this run went for the true ending */
  origin?: boolean;
  /** non-purge objectives completed */
  objectives?: number; elitesCleared?: number; hitsTaken?: number; roomsCleared: number; bossesKilled: number; kills: number;
  shards: number; relics: string[]; duos: string[]; mods: string[]; seconds: number; heat: number;
  dmgDealt: number; dmgTaken: number;
}

const RARITY_W = [0, 5, 3.5, 1.5];

export class Run {
  seed: number; rng: Rng;
  dungeon: Dungeon; node!: DNode;
  world!: World; build: Build; player: Player;
  phase: RunPhase = 'combat';
  choice: Choice | null = null;
  private pending: Choice[] = [];
  private clearDelay = -1;
  private doorGrace = 0; private doorHold = 0;
  private startQueue: Choice[] = [];
  rerolls: number;
  ticks = 0; roomsCleared = 0; bossesKilled = 0; kills = 0; dmgDealt = 0; dmgTaken = 0;
  objectives = 0; elitesCleared = 0; hitsTaken = 0;
  readonly origin: boolean; readonly lastBiome: number;
  private relicPool: RelicDef[];
  /** relic ids first offered/seen this run (for the codex) */
  seen = new Set<string>();
  /** damage taken by source across the run */
  dmgBy: Record<string, number> = {};

  constructor(o: RunOpts) {
    this.seed = o.seed >>> 0; this.doorGrace = o.doorGrace ?? 0;
    this.rng = new Rng(hash32(this.seed ^ 0xa11ce));
    this.build = new Build(o.weaponId ?? 'rifle', o.meta ?? noMeta(), o.heat ?? noHeat());
    this.player = new Player();
    this.player.hp = this.build.stats.maxHp;
    this.player.dashCharges = this.build.stats.dashCharges;
    this.player.revives = this.build.meta.revives;
    this.rerolls = this.build.meta.rerolls;
    this.origin = o.origin === true; this.lastBiome = BIOME_COUNT - 1 + (this.origin ? 1 : 0);
    const allowed = o.relicPool ? new Set(o.relicPool) : null;
    this.relicPool = allowed ? RELICS.filter(r => allowed.has(r.id)) : RELICS;
    this.dungeon = generateDungeon(this.seed, this.lastBiome + 1);
    this.enter(this.dungeon.nodes[this.dungeon.start]);
    this.build.shards += this.build.meta.startShards;
    // start-of-run drafts (Heirloom Cache, Prototype Kit) are resolved before the first room goes live
    const starts: Choice[] = [];
    if (this.build.meta.startRelic) starts.push(this.relicChoice('start'));
    if (this.build.meta.startMod) { const c = this.modChoice(); if (c) starts.push({ ...c, title: 'Prototype Kit', source: 'start' }); }
    if (starts.length) { this.choice = starts.shift()!; this.startQueue = starts; this.phase = 'choice'; for (const o of this.choice.options) if (o.kind === 'relic') this.seen.add(o.id!); }
  }

  get doors() { return this.world.arena.doors; }
  get nextNodes(): DNode[] { return this.node.next.map(i => this.dungeon.nodes[i]); }
  get heatMult(): number { return 1 + heatPoints(this.build.heat) * BALANCE.heat.shardPerPoint; }

  private enter(n: DNode): void {
    const prevBiome = this.node?.biome ?? -1;
    if (this.world) for (const k in this.world.dmgBy) this.dmgBy[k] = (this.dmgBy[k] ?? 0) + this.world.dmgBy[k];
    this.node = n;
    if (n.biome !== prevBiome && this.build.state.laststand) this.build.state.laststand.used = 0;
    const kind: RoomKind = n.kind;
    const arena = generateArena(n.seed, n.biome, n.template, Math.max(1, n.next.length));
    this.world = new World({ seed: n.seed, arena, player: this.player, build: this.build, biome: n.biome, depth: n.depth, kind, bossId: BOSS_BY_BIOME[n.biome], objective: n.objective });
    this.phase = 'combat'; this.clearDelay = -1;
    if (n.kind === 'event') { this.pending.push(this.eventChoice()); this.clearDelay = 20; }
  }

  step(inp: Input): void {
    if (this.phase === 'choice' || this.phase === 'dead' || this.phase === 'victory') return;
    const w = this.world;
    const k0 = w.stats.kills, d0 = w.stats.dmgDealt, t0 = w.stats.dmgTaken, h0 = w.stats.hitsTaken;
    w.step(inp);
    this.ticks++;
    this.kills += w.stats.kills - k0; this.dmgDealt += w.stats.dmgDealt - d0; this.dmgTaken += w.stats.dmgTaken - t0; this.hitsTaken += w.stats.hitsTaken - h0;
    if (!this.player.alive) { this.phase = 'dead'; return; }
    if (this.phase === 'combat' && w.cleared) {
      if (this.clearDelay < 0) { this.clearDelay = 45; if (this.node.kind !== 'event') this.onCleared(); }
      else if (--this.clearDelay <= 0) this.nextChoice();
    } else if (this.phase === 'doors') {
      const p = this.player, ds = this.doors;
      let at = -1;
      for (let i = 0; i < ds.length; i++) if (dist2(p.x, p.y, ds[i].x, ds[i].y) < 42 * 42) { at = i; break; }
      if (at < 0) this.doorHold = 0; else if (this.doorHold > 0) this.doorHold--; else this.enterDoor(at);
    }
  }

  private onCleared(): void {
    const n = this.node, B = BALANCE.rewards, w = this.world;
    this.roomsCleared++;
    if (w.objective) this.objectives++;
    if (n.kind === 'elite') this.elitesCleared++;
    if (this.build.meta.clearHeal > 0) w.healPlayer(this.build.stats.maxHp * this.build.meta.clearHeal);
    if (n.kind === 'boss') {
      this.bossesKilled++;
      w.healPlayer(this.build.stats.maxHp * B.bossHealPct);
      if (n.biome === this.lastBiome) { this.clearDelay = 90; return; }
      this.pending.push(this.relicChoice('boss'));
      return;
    }
    if (n.kind === 'elite') { this.build.shards += 10 * this.build.stats.shardMult; w.emit('text', this.player.x, this.player.y - 58, 0, 0, `+${Math.round(10 * this.build.stats.shardMult)} ELITE BONUS`); }
    switch (n.reward) {
      case 'relic': this.pending.push(this.relicChoice('relic')); break;
      case 'mod': { const c = this.modChoice(); if (c) this.pending.push(c); break; }
      case 'heal': this.pending.push(this.shopChoice()); break;
      case 'shards': this.build.shards += B.shardRoom[Math.min(n.biome, B.shardRoom.length - 1)] * this.build.stats.shardMult; w.emit('text', this.player.x, this.player.y - 40, 0, 0, `+${Math.round(B.shardRoom[Math.min(n.biome, B.shardRoom.length - 1)] * this.build.stats.shardMult)} SHARDS`); break;
    }
  }

  private nextChoice(): void {
    if (this.node.kind === 'boss' && this.node.biome === this.lastBiome && this.world.cleared && !this.pending.length) { this.phase = 'victory'; return; }
    const c = this.pending.shift();
    if (c) { this.choice = c; this.phase = 'choice'; for (const o of c.options) if (o.kind === 'relic' && o.id) this.seen.add(o.id); }
    else {
      this.choice = null; this.phase = 'doors'; this.world.emit('door', 0, 0);
      // optional grace so a player standing in a doorway when the room clears still gets to choose
      const p = this.player;
      this.doorHold = this.doorGrace > 0 && this.doors.some(d => dist2(p.x, p.y, d.x, d.y) < 42 * 42) ? this.doorGrace : 0;
    }
  }

  private pickRelics(n: number): ChoiceOption[] {
    const pool = this.relicPool.filter(r => !this.build.has(r.id));
    const out: ChoiceOption[] = [];
    while (out.length < n && pool.length) {
      let tot = 0;
      for (const r of pool) tot += RARITY_W[r.rarity];
      let x = this.rng.next() * tot, idx = 0;
      for (; idx < pool.length - 1; idx++) { x -= RARITY_W[pool[idx].rarity]; if (x <= 0) break; }
      const r = pool.splice(idx, 1)[0];
      out.push({ kind: 'relic', id: r.id, name: r.name, desc: r.desc, cost: 0, tags: r.tags, rarity: r.rarity });
    }
    return out;
  }
  private relicChoice(source: Choice['source']): Choice {
    const title = source === 'boss' ? 'Boss Relic' : source === 'start' ? 'Starting Relic' : 'Relic Draft';
    return { title, subtitle: 'Choose one', source, options: this.pickRelics(3), rerollable: true };
  }
  private modChoice(): Choice | null {
    const pool = MODS.filter(m => (!m.weapon || m.weapon === this.build.weaponId) && this.build.modCount(m.id) < m.max);
    this.rng.shuffle(pool);
    // surface at least one weapon-specific mod when available
    const spec = pool.findIndex(m => m.weapon);
    if (spec > 2) { const t = pool[2]; pool[2] = pool[spec]; pool[spec] = t; }
    const opts = pool.slice(0, 3).map<ChoiceOption>(m => ({ kind: 'mod', id: m.id, name: m.name, desc: m.desc, cost: 0 }));
    return opts.length ? { title: 'Weapon Mod', subtitle: this.build.weapon.name, source: 'mod', options: opts, rerollable: true } : null;
  }
  private shopChoice(): Choice {
    const S = BALANCE.rewards.shop, pct = Math.round(BALANCE.rewards.healRoomPct * 100);
    const relic = this.pickRelics(1)[0];
    const options: ChoiceOption[] = [{ kind: 'heal', name: 'Field Repair', desc: `Restore ${pct}% of max health.`, cost: 0 }];
    if (relic) options.push({ ...relic, cost: S.relicCost, desc: relic.desc });
    options.push({ kind: 'maxhp', name: 'Reinforced Frame', desc: `+${S.maxHpGain} max health (and heal that much).`, cost: S.maxHpCost });
    return { title: 'Waystation', subtitle: 'Heal for free, or spend Shards', source: 'shop', options, rerollable: false };
  }
  private eventChoice(): Choice {
    return {
      title: 'Forgotten Shrine', subtitle: 'An offering is expected', source: 'event', rerollable: false,
      options: [
        { kind: 'sacrifice', name: 'Blood Offering', desc: 'Lose 20% of max health. Gain a random relic.', cost: 0 },
        { kind: 'shards', name: 'Scavenge', desc: 'Pry loose 18 Shards.', cost: 0 },
        { kind: 'heal', id: 'small', name: 'Rest', desc: 'Restore 15% of max health.', cost: 0 },
      ],
    };
  }

  canAfford(o: ChoiceOption): boolean { return this.build.shards >= o.cost; }

  /** Resolve the open choice. Returns false if the option is unaffordable/invalid. */
  choose(i: number): boolean {
    const c = this.choice;
    if (this.phase !== 'choice' || !c) return false;
    const o = c.options[i];
    if (!o || !this.canAfford(o)) return false;
    const b = this.build, p = this.player, w = this.world;
    b.shards -= o.cost;
    switch (o.kind) {
      case 'relic': b.addRelic(o.id!); w.emit('relic', p.x, p.y, 0, 0, o.id); break;
      case 'mod': b.addMod(o.id!); if (o.id === 'drum') p.ammo = b.weapon.magazine! + b.stats.magBonus; w.emit('relic', p.x, p.y, 0, 0, o.id); break;
      case 'heal': w.healPlayer(b.stats.maxHp * (o.id === 'small' ? 0.15 : BALANCE.rewards.healRoomPct)); break;
      case 'shards': b.shards += 18 * b.stats.shardMult; break;
      case 'maxhp': b.meta = { ...b.meta, hp: b.meta.hp + BALANCE.rewards.shop.maxHpGain }; b.recompute(); p.hp = Math.min(b.stats.maxHp, p.hp + BALANCE.rewards.shop.maxHpGain); break;
      case 'sacrifice': {
        p.hp = Math.max(1, p.hp - b.stats.maxHp * 0.2);
        const r = this.pickRelics(1)[0];
        if (r) { b.addRelic(r.id!); this.seen.add(r.id!); w.emit('relic', p.x, p.y, 0, 0, r.id); }
        break;
      }
    }
    p.hp = Math.min(p.hp, b.stats.maxHp);
    if (c.source === 'start') { // start-of-run picks: next one, or the fight begins
      const nx = this.startQueue.shift();
      if (nx) { this.choice = nx; for (const x of nx.options) if (x.kind === 'relic' && x.id) this.seen.add(x.id); } else { this.choice = null; this.phase = 'combat'; }
    }
    else this.nextChoice();
    return true;
  }
  reroll(): boolean {
    const c = this.choice;
    if (!c || !c.rerollable || this.rerolls <= 0) return false;
    this.rerolls--;
    const isMod = c.options[0]?.kind === 'mod', m = isMod ? this.modChoice() : null;
    const fresh = isMod ? (m ? { ...m, title: c.title, source: c.source } : null) : this.relicChoice(c.source);
    if (fresh) { this.choice = fresh; for (const o of fresh.options) if (o.id && o.kind === 'relic') this.seen.add(o.id); }
    return true;
  }
  enterDoor(i: number): boolean {
    if (this.phase !== 'doors') return false;
    const id = this.node.next[i];
    if (id === undefined) return false;
    this.enter(this.dungeon.nodes[id]);
    return true;
  }

  get over(): boolean { return this.phase === 'dead' || this.phase === 'victory'; }
  shardsEarned(): number {
    const won = this.phase === 'victory';
    return Math.floor((this.build.shards * (won ? 1 : BALANCE.deathKeep) + (won ? BALANCE.winBonus : 0)) * this.heatMult);
  }
  summary(): RunSummary {
    return {
      seed: this.seed, weapon: this.build.weaponId, won: this.phase === 'victory',
      biomeReached: this.node.biome + 1, roomsCleared: this.roomsCleared, bossesKilled: this.bossesKilled, kills: this.kills,
      shards: this.shardsEarned(), relics: this.build.relics.slice(), duos: [...this.build.duos], mods: this.build.mods.slice(),
      origin: this.origin, objectives: this.objectives, elitesCleared: this.elitesCleared, hitsTaken: this.hitsTaken,
      seconds: Math.round(this.ticks / 60), heat: heatPoints(this.build.heat), dmgDealt: Math.round(this.dmgDealt), dmgTaken: Math.round(this.dmgTaken),
    };
  }
}
export { RELIC_BY_ID, MOD_BY_ID };
