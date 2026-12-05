const TAU = Math.PI * 2;
const cache = new Map<string, HTMLCanvasElement>();

type PathFn = (c: CanvasRenderingContext2D, r: number) => void;
const poly = (pts: number[][]): PathFn => (c, r) => {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x * r, y * r) : c.moveTo(x * r, y * r)));
  c.closePath();
};
const ngon = (n: number, rot = 0, s = 1): number[][] => Array.from({ length: n }, (_, i) => [Math.cos(rot + (i * TAU) / n) * s, Math.sin(rot + (i * TAU) / n) * s]);
const star = (n: number, inner: number, rot = 0): number[][] => Array.from({ length: n * 2 }, (_, i) => { const s = i % 2 ? inner : 1.15; return [Math.cos(rot + (i * Math.PI) / n) * s, Math.sin(rot + (i * Math.PI) / n) * s]; });

/** Silhouettes, facing +x, in unit-radius coordinates. Each archetype has its own outline. */
const SHAPES: Record<string, PathFn> = {
  player: poly([[1.25, 0], [-0.8, 0.9], [-0.35, 0], [-0.8, -0.9]]),
  tri: poly([[1.2, 0], [-0.8, 1], [-0.8, -1]]),
  dart: poly([[1.5, 0], [-0.9, 0.7], [-0.3, 0], [-0.9, -0.7]]),
  diamond: poly([[1.25, 0], [0, 0.85], [-1.1, 0], [0, -0.85]]),
  square: poly([[1, 1], [-1, 1], [-1, -1], [1, -1], [1.35, -0.45], [1.35, 0.45]]),
  hex: poly(ngon(6, 0, 1.1)),
  circle: (c, r) => { c.beginPath(); c.arc(0, 0, r, 0, TAU); c.moveTo(-r * 0.5, 0); c.lineTo(r * 0.5, 0); c.moveTo(0, -r * 0.5); c.lineTo(0, r * 0.5); },
  star: poly(star(5, 0.5)),
  shield: poly([[0.7, 0], [0.3, 0.95], [-0.9, 0.8], [-1.1, 0], [-0.9, -0.8], [0.3, -0.95]]),
  gear: poly(Array.from({ length: 16 }, (_, i) => { const s = i % 4 < 2 ? 1.2 : 0.85, a = (i * TAU) / 16 - 0.1; return [Math.cos(a) * s, Math.sin(a) * s]; })),
  cross: poly([[0.4, 0.4], [0.4, 1.1], [-0.4, 1.1], [-0.4, 0.4], [-1.1, 0.4], [-1.1, -0.4], [-0.4, -0.4], [-0.4, -1.1], [0.4, -1.1], [0.4, -0.4], [1.1, -0.4], [1.1, 0.4]]),
  ghost: (c, r) => { c.beginPath(); c.arc(0.1 * r, 0, r, -2.2, 2.2); c.lineTo(-1.2 * r, 0.55 * r); c.lineTo(-0.7 * r, 0.2 * r); c.lineTo(-1.3 * r, 0); c.lineTo(-0.7 * r, -0.2 * r); c.lineTo(-1.2 * r, -0.55 * r); c.closePath(); },
  blob: (c, r) => { c.beginPath(); for (let i = 0; i <= 24; i++) { const a = (i / 24) * TAU, s = r * (1 + 0.14 * Math.sin(a * 5)); i ? c.lineTo(Math.cos(a) * s, Math.sin(a) * s) : c.moveTo(Math.cos(a) * s, Math.sin(a) * s); } c.closePath(); },
  eye: (c, r) => { c.beginPath(); c.moveTo(1.4 * r, 0); c.quadraticCurveTo(0, 1.2 * r, -1.2 * r, 0); c.quadraticCurveTo(0, -1.2 * r, 1.4 * r, 0); c.closePath(); c.moveTo(0.6 * r, 0); c.arc(0.25 * r, 0, 0.35 * r, 0, TAU); },
  warden: (c, r) => { poly(ngon(8, TAU / 16, 1))(c, r); c.moveTo(0.5 * r, -0.8 * r); c.lineTo(1.3 * r, -1.2 * r); c.lineTo(0.9 * r, -0.4 * r); c.moveTo(0.5 * r, 0.8 * r); c.lineTo(1.3 * r, 1.2 * r); c.lineTo(0.9 * r, 0.4 * r); c.moveTo(0.45 * r, 0); c.arc(0, 0, 0.45 * r, 0, TAU); },
  matriarch: (c, r) => { c.beginPath(); for (let i = 0; i <= 64; i++) { const a = (i / 64) * TAU, s = r * (0.8 + 0.35 * Math.abs(Math.cos(a * 4))); i ? c.lineTo(Math.cos(a) * s, Math.sin(a) * s) : c.moveTo(Math.cos(a) * s, Math.sin(a) * s); } c.closePath(); c.moveTo(0.4 * r, 0); c.arc(0, 0, 0.4 * r, 0, TAU); },
  architect: (c, r) => { poly(ngon(4, 0, 1.15))(c, r); const q = ngon(4, TAU / 8, 0.8); c.moveTo(q[0][0] * r, q[0][1] * r); for (let i = 1; i <= 4; i++) c.lineTo(q[i % 4][0] * r, q[i % 4][1] * r); c.moveTo(0.3 * r, 0); c.arc(0, 0, 0.3 * r, 0, TAU); },
  origin: (c, r) => {
    poly(star(6, 0.66))(c, r);
    const t = ngon(3, 0, 0.62), u = ngon(3, Math.PI, 0.62);
    for (const q of [t, u]) { c.moveTo(q[0][0] * r, q[0][1] * r); c.lineTo(q[1][0] * r, q[1][1] * r); c.lineTo(q[2][0] * r, q[2][1] * r); c.closePath(); }
    c.moveTo(0.2 * r, 0); c.arc(0, 0, 0.2 * r, 0, TAU);
  },
  drone: poly([[1, 0], [0, 0.7], [-1, 0], [0, -0.7]]),
};

