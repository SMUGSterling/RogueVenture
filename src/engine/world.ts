import { Rng } from './rng';
import { DT } from './loop';
import { Pool } from './pool';
import { SpatialHash } from './spatialHash';
import { Nav } from './nav';
import { Player, Build } from './player';
import { TAU, clamp, dist, dist2, resolveCircleAABB, pointSegDist, inCone, circleAABB } from './math';
import type { Arena, Enemy, EnemyDef, Field, FxEvent, HitInfo, Input, Obstacle, Pickup, Telegraph, HookName } from './types';
import { BALANCE } from '../data/balance';
import { ENEMIES, SPAWNABLE } from '../data/enemies';
import { BOSSES } from '../data/bosses';
import { updateEnemy } from './enemyAI';
import { updateWeapon, resetWeapon } from './weapons';

export class Projectile {
  alive = false;
  x = 0; y = 0; px = 0; py = 0; vx = 0; vy = 0; r = 4;
  dmg = 0; team = 0; life = 0; pierce = 0; bounces = 0; homing = 0;
  aoe = 0; aoeDmg = 0; proc = false; kind = 0; target = 0; knock = 0; age = 0;
  dmgKind: HitInfo['kind'] = 'weapon';
  hits: number[] = [];
}
/** visual kinds: 0 bolt, 1 shard, 2 shell, 3 enemy orb, 4 spore, 5 shrapnel, 6 prism, 7 drone bolt, 8 deflected */
export interface ShotOpts { r?: number; life?: number; pierce?: number; bounces?: number; homing?: number; aoe?: number; aoeDmg?: number; proc?: boolean; kind?: number; knock?: number; dmgKind?: HitInfo['kind'] }
export interface HitOpts { proc?: boolean; kind?: HitInfo['kind']; sx?: number; sy?: number; knock?: number; blockable?: boolean; raw?: boolean }

export type RoomKind = 'combat' | 'elite' | 'boss' | 'event' | 'hub' | 'empty';
export interface WorldOpts { seed: number; arena: Arena; player?: Player; build?: Build; biome?: number; depth?: number; kind?: RoomKind; bossId?: string; objective?: 'purge' | 'survive' | 'uplink' }
/** Live state of a non-purge room objective. `t` counts up to `total` seconds. */
export interface ObjectiveState { kind: 'survive' | 'uplink'; t: number; total: number; x: number; y: number; r: number; inside: boolean }
interface Spawn { def: EnemyDef; elite: boolean }

const WALL = 32;
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);

export class World {
  tick = 0; time = 0; edt = DT; slowT = 0;
  rng: Rng; arena: Arena; nav: Nav; hash: SpatialHash;
  player: Player; build: Build;
  biome: number; depth: number; kind: RoomKind;
  enemies: Enemy[] = []; byId = new Map<number, Enemy>(); nextId = 1;
  projectiles = new Pool(() => new Projectile(), 1600);
  telegraphs: Telegraph[] = []; fields: Field[] = []; pickups: Pickup[] = [];
  fx: FxEvent[] = [];
  decoy: Field | null = null;
  input!: Input;
  enemyHp = 1; enemyDmg = 1; enemySpeed = 1; procMult = 1;
  waves: Spawn[][] = []; waveIdx = -1; queue: Spawn[] = []; spawnTimer = 0.5;
  cleared = false; boss: Enemy | null = null;
  objective: ObjectiveState | null = null;
  private pool: EnemyDef[] = []; private pressure = 0;
  stats = { kills: 0, dmgDealt: 0, dmgTaken: 0, hitsTaken: 0 };
  /** damage taken by source id (enemy id, 'shot', 'lava', ...), for balance telemetry */
  dmgBy: Record<string, number> = {};
  /** phase history for the boss in this room, e.g. [1,2] */
  bossPhases: number[] = [];
  private scratch: number[] = [];
  private swarmT = 0;

  constructor(o: WorldOpts) {
    this.rng = new Rng(o.seed);
    this.arena = o.arena;
    this.nav = new Nav(o.arena);
    this.hash = new SpatialHash(o.arena.w, o.arena.h, 64, 1024);
    this.build = o.build ?? new Build();
    this.biome = o.biome ?? 0; this.depth = o.depth ?? 0; this.kind = o.kind ?? 'empty';
    if (o.player) this.player = o.player;
    else { this.player = new Player(); this.player.hp = this.build.stats.maxHp; this.player.dashCharges = this.build.stats.dashCharges; }
    const p = this.player;
    p.x = o.arena.start.x; p.y = o.arena.start.y; p.kx = p.ky = 0; p.dashT = 0; p.dashIf = 0; p.iframes = 0.6; p.aim = -Math.PI / 2;
    p.ax = p.x; p.ay = p.y - 100;
    resetWeapon(this);
    const B = BALANCE.biome[Math.min(this.biome, BALANCE.biome.length - 1)], H = BALANCE.heat, heat = this.build.heat;
    this.enemyHp = B.hp * (1 + this.depth * BALANCE.depthHp) * (1 + heat.hp * H.hpPerRank);
    this.enemyDmg = B.dmg * BALANCE.enemyDmgMult * (1 + heat.dmg * H.dmgPerRank);
    this.enemySpeed = B.speed * (1 + heat.speed * H.speedPerRank);
    this.procMult = [1, 1.3, 1.65, 1.9][Math.min(this.biome, 3)];
    for (const hz of this.arena.hazards) { hz.warn = hz.offset; hz.active = false; }
    if (this.kind === 'combat' || this.kind === 'elite') { this.planWaves(); if (o.objective && o.objective !== 'purge' && this.kind === 'combat') this.planObjective(o.objective); }
    else if (this.kind === 'boss') {
      const def = BOSSES[o.bossId ?? 'warden'];
      const e = this.spawnEnemy(bossEnemyDef(def.id), this.arena.w / 2, this.arena.h * 0.3, { delay: 1.2 });
      e.boss = def; e.phase = 1; e.rest = 1.2; e.tx = 1.5;
      const bm = BALANCE.boss.hpMult[def.biome] * (1 + heat.hp * H.hpPerRank);
      e.hp = e.maxHp = Math.round(def.hp * bm);
      e.dmgMult = BALANCE.boss.dmgMult[def.biome] * (1 + heat.dmg * H.dmgPerRank);
      this.boss = e; this.bossPhases.push(1);
    } else if (this.kind === 'hub') {
      this.spawnEnemy(ENEMIES.dummy, this.arena.w / 2 + 260, this.arena.h / 2 + 60, {});
    } else this.cleared = true;
    this.nav.computeField(p.x, p.y);
    this.hook('onRoomStart');
  }

