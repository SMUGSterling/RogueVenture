import type { World } from './world';
import type { Input } from './types';
import { DT } from './loop';
import { TAU, dist2, inCone, lerp, rayAABB, pointSegDist, clamp, circleAABB } from './math';

/** Reset transient weapon state on room entry. */
export function resetWeapon(w: World): void {
  const p = w.player, d = w.build.weapon, s = w.build.stats;
  p.cd = 0.2; p.reloadT = 0; p.charge = 0; p.echoT = 0; p.fireHeld = false;
  p.ammo = (d.magazine ?? 0) + s.magBonus;
  p.drones.length = 0;
}

function attacked(w: World): void {
  w.player.attackCount++;
  w.hook('onAttack');
}

export function updateWeapon(w: World, inp: Input): void {
  const p = w.player, b = w.build, d = b.weapon, s = b.stats;
  if (p.cd > 0) p.cd -= DT;
  if (p.altCd > 0) p.altCd -= DT;
  if (p.echoT > 0) { p.echoT -= DT; if (p.echoT <= 0) volley(w, 0.6, true); }
  const fire = inp.fire && p.dashT <= 0;
  switch (d.id) {
    case 'rifle': {
      if (p.reloadT > 0) { p.reloadT -= DT; if (p.reloadT <= 0) p.ammo = d.magazine! + s.magBonus; }
      else if (fire && p.cd <= 0) {
        volley(w, 1, false); p.ammo--; p.cd = d.cooldown / s.rate; attacked(w);
        if (p.ammo <= 0) { p.reloadT = d.reload! / Math.sqrt(s.rate); w.emit('reload', p.x, p.y); }
      }
      if (inp.alt && p.altCd <= 0) {
        p.altCd = d.altCooldown;
        w.spawnShot(0, p.x, p.y, p.aim, 540, 0, { r: 7, aoe: 88, aoeDmg: d.altDmg, kind: 2, life: 1.1 });
        w.emit('shoot', p.x, p.y, 4, p.aim);
      }
      break;
    }
    case 'blade': {
      if (fire && p.cd <= 0) { volley(w, 1, false); p.cd = d.cooldown / s.rate; attacked(w); }
      if (inp.alt && p.altCd <= 0) {
        p.altCd = d.altCooldown;
        const R = d.range! * 1.3 * (1 + s.arcBonus * 0.4);
        w.emit('slash', p.x, p.y, R, p.aim, 'spin');
        for (const e of w.enemiesIn(p.x, p.y, R)) w.hitEnemy(e, d.altDmg, { knock: 430 });
        deflect(w, R, Math.PI, p.aim);
        for (const o of w.arena.obstacles) if (o.alive && o.maxHp > 0 && circleAABB(p.x, p.y, R, o)) w.damageObstacle(o, d.altDmg);
        p.iframes = Math.max(p.iframes, 0.25);
      }
      break;
    }
    case 'lance': {
      if (fire && p.cd <= 0) {
        const was = p.charge;
        p.charge = Math.min(1, p.charge + DT * (1 + s.chargeRate) * s.rate / d.chargeTime!);
        if (was < 1 && p.charge >= 1) w.emit('charge', p.x, p.y);
      } else if (p.charge > 0) {
        p.lastCharge = p.charge; p.charge = 0;
        volley(w, 1, false); p.cd = d.cooldown; attacked(w);
      }
      if (inp.alt && p.altCd <= 0) {
        p.altCd = d.altCooldown;
        w.emit('explode', p.x, p.y, 135, 0, 'shock');
        for (const e of w.enemiesIn(p.x, p.y, 135)) { w.hitEnemy(e, d.altDmg, { knock: 520 }); w.stun(e, 1.3); }
        const ps = w.projectiles;
        for (let i = 0; i < ps.count; i++) { const q = ps.items[i]; if (q.alive && q.team === 1 && dist2(q.x, q.y, p.x, p.y) < 150 * 150) q.alive = false; }
      }
      break;
    }
    case 'drones': {
      const n = d.drones! + s.extraDrones;
      while (p.drones.length < n) p.drones.push({ x: p.x, y: p.y, cd: 0.3 + p.drones.length * 0.1 });
      let fx = inp.ax, fy = inp.ay;
      const fd = Math.hypot(fx - p.x, fy - p.y);
      if (fd > 300) { fx = p.x + (fx - p.x) / fd * 300; fy = p.y + (fy - p.y) / fd * 300; }
      for (let i = 0; i < n; i++) {
        const dr = p.drones[i];
        const a = w.tick * 0.045 + i * TAU / n;
        const tx = fire ? fx + Math.cos(a) * 30 : p.x + Math.cos(a) * 48;
        const ty = fire ? fy + Math.sin(a) * 30 : p.y + Math.sin(a) * 48;
        const dx = tx - dr.x, dy = ty - dr.y, dl = Math.hypot(dx, dy);
        const sp = Math.min(dl, 640 * DT);
        if (dl > 0.01) { dr.x += dx / dl * sp; dr.y += dy / dl * sp; }
        dr.cd -= DT * (fire ? 1.6 : 1);
        if (dr.cd <= 0) {
          const t = w.nearestEnemy(dr.x, dr.y, d.droneRange!);
          if (t) {
            dr.cd = d.cooldown / s.rate;
            const ang = Math.atan2(t.y - dr.y, t.x - dr.x);
            w.spawnShot(0, dr.x, dr.y, ang, d.projSpeed!, d.dmg, { pierce: s.pierce, bounces: s.bounces, kind: 7, life: 0.9 });
            w.emit('shoot', dr.x, dr.y, 3, ang);
            attacked(w);
          } else dr.cd = 0.05;
        }
      }
      if (inp.alt && p.altCd <= 0) {
        p.altCd = d.altCooldown;
        for (let i = 0; i < n; i++) w.explode(p.drones[i].x, p.drones[i].y, 85, d.altDmg, { proc: false, kind: 'shock', knock: 240 });
      }
      break;
    }
  }
  p.fireHeld = inp.fire;
}

