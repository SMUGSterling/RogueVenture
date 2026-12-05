/**
 * Generative, tempo-synced score. Pure data: given a 16th-note step index, an intensity level and a
 * biome, it returns the notes that start on that step. The audio engine schedules them on the
 * Web Audio clock, so layers always stay locked to the same grid when intensity changes.
 *
 * level 0 = hub (pad + sparse bells) · 1 = combat (drums, bass, arp) · 2 = boss (faster, denser, lead)
 */
export type Voice = 'kick' | 'snare' | 'hat' | 'bass' | 'arp' | 'lead' | 'pad';
export interface Note { voice: Voice; midi: number; /** length in 16th steps */ len: number; vel: number }

export const STEPS_PER_BAR = 16;
export interface BiomeScore { bpm: number; bossBpm: number; root: number; scale: number[]; /** chord roots as scale degrees, one per bar */ prog: number[] }
export const SCORES: BiomeScore[] = [
  { bpm: 108, bossBpm: 124, root: 38, scale: [0, 2, 3, 5, 7, 8, 10], prog: [0, 0, 5, 3] },      // Sunken Foundry: D natural minor
  { bpm: 116, bossBpm: 132, root: 41, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 3, 0, 4] },      // Overgrown Spire: F dorian
  { bpm: 124, bossBpm: 142, root: 36, scale: [0, 1, 3, 5, 7, 8, 10], prog: [0, 1, 0, 6] },      // Void Core: C phrygian
  { bpm: 132, bossBpm: 150, root: 35, scale: [0, 2, 3, 5, 7, 8, 11], prog: [0, 5, 3, 4] },      // The Origin: B harmonic minor
];
export const HUB_BPM = 84;

export function bpmFor(level: number, biome: number): number {
  const s = SCORES[Math.max(0, Math.min(SCORES.length - 1, biome))];
  return level === 0 ? HUB_BPM : level === 2 ? s.bossBpm : s.bpm;
}
export const stepSeconds = (bpm: number): number => 60 / bpm / 4;
export const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

function hash(n: number): number { let x = (n | 0) * 0x9e3779b1; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return (x >>> 0) / 4294967296; }
function degree(s: BiomeScore, deg: number, octave = 0): number {
  const n = s.scale.length, o = Math.floor(deg / n);
  return s.root + s.scale[((deg % n) + n) % n] + 12 * (o + octave);
}

export function musicStep(step: number, level: number, biome: number): Note[] {
  const s = SCORES[Math.max(0, Math.min(SCORES.length - 1, biome))];
  const out: Note[] = [];
  const bar = Math.floor(step / STEPS_PER_BAR), i = ((step % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  const chord = s.prog[bar % s.prog.length];
  const phrase = bar % 8;

  // pad: one sustained triad per bar (every level)
  if (i === 0) for (const d of [0, 2, 4]) out.push({ voice: 'pad', midi: degree(s, chord + d, 1), len: 16, vel: level === 0 ? 0.5 : 0.32 });

  if (level === 0) {
    // hub: slow bell figure, different every bar but repeating every 8 bars
    if (i % 4 === 0 && hash(phrase * 31 + i) < 0.6) out.push({ voice: 'arp', midi: degree(s, chord + [0, 2, 4, 6, 7][Math.floor(hash(phrase * 17 + i * 3) * 5)], 2), len: 6, vel: 0.35 });
    return out;
  }

  const boss = level >= 2;
  // drums
  if (i % 4 === 0) out.push({ voice: 'kick', midi: 36, len: 1, vel: 1 });
  if (boss && (i === 7 || i === 10 || (phrase === 7 && i >= 12))) out.push({ voice: 'kick', midi: 36, len: 1, vel: 0.75 });
  if (i === 4 || i === 12) out.push({ voice: 'snare', midi: 38, len: 1, vel: boss ? 1 : 0.7 });
  if (boss && phrase % 4 === 3 && i >= 13) out.push({ voice: 'snare', midi: 38, len: 1, vel: 0.5 + (i - 13) * 0.15 });
  if (boss ? true : i % 2 === 0) out.push({ voice: 'hat', midi: 42, len: 1, vel: i % 4 === 2 ? 0.8 : boss && i % 2 === 1 ? 0.3 : 0.5 });

  // bass: root-driven ostinato, octave jumps on the off-beat in boss fights
  const bassPat = boss ? [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1] : [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  if (bassPat[i]) out.push({ voice: 'bass', midi: degree(s, chord, boss && i % 4 === 3 ? 1 : 0), len: boss ? 1 : 2, vel: i % 4 === 0 ? 1 : 0.75 });

  // arp: chord tones, 8ths in combat, 16ths in boss fights
  if (boss || i % 2 === 0) {
    const tones = [0, 2, 4, 7, 4, 2, 9, 4];
    const k = boss ? i : i / 2;
    if (hash(bar * 7 + i) > (boss ? 0.08 : 0.3)) out.push({ voice: 'arp', midi: degree(s, chord + tones[(k + bar) % tones.length], 2), len: 1, vel: boss ? 0.6 : 0.42 });
  }
  // lead: only in boss fights — a 2-bar call-and-response line
  if (boss) {
    const line = [7, -1, 9, 8, -1, 7, -1, 4, 5, -1, 7, -1, 4, -1, 2, -1, 7, -1, 9, 11, -1, 9, -1, 7, 8, -1, 7, 5, 4, -1, -1, -1];
    const d = line[(bar % 2) * 16 + i];
    if (d >= 0) out.push({ voice: 'lead', midi: degree(s, chord + d, 2), len: 2, vel: 0.7 });
  }
  return out;
}

/** Notes that start in one bar, for tests and for comparing density across levels. */
export function barNotes(bar: number, level: number, biome: number): Note[] {
  const out: Note[] = [];
  for (let i = 0; i < STEPS_PER_BAR; i++) out.push(...musicStep(bar * STEPS_PER_BAR + i, level, biome));
  return out;
}
