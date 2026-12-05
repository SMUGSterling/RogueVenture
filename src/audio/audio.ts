import type { FxEvent } from '../engine/types';
import type { World } from '../engine/world';
import type { AudioSink } from '../game';
import type { Settings } from '../engine/meta';
import { SOUNDS, soundFor, type Layer } from './sounds';
import { bpmFor, midiHz, musicStep, stepSeconds, STEPS_PER_BAR, type Note } from './music';

type Ctx = AudioContext;
const LOOKAHEAD = 0.14, TICK_MS = 30, MAX_VOICES = 44;

/**
 * Web Audio engine: a small subtractive synth for SFX plus a look-ahead sequencer for the score.
 * The context is created lazily on the first user gesture (browser autoplay policy), so
 * constructing this class never touches the audio device.
 */
export class AudioEngine implements AudioSink {
  ctx: Ctx | null = null;
  private master!: GainNode; private sfx!: GainNode; private music!: GainNode;
  private noise!: AudioBuffer;
  private settings: Settings = { master: 0.8, sfx: 0.8, music: 0.5, muted: false, autoAim: false };
  private last: Record<string, number> = {};
  private voices = 0;
  // sequencer state
  private level = 0; private biome = 0; private pendLevel = 0; private pendBiome = 0;
  private step = 0; private nextTime = 0; private bpm = bpmFor(0, 0);
  private timer: ReturnType<typeof setInterval> | null = null;
  private cut = false;
  private curves = new Map<number, Float32Array>();

