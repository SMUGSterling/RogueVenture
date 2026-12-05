import { describe, it, expect } from 'vitest';
import { SOUNDS, soundFor } from '../src/audio/sounds';
import { barNotes, bpmFor, musicStep, stepSeconds, SCORES, STEPS_PER_BAR } from '../src/audio/music';
import { AudioEngine } from '../src/audio/audio';
import { mkWorld } from './helpers';
import type { FxEvent } from '../src/engine/types';

// ---- a minimal recording stand-in for the Web Audio API
class Param { value = 0; events: [string, number, number][] = []; setValueAtTime(v: number, t: number) { this.events.push(['set', v, t]); this.value = v; } linearRampToValueAtTime(v: number, t: number) { this.events.push(['lin', v, t]); } exponentialRampToValueAtTime(v: number, t: number) { if (v <= 0) throw new Error('exponential ramp to <= 0'); this.events.push(['exp', v, t]); } setTargetAtTime(v: number, t: number) { this.events.push(['tgt', v, t]); this.value = v; } }
class Node { kind: string; out: Node[] = []; gain = new Param(); frequency = new Param(); Q = new Param(); pan = new Param(); playbackRate = new Param(); threshold = new Param(); knee = new Param(); ratio = new Param(); attack = new Param(); release = new Param(); type = ''; buffer: unknown = null; loop = false; curve: unknown = null; onended: (() => void) | null = null; started = -1; stopped = -1;
  constructor(kind: string, private ctx: FakeCtx) { this.kind = kind; } connect(n: Node) { this.out.push(n); return n; } disconnect() { this.out.length = 0; } start(t = 0) { this.started = t; this.ctx.started.push(this); } stop(t = 0) { this.stopped = t; } }
class FakeCtx { currentTime = 0; sampleRate = 8000; state = 'running'; destination = new Node('dest', this); nodes: Node[] = []; started: Node[] = [];
  private mk(k: string) { const n = new Node(k, this); this.nodes.push(n); return n; }
  createGain() { return this.mk('gain'); } createOscillator() { return this.mk('osc'); } createBufferSource() { return this.mk('buf'); } createBiquadFilter() { return this.mk('filter'); }
  createStereoPanner() { return this.mk('pan'); } createDynamicsCompressor() { return this.mk('comp'); } createWaveShaper() { return this.mk('shaper'); }
  createBuffer(_c: number, len: number) { const d = new Float32Array(len); return { getChannelData: () => d, length: len }; }
  resume() { this.state = 'running'; return Promise.resolve(); } close() { return Promise.resolve(); }
  finish() { for (const n of this.started.splice(0)) n.onended?.(); } }
const engine = () => { const ctx = new FakeCtx(); const a = new AudioEngine(() => ctx as unknown as AudioContext); a.unlock(); if (a['timer']) clearInterval(a['timer'] as never); return { a, ctx }; };
const ev = (t: FxEvent['t'], o: Partial<FxEvent> = {}): FxEvent => ({ t, x: 0, y: 0, ...o });

