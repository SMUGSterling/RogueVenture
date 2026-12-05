/** Raw keyboard + mouse state for the canvas. Mouse coordinates are in logical canvas pixels. */
export class InputState {
  keys = new Set<string>();
  /** keys that went down since the last `consume` */
  pressed = new Set<string>();
  /** keys tapped since the simulation last read them, so a press shorter than one frame still registers */
  private taps = new Set<string>();
  mx = 640; my = 200; left = false; right = false;
  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.pressed.add(e.code); this.taps.add(e.code); }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.left = this.right = false; });
    const pos = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      this.mx = ((e.clientX - r.left) / r.width) * canvas.width;
      this.my = ((e.clientY - r.top) / r.height) * canvas.height;
    };
    window.addEventListener('mousemove', pos);
    canvas.addEventListener('mousedown', e => { pos(e); if (e.button === 0) this.left = true; if (e.button === 2) this.right = true; });
    window.addEventListener('mouseup', e => { if (e.button === 0) this.left = false; if (e.button === 2) this.right = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  }
  down(...codes: string[]): boolean { for (const c of codes) if (this.keys.has(c)) return true; return false; }
  /** true once per key press */
  hit(...codes: string[]): boolean { let h = false; for (const c of codes) if (this.pressed.delete(c)) h = true; return h; }
  /** held now, or tapped and released since the last call (the tap is consumed) */
  downOrTapped(...codes: string[]): boolean { let h = false; for (const c of codes) { if (this.taps.delete(c)) h = true; if (this.keys.has(c)) h = true; } return h; }
  consume(): void { this.pressed.clear(); }
}
