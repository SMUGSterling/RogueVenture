import type { RelicDef, DuoDef } from '../engine/types';
import { pointSegDist } from '../engine/math';

const DT = 1 / 60;
const TAU = Math.PI * 2;
const R = (d: RelicDef) => d;

/**
 * 34 relics. Each one changes a rule rather than nudging a number.
 * Hooks receive the World (see engine/world.ts) and a per-relic numeric state bag.
 */
export const RELICS: RelicDef[] = [
  R({ id: 'ricochet', name: 'Ricochet Lattice', rarity: 2, tags: ['proj'],
    desc: 'Projectiles ricochet off walls twice. Rail beams reflect.',
    stats: s => { s.bounces += 2; } }),
  R({ id: 'decoy', name: 'Decoy Charge', rarity: 2, tags: ['dash', 'fire'],
    desc: 'Dashing leaves an explosive decoy that draws enemies, then detonates.',
    onDash(w) { w.addField('decoy', w.player.x, w.player.y, 100, 1.2, 42, 0); } }),
  R({ id: 'storm', name: 'Storm Capacitor', rarity: 2, tags: ['crit', 'shock'],
    desc: 'Crits chain lightning to 2 nearby enemies.',
    onCrit(w, e, h) { w.chainLightning(e.x, e.y, 2, Math.max(10, h.dmg * 0.4), new Set([e.id]), true); } }),
  R({ id: 'shardspawn', name: 'Shardspawn', rarity: 1, tags: ['kill', 'proj'],
    desc: 'Kills spawn 2 homing shards.',
    onKill(w, e) { for (let i = 0; i < 2; i++) w.spawnShot(0, e.x, e.y, w.rng.range(0, TAU), 310, 11, { homing: 8, proc: true, kind: 1, life: 2.2 }); } }),
  R({ id: 'ember', name: 'Ember Rounds', rarity: 1, tags: ['fire'],
    desc: 'Hits ignite enemies for 3 seconds.',
    onHit(w, e) { w.applyBurn(e, 9, 3); } }),
  R({ id: 'cryo', name: 'Cryo Coating', rarity: 1, tags: ['frost'],
    desc: 'Hits chill. The 4th stack freezes the target solid.',
    onHit(w, e) { w.applyChill(e); } }),
  R({ id: 'voidbrand', name: 'Void Brand', rarity: 2, tags: ['void'],
    desc: 'Every 7th hit opens a singularity that drags enemies in and implodes.',
    onHit(w, e, _h, st) { st.n = (st.n ?? 0) + 1; if (st.n % 7 === 0) w.addField('gravity', e.x, e.y, 135, 1.0, 24, 0); } }),
  R({ id: 'phasecloak', name: 'Phase Cloak', rarity: 2, tags: ['dash'],
    desc: 'Dash through enemies to cut them. Dashing grants +30% damage briefly.',
    onDash(w, st) { st.sx = w.player.x; st.sy = w.player.y; },
    onDashEnd(w, st) {
      const p = w.player;
      for (const e of w.enemies) if (e.alive && e.state !== 'spawn' && pointSegDist(e.x, e.y, st.sx, st.sy, p.x, p.y) <= e.r + 16) w.hitEnemy(e, 26, { proc: true, kind: 'phys' });
      p.dmgBuff = 0.3; p.dmgBuffT = 1.8;
    } }),
  R({ id: 'bloodpact', name: 'Blood Pact', rarity: 2, tags: ['blood'],
    desc: 'Kills heal 1.5 HP. All other healing is halved.',
    stats: s => { s.healMult *= 0.5; },
    onKill(w) { w.healPlayer(3); } }),
  R({ id: 'berserker', name: 'Berserker Core', rarity: 2, tags: ['blood'],
    desc: 'Deal up to +60% damage the lower your health.',
    preHit(w, _e, h) { h.dmg *= 1 + 0.6 * (1 - Math.max(0, w.player.hp) / w.build.stats.maxHp); } }),
  R({ id: 'aegis', name: 'Thorned Aegis', rarity: 3, tags: ['shield'],
    desc: 'Every 8s gain a ward that blocks one hit and answers with a nova.',
    onRoomStart(_w, st) { st.charge = 1; st.t = 0; },
    onUpdate(_w, st) { if (!st.charge) { st.t = (st.t ?? 0) + DT; if (st.t >= 8) st.charge = 1; } },
    onDamaged(w, _d, st) {
      if (!st.charge) return false;
      st.charge = 0; st.t = 0;
      w.emit('shield', w.player.x, w.player.y, 1, 0);
      w.explode(w.player.x, w.player.y, 115, 30, { kind: 'shock', knock: 300 });
      return true;
    } }),
  R({ id: 'overkill', name: 'Overkill Engine', rarity: 2, tags: ['kill', 'fire'],
    desc: 'Slain enemies explode for 20% of their max health.',
    onKill(w, e) { if (!e.boss) w.explode(e.x, e.y, 72, Math.min(120, e.maxHp * 0.2), { raw: true }); } }),
  R({ id: 'staticdash', name: 'Static Dash', rarity: 1, tags: ['dash', 'shock'],
    desc: 'Dashing discharges lightning into up to 3 enemies.',
    onDash(w) { w.chainLightning(w.player.x, w.player.y, 3, 18); } }),
  R({ id: 'executioner', name: "Executioner's Lens", rarity: 3, tags: ['crit'],
    desc: 'Crits execute enemies below 30% health. Bosses take double crit damage instead.',
    onCrit(w, e, h) {
      if (!e.alive || e.hp / e.maxHp >= 0.3) return;
      if (e.boss) w.hitEnemy(e, h.dmg, { proc: true, raw: true });
      else { w.emit('text', e.x, e.y - 18, 0, 0, 'EXECUTE'); w.hitEnemy(e, e.hp + 1, { proc: true, raw: true }); }
    } }),
  R({ id: 'timedilation', name: 'Time Dilation', rarity: 3, tags: ['dash', 'frost'],
    desc: 'Dodging an attack with a dash slows all enemies for 2 seconds.',
    onDodge(w) { w.slowT = 2.2; w.emit('text', w.player.x, w.player.y - 30, 0, 0, 'TIME DILATION'); } }),
  R({ id: 'echo', name: 'Echo Chamber', rarity: 2, tags: ['summon'],
    desc: 'Every 4th attack repeats itself at 60% damage.',
    onAttack(w, st) { st.n = (st.n ?? 0) + 1; if (st.n % 4 === 0) w.player.echoT = 0.12; } }),
  R({ id: 'gravwell', name: 'Gravity Well', rarity: 1, tags: ['void', 'kill'],
    desc: 'Kills leave a gravity well that pulls enemies together.',
    onKill(w, e) { w.addField('gravity', e.x, e.y, 125, 1.4, 0, 0); } }),
  R({ id: 'moltentrail', name: 'Molten Trail', rarity: 1, tags: ['dash', 'fire'],
    desc: 'Dashing leaves a trail of fire.',
    onUpdate(w) { if (w.player.dashT > 0 && w.tick % 2 === 0) w.addField('fire', w.player.x, w.player.y, 34, 2.4, 18, 0); } }),
  R({ id: 'frostnova', name: 'Frost Nova', rarity: 2, tags: ['frost', 'shield'],
    desc: 'Taking damage freezes nearby enemies (6s cooldown).',
    onUpdate(_w, st) { if (st.cd > 0) st.cd -= DT; },
    onDamaged(w, _d, st) {
      if (st.cd > 0) return false;
      st.cd = 6;
      w.emit('explode', w.player.x, w.player.y, 175, 0, 'frost');
      for (const e of w.enemiesIn(w.player.x, w.player.y, 175)) w.freeze(e, 1.6);
      return false;
    } }),
  R({ id: 'critmass', name: 'Critical Mass', rarity: 2, tags: ['crit', 'fire'],
    desc: 'Every 5th crit detonates the target.',
    onCrit(w, e, _h, st) { st.n = (st.n ?? 0) + 1; if (st.n >= 5) { st.n = 0; w.explode(e.x, e.y, 95, 50); } } }),
  R({ id: 'leech', name: 'Leech Field', rarity: 2, tags: ['blood'],
    desc: 'Drain nearby enemies, healing for a fraction of the damage.',
    onUpdate(w) {
      if (w.tick % 30 !== 0) return;
      let n = 0;
      for (const e of w.enemiesIn(w.player.x, w.player.y, 105)) { w.hitEnemy(e, 4, { proc: true, kind: 'void' }); n++; }
      if (n) w.healPlayer(Math.min(1.2, n * 0.4));
    } }),
  R({ id: 'wisp', name: 'Sentinel Wisp', rarity: 2, tags: ['summon', 'shield'],
    desc: 'An orbiting wisp eats enemy projectiles and burns what it touches.',
    onUpdate(w, st) {
      const p = w.player, a = w.tick * 0.075;
      const x = st.x = p.x + Math.cos(a) * 58, y = st.y = p.y + Math.sin(a) * 58;
      const ps = w.projectiles;
      for (let i = 0; i < ps.count; i++) {
        const q = ps.items[i];
        if (q.alive && q.team === 1 && (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) < 20 * 20) { q.alive = false; w.emit('shield', q.x, q.y, 2, 0); }
      }
      if (st.icd > 0) { st.icd -= DT; return; }
      let hit = false;
      for (const e of w.enemiesIn(x, y, 10)) { w.hitEnemy(e, 12, { proc: true, kind: 'fire', sx: x, sy: y }); hit = true; }
      if (hit) st.icd = 0.25;
    } }),
  R({ id: 'spore', name: 'Spore Bloom', rarity: 1, tags: ['kill', 'summon'],
    desc: 'Kills have a 35% chance to release a seeker spore that hunts and bursts.',
    onKill(w, e) { if (w.rng.chance(0.35)) w.spawnShot(0, e.x, e.y, w.rng.range(0, TAU), 240, 0, { homing: 6, aoe: 70, aoeDmg: 26, proc: true, kind: 4, life: 4, r: 6 }); } }),
  R({ id: 'tesla', name: 'Tesla Coil', rarity: 1, tags: ['shock'],
    desc: 'Every 5th hit calls a lightning strike on the target.',
    onHit(w, e, _h, st) {
      st.n = (st.n ?? 0) + 1;
      if (st.n % 5 !== 0) return;
      w.emit('lightning', e.x, e.y - 260, 0, 0, undefined, e.x, e.y);
      w.explode(e.x, e.y, 55, 30, { kind: 'shock', knock: 60 });
    } }),
  R({ id: 'kinetic', name: 'Kinetic Battery', rarity: 2, tags: ['dash'],
    desc: 'Movement builds charge; your next hit spends it for up to +80% damage.',
    onUpdate(w, st) { if (w.player.moveT > 0) st.c = Math.min(1, (st.c ?? 0) + DT / 2.5); },
    preHit(_w, _e, h, st) { if (st.c > 0.15) { h.dmg *= 1 + 0.8 * st.c; st.c = 0; } } }),
  R({ id: 'laststand', name: 'Last Stand', rarity: 3, tags: ['shield', 'blood'],
    desc: 'Once per biome, survive a killing blow and erupt in a shockwave.',
    onFatal(w, st) { if (st.used) return false; st.used = 1; w.player.hp = 1; w.emit('text', w.player.x, w.player.y - 30, 0, 0, 'LAST STAND'); return true; } }),
  R({ id: 'shrapnel', name: 'Shrapnel Burst', rarity: 1, tags: ['proj', 'kill'],
    desc: 'Slain enemies burst into 6 shrapnel fragments.',
    onKill(w, e) { const o = w.rng.range(0, TAU); for (let i = 0; i < 6; i++) w.spawnShot(0, e.x, e.y, o + i * TAU / 6, 430, 9, { proc: true, kind: 5, life: 0.5, bounces: w.build.stats.bounces }); } }),
  R({ id: 'plating', name: 'Shard Plating', rarity: 1, tags: ['shield'],
    desc: 'Shards fly to you from afar; each one adds a point of barrier (max 20).',
    stats: s => { s.pickupRange += 160; },
    onShard(w) { w.player.barrier = Math.min(20, w.player.barrier + 1); } }),
  R({ id: 'hex', name: 'Hex Mark', rarity: 2, tags: ['void', 'crit'],
    desc: 'Your first hit on every enemy is a guaranteed crit.',
    preHit(_w, e, h) { if (!e.hexed) { e.hexed = true; h.crit = true; } } }),
  R({ id: 'prism', name: 'Splitter Prism', rarity: 2, tags: ['proj'],
    desc: 'Hits refract two prism bolts out of the target toward other enemies.',
    onUpdate(_w, st) { if (st.icd > 0) st.icd -= DT; },
    onHit(w, e, _h, st) {
      if (st.icd > 0) return;
      st.icd = 0.2;
      const seen = new Set([e.id]);
      for (let i = 0; i < 2; i++) {
        const t = w.nearestEnemy(e.x, e.y, 320, seen);
        const ang = t ? Math.atan2(t.y - e.y, t.x - e.x) : w.rng.range(0, TAU);
        if (t) seen.add(t.id);
        const q = w.spawnShot(0, e.x, e.y, ang, 620, 9, { proc: true, kind: 6, life: 0.7, bounces: w.build.stats.bounces });
        if (q) q.hits.push(e.id);
      }
    } }),
  R({ id: 'adrenal', name: 'Adrenal Surge', rarity: 1, tags: ['dash', 'kill'],
    desc: 'Kills refund 35% of dash cooldown and grant a burst of speed.',
    onKill(w) { w.player.dashRecharge -= w.build.stats.dashCd * 0.35; w.player.speedBuffT = 2; } }),
  R({ id: 'shatter', name: 'Frozen Shatter', rarity: 2, tags: ['frost', 'kill'],
    desc: 'Chilled or frozen enemies shatter on death, damaging and chilling others.',
    onKill(w, e) {
      if (e.chill <= 0 && e.freeze <= 0) return;
      const near = w.enemiesIn(e.x, e.y, 88);
      w.explode(e.x, e.y, 88, 26, { kind: 'frost' });
      for (const o of near) w.applyChill(o, 2);
    } }),
  R({ id: 'pyre', name: 'Pyre Heart', rarity: 2, tags: ['fire', 'blood'],
    desc: 'Burning enemies that die heal you and spread their flames.',
    onKill(w, e) {
      if (e.burn <= 0) return;
      w.healPlayer(1);
      for (const o of w.enemiesIn(e.x, e.y, 115)) w.applyBurn(o, 9, 3);
    } }),
  R({ id: 'reflect', name: 'Mirror Plating', rarity: 2, tags: ['shield', 'proj'],
    desc: 'Dashing reflects nearby enemy projectiles back at double damage.',
    onDash(w) {
      const p = w.player, ps = w.projectiles;
      for (let i = 0; i < ps.count; i++) {
        const q = ps.items[i];
        if (!q.alive || q.team !== 1 || (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y) > 95 * 95) continue;
        q.vx = -q.vx * 1.4; q.vy = -q.vy * 1.4; q.team = 0; q.dmg *= 2; q.kind = 8; q.life = 2; q.proc = true; q.dmgKind = 'phys'; q.hits.length = 0;
        w.emit('deflect', q.x, q.y, 0, Math.atan2(q.vy, q.vx));
      }
    } }),
];
export const RELIC_BY_ID: Record<string, RelicDef> = Object.fromEntries(RELICS.map(r => [r.id, r]));

