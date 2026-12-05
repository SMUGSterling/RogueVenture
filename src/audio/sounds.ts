/**
 * Declarative sound recipes. Everything is synthesised at runtime from oscillators and filtered
 * noise; there are no audio assets. Kept free of Web Audio types so it can be tested headlessly.
 */
export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';
export interface Layer {
  wave: Wave;
  /** start / end frequency in Hz (ignored for noise) */
  f0?: number; f1?: number;
  /** seconds */
  dur: number; attack?: number; delay?: number;
  gain: number;
  /** filter sweep: lowpass / highpass / bandpass from c0 to c1 Hz */
  filter?: 'lowpass' | 'highpass' | 'bandpass'; c0?: number; c1?: number; q?: number;
  /** vibrato in Hz / depth in Hz (used by the boss roar) */
  lfo?: number; lfoDepth?: number;
  /** soft-clip amount */
  drive?: number;
}
export interface Sound { layers: Layer[]; /** minimum seconds between two plays of this sound */ gap: number; /** random pitch variation, ± fraction */ vary?: number }

const clank = (base: number, gain: number): Layer[] => [1, 1.59, 2.31, 3.14].map((m, i) => ({ wave: 'square' as Wave, f0: base * m, f1: base * m * 0.985, dur: 0.16 - i * 0.025, gain: gain / (i + 1.5), filter: 'highpass' as const, c0: 900, c1: 900 }));
const chime = (notes: number[], gain: number): Layer[] => notes.flatMap((f, i) => [
  { wave: 'sine' as Wave, f0: f, f1: f, dur: 0.55, delay: i * 0.07, gain, attack: 0.004 },
  { wave: 'triangle' as Wave, f0: f * 2.01, f1: f * 2.01, dur: 0.28, delay: i * 0.07, gain: gain * 0.35 },
]);

