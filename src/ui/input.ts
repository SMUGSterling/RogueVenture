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
      const t = e.target;
      // text entry keeps every key; sliders and checkboxes keep their own keys but still let Esc / P / M / T through
      if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type !== 'range' && t.type !== 'checkbox')) return;
      const field = t instanceof HTMLInputElement;
      if (field && !['Escape', 'KeyP', 'KeyM', 'KeyT'].includes(e.code)) return;
      // Tab is only left alone while a menu is open, so focus can never wander onto the hub bar mid-fight
      const menu = !!document.querySelector('#ui .panel');
      if (!field && (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) || (e.code === 'Tab' && !menu))) e.preventDefault();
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
  /** Forget taps made while a menu was open, so they do not turn into a dash when it closes. */
  clearTaps(): void { this.taps.clear(); }
}