describe('sound recipes', () => {
  it('every recipe is well formed', () => {
    for (const [k, s] of Object.entries(SOUNDS)) {
      expect(s.layers.length, k).toBeGreaterThan(0); expect(s.gap, k).toBeGreaterThan(0);
      for (const l of s.layers) { expect(l.dur, k).toBeGreaterThan(0); expect(l.gain, k).toBeGreaterThan(0); expect(l.gain, k).toBeLessThanOrEqual(0.6); if (l.wave !== 'noise') { expect(l.f0!, k).toBeGreaterThan(0); expect(l.f1!, k).toBeGreaterThan(0); } }
    }
  });
  it('the four weapons fire with distinct recipes', () => {
    const fire = [soundFor('shoot', 0), soundFor('slash', 0, ''), soundFor('beam'), soundFor('shoot', 3)];
    expect(new Set(fire).size).toBe(4);
    const sig = fire.map(n => JSON.stringify(SOUNDS[n!].layers)); expect(new Set(sig).size).toBe(4);
    expect(soundFor('shoot', 4)).toBe('fireShell'); expect(soundFor('slash', 0, 'spin')).toBe('fireBladeSpin'); expect(soundFor('shoot', 9)).toBe('fireEnemy');
  });
  it('maps the required cues: impact thud, shield clank, dash whoosh, relic chime, boss roar', () => {
    const cue: [string, string, string?][] = [['hit', 'hit'], ['crit', 'crit'], ['shield', 'shield'], ['deflect', 'deflect'], ['dash', 'dash'], ['relic', 'relic'], ['bossRoar', 'roar'], ['bossPhase', 'roar'], ['bossDie', 'bossDie'], ['hurt', 'hurt'], ['explode', 'explode']];
    for (const [t, name] of cue) { expect(soundFor(t, 10)).toBe(name); expect(SOUNDS[name]).toBeDefined(); }
    expect(SOUNDS.hit.layers[0].wave).toBe('sine'); expect(SOUNDS.hit.layers[0].f1!).toBeLessThan(100);          // low thud
    expect(SOUNDS.shield.layers.every(l => l.wave === 'square')).toBe(true);                                    // inharmonic metal partials
    expect(SOUNDS.dash.layers[0].wave).toBe('noise'); expect(SOUNDS.dash.layers[0].c1!).toBeGreaterThan(SOUNDS.dash.layers[0].c0!); // rising whoosh
    expect(SOUNDS.roar.layers[0].lfo).toBeGreaterThan(0); expect(SOUNDS.roar.layers[0].dur).toBeGreaterThan(1);
    expect(soundFor('spawn')).toBeNull(); expect(soundFor('casing')).toBeNull();
  });
  it('flow cues exist and room-flow text maps to them', () => {
    for (const n of ['roomClear', 'wave', 'revive', 'objStart', 'objTick', 'objDone', 'heartbeat', 'bossIntro', 'areaEnter', 'victory', 'defeat', 'unlock', 'ending']) expect(SOUNDS[n], n).toBeDefined();
    expect(soundFor('text', 0, 'ROOM CLEAR')).toBe('roomClear'); expect(soundFor('text', 0, 'WAVE 2')).toBe('wave'); expect(soundFor('text', 0, 'SECOND WIND')).toBe('revive');
    expect(soundFor('text', 0, '+22 SHARDS')).toBeNull();
    expect(SOUNDS.heartbeat.gap).toBeGreaterThan(0.5); // throttles itself; the game calls it every tick while health is low
  });
  it('every name soundFor can return exists', () => {
    const types = ['shoot', 'hit', 'crit', 'kill', 'explode', 'dash', 'hurt', 'pickup', 'lightning', 'beam', 'slash', 'shield', 'deflect', 'bossPhase', 'bossRoar', 'bossDie', 'spawn', 'text', 'heal', 'casing', 'telegraph', 'freeze', 'relic', 'crate', 'zap', 'reload', 'charge', 'dodge', 'door'];
    for (const t of types) for (const v of [0, 1, 3, 4, 9, 50]) for (const s of ['', 'enemy', 'spin', 'player', 'frost', 'pulse', 'phys', 'GUARD BREAK']) { const n = soundFor(t, v, s); if (n) expect(SOUNDS[n], `${t}/${v}/${s}`).toBeDefined(); }
  });
});

describe('score', () => {
  it('is deterministic and tempo-synced: kick on every beat, snare on 2 and 4', () => {
    for (let b = 0; b < 3; b++) {
      expect(musicStep(37, 1, b)).toEqual(musicStep(37, 1, b));
      for (let bar = 0; bar < 8; bar++) {
        const kicks = [0, 4, 8, 12].map(i => musicStep(bar * 16 + i, 1, b).some(n => n.voice === 'kick'));
        expect(kicks).toEqual([true, true, true, true]);
        expect(musicStep(bar * 16 + 4, 1, b).some(n => n.voice === 'snare')).toBe(true);
        expect(musicStep(bar * 16 + 12, 2, b).some(n => n.voice === 'snare')).toBe(true);
      }
    }
  });
  it('intensifies in boss fights: faster, denser, and adds a lead voice', () => {
    for (let b = 0; b < 3; b++) {
      expect(bpmFor(2, b)).toBeGreaterThan(bpmFor(1, b)); expect(bpmFor(1, b)).toBeGreaterThan(bpmFor(0, b));
      let hub = 0, combat = 0, boss = 0, lead = 0, combatLead = 0;
      for (let bar = 0; bar < 8; bar++) { hub += barNotes(bar, 0, b).length; const c = barNotes(bar, 1, b), x = barNotes(bar, 2, b); combat += c.length; boss += x.length; lead += x.filter(n => n.voice === 'lead').length; combatLead += c.filter(n => n.voice === 'lead').length; }
      expect(combat).toBeGreaterThan(hub * 1.5); expect(boss).toBeGreaterThan(combat * 1.4); expect(lead).toBeGreaterThan(8); expect(combatLead).toBe(0);
    }
  });
  it('the hub has no drums and every note stays in key', () => {
    expect(barNotes(0, 0, 0).every(n => n.voice === 'pad' || n.voice === 'arp')).toBe(true);
    for (let b = 0; b < 3; b++) for (let bar = 0; bar < 8; bar++) for (const n of barNotes(bar, 2, b)) {
      if (n.voice === 'kick' || n.voice === 'snare' || n.voice === 'hat') continue;
      expect(SCORES[b].scale).toContain((((n.midi - SCORES[b].root) % 12) + 12) % 12);
    }
    expect(stepSeconds(120)).toBeCloseTo(0.125, 6); expect(STEPS_PER_BAR).toBe(16);
  });
});