export const SOUNDS: Record<string, Sound> = {
  // ---- weapon fire: each weapon has its own timbre
  fireRifle: { gap: 0.03, vary: 0.05, layers: [
    { wave: 'square', f0: 920, f1: 240, dur: 0.07, gain: 0.2, filter: 'lowpass', c0: 5200, c1: 1400 },
    { wave: 'noise', dur: 0.035, gain: 0.14, filter: 'highpass', c0: 2500, c1: 2500 }] },
  fireShell: { gap: 0.1, layers: [
    { wave: 'sine', f0: 210, f1: 48, dur: 0.24, gain: 0.5 },
    { wave: 'sawtooth', f0: 420, f1: 110, dur: 0.14, gain: 0.2, filter: 'lowpass', c0: 2600, c1: 500 },
    { wave: 'noise', dur: 0.12, gain: 0.25, filter: 'lowpass', c0: 3000, c1: 500 }] },
  fireBlade: { gap: 0.05, vary: 0.08, layers: [
    { wave: 'noise', dur: 0.14, gain: 0.3, filter: 'bandpass', c0: 4800, c1: 900, q: 1.6, attack: 0.012 },
    { wave: 'triangle', f0: 1500, f1: 520, dur: 0.1, gain: 0.07 }] },
  fireBladeSpin: { gap: 0.1, layers: [
    { wave: 'noise', dur: 0.34, gain: 0.34, filter: 'bandpass', c0: 800, c1: 5200, q: 2.2, attack: 0.03 },
    { wave: 'sawtooth', f0: 180, f1: 520, dur: 0.3, gain: 0.1, filter: 'lowpass', c0: 1800, c1: 1800 }] },
  fireLance: { gap: 0.08, layers: [
    { wave: 'sawtooth', f0: 1900, f1: 130, dur: 0.3, gain: 0.26, filter: 'lowpass', c0: 7000, c1: 700 },
    { wave: 'sine', f0: 130, f1: 46, dur: 0.34, gain: 0.42 },
    { wave: 'noise', dur: 0.2, gain: 0.16, filter: 'highpass', c0: 3500, c1: 1200 }] },
  lanceCharged: { gap: 0.2, layers: [{ wave: 'sine', f0: 660, f1: 1320, dur: 0.12, gain: 0.16 }, { wave: 'triangle', f0: 1980, f1: 1980, dur: 0.16, delay: 0.05, gain: 0.08 }] },
  fireDrone: { gap: 0.045, vary: 0.1, layers: [
    { wave: 'triangle', f0: 1650, f1: 880, dur: 0.05, gain: 0.13 },
    { wave: 'square', f0: 2400, f1: 1500, dur: 0.025, gain: 0.04 }] },
  fireEnemy: { gap: 0.06, vary: 0.08, layers: [{ wave: 'sawtooth', f0: 340, f1: 150, dur: 0.11, gain: 0.13, filter: 'lowpass', c0: 1800, c1: 600 }] },
  // ---- impacts
  hit: { gap: 0.04, vary: 0.12, layers: [
    { wave: 'sine', f0: 170, f1: 62, dur: 0.085, gain: 0.34 },
    { wave: 'noise', dur: 0.03, gain: 0.12, filter: 'lowpass', c0: 1800, c1: 700 }] },
  crit: { gap: 0.05, layers: [
    { wave: 'sine', f0: 210, f1: 55, dur: 0.13, gain: 0.44 },
    { wave: 'square', f0: 1760, f1: 2640, dur: 0.07, gain: 0.09, filter: 'highpass', c0: 1200, c1: 1200 },
    { wave: 'noise', dur: 0.05, gain: 0.16, filter: 'bandpass', c0: 3000, c1: 1200, q: 1 }] },
  kill: { gap: 0.05, vary: 0.15, layers: [
    { wave: 'sine', f0: 320, f1: 40, dur: 0.2, gain: 0.4 },
    { wave: 'noise', dur: 0.16, gain: 0.2, filter: 'lowpass', c0: 4200, c1: 300 }] },
  hurt: { gap: 0.12, layers: [
    { wave: 'sawtooth', f0: 190, f1: 70, dur: 0.24, gain: 0.34, drive: 3, filter: 'lowpass', c0: 2200, c1: 400 },
    { wave: 'noise', dur: 0.1, gain: 0.24, filter: 'lowpass', c0: 1500, c1: 500 }] },
  shield: { gap: 0.06, vary: 0.06, layers: clank(760, 0.2) },
  deflect: { gap: 0.05, vary: 0.05, layers: [...clank(1180, 0.2), { wave: 'sine', f0: 2600, f1: 3500, dur: 0.09, gain: 0.07 }] },
  guardBreak: { gap: 0.2, layers: [...clank(430, 0.28), { wave: 'noise', dur: 0.22, gain: 0.22, filter: 'lowpass', c0: 4000, c1: 500 }] },
  explode: { gap: 0.08, vary: 0.1, layers: [
    { wave: 'noise', dur: 0.5, gain: 0.5, filter: 'lowpass', c0: 2600, c1: 110 },
    { wave: 'sine', f0: 120, f1: 30, dur: 0.42, gain: 0.55 }] },
  frost: { gap: 0.1, layers: [
    { wave: 'noise', dur: 0.3, gain: 0.22, filter: 'highpass', c0: 5200, c1: 2600 },
    { wave: 'triangle', f0: 2300, f1: 3300, dur: 0.16, gain: 0.08 }, { wave: 'triangle', f0: 3100, f1: 2500, dur: 0.2, delay: 0.04, gain: 0.06 }] },
  lightning: { gap: 0.07, vary: 0.15, layers: [
    { wave: 'noise', dur: 0.11, gain: 0.26, filter: 'bandpass', c0: 6500, c1: 1700, q: 0.8 },
    { wave: 'square', f0: 95, f1: 62, dur: 0.09, gain: 0.12 }] },
  zap: { gap: 0.1, layers: [
    { wave: 'sawtooth', f0: 1200, f1: 90, dur: 0.22, gain: 0.26, drive: 2 },
    { wave: 'noise', dur: 0.2, gain: 0.22, filter: 'bandpass', c0: 4200, c1: 800, q: 1 }] },
  crate: { gap: 0.08, layers: [{ wave: 'noise', dur: 0.16, gain: 0.3, filter: 'bandpass', c0: 1500, c1: 380, q: 1.2 }, { wave: 'square', f0: 150, f1: 78, dur: 0.07, gain: 0.14 }] },
  // ---- movement & feedback
  dash: { gap: 0.08, layers: [
    { wave: 'noise', dur: 0.24, gain: 0.34, filter: 'bandpass', c0: 480, c1: 3900, q: 1.8, attack: 0.02 },
    { wave: 'sine', f0: 250, f1: 620, dur: 0.16, gain: 0.07 }] },
  dodge: { gap: 0.2, layers: [{ wave: 'sine', f0: 1300, f1: 2100, dur: 0.14, gain: 0.1 }, { wave: 'sine', f0: 1950, f1: 3100, dur: 0.16, delay: 0.035, gain: 0.07 }] },
  reload: { gap: 0.2, layers: [{ wave: 'square', f0: 310, f1: 310, dur: 0.022, gain: 0.12 }, { wave: 'square', f0: 480, f1: 480, dur: 0.028, delay: 0.1, gain: 0.12 }] },
  pickup: { gap: 0.035, vary: 0.2, layers: [{ wave: 'sine', f0: 1180, f1: 1760, dur: 0.06, gain: 0.09 }] },
  heal: { gap: 0.15, layers: [{ wave: 'sine', f0: 523, f1: 523, dur: 0.16, gain: 0.12 }, { wave: 'sine', f0: 784, f1: 784, dur: 0.24, delay: 0.08, gain: 0.12 }] },
  relic: { gap: 0.25, layers: chime([783.99, 987.77, 1174.66, 1567.98], 0.12) },
  lob: { gap: 0.1, layers: [{ wave: 'sine', f0: 380, f1: 920, dur: 0.24, gain: 0.09 }] },
  door: { gap: 0.3, layers: [{ wave: 'sawtooth', f0: 82, f1: 164, dur: 0.42, gain: 0.3, filter: 'lowpass', c0: 400, c1: 2400 }, { wave: 'sine', f0: 660, f1: 990, dur: 0.3, delay: 0.14, gain: 0.18 }] },
  // ---- bosses
  roar: { gap: 0.6, layers: [
    { wave: 'sawtooth', f0: 104, f1: 52, dur: 1.25, gain: 0.48, attack: 0.07, lfo: 27, lfoDepth: 15, drive: 5, filter: 'lowpass', c0: 1500, c1: 320 },
    { wave: 'sawtooth', f0: 157, f1: 71, dur: 1.1, gain: 0.26, attack: 0.09, lfo: 19, lfoDepth: 22, drive: 4, filter: 'bandpass', c0: 900, c1: 420, q: 2 },
    { wave: 'noise', dur: 1.0, gain: 0.26, attack: 0.12, filter: 'bandpass', c0: 1300, c1: 380, q: 0.7 }] },
  bossDie: { gap: 1, layers: [
    { wave: 'noise', dur: 1.7, gain: 0.5, filter: 'lowpass', c0: 5200, c1: 70 },
    { wave: 'sine', f0: 190, f1: 24, dur: 1.5, gain: 0.6 },
    { wave: 'sawtooth', f0: 880, f1: 55, dur: 1.2, gain: 0.15, filter: 'lowpass', c0: 3000, c1: 200 }] },
  death: { gap: 1, layers: [{ wave: 'sawtooth', f0: 420, f1: 36, dur: 1.0, gain: 0.34, drive: 2, filter: 'lowpass', c0: 2600, c1: 200 }, { wave: 'noise', dur: 0.7, gain: 0.3, filter: 'lowpass', c0: 2200, c1: 100 }] },
  // ---- interface
  uiClick: { gap: 0.03, layers: [{ wave: 'square', f0: 700, f1: 700, dur: 0.028, gain: 0.07 }] },
  uiOpen: { gap: 0.05, layers: [{ wave: 'triangle', f0: 420, f1: 840, dur: 0.09, gain: 0.1 }] },
  uiBuy: { gap: 0.05, layers: chime([659.25, 987.77], 0.1) },
  // ---- flow cues (played un-panned by the game layer)
  roomClear: { gap: 0.4, layers: chime([523.25, 783.99], 0.11) },
  wave: { gap: 0.3, layers: [{ wave: 'sawtooth', f0: 196, f1: 147, dur: 0.22, gain: 0.16, filter: 'lowpass', c0: 1400, c1: 500 }, { wave: 'square', f0: 98, f1: 98, dur: 0.12, gain: 0.1, filter: 'lowpass', c0: 700, c1: 700 }] },
  revive: { gap: 1, layers: [{ wave: 'sawtooth', f0: 110, f1: 880, dur: 0.6, gain: 0.22, filter: 'lowpass', c0: 600, c1: 4200 }, ...chime([659.25, 987.77, 1318.5], 0.14).map(l => ({ ...l, delay: (l.delay ?? 0) + 0.35 }))] },
  objStart: { gap: 0.5, layers: [{ wave: 'square', f0: 440, f1: 440, dur: 0.09, gain: 0.12, filter: 'lowpass', c0: 2200, c1: 2200 }, { wave: 'square', f0: 660, f1: 660, dur: 0.14, delay: 0.11, gain: 0.12, filter: 'lowpass', c0: 2200, c1: 2200 }] },
  objTick: { gap: 0.2, layers: [{ wave: 'sine', f0: 1320, f1: 1320, dur: 0.07, gain: 0.16 }] },
  objDone: { gap: 0.5, layers: chime([587.33, 880, 1174.66], 0.13) },
  heartbeat: { gap: 0.85, layers: [{ wave: 'sine', f0: 62, f1: 44, dur: 0.11, gain: 0.42 }, { wave: 'sine', f0: 58, f1: 42, dur: 0.12, delay: 0.17, gain: 0.3 }] },
  bossIntro: { gap: 1, layers: [{ wave: 'sine', f0: 70, f1: 34, dur: 1.3, gain: 0.5 }, { wave: 'noise', dur: 0.9, gain: 0.2, attack: 0.05, filter: 'lowpass', c0: 900, c1: 120 }] },
  areaEnter: { gap: 1, layers: [{ wave: 'triangle', f0: 220, f1: 330, dur: 0.7, gain: 0.14, attack: 0.08 }, { wave: 'sine', f0: 110, f1: 110, dur: 0.9, gain: 0.2, attack: 0.05 }] },
  victory: { gap: 1, layers: chime([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.16).map(l => ({ ...l, delay: (l.delay ?? 0) * 1.6, dur: l.dur * 1.6 })) },
  defeat: { gap: 1, layers: [{ wave: 'triangle', f0: 311.13, f1: 311.13, dur: 0.6, gain: 0.2, filter: 'lowpass', c0: 1400, c1: 500 }, { wave: 'triangle', f0: 233.08, f1: 220, dur: 1.1, delay: 0.32, gain: 0.22, filter: 'lowpass', c0: 1200, c1: 300 }, { wave: 'sine', f0: 77.78, f1: 73.42, dur: 1.4, delay: 0.32, gain: 0.3 }] },
  unlock: { gap: 0.5, layers: [{ wave: 'sine', f0: 98, f1: 49, dur: 0.9, delay: 0.9, gain: 0.45 }, ...chime([783.99, 1174.66, 1567.98], 0.15).map(l => ({ ...l, delay: (l.delay ?? 0) + 0.95 }))] },
  ending: { gap: 2, layers: [{ wave: 'sine', f0: 65.41, f1: 65.41, dur: 3.2, gain: 0.3, attack: 0.3 }, ...chime([261.63, 392, 523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98], 0.15).map(l => ({ ...l, delay: (l.delay ?? 0) * 3.4, dur: l.dur * 2.6 }))] },
  uiDeny: { gap: 0.08, layers: [{ wave: 'square', f0: 150, f1: 112, dur: 0.14, gain: 0.12, filter: 'lowpass', c0: 900, c1: 900 }] },
};

/** Which recipe an engine event plays. `null` = intentionally silent. */
export function soundFor(t: string, v = 0, s = '', a = 0): string | null {
  switch (t) {
    case 'shoot': return v === 0 ? 'fireRifle' : v === 4 ? 'fireShell' : v === 3 ? 'fireDrone' : 'fireEnemy';
    case 'slash': return s === 'enemy' ? 'fireEnemy' : s === 'spin' ? 'fireBladeSpin' : 'fireBlade';
    case 'beam': return 'fireLance';
    case 'charge': return 'lanceCharged';
    case 'hit': return v >= 1 || s === 'phys' ? 'hit' : null;
    case 'crit': return 'crit';
    case 'kill': return s === 'player' ? 'death' : 'kill';
    case 'explode': return s === 'frost' ? 'frost' : 'explode';
    case 'hurt': return 'hurt';
    case 'shield': return 'shield';
    case 'deflect': return 'deflect';
    case 'dash': return 'dash';
    case 'dodge': return 'dodge';
    case 'reload': return 'reload';
    case 'pickup': return 'pickup';
    case 'heal': return s === 'enemy' || s === 'pulse' ? null : 'heal';
    case 'relic': return 'relic';
    case 'lightning': return 'lightning';
    case 'zap': return 'zap';
    case 'freeze': return 'frost';
    case 'crate': return 'crate';
    case 'telegraph': return 'lob';
    case 'door': return 'door';
    case 'bossRoar': case 'bossPhase': return 'roar';
    case 'bossDie': return 'bossDie';
    case 'text': return s === 'GUARD BREAK' ? 'guardBreak' : s === 'ROOM CLEAR' ? 'roomClear' : s.startsWith('WAVE') ? 'wave' : s === 'SECOND WIND' ? 'revive' : null;
    default: void a; return null; // spawn, casing
  }
}