/** One primary attack action at `mult` damage. Echo repeats call this with echo=true. */
export function volley(w: World, mult: number, echo: boolean): void {
  const p = w.player, b = w.build, d = b.weapon, s = b.stats;
  switch (d.id) {
    case 'rifle': {
      const n = 1 + s.extraProj;
      for (let i = 0; i < n; i++) {
        const off = n > 1 ? (i - (n - 1) / 2) * 0.11 : 0;
        const ang = p.aim + off + w.rng.range(-d.spread!, d.spread!);
        w.spawnShot(0, p.x + Math.cos(p.aim) * 14, p.y + Math.sin(p.aim) * 14, ang, d.projSpeed!, d.dmg * mult, { pierce: s.pierce, bounces: s.bounces });
      }
      w.emit('shoot', p.x, p.y, 0, p.aim);
      w.emit('casing', p.x, p.y, 0, p.aim);
      break;
    }
    case 'blade': {
      const half = Math.min(Math.PI, d.arc! * (1 + s.arcBonus) / 2), R = d.range! * (1 + s.arcBonus * 0.4);
      w.emit('slash', p.x, p.y, R, p.aim, echo ? 'echo' : '', undefined, half);
      const es = w.enemies;
      for (let i = 0, n = es.length; i < n; i++) {
        const e = es[i];
        if (e.alive && e.state !== 'spawn' && inCone(e.x, e.y, e.r, p.x, p.y, p.aim, half, R)) w.hitEnemy(e, d.dmg * mult, { knock: 150, blockable: true });
      }
      deflect(w, R + 10, half + 0.2, p.aim);
      for (const o of w.arena.obstacles) {
        if (!o.alive || o.maxHp <= 0) continue;
        const cx = clamp(p.x, o.x, o.x + o.w), cy = clamp(p.y, o.y, o.y + o.h);
        if (inCone(cx, cy, 4, p.x, p.y, p.aim, half, R)) w.damageObstacle(o, d.dmg * mult);
      }
      break;
    }
    case 'lance': {
      const c = echo ? p.lastCharge : p.lastCharge;
      beam(w, lerp(d.minDmg!, d.dmg, c * c) * mult, c);
      break;
    }
    case 'drones': {
      for (let i = 0; i < p.drones.length; i++) {
        const dr = p.drones[i];
        if (echo && i !== p.attackCount % p.drones.length) continue;
        const t = w.nearestEnemy(dr.x, dr.y, d.droneRange!);
        if (t) w.spawnShot(0, dr.x, dr.y, Math.atan2(t.y - dr.y, t.x - dr.x), d.projSpeed!, d.dmg * mult, { pierce: s.pierce, bounces: s.bounces, kind: 7, life: 0.9 });
      }
      break;
    }
  }
}