  hook(name: 'onDash' | 'onDashEnd' | 'onDodge' | 'onAttack' | 'onUpdate' | 'onRoomStart' | 'onShard'): void {
    const hs = this.build.hooks[name as HookName];
    for (let i = 0; i < hs.length; i++) (hs[i][0] as any)[name](this, hs[i][1]);
  }
  emit(t: FxEvent['t'], x: number, y: number, v?: number, a?: number, s?: string, x2?: number, y2?: number, c?: string): void {
    this.fx.push({ t, x, y, v, a, s, x2, y2, c });
  }

  // ---------------------------------------------------------------- step
  step(inp: Input): void {
    this.fx.length = 0;
    this.input = inp;
    this.tick++; this.time = this.tick * DT;
    if (this.slowT > 0) { this.slowT -= DT; this.edt = DT * 0.45; } else this.edt = DT;
    const es = this.enemies;
    this.hash.clear();
    for (let i = 0; i < es.length; i++) { const e = es[i]; if (e.alive && e.state !== 'spawn') this.hash.insert(i, e.x, e.y, e.r); }
    this.decoy = null;
    for (const f of this.fields) if (f.kind === 'decoy') { this.decoy = f; break; }

    this.updatePlayer(inp);
    if (this.tick % 10 === 0 && es.length) this.nav.computeField(this.player.x, this.player.y);
    const n = es.length;
    for (let i = 0; i < n; i++) if (es[i].alive) updateEnemy(this, es[i], this.edt);
    this.updateProjectiles();
    this.updateTelegraphs();
    this.updateFields();
    this.updateHazards();
    this.updatePickups();
    this.updateWaves();
    this.hook('onUpdate');
    if (this.build.duos.has('swarm') && es.length) {
      this.swarmT -= DT;
      if (this.swarmT <= 0) {
        const t = this.nearestEnemy(this.player.x, this.player.y, 500);
        if (t) { this.swarmT = 2.2; this.spawnShot(0, this.player.x, this.player.y, this.rng.range(0, TAU), 320, 12, { homing: 7, proc: true, kind: 1, life: 2.5 }); }
      }
    }
    // compaction
    this.projectiles.sweep();
    let dead = false;
    for (let i = 0; i < es.length; i++) if (!es[i].alive) { dead = true; break; }
    if (dead) {
      let w = 0;
      for (let i = 0; i < es.length; i++) { const e = es[i]; if (e.alive) es[w++] = e; else this.byId.delete(e.id); }
      es.length = w;
    }
  }

  // ---------------------------------------------------------------- player
  private updatePlayer(inp: Input): void {
    const p = this.player, s = this.build.stats, P = BALANCE.player;
    if (!p.alive) return;
    if (p.iframes > 0) p.iframes -= DT;
    if (p.dashIf > 0) p.dashIf -= DT;
    if (p.dodgeIcd > 0) p.dodgeIcd -= DT;
    if (p.flash > 0) p.flash -= DT;
    if (p.dmgBuffT > 0) p.dmgBuffT -= DT;
    if (p.speedBuffT > 0) p.speedBuffT -= DT;
    if (p.tempoT > 0) p.tempoT -= DT;
    p.ax = inp.ax; p.ay = inp.ay;
    if (dist2(p.x, p.y, inp.ax, inp.ay) > 4) p.aim = Math.atan2(inp.ay - p.y, inp.ax - p.x);
    if (p.dashCharges < s.dashCharges) {
      p.dashRecharge -= DT;
      if (p.dashRecharge <= 0) { p.dashCharges++; p.dashRecharge = s.dashCd; }
    } else p.dashRecharge = s.dashCd;
    let mx = clamp(inp.mx, -1, 1), my = clamp(inp.my, -1, 1);
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    if (inp.dash && !p.dashHeld && p.dashCharges > 0 && p.dashT <= 0) {
      if (ml > 0.1) { p.dashDx = mx / ml; p.dashDy = my / ml; } else { p.dashDx = Math.cos(p.aim); p.dashDy = Math.sin(p.aim); }
      p.dashCharges--; p.dashT = P.dashTime; p.dashIf = P.dashIframes;
      this.emit('dash', p.x, p.y, 0, Math.atan2(p.dashDy, p.dashDx));
      this.hook('onDash');
    }
    p.dashHeld = inp.dash;
    if (p.dashT > 0) {
      p.vx = p.dashDx * P.dashSpeed; p.vy = p.dashDy * P.dashSpeed;
      p.dashT -= DT;
      if (p.dashT <= 0) {
        if (this.build.duos.has('tempo')) p.tempoT = 1.2;
        this.hook('onDashEnd');
      }
    } else {
      let sp = s.moveSpeed * (p.speedBuffT > 0 ? 1.2 : 1);
      if (p.charge > 0) sp *= 0.62;
      p.vx = mx * sp; p.vy = my * sp;
    }
    p.moveT = ml > 0.3 || p.dashT > 0 ? p.moveT + DT : 0;
    p.x += (p.vx + p.kx) * DT; p.y += (p.vy + p.ky) * DT;
    p.kx *= 0.86; p.ky *= 0.86;
    this.collideBody(p, p.r);
    updateWeapon(this, inp);
  }