/** Cached neon sprite: dark core, bright stroke, baked glow. `white` = damage-flash variant. */
export function sprite(shape: string, color: string, r: number, white = false): HTMLCanvasElement {
  const rr = Math.round(r);
  const key = `${shape}|${color}|${rr}|${white ? 1 : 0}`;
  let cv = cache.get(key);
  if (cv) return cv;
  const pad = Math.ceil(rr * 0.6) + 14;
  const size = (rr + pad) * 2;
  cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const c = cv.getContext('2d')!;
  c.translate(size / 2, size / 2);
  c.lineJoin = 'round';
  const path = SHAPES[shape] ?? SHAPES.hex;
  path(c, rr);
  c.shadowColor = white ? '#ffffff' : color; c.shadowBlur = 14;
  c.fillStyle = white ? '#ffffff' : '#0a0a12';
  c.fill('evenodd');
  c.lineWidth = Math.max(2, rr * 0.16);
  c.strokeStyle = white ? '#ffffff' : color;
  c.stroke();
  c.shadowBlur = 0;
  if (!white) { c.globalAlpha = 0.22; c.fillStyle = color; c.fill('evenodd'); c.globalAlpha = 1; c.lineWidth = 1; c.strokeStyle = '#ffffff'; c.globalAlpha = 0.55; c.stroke(); }
  cache.set(key, cv);
  return cv;
}

/** Soft radial glow blob, cached per colour. Draw with 'lighter' for bloom. */
export function glow(color: string, r: number): HTMLCanvasElement {
  const rr = Math.max(4, Math.round(r / 4) * 4);
  const key = `glow|${color}|${rr}`;
  let cv = cache.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = cv.height = rr * 2;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(rr, rr, 0, rr, rr, rr);
  g.addColorStop(0, color); g.addColorStop(0.25, color + 'aa'); g.addColorStop(1, color + '00');
  c.fillStyle = g; c.fillRect(0, 0, rr * 2, rr * 2);
  cache.set(key, cv);
  return cv;
}
