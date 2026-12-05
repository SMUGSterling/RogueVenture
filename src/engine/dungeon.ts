import { Rng, hash32 } from './rng';
import { TEMPLATES, type Template } from './arena';
import { BALANCE } from '../data/balance';

const OBJECTIVE_CHANCE = BALANCE.objectives.chance;

export type NodeKind = 'combat' | 'elite' | 'event' | 'boss';
export type Reward = 'relic' | 'mod' | 'heal' | 'shards';
export interface DNode {
  id: number; biome: number;
  /** 0..4 = rooms, 5 = boss */
  depth: number;
  kind: NodeKind; reward: Reward; template: Template; seed: number;
  /** how a combat room is won: kill every wave, outlast a timer, or hold the uplink zone */
  objective: Objective;
  next: number[];
}
export type Objective = 'purge' | 'survive' | 'uplink';
export interface Dungeon { nodes: DNode[]; start: number; biomes: number }

/** Biomes in a standard run. A run that enters The Origin has one more. */
export const BIOME_COUNT = 3, ROOMS_PER_BIOME = 5, ORIGIN_BIOME = 3;

/**
 * Layered DAG: per biome, 5 layers of 1–3 rooms followed by a single boss node.
 * Every room links to 1–3 rooms in the next layer; every room has at least one inbound link.
 */
export function generateDungeon(seed: number, biomes: number = BIOME_COUNT): Dungeon {
  const rng = new Rng(hash32(seed ^ 0xd00d));
  const nodes: DNode[] = [];
  const mk = (biome: number, depth: number, kind: NodeKind, reward: Reward): DNode => {
    const n: DNode = { id: nodes.length, biome, depth, kind, reward, template: kind === 'boss' ? 'boss' : kind === 'event' ? 'open' : rng.pick(TEMPLATES), seed: hash32(seed + nodes.length * 7919), objective: 'purge', next: [] };
    nodes.push(n); return n;
  };
  let prev: DNode[] = [];
  for (let b = 0; b < biomes; b++) {
    for (let d = 0; d < ROOMS_PER_BIOME; d++) {
      const width = b === 0 && d === 0 ? 1 : rng.int(2, 3);
      const rewards = rng.shuffle<Reward>(['relic', 'mod', 'heal', 'shards']).slice(0, width);
      if ((d === 0 || d === 3) && !rewards.includes('relic')) rewards[0] = 'relic';
      if ((d === 2 || d === 4) && !rewards.includes('heal')) rewards[rewards.length - 1] = 'heal';
      const layer: DNode[] = [];
      let hadEvent = false;
      for (let i = 0; i < width; i++) {
        let kind: NodeKind = 'combat';
        if (d >= 1 && !hadEvent && rng.chance(0.14)) { kind = 'event'; hadEvent = true; }
        else if (d >= 2 && rng.chance(0.22)) kind = 'elite';
        layer.push(mk(b, d, kind, rewards[i]));
      }
      link(prev, layer, rng);
      prev = layer;
    }
    const boss = mk(b, ROOMS_PER_BIOME, 'boss', 'relic');
    for (const p of prev) p.next.push(boss.id);
    prev = [boss];
  }
  // objectives are rolled from a separate stream so the room graph for a seed never changes
  const orng = new Rng(hash32(seed ^ 0x0b1ec7));
  for (const n of nodes) if (n.kind === 'combat' && n.depth >= 1) { const x = orng.next(); if (x < OBJECTIVE_CHANCE) n.objective = 'survive'; else if (x < OBJECTIVE_CHANCE * 2) n.objective = 'uplink'; }
  return { nodes, start: 0, biomes };
}

function link(from: DNode[], to: DNode[], rng: Rng): void {
  if (!from.length) return;
  for (const f of from) {
    const want = Math.min(to.length, from.length === 1 ? to.length : rng.int(2, 3));
    const order = rng.shuffle(to.slice());
    for (let i = 0; i < want; i++) f.next.push(order[i].id);
    f.next.sort((a, b) => a - b);
  }
  for (const t of to) if (!from.some(f => f.next.includes(t.id))) {
    const f = from.reduce((a, b) => (a.next.length <= b.next.length ? a : b));
    if (f.next.length >= 3) f.next.pop();
    f.next.push(t.id); f.next.sort((a, b) => a - b);
  }
  // a pop above could orphan a node; repair by adding to the least-linked parent with room
  for (const t of to) if (!from.some(f => f.next.includes(t.id))) {
    const f = from.find(x => x.next.length < 3) ?? from[0];
    f.next.push(t.id);
  }
}

/** Structural validation used by tests. Returns problems (empty = valid). */
export function validateDungeon(d: Dungeon): string[] {
  const errs: string[] = [];
  const { nodes } = d;
  const inbound = new Map<number, number>();
  for (const n of nodes) {
    const final = n.kind === 'boss' && n.biome === d.biomes - 1;
    if (final) { if (n.next.length) errs.push('final boss has exits'); continue; }
    if (n.next.length < 1 || n.next.length > 3) errs.push(`node ${n.id} has ${n.next.length} exits`);
    if (new Set(n.next).size !== n.next.length) errs.push(`node ${n.id} duplicate exits`);
    for (const id of n.next) {
      const t = nodes[id];
      if (!t) { errs.push(`node ${n.id} dangling edge`); continue; }
      inbound.set(id, (inbound.get(id) ?? 0) + 1);
      const ok = n.kind === 'boss' ? t.biome === n.biome + 1 && t.depth === 0 : t.biome === n.biome && t.depth === n.depth + 1;
      if (!ok) errs.push(`edge ${n.id}->${id} skips a layer`);
    }
  }
  for (const n of nodes) if (n.id !== d.start && !inbound.get(n.id)) errs.push(`node ${n.id} unreachable`);
  if (nodes.filter(n => n.kind === 'boss').length !== d.biomes) errs.push('wrong boss count');
  for (const n of nodes) {
    if ((n.depth === ROOMS_PER_BIOME) !== (n.kind === 'boss')) errs.push(`node ${n.id} boss/depth mismatch`);
    if (n.depth === 0 && n.kind !== 'combat') errs.push(`node ${n.id} first room must be combat`);
    if (n.objective !== 'purge' && (n.kind !== 'combat' || n.depth === 0)) errs.push(`node ${n.id} objective on a non-combat room`);
  }
  // every path start -> final boss has exactly 18 nodes (follows from layer checks; verify one walk)
  let cur = nodes[d.start], len = 1;
  while (cur.next.length) { cur = nodes[cur.next[0]]; len++; if (len > 100) break; }
  if (len !== d.biomes * (ROOMS_PER_BIOME + 1)) errs.push(`path length ${len}`);
  return errs;
}