  /** Keep a circle inside the arena and out of obstacles. Returns true if it touched anything. */
  collideBody(b: { x: number; y: number }, r: number): boolean {
    const a = this.arena;
    let hit = false;
    const obs = a.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      if (!o.alive) continue;
      if (b.x + r < o.x || b.x - r > o.x + o.w || b.y + r < o.y || b.y - r > o.y + o.h) continue;
      const res = resolveCircleAABB(b.x, b.y, r, o);
      if (res.hit) { b.x = res.x; b.y = res.y; hit = true; }
    }
    if (b.x < WALL + r) { b.x = WALL + r; hit = true; } else if (b.x > a.w - WALL - r) { b.x = a.w - WALL - r; hit = true; }
    if (b.y < WALL + r) { b.y = WALL + r; hit = true; } else if (b.y > a.h - WALL - r) { b.y = a.h - WALL - r; hit = true; }
    return hit;
  }

  /** Damage the player. `dmg` should already include enemy scaling. Returns true if damage landed. */
  hurtPlayer(dmg: number, sx: number, sy: number, src = 'other'): boolean {
    const p = this.player, b = this.build;
    if (!p.alive || dmg <= 0) return false;
    if (p.dashIf > 0) {
      if (p.dodgeIcd <= 0) { p.dodgeIcd = 0.5; this.emit('dodge', p.x, p.y); this.hook('onDodge'); }
      return false;
    }
    if (p.iframes > 0) return false;
    for (const [d, st] of b.hooks.onDamaged) if (d.onDamaged!(this, dmg, st)) { p.iframes = 0.4; return false; }
    dmg *= b.stats.armor;
    if (p.barrier > 0) { const a = Math.min(p.barrier, dmg); p.barrier -= a; dmg -= a; }
    p.hp -= dmg; p.iframes = BALANCE.player.hurtIframes; p.flash = 0.15;
    this.stats.dmgTaken += dmg; this.stats.hitsTaken++;
    this.dmgBy[src] = (this.dmgBy[src] ?? 0) + dmg;
    const ang = Math.atan2(p.y - sy, p.x - sx);
    p.kx += Math.cos(ang) * 160; p.ky += Math.sin(ang) * 160;
    this.emit('hurt', p.x, p.y, dmg, ang);
    if (p.hp <= 0) {
      let saved = false;
      for (const [d, st] of b.hooks.onFatal) if (d.onFatal!(this, st)) { saved = true; break; }
      if (!saved && p.revives > 0) { p.revives--; saved = true; p.hp = b.stats.maxHp * 0.5; this.emit('text', p.x, p.y - 30, 0, 0, 'SECOND WIND'); }
      if (saved) { if (p.hp <= 0) p.hp = 1; p.iframes = 2; this.explode(p.x, p.y, 150, 30, { knock: 400 }); }
      else { p.hp = 0; p.alive = false; this.emit('kill', p.x, p.y, 20, 0, 'player'); }
    }
    return true;
  }

  healPlayer(amount: number): number {
    const p = this.player, b = this.build;
    if (!p.alive || amount <= 0) return 0;
    amount *= b.stats.healMult;
    const room = b.stats.maxHp - p.hp, got = Math.min(room, amount), over = amount - got;
    p.hp += got;
    if (over > 0 && b.duos.has('bulwark')) p.barrier = Math.min(25, p.barrier + over);
    for (const [d, st] of b.hooks.onHeal) d.onHeal!(this, got, over, st);
    if (got >= 1) this.emit('heal', p.x, p.y, got);
    return got;
  }

  // ---------------------------------------------------------------- enemies
  spawnEnemy(def: EnemyDef, x: number, y: number, o: { elite?: boolean; delay?: number; ownerId?: number }): Enemy {
    const elite = !!o.elite, EL = BALANCE.elite;
    const hp = Math.round(def.hp * (def.ai === 'dummy' ? 1 : this.enemyHp * BALANCE.enemyHpMult) * (elite ? EL.hp : 1));
    const e: Enemy = {
      id: this.nextId++, def, alive: true, x, y, r: def.r * (elite ? 1.2 : 1), kx: 0, ky: 0,
      hp, maxHp: hp, dmgMult: this.enemyDmg * (elite ? EL.dmg : 1), speedMult: this.enemySpeed,
      state: 'spawn', timer: o.delay ?? 0, cd: def.cooldown * this.rng.range(0.3, 0.9), facing: 0, elite,
      burn: 0, burnDps: 0, burnTick: 0, chill: 0, chillStacks: 0, freeze: 0, freezeImmune: 0, vuln: 0, stun: 0, hexed: false, lastHitTick: 0, flash: 0,
      tx: x, ty: y, a: 0, b: 0, ownerId: o.ownerId ?? 0, strafe: this.rng.chance(0.5) ? 1 : -1,
      boss: null, phase: 0, invuln: 0, atk: '', atkF: 0, rest: 0, lastAtk: '', dvx: 0, dvy: 0, dashT: 0,
    };
    if (def.ai === 'shield') e.b = BALANCE.shieldGuard * this.enemyHp;
    if (e.timer <= 0) e.state = 'move'; else this.emit('spawn', x, y, e.r, e.timer);
    this.enemies.push(e); this.byId.set(e.id, e);
    return e;
  }

  /** where this enemy wants to go: the decoy (if any, and close) or the player */
  aggro(e: Enemy): { x: number; y: number } {
    const d = this.decoy;
    if (d && !e.boss && dist2(e.x, e.y, d.x, d.y) < 420 * 420) return d;
    return this.player;
  }

  /**
   * Bulwark shields stop frontal hits. Each blocked hit chips the guard (`e.b`); when it
   * breaks the bearer is staggered, so sustained fire is a valid answer as well as flanking.
   */
  shieldBlocks(e: Enemy, sx: number, sy: number, dmg = 0): boolean {
    if (e.def.ai !== 'shield' || e.stun > 0 || e.freeze > 0) return false;
    let d = Math.atan2(sy - e.y, sx - e.x) - e.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(d) >= 1.05) return false;
    e.b -= dmg;
    if (e.b <= 0) {
      e.b = BALANCE.shieldGuard * this.enemyHp;
      this.stun(e, BALANCE.shieldStagger);
      this.emit('text', e.x, e.y - 22, 0, 0, 'GUARD BREAK');
    }
    return true;
  }

  hitEnemy(e: Enemy, base: number, o: HitOpts = {}): number {
    if (!e.alive || e.invuln > 0 || e.state === 'spawn') return 0;
    const b = this.build, s = b.stats, p = this.player;
    const proc = !!o.proc;
    const h: HitInfo = { dmg: base, crit: false, proc, kind: o.kind ?? (proc ? 'phys' : 'weapon'), sx: o.sx ?? p.x, sy: o.sy ?? p.y };
    if (!proc) {
      h.dmg *= s.dmg * (BALANCE.weaponTuning[b.weaponId] ?? 1) * (p.dmgBuffT > 0 ? 1 + p.dmgBuff : 1);
      h.crit = this.rng.next() < s.crit;
      const pre = b.hooks.preHit;
      for (let i = 0; i < pre.length; i++) pre[i][0].preHit!(this, e, h, pre[i][1]);
      if (p.tempoT > 0) { h.crit = true; p.tempoT = 0; }
      if (h.crit) h.dmg *= s.critMult;
    } else if (!o.raw) h.dmg *= this.procMult * (1 + (s.dmg - 1) * 0.5);
    if (e.vuln > 0) h.dmg *= 1.25;
    if (o.blockable && this.shieldBlocks(e, h.sx, h.sy, h.dmg)) { h.dmg *= 0.3; this.emit('shield', e.x, e.y, 0, e.facing); }
    let thr = -1;
    if (e.boss) {
      // two-phase bosses turn at 50% (and 25% with Final Form); a native three-phase boss turns at 66% and 33%
      const native = e.boss.phases.length;
      const maxPhase = Math.max(native, 2 + (b.heat.extraPhase > 0 ? 1 : 0));
      if (e.phase < maxPhase) {
        const t = e.maxHp * (native >= 3 ? (e.phase === 1 ? 0.66 : 0.33) : e.phase === 1 ? 0.5 : 0.25);
        if (e.hp - h.dmg <= t) { h.dmg = Math.max(0, e.hp - t); thr = t; }
      }
    }
    e.hp -= h.dmg; e.flash = 0.1; e.lastHitTick = this.tick;
    if (e.def.ai !== 'dummy') this.stats.dmgDealt += h.dmg;
    if (o.knock && !e.boss) {
      const a = Math.atan2(e.y - h.sy, e.x - h.sx);
      e.kx += Math.cos(a) * o.knock; e.ky += Math.sin(a) * o.knock;
    }
    this.emit(h.crit ? 'crit' : 'hit', e.x, e.y, h.dmg, Math.atan2(e.y - h.sy, e.x - h.sx), h.kind);
    if (thr >= 0) { e.hp = thr; this.bossTransition(e); return h.dmg; }
    if (!proc) {
      const hs = b.hooks.onHit;
      for (let i = 0; i < hs.length; i++) hs[i][0].onHit!(this, e, h, hs[i][1]);
      if (h.crit) {
        if (b.duos.has('nullbrand')) e.vuln = 3;
        const cs = b.hooks.onCrit;
        for (let i = 0; i < cs.length; i++) cs[i][0].onCrit!(this, e, h, cs[i][1]);
      }
    }
    if (e.alive && e.hp <= 0) this.killEnemy(e);
    return h.dmg;
  }

  private bossTransition(e: Enemy): void {
    e.phase++; e.invuln = BALANCE.boss.transitionInvuln; e.atk = ''; e.atkF = 0; e.rest = 0.6; e.dashT = 0;
    e.burn = 0; e.chill = 0; e.chillStacks = 0; e.freeze = 0; e.stun = 0;
    this.bossPhases.push(e.phase);
    this.telegraphs = this.telegraphs.filter(t => t.team !== 1);
    const ps = this.projectiles;
    for (let i = 0; i < ps.count; i++) if (ps.items[i].team === 1) ps.items[i].alive = false;
    this.emit('bossPhase', e.x, e.y, e.phase);
  }

  killEnemy(e: Enemy, quiet = false): void {
    if (!e.alive) return;
    e.alive = false; e.hp = 0;
    if (e.def.ai === 'dummy') return;
    this.stats.kills++;
    this.emit('kill', e.x, e.y, e.r, 0, e.def.id, undefined, undefined, e.def.color);
    if (!quiet) {
      let sh = Math.round(e.def.shards * (e.elite ? BALANCE.elite.shards : 1) * BALANCE.shardsPerKillMult);
      if (e.boss) sh = BALANCE.boss.shards[e.boss.biome];
      const n = Math.min(sh, e.boss ? 12 : 3);
      for (let i = 0; i < n; i++) this.dropPickup(e.x, e.y, 0, Math.floor(sh / n) + (i < sh % n ? 1 : 0));
      if (this.rng.chance(BALANCE.rewards.healthOrbChance * (e.elite ? 4 : 1))) this.dropPickup(e.x, e.y, 1, BALANCE.rewards.healthOrb);
    }
    if (e.def.split) for (let i = 0; i < e.def.split.n; i++) {
      const a = this.rng.range(0, TAU);
      const c = this.spawnEnemy(ENEMIES[e.def.split.id], e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14, { delay: 0.25 });
      this.collideBody(c, c.r);
    }
    if (e.boss) {
      this.emit('bossDie', e.x, e.y, e.r);
      this.boss = null;
      for (const o of this.enemies) if (o.alive) this.killEnemy(o, true);
      this.telegraphs.length = 0;
      const ps = this.projectiles;
      for (let i = 0; i < ps.count; i++) if (ps.items[i].team === 1) ps.items[i].alive = false;
    }
    const b = this.build;
    const ks = b.hooks.onKill;
    for (let i = 0; i < ks.length; i++) ks[i][0].onKill!(this, e, ks[i][1]);
    if (b.duos.has('horizon')) {
      const st = (b.state._duo ??= {});
      st.k = (st.k ?? 0) + 1;
      if (st.k % 8 === 0) this.addField('gravity', e.x, e.y, 150, 1.1, 55, 0);
    }
  }

  nearestEnemy(x: number, y: number, maxR: number, exclude?: Set<number> | null, excludeId = 0): Enemy | null {
    let best: Enemy | null = null, bd = maxR * maxR;
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (!e.alive || e.state === 'spawn' || e.invuln > 0 || e.id === excludeId || e.def.ai === 'dummy' && this.kind !== 'hub') continue;
      if (exclude && exclude.has(e.id)) continue;
      const d = dist2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  enemiesIn(x: number, y: number, r: number): Enemy[] {
    const out: Enemy[] = [];
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      const e = es[i];
      if (e.alive && e.state !== 'spawn' && dist2(x, y, e.x, e.y) <= (r + e.r) * (r + e.r)) out.push(e);
    }
    return out;
  }

  // ---------------------------------------------------------------- statuses & procs
  applyBurn(e: Enemy, dps: number, dur: number): void {
    if (!e.alive) return;
    if (this.build.duos.has('thermal') && e.chill > 0) return this.thermalShock(e);
    e.burn = Math.max(e.burn, dur); e.burnDps = Math.max(e.burnDps, dps);
  }
  applyChill(e: Enemy, stacks = 1): void {
    if (!e.alive || e.freezeImmune > 0) return;
    if (this.build.duos.has('thermal') && e.burn > 0) return this.thermalShock(e);
    e.chill = 2.5; e.chillStacks += stacks;
    if (e.chillStacks >= 4) this.freeze(e, 1.1);
  }
  freeze(e: Enemy, dur: number): void {
    if (!e.alive || e.freezeImmune > 0) return;
    e.freeze = e.boss ? dur * 0.3 : dur; e.freezeImmune = e.freeze + 3; e.chillStacks = 0; e.chill = Math.max(e.chill, e.freeze);
    this.emit('freeze', e.x, e.y, e.r);
  }
  stun(e: Enemy, dur: number): void {
    if (!e.alive) return;
    e.stun = Math.max(e.stun, e.boss ? dur * 0.3 : dur);
    if (!e.boss) this.telegraphs = this.telegraphs.filter(t => t.owner !== e.id);
    if (!e.boss && (e.state === 'windup' || e.state === 'attack')) { e.state = 'move'; e.cd = Math.max(e.cd, 0.5); }
  }
  private thermalShock(e: Enemy): void {
    e.burn = 0; e.chill = 0; e.chillStacks = 0;
    this.emit('text', e.x, e.y - 20, 0, 0, 'THERMAL SHOCK');
    this.explode(e.x, e.y, 75, 28, { kind: 'fire' });
  }
  /** Friendly explosion (hurts enemies and crates). */
  explode(x: number, y: number, r: number, dmg: number, o: { proc?: boolean; kind?: HitInfo['kind']; knock?: number; raw?: boolean } = {}): void {
    this.emit('explode', x, y, r, 0, o.kind ?? 'fire');
    const proc = o.proc ?? true;
    for (const e of this.enemiesIn(x, y, r)) this.hitEnemy(e, dmg, { proc, kind: o.kind ?? 'fire', sx: x, sy: y, knock: o.knock ?? 120, raw: o.raw });
    for (const ob of this.arena.obstacles) if (ob.alive && ob.maxHp > 0 && circleAABB(x, y, r, ob)) this.damageObstacle(ob, dmg);
  }
  chainLightning(x: number, y: number, jumps: number, dmg: number, exclude: Set<number> = new Set(), raw = false): number {
    const sc = this.build.duos.has('superconductor');
    if (sc) jumps += 2;
    let n = 0;
    for (let j = 0; j < jumps; j++) {
      const t = this.nearestEnemy(x, y, 200, exclude);
      if (!t) break;
      exclude.add(t.id);
      this.emit('lightning', x, y, 0, 0, undefined, t.x, t.y);
      const tx = t.x, ty = t.y;
      this.hitEnemy(t, sc && t.chill > 0 ? dmg * 2 : dmg, { proc: true, kind: 'shock', sx: x, sy: y, raw });
      x = tx; y = ty; n++;
    }
    return n;
  }
  addField(kind: Field['kind'], x: number, y: number, r: number, life: number, dps: number, team: number): Field {
    const f: Field = { kind, x, y, r, life, maxLife: life, dps, team, tick: 0 };
    this.fields.push(f);
    return f;
  }
  dropPickup(x: number, y: number, kind: 0 | 1, value: number): void {
    if (this.pickups.length > 300) return;
    const a = this.rng.range(0, TAU), sp = this.rng.range(60, 190);
    this.pickups.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, kind, value, life: 0, alive: true });
  }
  damageObstacle(o: Obstacle, dmg: number): void {
    if (!o.alive || o.maxHp <= 0) return;
    o.hp -= dmg;
    if (o.hp <= 0) {
      o.alive = false;
      this.nav.rebuild(); this.nav.computeField(this.player.x, this.player.y);
      this.emit('crate', o.x + o.w / 2, o.y + o.h / 2, o.w);
    }
  }

  // ---------------------------------------------------------------- projectiles
  spawnShot(team: number, x: number, y: number, ang: number, speed: number, dmg: number, o: ShotOpts = {}): Projectile | null {
    const p = this.projectiles.spawn();
    if (!p) return null;
    p.x = p.px = x; p.y = p.py = y; p.vx = Math.cos(ang) * speed; p.vy = Math.sin(ang) * speed;
    p.team = team; p.dmg = dmg; p.r = o.r ?? (team ? 6 : 4); p.life = o.life ?? (team ? 5 : 1.6);
    p.pierce = o.pierce ?? 0; p.bounces = o.bounces ?? 0; p.homing = o.homing ?? 0; p.aoe = o.aoe ?? 0; p.aoeDmg = o.aoeDmg ?? 0;
    p.proc = o.proc ?? false; p.kind = o.kind ?? (team ? 3 : 0); p.target = 0; p.knock = o.knock ?? 0; p.dmgKind = o.dmgKind ?? (p.proc ? 'phys' : 'weapon');
    p.hits.length = 0; p.age = 0;
    if (p.proc && p.homing > 0 && this.build.duos.has('swarm')) p.dmg *= 1.5;
    return p;
  }
  /** Enemy shot helper (applies time dilation through edt at update). */
  enemyShot(x: number, y: number, ang: number, speed: number, dmg: number, r = 6, life = 5): Projectile | null {
    return this.spawnShot(1, x, y, ang, speed, dmg, { r, life });
  }

  private updateProjectiles(): void {
    const ps = this.projectiles, a = this.arena, pl = this.player, out = this.scratch;
    for (let i = 0; i < ps.count; i++) {
      const p = ps.items[i];
      if (!p.alive) continue;
      const dt = p.team ? this.edt : DT;
      p.life -= dt; p.age += dt;
      if (p.life <= 0) { if (p.aoe > 0 && p.team === 0) this.explode(p.x, p.y, p.aoe, p.aoeDmg, { proc: p.proc }); p.alive = false; continue; }
      if (p.homing > 0 && p.team === 0) {
        let t = p.target ? this.byId.get(p.target) : undefined;
        if (!t || !t.alive) { const ne = this.nearestEnemy(p.x, p.y, 420); p.target = ne ? ne.id : 0; t = ne ?? undefined; }
        if (t) {
          const sp = Math.hypot(p.vx, p.vy), cur = Math.atan2(p.vy, p.vx);
          let d = Math.atan2(t.y - p.y, t.x - p.x) - cur;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          const na = cur + clamp(d, -p.homing * dt, p.homing * dt);
          p.vx = Math.cos(na) * sp; p.vy = Math.sin(na) * sp;
        }
      }
      p.px = p.x; p.py = p.y;
      p.x += p.vx * dt; p.y += p.vy * dt;
      // world collision
      let nx = 0, ny = 0, hitWall = false;
      if (p.x < WALL) { nx = 1; hitWall = true; } else if (p.x > a.w - WALL) { nx = -1; hitWall = true; }
      else if (p.y < WALL) { ny = 1; hitWall = true; } else if (p.y > a.h - WALL) { ny = -1; hitWall = true; }
      else if (this.nav.isSolid(p.x, p.y)) {
        const obs = a.obstacles;
        for (let k = 0; k < obs.length; k++) {
          const o = obs[k];
          if (!o.alive || p.x < o.x || p.x > o.x + o.w || p.y < o.y || p.y > o.y + o.h) continue;
          hitWall = true;
          if (p.px < o.x) nx = -1; else if (p.px > o.x + o.w) nx = 1; else if (p.py < o.y) ny = -1; else ny = 1;
          if (o.maxHp > 0) this.damageObstacle(o, Math.max(p.dmg, p.aoeDmg * 0.5));
          break;
        }
      }
      if (hitWall) {
        if (p.bounces > 0 && p.aoe === 0) {
          p.bounces--; p.x = p.px; p.y = p.py;
          if (nx !== 0) p.vx = -p.vx; else p.vy = -p.vy;
          p.hits.length = 0;
        } else {
          if (p.aoe > 0 && p.team === 0) this.explode(p.px, p.py, p.aoe, p.aoeDmg, { proc: p.proc });
          p.alive = false;
        }
        continue;
      }
      if (p.team === 0) {
        const n = this.hash.query(p.x, p.y, p.r, out);
        for (let k = 0; k < n; k++) {
          const e = this.enemies[out[k]];
          if (!e || !e.alive || p.hits.indexOf(e.id) !== -1) continue;
          if (this.shieldBlocks(e, p.px, p.py, p.dmg * this.build.stats.dmg)) { this.emit('shield', p.x, p.y, 0, e.facing); p.alive = false; break; }
          if (p.aoe > 0) { this.explode(p.x, p.y, p.aoe, p.aoeDmg, { proc: p.proc }); p.alive = false; break; }
          this.hitEnemy(e, p.dmg, { proc: p.proc, kind: p.dmgKind, sx: p.px, sy: p.py, knock: p.knock || 40 });
          p.hits.push(e.id);
          if (p.pierce > 0) p.pierce--; else { p.alive = false; break; }
        }
      } else {
        const rr = p.r + pl.r;
        if (pl.alive && dist2(p.x, p.y, pl.x, pl.y) <= rr * rr) {
          if (pl.dashIf > 0) { this.hurtPlayer(p.dmg, p.px, p.py, 'shot'); continue; } // dodged: shot flies on
          this.hurtPlayer(p.dmg, p.px, p.py, 'shot');
          p.alive = false;
        }
      }
    }
  }

  // ---------------------------------------------------------------- telegraphs
  teleCircle(x: number, y: number, r: number, dur: number, dmg: number, owner = 0, follow = false): Telegraph {
    const t: Telegraph = { shape: 'circle', x, y, r, ang: 0, w: 0, t: 0, dur, dmg, owner, follow, team: 1, ff: false, burnField: 0, done: false };
    this.telegraphs.push(t); return t;
  }
  teleLine(x: number, y: number, ang: number, len: number, width: number, dur: number, dmg: number, owner = 0, follow = false): Telegraph {
    const t: Telegraph = { shape: 'line', x, y, r: len, ang, w: width, t: 0, dur, dmg, owner, follow, team: 1, ff: false, burnField: 0, done: false };
    this.telegraphs.push(t); return t;
  }
  teleCone(x: number, y: number, ang: number, r: number, half: number, dur: number, dmg: number, owner = 0, follow = false): Telegraph {
    const t: Telegraph = { shape: 'cone', x, y, r, ang, w: half, t: 0, dur, dmg, owner, follow, team: 1, ff: false, burnField: 0, done: false };
    this.telegraphs.push(t); return t;
  }
  teleHits(t: Telegraph, x: number, y: number, r: number): boolean {
    if (t.shape === 'circle') return dist2(x, y, t.x, t.y) <= (t.r + r * 0.5) * (t.r + r * 0.5);
    if (t.shape === 'line') return pointSegDist(x, y, t.x, t.y, t.x + Math.cos(t.ang) * t.r, t.y + Math.sin(t.ang) * t.r) <= t.w / 2 + r * 0.5;
    return inCone(x, y, r * 0.5, t.x, t.y, t.ang, t.w, t.r);
  }
  private updateTelegraphs(): void {
    if (!this.telegraphs.length) return;
    const snap = this.telegraphs.slice();
    for (let i = 0; i < snap.length; i++) {
      const t = snap[i];
      if (t.done) continue;
      let owner: Enemy | undefined;
      if (t.owner) {
        owner = this.byId.get(t.owner);
        if (!owner || !owner.alive) { t.done = true; continue; }
        if (t.follow) { t.x = owner.x; t.y = owner.y; }
        if (owner.freeze > 0 || owner.stun > 0) continue;
      }
      t.t += this.edt;
      if (t.t < t.dur) continue;
      t.done = true;
      const p = this.player;
      this.emit(t.shape === 'line' ? 'zap' : 'explode', t.x, t.y, t.r, t.ang, 'enemy', t.x + Math.cos(t.ang) * t.r, t.y + Math.sin(t.ang) * t.r);
      if (t.dmg > 0 && p.alive && this.teleHits(t, p.x, p.y, p.r)) this.hurtPlayer(t.dmg, t.x, t.y, owner ? owner.def.id : 'pylon');
      if (t.ff) for (const e of this.enemiesIn(t.x, t.y, t.r)) if (e !== owner) this.hitEnemy(e, t.dmg * 1.5, { proc: true, kind: 'fire', sx: t.x, sy: t.y });
      if (t.burnField > 0) this.addField('lavaPool', t.x, t.y, t.r * 0.8, t.burnField, 9 * (owner ? owner.dmgMult : this.enemyDmg), 1);
      if (owner && owner.alive && owner.def.ai === 'bomber') this.killEnemy(owner);
    }
    this.telegraphs = this.telegraphs.filter(t => !t.done);
  }

  // ---------------------------------------------------------------- fields / hazards / pickups
  private updateFields(): void {
    const fs = this.fields, p = this.player;
    let w = 0;
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      f.life -= f.team ? this.edt : DT;
      f.tick -= DT;
      if (f.kind === 'fire') {
        if (f.tick <= 0) { f.tick = 0.4; for (const e of this.enemiesIn(f.x, f.y, f.r)) { this.hitEnemy(e, f.dps * 0.4, { proc: true, kind: 'fire', sx: f.x, sy: f.y }); this.applyBurn(e, 6, 2); } }
      } else if (f.kind === 'lavaPool') {
        if (p.alive && dist2(p.x, p.y, f.x, f.y) < f.r * f.r) this.hurtPlayer(f.dps, f.x, f.y, 'pool');
      } else if (f.kind === 'gravity') {
        for (const e of this.enemiesIn(f.x, f.y, f.r)) {
          if (e.boss) continue;
          const d = dist(e.x, e.y, f.x, f.y) || 1;
          if (d > 12) { e.kx += (f.x - e.x) / d * 55; e.ky += (f.y - e.y) / d * 55; }
        }
        if (f.life <= 0 && f.dps > 0) this.explode(f.x, f.y, f.r * 0.7, f.dps, { kind: 'void' });
      } else if (f.kind === 'decoy') {
        if (f.life <= 0) this.explode(f.x, f.y, f.r, f.dps, { kind: 'fire', knock: 260 });
      }
      if (f.life > 0) fs[w++] = f;
    }
    fs.length = w;
  }
  private updateHazards(): void {
    const p = this.player, H = BALANCE.hazards;
    for (const hz of this.arena.hazards) {
      if (hz.kind === 'lava') {
        if (p.alive && p.dashT <= 0 && p.x > hz.x && p.x < hz.x + hz.w && p.y > hz.y && p.y < hz.y + hz.h) this.hurtPlayer(H.lavaDps * 0.55 * this.enemyDmg, hz.x + hz.w / 2, hz.y + hz.h / 2, 'lava');
      } else if (hz.kind === 'spikes') {
        const t = (this.time + hz.offset) % hz.period, left = hz.period - t;
        hz.active = left < 0.5; hz.warn = left < 1.3 && !hz.active ? 1 - (left - 0.5) / 0.8 : 0;
        if (hz.active && p.alive && p.x > hz.x && p.x < hz.x + hz.w && p.y > hz.y && p.y < hz.y + hz.h) this.hurtPlayer(H.spikeDmg * this.enemyDmg, p.x, p.y + 1, 'spikes');
      } else if (hz.kind === 'pylon' && !this.cleared) {
        hz.warn -= this.edt;
        if (hz.warn <= 0) { hz.warn = hz.period; this.teleCircle(hz.x, hz.y, hz.r, 1.0, H.pylonDmg * this.enemyDmg); }
      }
    }
  }
  private updatePickups(): void {
    const ps = this.pickups, p = this.player, range = this.cleared ? 1e6 : this.build.stats.pickupRange;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const k = ps[i];
      k.life += DT;
      const d = dist(k.x, k.y, p.x, p.y);
      if (p.alive && k.life > 0.35 && d < range) {
        const sp = 520 + k.life * 300;
        k.vx = (p.x - k.x) / (d || 1) * sp; k.vy = (p.y - k.y) / (d || 1) * sp;
        if (d < p.r + 10) {
          if (k.kind === 0) { this.build.shards += k.value * this.build.stats.shardMult; this.hook('onShard'); }
          else this.healPlayer(k.value);
          this.emit('pickup', k.x, k.y, k.kind);
          continue;
        }
      } else { k.vx *= 0.9; k.vy *= 0.9; }
      k.x += k.vx * DT; k.y += k.vy * DT;
      k.x = clamp(k.x, WALL + 6, this.arena.w - WALL - 6); k.y = clamp(k.y, WALL + 6, this.arena.h - WALL - 6);
      ps[w++] = k;
    }
    ps.length = w;
  }

  // ---------------------------------------------------------------- waves
  private planWaves(): void {
    const W = BALANCE.waves, rng = this.rng, heat = this.build.heat;
    let budget = W.base + W.perDepth * this.depth + W.perBiome * this.biome;
    if (this.biome >= 3) budget *= W.originBudgetMult;
    const elite = this.kind === 'elite';
    if (elite) budget *= W.eliteBudgetMult;
    const nWaves = this.depth >= 2 || elite ? 3 : 2;
    const pool = SPAWNABLE.filter(d => d.biome <= this.biome);
    const weighted: EnemyDef[] = [];
    for (const d of pool) { weighted.push(d); if (d.biome === this.biome) weighted.push(d, d); }
    const eliteChance = W.eliteChance + heat.elites * BALANCE.heat.elitePerRank * 0.5;
    for (let wv = 0; wv < nWaves; wv++) {
      let b = budget / nWaves * (0.85 + 0.15 * wv);
      const wave: Spawn[] = [];
      let support = 0, guard = 0;
      while (b >= 0.5 && guard++ < 200) {
        const d = rng.pick(weighted);
        if (d.cost > b + 0.25) continue;
        if (d.ai === 'fabricator' || d.ai === 'mender') { if (support >= 1) continue; support++; }
        wave.push({ def: d, elite: rng.chance(eliteChance) });
        b -= d.cost;
      }
      if (elite && wave.length) {
        const cands = wave.filter(s => s.def.cost >= 1 && s.def.ai !== 'bomber');
        if (cands.length) rng.pick(cands).elite = true;
      }
      this.waves.push(wave);
    }
  }
  private planObjective(kind: 'survive' | 'uplink'): void {
    const O = BALANCE.objectives, b = Math.min(this.biome, 3), a = this.arena;
    // the uplink pad sits on the open cell nearest the room centre
    let x = a.w / 2, y = a.h / 2;
    if (kind === 'uplink') {
      let best = 1e12;
      for (let cy = 3; cy < this.nav.rows - 3; cy++) for (let cx = 3; cx < this.nav.cols - 3; cx++) {
        const px = cx * 32 + 16, py = cy * 32 + 16;
        if (this.nav.isBlocked(px, py) || this.nav.isBlocked(px + 48, py) || this.nav.isBlocked(px - 48, py) || this.nav.isBlocked(px, py + 48) || this.nav.isBlocked(px, py - 48)) continue;
        if (a.hazards.some(h => h.kind !== 'pylon' && px > h.x - 70 && px < h.x + h.w + 70 && py > h.y - 70 && py < h.y + h.h + 70)) continue;
        const d = dist2(px, py, a.w / 2, a.h / 2);
        if (d < best) { best = d; x = px; y = py; }
      }
    }
    this.objective = { kind, t: 0, total: (kind === 'survive' ? O.surviveSecs : O.uplinkSecs)[b], x, y, r: O.uplinkRadius, inside: false };
    // endless pressure instead of fixed waves: keep roughly this much enemy "cost" alive
    const W = BALANCE.waves;
    this.pressure = (W.base + W.perDepth * this.depth + W.perBiome * this.biome) * O.pressure;
    const pool = SPAWNABLE.filter(d => d.biome <= this.biome && d.ai !== 'fabricator' && d.ai !== 'mender');
    for (const d of pool) { this.pool.push(d); if (d.biome === this.biome) this.pool.push(d, d); }
    this.waves.length = 0;
  }
  private updateObjective(): void {
    const o = this.objective!, p = this.player;
    o.inside = o.kind === 'survive' || dist2(p.x, p.y, o.x, o.y) < o.r * o.r;
    if (o.inside && p.alive) o.t += DT;
    if (o.t >= o.total) {
      o.t = o.total;
      for (const e of this.enemies) if (e.alive && e.def.ai !== 'dummy') this.killEnemy(e, true);
      this.queue.length = 0;
      this.build.shards += BALANCE.objectives.bonusShards * this.build.stats.shardMult;
      this.emit('text', p.x, p.y - 58, 0, 0, `+${Math.round(BALANCE.objectives.bonusShards * this.build.stats.shardMult)} OBJECTIVE BONUS`);
      this.roomClear();
      return;
    }
    this.spawnTimer -= DT;
    if (this.spawnTimer > 0) return;
    let cost = 0, n = 0;
    for (const e of this.enemies) if (e.alive && e.def.ai !== 'dummy') { cost += e.def.cost || 1; n++; }
    if (cost >= this.pressure || n >= BALANCE.waves.maxAlive) { this.spawnTimer = 0.2; return; }
    const d = this.rng.pick(this.pool), sp = this.arena.spawns;
    let pt = sp[0];
    for (let k = 0; k < 8; k++) { pt = this.rng.pick(sp); if (dist2(pt.x, pt.y, p.x, p.y) > 230 * 230) break; }
    this.spawnEnemy(d, pt.x + this.rng.range(-6, 6), pt.y + this.rng.range(-6, 6), { delay: BALANCE.waves.spawnDelay });
    this.spawnTimer = BALANCE.objectives.spawnEvery;
  }
  aliveCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.alive && e.def.ai !== 'dummy') n++;
    return n;
  }
  private updateWaves(): void {
    if (this.cleared || this.kind === 'hub') return;
    const alive = this.aliveCount();
    if (this.kind === 'boss') {
      if (!this.boss && alive === 0) this.roomClear();
      return;
    }
    if (this.objective) { this.updateObjective(); return; }
    this.spawnTimer -= DT;
    if (this.queue.length === 0 && alive <= 1 && this.spawnTimer <= 0) {
      if (this.waveIdx + 1 < this.waves.length) {
        this.waveIdx++;
        this.queue = this.waves[this.waveIdx].slice();
        if (this.waveIdx > 0) this.emit('text', this.player.x, this.player.y - 60, 0, 0, `WAVE ${this.waveIdx + 1}`);
      } else if (alive === 0) this.roomClear();
    }
    if (this.queue.length && this.spawnTimer <= 0 && alive < BALANCE.waves.maxAlive) {
      const s = this.queue.pop()!;
      const p = this.player, sp = this.arena.spawns;
      let pt = sp[0];
      for (let k = 0; k < 8; k++) { pt = this.rng.pick(sp); if (dist2(pt.x, pt.y, p.x, p.y) > 230 * 230) break; }
      this.spawnEnemy(s.def, pt.x + this.rng.range(-6, 6), pt.y + this.rng.range(-6, 6), { elite: s.elite, delay: BALANCE.waves.spawnDelay });
      this.spawnTimer = 0.08;
    }
  }
  private roomClear(): void {
    this.cleared = true;
    this.telegraphs.length = 0;
    const ps = this.projectiles;
    for (let i = 0; i < ps.count; i++) if (ps.items[i].team === 1) ps.items[i].alive = false;
    this.fields = this.fields.filter(f => f.team === 0);
    this.emit('text', this.player.x, this.player.y - 60, 0, 0, 'ROOM CLEAR');
  }

  /** Order-sensitive digest of the simulation state, for determinism tests. */
  digest(): number {
    let h = this.rng.state ^ this.tick;
    const mix = (v: number) => { f32[0] = v; h = Math.imul(h ^ u32[0], 0x01000193) >>> 0; };
    const p = this.player;
    mix(p.x); mix(p.y); mix(p.hp); mix(p.cd); mix(this.build.shards);
    for (const e of this.enemies) { mix(e.id); mix(e.x); mix(e.y); mix(e.hp); }
    const ps = this.projectiles;
    mix(ps.count);
    for (let i = 0; i < ps.count; i++) { mix(ps.items[i].x); mix(ps.items[i].y); }
    mix(this.pickups.length); mix(this.telegraphs.length); mix(this.fields.length);
    return h >>> 0;
  }
}

const bossDefs: Record<string, EnemyDef> = {};
function bossEnemyDef(id: string): EnemyDef {
  const b = BOSSES[id];
  return (bossDefs[id] ??= { id: b.id, name: b.name, ai: 'boss', hp: b.hp, speed: b.speed, r: b.r, dmg: b.contact, cost: 0, biome: b.biome, range: 0, windup: 0, cooldown: 0, shards: 0, color: b.color, shape: 'boss' });
}