function deflect(w: World, R: number, half: number, aim: number): void {
  const p = w.player, ps = w.projectiles, s = w.build.stats;
  for (let i = 0; i < ps.count; i++) {
    const q = ps.items[i];
    if (!q.alive || q.team !== 1 || !inCone(q.x, q.y, q.r, p.x, p.y, aim, half, R)) continue;
    const sp = Math.hypot(q.vx, q.vy) * 1.5;
    // send it back where it came from, biased toward the aim direction
    const back = Math.atan2(-q.vy, -q.vx);
    q.vx = Math.cos(back) * sp; q.vy = Math.sin(back) * sp;
    q.team = 0; q.dmg *= 2; q.kind = 8; q.life = 2; q.pierce = s.pierce; q.proc = false; q.dmgKind = 'weapon'; q.hits.length = 0;
    w.emit('deflect', q.x, q.y, 0, back);
  }
}

const _n = { x: 0, y: 0 };
function beam(w: World, dmg: number, charge: number): void {
  const p = w.player, d = w.build.weapon, s = w.build.stats, a = w.arena;
  let ox = p.x, oy = p.y, dx = Math.cos(p.aim), dy = Math.sin(p.aim);
  let reflects = Math.min(3, s.bounces);
  const width = d.beamWidth! * (0.6 + 0.6 * charge);
  for (let seg = 0; seg < 4; seg++) {
    // nearest wall / obstacle along the ray
    let best = d.range!, nx = 0, ny = 0, hitOb = -1;
    const W = 32;
    if (dx > 1e-6) { const t = (a.w - W - ox) / dx; if (t < best) { best = t; nx = -1; ny = 0; } }
    else if (dx < -1e-6) { const t = (W - ox) / dx; if (t < best) { best = t; nx = 1; ny = 0; } }
    if (dy > 1e-6) { const t = (a.h - W - oy) / dy; if (t < best) { best = t; nx = 0; ny = -1; } }
    else if (dy < -1e-6) { const t = (W - oy) / dy; if (t < best) { best = t; nx = 0; ny = 1; } }
    for (let i = 0; i < a.obstacles.length; i++) {
      const o = a.obstacles[i];
      if (!o.alive) continue;
      const t = rayAABB(ox, oy, dx, dy, o, best, _n);
      if (t >= 0 && t < best) { best = t; nx = _n.x; ny = _n.y; hitOb = i; }
    }
    best = Math.max(0, best);
    const ex = ox + dx * best, ey = oy + dy * best;
    w.emit('beam', ox, oy, width, charge, undefined, ex, ey);
    const es = w.enemies;
    for (let i = 0, n = es.length; i < n; i++) {
      const e = es[i];
      if (e.alive && e.state !== 'spawn' && pointSegDist(e.x, e.y, ox, oy, ex, ey) <= width / 2 + e.r) w.hitEnemy(e, dmg, { knock: 90 * charge, blockable: true, sx: ox, sy: oy });
    }
    if (hitOb >= 0 && a.obstacles[hitOb].maxHp > 0) w.damageObstacle(a.obstacles[hitOb], dmg);
    if (reflects <= 0 || (nx === 0 && ny === 0)) break;
    reflects--; dmg *= 0.75;
    const dot = dx * nx + dy * ny;
    dx -= 2 * dot * nx; dy -= 2 * dot * ny;
    ox = ex + nx * 0.5; oy = ey + ny * 0.5;
  }
}
