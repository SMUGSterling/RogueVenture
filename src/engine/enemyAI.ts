import type { World } from './world';
import type { Enemy } from './types';
import { DT } from './loop';
import { TAU, dist, dist2, clamp } from './math';
import { ENEMIES } from '../data/enemies';
import { BALANCE } from '../data/balance';

const _d = { x: 0, y: 0 };
const _q: number[] = [];

/** Move with steering velocity + knockback, separation from neighbours, and world collision. */
function move(w: World, e: Enemy, vx: number, vy: number, dt: number): boolean {
  // separation
  if (!e.boss) {
    const n = w.hash.query(e.x, e.y, e.r + 6, _q);
    for (let i = 0; i < n; i++) {
      const o = w.enemies[_q[i]];
      if (!o || o === e || !o.alive) continue;
      const dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy) || 0.01, ov = e.r + o.r + 4 - d;
      if (ov > 0) { const k = o.boss ? 9 : 4.5; vx += dx / d * ov * k; vy += dy / d * ov * k; }
    }
  }
  e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt;
  e.kx *= 0.88; e.ky *= 0.88;
  return w.collideBody(e, e.r);
}

/** Steering direction toward the aggro target: straight line when visible, flow field otherwise. */
function seek(w: World, e: Enemy, tx: number, ty: number, out: { x: number; y: number }): void {
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1;
  if (w.decoy && (tx !== w.player.x || ty !== w.player.y)) { out.x = dx / d; out.y = dy / d; return; }
  if (d < 90 || (d < 380 && w.nav.los(e.x, e.y, tx, ty))) { out.x = dx / d; out.y = dy / d; return; }
  if (!w.nav.dirAt(e.x, e.y, out)) { out.x = dx / d; out.y = dy / d; }
}

/** Aim angle that leads the player's current velocity by `k` (0 = no lead, 1 = perfect intercept estimate). */
function leadAngle(w: World, e: Enemy, speed: number, k: number): number {
  const p = w.player, T = w.aggro(e);
  if (T !== p || p.dashT > 0) return Math.atan2(T.y - e.y, T.x - e.x);
  const t = Math.hypot(p.x - e.x, p.y - e.y) / speed * k;
  return Math.atan2(p.y + p.vy * t - e.y, p.x + p.vx * t - e.x);
}

function owned(w: World, e: Enemy) { for (const t of w.telegraphs) if (t.owner === e.id && !t.done) return t; return null; }