  constructor(private make: () => Ctx | null = defaultContext) {}

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      let c: Ctx | null = null;
      try { c = this.make(); } catch { c = null; }
      if (!c) return;
      this.ctx = c;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.18;
      this.master = c.createGain(); this.sfx = c.createGain(); this.music = c.createGain();
      // bus compressor, then a trim and a brick-wall limiter so a dense fight can never clip the output
      const trim = c.createGain(); trim.gain.value = 0.8;
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.08;
      this.sfx.connect(this.master); this.music.connect(this.master); this.master.connect(comp); comp.connect(trim); trim.connect(limiter); limiter.connect(c.destination);
      const len = Math.floor(c.sampleRate * 1.5);
      this.noise = c.createBuffer(1, len, c.sampleRate);
      const d = this.noise.getChannelData(0);
      let s = 0x1234567;
      for (let i = 0; i < len; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = ((s >>> 0) / 2147483648) - 1; }
      this.applySettings(this.settings, true);
      this.level = this.pendLevel; this.biome = this.pendBiome; this.bpm = bpmFor(this.level, this.biome);
      this.step = 0; this.nextTime = c.currentTime + 0.08;
      if (typeof setInterval === 'function') this.timer = setInterval(() => this.pump(), TICK_MS);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => { /* stays silent until the next gesture */ });
  }
  dispose(): void { if (this.timer) clearInterval(this.timer); this.timer = null; void this.ctx?.close?.(); this.ctx = null; }

  applySettings(s: Settings, instant = false): void {
    this.settings = { ...s };
    const c = this.ctx; if (!c) return;
    const set = (g: GainNode, v: number) => { if (instant) g.gain.value = v; else g.gain.setTargetAtTime(v, c.currentTime, 0.03); };
    set(this.master, s.muted ? 0 : s.master); set(this.sfx, s.sfx); set(this.music, s.music * 0.7);
  }

  /**
   * 0 hub · 1 combat · 2 boss. Layer and tempo changes land on the next bar so the loop never stumbles;
   * `immediate` cuts to the new section on the next step instead (run start, boss entrance, death).
   */
  setIntensity(level: 0 | 1 | 2, biome: number, immediate = false): void {
    if (level === this.pendLevel && biome === this.pendBiome) return;
    this.pendLevel = level; this.pendBiome = biome; if (immediate) this.cut = true;
  }
  /** Stop the audio clock while the tab is hidden, so the score does not stutter through timer throttling. */
  suspend(): void { if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {}); }
  resume(): void { if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {}); }
  /** Play a named recipe centred at full volume (HUD and flow cues). */
  cue(name: string, vol = 1): void { this.play(name, vol, 1, 0); }
  get intensity(): number { return this.level; }
  get tempo(): number { return this.bpm; }

  // ------------------------------------------------------------------ SFX
  handle(e: FxEvent, w: World): void {
    if (!this.ctx) return;
    const name = soundFor(e.t, e.v ?? 0, e.s ?? '', e.a ?? 0);
    if (!name) return;
    const p = w.player, dx = e.x - p.x, dy = e.y - p.y, dist = Math.hypot(dx, dy);
    const flat = e.t === 'door' || e.t === 'text' || e.t === 'relic'; // interface-like cues are not placed in the world
    const pan = flat ? 0 : Math.max(-0.8, Math.min(0.8, dx / 520));
    let vol = flat ? 1 : Math.max(0.25, 1 - dist / 1300), pitch = 1;
    if (e.t === 'explode') vol *= Math.min(1.3, 0.5 + (e.v ?? 100) / 160);
    else if (e.t === 'beam') { vol *= 0.6 + (e.a ?? 0) * 0.5; pitch = 1.15 - (e.a ?? 0) * 0.25; }
    else if (e.t === 'kill' && e.s !== 'player') pitch = Math.max(0.6, 1.5 - (e.v ?? 12) / 30);
    else if (e.t === 'hit') vol *= Math.min(1.2, 0.6 + (e.v ?? 0) / 60);
    this.play(name, vol, pitch, pan);
  }
  ui(kind: 'click' | 'buy' | 'deny' | 'open'): void {
    this.play(kind === 'click' ? 'uiClick' : kind === 'buy' ? 'uiBuy' : kind === 'deny' ? 'uiDeny' : 'uiOpen', 1, 1, 0);
  }

  /** Returns true if the sound was actually voiced (not throttled / over the voice cap). */
  play(name: string, vol = 1, pitch = 1, pan = 0): boolean {
    const c = this.ctx, snd = SOUNDS[name];
    if (!c || !snd) return false;
    const t = c.currentTime;
    if (t - (this.last[name] ?? -1) < snd.gap) return false;
    if (this.voices + snd.layers.length > MAX_VOICES) return false;
    this.last[name] = t;
    if (snd.vary) pitch *= 1 + (Math.random() * 2 - 1) * snd.vary;
    let out: AudioNode = this.sfx;
    if (pan !== 0 && typeof c.createStereoPanner === 'function') { const pn = c.createStereoPanner(); pn.pan.value = pan; pn.connect(this.sfx); out = pn; }
    for (const l of snd.layers) this.voice(l, t + (l.delay ?? 0), vol, pitch, out);
    return true;
  }

  private curve(k: number): Float32Array {
    let cv = this.curves.get(k);
    if (!cv) { cv = new Float32Array(257); for (let i = 0; i < 257; i++) { const x = i / 128 - 1; cv[i] = Math.tanh(x * k) / Math.tanh(k); } this.curves.set(k, cv); }
    return cv;
  }

  private voice(l: Layer, t: number, vol: number, pitch: number, out: AudioNode): void {
    const c = this.ctx!;
    const g = c.createGain(), peak = Math.max(0.0002, l.gain * vol), atk = l.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
    let src: AudioScheduledSourceNode;
    if (l.wave === 'noise') {
      const b = c.createBufferSource(); b.buffer = this.noise; b.loop = true; b.playbackRate.value = pitch;
      src = b;
    } else {
      const o = c.createOscillator(); o.type = l.wave;
      const f0 = (l.f0 ?? 440) * pitch, f1 = Math.max(20, (l.f1 ?? l.f0 ?? 440) * pitch);
      o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + l.dur);
      if (l.lfo) { const lf = c.createOscillator(), lg = c.createGain(); lf.frequency.value = l.lfo; lg.gain.value = l.lfoDepth ?? 10; lf.connect(lg); lg.connect(o.frequency); lf.start(t); lf.stop(t + l.dur + 0.05); }
      src = o;
    }
    let node: AudioNode = src;
    if (l.drive) { const ws = c.createWaveShaper(); ws.curve = this.curve(l.drive) as Float32Array<ArrayBuffer>; node.connect(ws); node = ws; }
    if (l.filter) {
      const f = c.createBiquadFilter(); f.type = l.filter; f.Q.value = l.q ?? 0.7;
      const c0 = l.c0 ?? 2000, c1 = l.c1 ?? c0;
      f.frequency.setValueAtTime(c0, t); if (c1 !== c0) f.frequency.exponentialRampToValueAtTime(Math.max(20, c1), t + l.dur);
      node.connect(f); node = f;
    }
    node.connect(g); g.connect(out);
    this.voices++;
    src.onended = () => { this.voices--; g.disconnect(); };
    src.start(t); src.stop(t + l.dur + 0.03);
  }

  // ------------------------------------------------------------------ music
  /** Schedule every step that starts inside the look-ahead window. Public so tests can drive it. */
  pump(): number {
    const c = this.ctx; if (!c) return 0;
    if (c.state !== 'running') { this.nextTime = Math.max(this.nextTime, c.currentTime + 0.05); return 0; }
    if (this.nextTime < c.currentTime - 0.3) this.nextTime = c.currentTime + 0.05; // tab was asleep: resync instead of machine-gunning the backlog
    let n = 0;
    while (this.nextTime < c.currentTime + LOOKAHEAD) {
      if ((this.cut || this.step % STEPS_PER_BAR === 0) && (this.level !== this.pendLevel || this.biome !== this.pendBiome)) {
        this.level = this.pendLevel; this.biome = this.pendBiome; this.bpm = bpmFor(this.level, this.biome);
        if (this.cut) this.step = 0; // start the new section on its downbeat
      }
      this.cut = false;
      for (const note of musicStep(this.step, this.level, this.biome)) this.note(note, this.nextTime);
      this.nextTime += stepSeconds(this.bpm); this.step++; n++;
    }
    return n;
  }

  private tone(wave: OscillatorType, f0: number, f1: number, t: number, dur: number, gain: number, cutoff = 0, atk = 0.004): void {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain();
    o.type = wave; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (cutoff) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.3), t + dur); o.connect(f); f.connect(g); } else o.connect(g);
    g.connect(this.music);
    o.onended = () => g.disconnect();
    o.start(t); o.stop(t + dur + 0.03);
  }
  private hiss(t: number, dur: number, gain: number, type: BiquadFilterType, freq: number): void {
    const c = this.ctx!, b = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    b.buffer = this.noise; b.loop = true; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    b.connect(f); f.connect(g); g.connect(this.music);
    b.onended = () => g.disconnect();
    b.start(t, (this.step * 0.037) % 1); b.stop(t + dur + 0.02);
  }
  private note(n: Note, t: number): void {
    const hz = midiHz(n.midi), dur = n.len * stepSeconds(this.bpm), v = n.vel, hub = this.level === 0;
    switch (n.voice) {
      case 'kick': this.tone('sine', 150, 42, t, 0.2, 0.9 * v); break;
      case 'snare': this.hiss(t, 0.14, 0.34 * v, 'bandpass', 1900); this.tone('triangle', 210, 130, t, 0.09, 0.25 * v); break;
      case 'hat': this.hiss(t, 0.04, 0.13 * v, 'highpass', 7200); break;
      case 'bass': this.tone('sawtooth', hz, hz, t, dur * 0.95, 0.34 * v, 520 + this.level * 260); this.tone('sine', hz / 2, hz / 2, t, dur * 0.95, 0.3 * v); break;
      case 'arp': this.tone(this.level === 0 ? 'sine' : 'square', hz, hz, t, Math.max(0.09, dur * 0.9), (hub ? 0.36 : 0.085) * v, hub ? 0 : 2600); break;
      case 'lead': this.tone('sawtooth', hz, hz, t, dur * 0.95, 0.13 * v, 3400, 0.012); this.tone('sawtooth', hz * 1.006, hz * 1.006, t, dur * 0.95, 0.09 * v, 3400, 0.012); break;
      case 'pad': { const pg = hub ? 2.8 : 1, at = dur * (hub ? 0.15 : 0.3); this.tone('triangle', hz, hz, t, dur * 1.02, 0.075 * v * pg, 0, at); this.tone('sine', hz * 1.004, hz * 1.004, t, dur * 1.02, 0.06 * v * pg, 0, at); break; }
    }
  }
}

function defaultContext(): Ctx | null {
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = g.AudioContext ?? g.webkitAudioContext;
  return C ? new C() : null;
}