describe('audio engine', () => {
  it('is inert until unlocked, and survives a missing AudioContext', () => {
    const none = new AudioEngine(() => null); none.unlock(); none.ui('click'); none.handle(ev('hit', { v: 5 }), mkWorld()); none.setIntensity(2, 1);
    expect(none.ctx).toBeNull(); expect(none.pump()).toBe(0);
    const thrower = new AudioEngine(() => { throw new Error('blocked'); }); thrower.unlock(); expect(thrower.ctx).toBeNull();
  });
  it('volume sliders and mute drive the three gain buses', () => {
    const { a } = engine();
    const bus = (k: string) => (a as unknown as Record<string, Node>)[k].gain.value;
    a.applySettings({ master: 0.6, sfx: 0.4, music: 1, muted: false, autoAim: false }, true);
    expect(bus('master')).toBeCloseTo(0.6); expect(bus('sfx')).toBeCloseTo(0.4); expect(bus('music')).toBeCloseTo(0.7);
    a.applySettings({ master: 0.6, sfx: 0.4, music: 1, muted: true, autoAim: false }, true);
    expect(bus('master')).toBe(0); expect(bus('sfx')).toBeCloseTo(0.4);
    a.applySettings({ master: 0.6, sfx: 0, music: 0, muted: false, autoAim: false });
    expect(bus('master')).toBeCloseTo(0.6); expect(bus('sfx')).toBe(0); expect(bus('music')).toBe(0);
  });
  it('voices events, throttles spam and caps polyphony', () => {
    const { a, ctx } = engine(), w = mkWorld();
    const before = ctx.started.length;
    a.handle(ev('shoot', { v: 0, a: 0 }), w);
    expect(ctx.started.length).toBe(before + SOUNDS.fireRifle.layers.length);
    a.handle(ev('shoot', { v: 0, a: 0 }), w); // same instant: throttled
    expect(ctx.started.length).toBe(before + SOUNDS.fireRifle.layers.length);
    ctx.currentTime += 0.05; a.handle(ev('shoot', { v: 0, a: 0 }), w);
    expect(ctx.started.length).toBe(before + SOUNDS.fireRifle.layers.length * 2);
    a.handle(ev('spawn'), w); expect(ctx.started.length).toBe(before + SOUNDS.fireRifle.layers.length * 2);
    let voiced = 0;
    for (let i = 0; i < 200; i++) { ctx.currentTime += 0.2; if (a.play('roar')) voiced++; }
    expect(voiced).toBeGreaterThan(3); expect(voiced).toBeLessThan(20); // capped until voices end
    ctx.finish(); ctx.currentTime += 1; expect(a.play('roar')).toBe(true);
  });
  it('every recipe renders without illegal ramps', () => {
    const { a, ctx } = engine();
    for (const name of Object.keys(SOUNDS)) { ctx.currentTime += 2; ctx.finish(); expect(a.play(name, 1, 1, 0.3), name).toBe(true); }
  });
  it('sequencer schedules ahead on the audio clock and switches intensity on a bar line', () => {
    const { a, ctx } = engine();
    a.setIntensity(1, 0);
    let steps = 0;
    for (let i = 0; i < 400; i++) { ctx.currentTime += 0.03; steps += a.pump(); ctx.finish(); }
    const expected = 12 / stepSeconds(bpmFor(1, 0));
    expect(Math.abs(steps - expected)).toBeLessThan(4); expect(a.intensity).toBe(1); expect(a.tempo).toBe(bpmFor(1, 0));
    a.setIntensity(2, 0);
    let switchedAt = -1;
    for (let i = 0; i < 200 && switchedAt < 0; i++) { ctx.currentTime += 0.03; a.pump(); ctx.finish(); if (a.intensity === 2) switchedAt = (a as unknown as { step: number }).step; }
    expect(switchedAt).toBeGreaterThan(0); expect(a.tempo).toBe(bpmFor(2, 0));
    expect((switchedAt - 1) % STEPS_PER_BAR).toBeLessThan(4); // changed within the look-ahead of a bar start
    // an immediate cut does not wait for the bar line and restarts on the downbeat
    a.setIntensity(0, 0, true); for (let i = 0; i < 12 && a.intensity !== 0; i++) { ctx.currentTime += 0.03; a.pump(); ctx.finish(); }
    expect(a.intensity).toBe(0); expect((a as unknown as { step: number }).step).toBeLessThan(8);
    ctx.state = 'suspended'; expect(a.pump()).toBe(0);
  });
});