export function updateEnemy(w: World, e: Enemy, dt: number): void {
  if (e.flash > 0) e.flash -= DT;
  if (e.invuln > 0) e.invuln -= DT;
  if (e.vuln > 0) e.vuln -= DT;
  if (e.freezeImmune > 0) e.freezeImmune -= DT;
  if (e.chill > 0) { e.chill -= DT; if (e.chill <= 0) e.chillStacks = 0; }
  if (e.burn > 0) {
    e.burn -= DT; e.burnTick -= DT;
    if (e.burnTick <= 0) {
      e.burnTick = 0.5;
      w.hitEnemy(e, e.burnDps * 0.5, { proc: true, kind: 'fire', sx: e.x, sy: e.y });
      if (!e.alive) return;
      if (w.build.duos.has('plasma') && w.rng.chance(0.2)) w.chainLightning(e.x, e.y, 1, 14, new Set([e.id]));
    }
    if (e.burn <= 0) e.burnDps = 0;
  }
  if (e.state === 'spawn') { e.timer -= dt; if (e.timer <= 0) e.state = 'move'; return; }
  if (e.freeze > 0) { e.freeze -= DT; move(w, e, 0, 0, DT); return; }
  if (e.stun > 0) { e.stun -= DT; move(w, e, 0, 0, DT); return; }
  if (e.chill > 0) dt *= e.boss ? 0.85 : 0.7;

  const def = e.def, T = w.aggro(e), p = w.player;
  const dx = T.x - e.x, dy = T.y - e.y, d = Math.hypot(dx, dy) || 1;
  const sp = def.speed * e.speedMult;
  const dmg = def.dmg * e.dmgMult;
  if (e.cd > 0) e.cd -= dt;

  switch (def.ai) {
    case 'dummy': e.hp = Math.min(e.maxHp, e.hp + 400 * DT); return;
    case 'boss': return updateBoss(w, e, dt);
    case 'shield':
    case 'chaser': {
      if (e.state === 'move') {
        if (def.ai === 'shield') { const want = Math.atan2(dy, dx); let da = want - e.facing; da = Math.atan2(Math.sin(da), Math.cos(da)); e.facing += clamp(da, -2.1 * dt, 2.1 * dt); }
        else e.facing = Math.atan2(dy, dx);
        if (d > def.range * 0.75 + p.r) { seek(w, e, T.x, T.y, _d); move(w, e, _d.x * sp, _d.y * sp, dt); } else move(w, e, 0, 0, dt);
        if (d < def.range + e.r && e.cd <= 0) {
          e.state = 'windup'; e.timer = def.windup; e.facing = Math.atan2(dy, dx);
          w.teleCone(e.x, e.y, e.facing, def.range + e.r + 14, 0.75, def.windup, dmg, e.id, true);
        }
      } else if (e.state === 'windup') {
        // lunge: step into the swing for the back half of the windup
        const lunge = e.timer < def.windup * 0.5 && d > e.r + p.r + 6 ? sp * 1.5 : 0; // never overshoot the target
        move(w, e, Math.cos(e.facing) * lunge, Math.sin(e.facing) * lunge, dt);
        e.timer -= dt;
        if (e.timer <= 0) { e.state = 'recover'; e.timer = 0.3; w.emit('slash', e.x, e.y, def.range + e.r, e.facing, 'enemy'); }
      } else { move(w, e, 0, 0, dt); e.timer -= dt; if (e.timer <= 0) { e.state = 'move'; e.cd = def.cooldown; } }
      return;
    }
    case 'kiter':
    case 'sniper':
    case 'mortar': {
      e.facing = Math.atan2(dy, dx);
      if (e.state === 'move') {
        let vx = 0, vy = 0;
        const want = def.range * 0.72;
        if (d > def.range * 0.95) { seek(w, e, T.x, T.y, _d); vx = _d.x * sp; vy = _d.y * sp; }
        else if (d < want * 0.6) { vx = -dx / d * sp; vy = -dy / d * sp; }
        else { vx = -dy / d * sp * 0.6 * e.strafe; vy = dx / d * sp * 0.6 * e.strafe; }
        if (move(w, e, vx, vy, dt) && w.rng.chance(0.05)) e.strafe = -e.strafe;
        if (e.cd <= 0 && d < def.range * 1.15 && (def.ai === 'mortar' || w.nav.los(e.x, e.y, T.x, T.y))) {
          e.state = 'windup'; e.timer = def.windup;
          if (def.ai === 'sniper') w.teleLine(e.x, e.y, e.facing, 900, 12, def.windup, dmg, e.id, true);
          else if (def.ai === 'mortar') {
            w.teleCircle(T.x, T.y, 74, def.windup, dmg, e.id);
            if (T === p && Math.hypot(p.vx, p.vy) > 60) w.teleCircle(p.x + p.vx * 0.75, p.y + p.vy * 0.75, 74, def.windup + 0.12, dmg, e.id);
            w.emit('telegraph', e.x, e.y, 0, 0, 'lob');
          }
        }
      } else if (e.state === 'windup') {
        move(w, e, 0, 0, dt);
        e.timer -= dt;
        if (def.ai === 'sniper' && e.timer > 0.22) { const t = owned(w, e); if (t) t.ang = e.facing; }
        if (e.timer <= 0) {
          if (def.ai === 'kiter') { e.state = 'attack'; e.a = 2; e.timer = 0; }
          else { e.state = 'recover'; e.timer = 0.25; }
        }
      } else if (e.state === 'attack') {
        // gunner: 3-round burst that leads the target
        move(w, e, 0, 0, dt); e.timer -= dt;
        if (e.timer <= 0) {
          // each round of the burst is a 3-way fan, so sidestepping one lane walks into another
          const a = leadAngle(w, e, def.projSpeed!, 0.75) + w.rng.range(-0.04, 0.04);
          for (let i = -1; i <= 1; i++) w.enemyShot(e.x, e.y, a + i * 0.2, def.projSpeed!, dmg);
          w.emit('shoot', e.x, e.y, 9, a);
          e.a--; e.timer = 0.13;
          if (e.a <= 0) { e.state = 'recover'; e.timer = 0.25; }
        }
      } else { move(w, e, 0, 0, dt); e.timer -= dt; if (e.timer <= 0) { e.state = 'move'; e.cd = def.cooldown * w.rng.range(0.85, 1.15); } }
      return;
    }
    case 'charger': {
      if (e.state === 'move') {
        e.facing = Math.atan2(dy, dx);
        seek(w, e, T.x, T.y, _d); move(w, e, _d.x * sp, _d.y * sp, dt);
        if (e.cd <= 0 && d < def.range && w.nav.los(e.x, e.y, T.x, T.y)) {
          e.state = 'windup'; e.timer = def.windup; e.a = 0;
          w.teleLine(e.x, e.y, e.facing, 400, e.r * 2 + 8, def.windup, 0, e.id, true);
        }
      } else if (e.state === 'windup') {
        move(w, e, 0, 0, dt); e.timer -= dt;
        if (e.timer <= 0) { e.state = 'attack'; e.timer = 0.6; }
      } else if (e.state === 'attack') {
        const hitWall = move(w, e, Math.cos(e.facing) * 660, Math.sin(e.facing) * 660, dt);
        e.timer -= dt;
        if (e.a === 0 && p.alive && dist2(e.x, e.y, p.x, p.y) < (e.r + p.r) * (e.r + p.r)) { if (w.hurtPlayer(dmg, e.x, e.y, 'charger')) e.a = 1; }
        if (hitWall && e.timer < 0.5) { e.state = 'recover'; e.timer = 1.0; w.emit('hit', e.x, e.y, 0, e.facing, 'phys'); }
        else if (e.timer <= 0) { e.state = 'recover'; e.timer = 0.6; }
      } else { move(w, e, 0, 0, dt); e.timer -= dt; if (e.timer <= 0) { e.state = 'move'; e.cd = def.cooldown; } }
      return;
    }
    case 'bomber': {
      e.facing = Math.atan2(dy, dx);
      seek(w, e, T.x, T.y, _d);
      if (e.state === 'move') {
        move(w, e, _d.x * sp, _d.y * sp, dt);
        if (d < def.range) {
          e.state = 'windup'; e.timer = def.windup;
          const t = w.teleCircle(e.x, e.y, 84, def.windup, dmg, e.id, true); t.ff = true;
        }
      } else move(w, e, _d.x * sp * 0.45, _d.y * sp * 0.45, dt);
      return;
    }
    case 'fabricator': {
      let vx = 0, vy = 0;
      if (d < 280) { vx = -dx / d * sp; vy = -dy / d * sp; }
      move(w, e, vx, vy, dt);
      if (e.state === 'move') {
        if (e.cd <= 0) {
          let kids = 0;
          for (const o of w.enemies) if (o.alive && o.ownerId === e.id) kids++;
          if (kids < 2) { e.state = 'windup'; e.timer = def.windup; } else e.cd = 1;
        }
      } else {
        e.timer -= dt;
        if (e.timer <= 0) {
          for (let k = 0; k < 6; k++) {
            const a = w.rng.range(0, TAU), x = e.x + Math.cos(a) * 60, y = e.y + Math.sin(a) * 60;
            if (!w.nav.isBlocked(x, y)) { w.spawnEnemy(ENEMIES.turret, x, y, { delay: 0.6, ownerId: e.id }); break; }
          }
          e.state = 'move'; e.cd = def.cooldown;
        }
      }
      return;
    }
    case 'turret': {
      e.facing = Math.atan2(dy, dx);
      move(w, e, 0, 0, dt);
      if (e.state === 'move') {
        if (e.cd <= 0 && d < def.range && w.nav.los(e.x, e.y, T.x, T.y)) { e.state = 'windup'; e.timer = def.windup; }
      } else if (e.state === 'windup') {
        e.timer -= dt; if (e.timer <= 0) { e.state = 'attack'; e.a = 3; e.timer = 0; }
      } else {
        e.timer -= dt;
        if (e.timer <= 0) {
          const a = leadAngle(w, e, def.projSpeed!, 0.5);
          w.enemyShot(e.x, e.y, a, def.projSpeed!, dmg, 5); w.emit('shoot', e.x, e.y, 9, a);
          e.a--; e.timer = 0.14;
          if (e.a <= 0) { e.state = 'move'; e.cd = def.cooldown; }
        }
      }
      return;
    }
    case 'mender': {
      let vx = 0, vy = 0;
      if (d < 250) { vx = -dx / d * sp; vy = -dy / d * sp; }
      else {
        let best: Enemy | null = null, bd = 1e12;
        for (const o of w.enemies) { if (o === e || !o.alive || o.def.ai === 'mender') continue; const dd = dist2(o.x, o.y, e.x, e.y) * (o.hp < o.maxHp ? 0.5 : 1); if (dd < bd) { bd = dd; best = o; } }
        if (best && bd > 90 * 90) { const l = dist(best.x, best.y, e.x, e.y) || 1; vx = (best.x - e.x) / l * sp; vy = (best.y - e.y) / l * sp; }
      }
      move(w, e, vx, vy, dt);
      if (e.state === 'move') { if (e.cd <= 0) { e.state = 'windup'; e.timer = def.windup; } }
      else {
        e.timer -= dt;
        if (e.timer <= 0) {
          for (const o of w.enemiesIn(e.x, e.y, def.range)) if (o !== e && o.hp < o.maxHp) { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * (o.boss ? 0.02 : BALANCE.menderHeal)); w.emit('heal', o.x, o.y, 0, 0, 'enemy'); }
          w.emit('heal', e.x, e.y, def.range, 0, 'pulse');
          e.state = 'move'; e.cd = def.cooldown;
        }
      }
      return;
    }
    case 'phantom': {
      if (e.state === 'move') {
        e.facing = Math.atan2(dy, dx);
        seek(w, e, T.x, T.y, _d); move(w, e, _d.x * sp, _d.y * sp, dt);
        if (e.cd <= 0 && d < 520) { e.state = 'attack'; e.timer = 0.45; e.invuln = 0.45; w.emit('spawn', e.x, e.y, e.r, 0.3); }
      } else if (e.state === 'attack') {
        e.timer -= dt;
        if (e.timer <= 0) {
          for (let k = 0; k < 8; k++) {
            const a = w.rng.range(0, TAU), x = T.x + Math.cos(a) * 78, y = T.y + Math.sin(a) * 78;
            if (!w.nav.isBlocked(x, y)) { e.x = x; e.y = y; break; }
          }
          e.facing = Math.atan2(T.y - e.y, T.x - e.x);
          e.state = 'windup'; e.timer = def.windup;
          w.emit('spawn', e.x, e.y, e.r, 0.2);
          w.teleCone(e.x, e.y, e.facing, def.range + e.r + 18, 0.95, def.windup, dmg, e.id, true);
        }
      } else if (e.state === 'windup') {
        e.timer -= dt;
        if (e.timer <= 0) { e.state = 'recover'; e.timer = 0.55; w.emit('slash', e.x, e.y, def.range + e.r, e.facing, 'enemy'); }
      } else { move(w, e, 0, 0, dt); e.timer -= dt; if (e.timer <= 0) { e.state = 'move'; e.cd = def.cooldown; } }
      return;
    }
    case 'lasher': {
      e.facing += dt * 1.5;
      if (e.state === 'move') {
        if (d > def.range * 0.8) { seek(w, e, T.x, T.y, _d); move(w, e, _d.x * sp, _d.y * sp, dt); } else move(w, e, -dy / d * sp * 0.5 * e.strafe, dx / d * sp * 0.5 * e.strafe, dt);
        if (e.cd <= 0 && d < def.range * 1.3) { e.state = 'windup'; e.timer = def.windup; e.a = 2; e.b = w.rng.range(0, TAU); }
      } else {
        // two staggered rings of 12, the second offset by half a step
        move(w, e, 0, 0, dt); e.timer -= dt;
        if (e.timer <= 0) {
          const off = e.b + (e.a === 1 ? TAU / 24 : 0);
          for (let i = 0; i < 12; i++) w.enemyShot(e.x, e.y, off + i * TAU / 12, def.projSpeed!, dmg, 6, 4);
          w.emit('shoot', e.x, e.y, 9, 0);
          e.a--; e.timer = 0.35;
          if (e.a <= 0) { e.state = 'move'; e.cd = def.cooldown; }
        }
      }
      return;
    }
  }
}