/** Duo synergies: active when two different relics supply the two tags. Effects live in engine/world.ts. */
export const DUOS: DuoDef[] = [
  { id: 'thermal', name: 'Thermal Shock', tags: ['fire', 'frost'], desc: 'Burning a chilled enemy (or chilling a burning one) detonates both effects.' },
  { id: 'superconductor', name: 'Superconductor', tags: ['shock', 'frost'], desc: 'Lightning jumps 2 extra times and deals double damage to chilled enemies.' },
  { id: 'tempo', name: "Assassin's Tempo", tags: ['dash', 'crit'], desc: 'Your first hit after a dash is a guaranteed crit.' },
  { id: 'horizon', name: 'Event Horizon', tags: ['kill', 'void'], desc: 'Every 8th kill collapses into an imploding singularity.' },
  { id: 'plasma', name: 'Plasma Storm', tags: ['fire', 'shock'], desc: 'Burn ticks have a 20% chance to arc lightning to another enemy.' },
  { id: 'bulwark', name: 'Crimson Bulwark', tags: ['blood', 'shield'], desc: 'Overhealing converts into barrier (max 25).' },
  { id: 'swarm', name: 'Swarm Protocol', tags: ['summon', 'proj'], desc: 'Homing shards and spores deal +50% damage, and you emit a free shard every 2 seconds.' },
  { id: 'nullbrand', name: 'Null Brand', tags: ['void', 'crit'], desc: 'Crits leave enemies Vulnerable (+25% damage taken) for 3 seconds.' },
];