function updateBoss(w: World, e: Enemy, dt: number): void {
  const b = e.boss!, p = w.player;
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
  e.facing = Math.atan2(dy, dx);
  if (e.invuln > 0) { move(w, e, 0, 0, dt); return; }
  const sp = b.speed * e.speedMult * (e.phase >= 3 ? 1.25 : 1);
  if (e.dashT > 0) {
    e.dashT -= dt;
    const hit = move(w, e, e.dvx, e.dvy, dt);
    if (p.alive && dist2(e.x, e.y, p.x, p.y) < (e.r + p.r) * (e.r + p.r)) w.hurtPlayer(b.contact * e.dmgMult, e.x, e.y, b.id);
    if (hit) e.dashT = 0;
  }
  if (e.atk) {
    const A = b.attacks[e.atk];
    if (!A.rooted && e.dashT <= 0) move(w, e, d > 240 ? dx / d * sp * 0.5 : 0, d > 240 ? dy / d * sp * 0.5 : 0, dt);
    else if (e.dashT <= 0) move(w, e, 0, 0, dt);
    e.a += dt * 60;
    while (e.a >= 1 && e.atk) {
      e.a -= 1;
      A.run(w, e, e.atkF);
      e.atkF++;
      if (e.atkF >= Math.round(A.dur * 60)) { e.lastAtk = e.atk; e.atk = ''; e.rest = b.rest[Math.min(e.phase, b.rest.length) - 1] * (e.phase >= 3 ? 0.6 : 1); }
    }
    return;
  }
  if (e.dashT <= 0) {
    let vx = 0, vy = 0;
    if (d > 280) { vx = dx / d * sp; vy = dy / d * sp; } else if (d < 150) { vx = -dx / d * sp * 0.6; vy = -dy / d * sp * 0.6; }
    else { vx = -dy / d * sp * 0.5 * e.strafe; vy = dx / d * sp * 0.5 * e.strafe; }
    move(w, e, vx, vy, dt);
  }
  // suppressive fire between set-piece attacks keeps the fight from having dead air
  e.tx -= dt;
  if (e.tx <= 0 && e.rest > 0.25) {
    e.tx = BALANCE.boss.potshotEvery[Math.min(e.phase, 3) - 1];
    const n = e.phase >= 2 ? 5 : 3, sp = 300, t = d / sp * 0.6;
    const a = Math.atan2(p.y + p.vy * t - e.y, p.x + p.vx * t - e.x);
    for (let i = 0; i < n; i++) w.enemyShot(e.x, e.y, a + (i - (n - 1) / 2) * 0.17, sp, BALANCE.boss.potshotDmg * e.dmgMult, 6);
    w.emit('shoot', e.x, e.y, 9, a);
  }
  e.rest -= dt;
  if (e.rest <= 0) {
    const list = b.phases[Math.min(e.phase, b.phases.length) - 1];
    let pick = w.rng.pick(list);
    if (pick === e.lastAtk && list.length > 1) pick = list[(list.indexOf(pick) + 1) % list.length];
    e.atk = pick; e.atkF = 0; e.a = 0;
    if (w.rng.chance(0.3)) e.strafe = -e.strafe;
  }
}
