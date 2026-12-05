import { FixedLoop } from './engine/loop';
import { World } from './engine/world';
import { Run } from './engine/run';
import { Build } from './engine/player';
import { generateArena } from './engine/arena';
import { emptyInput, type FxEvent, type Input } from './engine/types';
import * as Meta from './engine/meta';
import { Renderer, VIEW_W, VIEW_H, type Station, type FxLayer } from './render/renderer';
import { InputState } from './ui/input';
import { BIOMES } from './data/bosses';
import { UPGRADES } from './data/metaUpgrades';
import { WEAPONS, WEAPON_IDS } from './data/weapons';
import { UI } from './ui/ui';

/** Sound + juice sinks are optional so the game runs headless-ish (and so phases can layer them in). */
export interface FxSink extends FxLayer { handle(e: FxEvent, w: World): number; update(dt: number, w: World): void; reset(): void }
export interface AudioSink {
  handle(e: FxEvent, w: World): void;
  setIntensity(level: 0 | 1 | 2, biome: number, immediate?: boolean): void;
  /** play a named recipe centred, for HUD / flow moments */
  cue(name: string, vol?: number): void;
  suspend(): void; resume(): void;
  applySettings(s: Meta.Settings): void;
  unlock(): void;
  ui(kind: 'click' | 'buy' | 'deny' | 'open'): void;
}

const STATIONS: Station[] = [
  { id: 'launch', name: 'Run Gate', hint: 'Begin a run', x: 720, y: 190, color: '#ff4f7a', glyph: '▲' },
  { id: 'forge', name: 'Upgrade Forge', hint: 'Spend Shards on permanent upgrades', x: 410, y: 340, color: '#ffd23c', glyph: '✦' },
  { id: 'armory', name: 'Armory', hint: 'Unlock and equip weapons', x: 1030, y: 340, color: '#4de8ff', glyph: '⚔' },
  { id: 'heat', name: 'Ascension Altar', hint: 'Set Heat modifiers', x: 390, y: 590, color: '#ff7a3c', glyph: '♨' },
  { id: 'codex', name: 'Relic Codex', hint: 'Browse discoveries', x: 1050, y: 590, color: '#b06bff', glyph: '◈' },
  { id: 'archive', name: 'Archive', hint: 'Run history and stats', x: 570, y: 730, color: '#5cff8a', glyph: '☰' },
  { id: 'settings', name: 'Terminal', hint: 'Audio, save export/import', x: 870, y: 730, color: '#9aa8c0', glyph: '⚙' },
];

export class Game {
  save: Meta.SaveData;
  renderer: Renderer; input: InputState; ui: UI;
  loop = new FixedLoop(4);
  mode: 'hub' | 'run' = 'hub';
  world!: World; run: Run | null = null;
  fx: FxSink | null = null; audio: AudioSink | null = null;
  near: Station | null = null;
  time = 0; hitstop = 0;
  private last = 0; private endTimer = -1; private lastPhase = ''; private seedCounter = (Date.now() ^ 0x5f3759df) >>> 0;
  private inp: Input = emptyInput();
  private abandoned = false; private lastBiome = -1; private objSec = -1; private objLive = false; private taught = false; private bossName = '';
  badges: Record<string, string> = {};
  errors: string[] = [];

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, private store: Meta.StorageLike) {
    this.save = Meta.loadSave(store);
    this.renderer = new Renderer(canvas);
    this.renderer.lighting = this.save.settings.lighting !== false;
    this.input = new InputState(canvas);
    this.ui = new UI(uiRoot, this);
    this.enterHub();
    const unlock = () => this.audio?.unlock();
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    // never let a fight run while the player is looking elsewhere
    const autoPause = () => { if (this.mode === 'run' && this.run && !this.run.over && !this.ui.modal) this.ui.showPause(); };
    window.addEventListener('blur', autoPause);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { autoPause(); this.audio?.suspend(); } else this.audio?.resume(); });
  }

  attach(fx: FxSink | null, audio: AudioSink | null): void {
    this.fx = fx; this.renderer.fx = fx; this.audio = audio;
    audio?.applySettings(this.save.settings); audio?.setIntensity(0, 0);
  }
  persist(): void { Meta.persist(this.store, this.save); this.audio?.applySettings(this.save.settings); }

  enterHub(): void {
    this.mode = 'hub'; this.run = null; this.endTimer = -1;
    const build = new Build(this.save.selectedWeapon, Meta.metaBonuses(this.save));
    const arena = generateArena(1, 0, 'hub', 1);
    arena.start = { x: 720, y: 500 };
    this.world = new World({ seed: 1, arena, build, kind: 'hub' });
    this.fx?.reset(); this.audio?.setIntensity(0, 0, true);
    this.renderer.clearBanner(); this.input.consume(); this.input.clearTaps();
    this.updateBadges();
    this.ui.showHub();
  }
  /** Rebuild the hub sandbox after equipping / buying so the dummy range reflects it. */
  refreshHub(): void {
    if (this.mode !== 'hub') return;
    const { x, y } = this.world.player;
    const build = new Build(this.save.selectedWeapon, Meta.metaBonuses(this.save));
    const arena = this.world.arena;
    arena.start = { x, y };
    this.world = new World({ seed: 1, arena, build, kind: 'hub' });
    this.world.player.iframes = 0;
    this.updateBadges();
  }
  /** Hub stations that have something waiting: an affordable purchase, a newly opened system. */
  private updateBadges(): void {
    const s = this.save, b: Record<string, string> = {};
    if (UPGRADES.some(u => { const c = Meta.upgradeCost(s, u.id); return c !== null && c <= s.shards; })) b.forge = '◆ BUY';
    if (WEAPON_IDS.some(id => !s.weapons.includes(id) && WEAPONS[id].unlockCost <= s.shards)) b.armory = '◆ UNLOCK';
    if (s.heatUnlocked && s.bestHeatCleared <= 0 && Meta.heatPoints(s.heat) === 0) b.heat = 'NEW';
    if (Meta.originUnlocked(s) && !Meta.gameBeaten(s)) b.launch = 'THE ORIGIN';
    this.badges = b;
  }

  startRun(seed?: number): void {
    this.seedCounter = (Math.imul(this.seedCounter, 1664525) + 1013904223) >>> 0;
    this.run = new Run({ seed: seed ?? this.seedCounter, weaponId: this.save.selectedWeapon, doorGrace: 90, ...Meta.runOptions(this.save) });
    this.mode = 'run'; this.world = this.run.world; this.lastPhase = ''; this.endTimer = -1;
    this.abandoned = false; this.lastBiome = -1; this.input.clearTaps(); this.input.consume();
    this.fx?.reset(); this.renderer.clearBanner();
    this.enterRoom();
    this.ui.showRun();
    this.syncPhase();
  }
  abandonRun(): void {
    if (!this.run || this.run.over) return;
    this.run.player.alive = false; this.run.player.hp = 0; this.run.phase = 'dead';
    this.abandoned = true; this.endTimer = 0.01;
  }
  toggleMute(): void { this.save.settings.muted = !this.save.settings.muted; this.persist(); this.ui.syncSettings(); this.ui.toast(this.save.settings.muted ? 'Muted' : 'Sound on'); }
  toggleAutoAim(): void { this.save.settings.autoAim = !this.save.settings.autoAim; this.persist(); this.ui.syncSettings(); this.ui.toast(`Auto-aim ${this.save.settings.autoAim ? 'on' : 'off'}`); }

  private buildInput(): Input {
    const k = this.input, i = this.inp, w = this.world, p = w.player;
    i.mx = (k.down('KeyD', 'ArrowRight') ? 1 : 0) - (k.down('KeyA', 'ArrowLeft') ? 1 : 0);
    i.my = (k.down('KeyS', 'ArrowDown') ? 1 : 0) - (k.down('KeyW', 'ArrowUp') ? 1 : 0);
    const m = this.renderer.screenToWorld(k.mx, k.my);
    i.ax = m.x; i.ay = m.y;
    if (this.save.settings.autoAim) {
      let best = null, bd = 1e12;
      for (const e of w.enemies) {
        if (!e.alive || e.state === 'spawn' || e.invuln > 0) continue;
        const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2, pen = w.nav.los(p.x, p.y, e.x, e.y) ? 1 : 4;
        if (d * pen < bd) { bd = d * pen; best = e; }
      }
      if (best) { i.ax = best.x; i.ay = best.y; }
    }
    i.fire = k.left || k.down('KeyJ');
    i.alt = k.right || k.down('KeyK');
    i.dash = k.downOrTapped('Space', 'ShiftLeft', 'ShiftRight');
    return i;
  }

  private syncPhase(): void {
    const r = this.run;
    if (!r) return;
    if (r.world !== this.world) { this.world = r.world; this.fx?.reset(); this.enterRoom(); }
    if (r.phase === this.lastPhase && !(r.phase === 'choice' && !this.ui.modal)) return;
    this.lastPhase = r.phase;
    if (r.phase === 'choice' && r.choice) this.ui.showDraft();
    if (r.over && this.endTimer < 0) {
      const won = r.phase === 'victory';
      this.endTimer = won ? (r.origin ? 3.2 : 2.2) : 1.4;
      if (won) this.renderer.banner(r.origin ? 'The Origin Falls' : 'Run Cleared', r.origin ? 'The first signal goes quiet' : BIOMES[r.node.biome].name + ' breached', '#ffd23c', this.endTimer + 0.5);
      this.audio?.setIntensity(0, 0, true);
    }
  }

  /** Presentation for arriving in a room: banners, boss entrance, objective briefing, music. */
  private enterRoom(): void {
    const r = this.run; if (!r) return;
    const w = r.world, n = r.node, B = BIOMES[Math.min(n.biome, BIOMES.length - 1)], au = this.audio;
    this.objSec = -1; this.objLive = !!w.objective; this.bossName = n.kind === 'boss' && w.boss?.boss ? w.boss.boss.name : '';
    if (n.kind === 'boss' && w.boss?.boss) {
      const b = w.boss;
      this.renderer.banner(b.boss!.name, b.boss!.title, b.def.color, 1.6);
      const e: FxEvent = { t: 'bossRoar', x: b.x, y: b.y };
      this.fx?.handle(e, w); au?.handle(e, w); au?.cue('bossIntro');
    } else if (n.biome !== this.lastBiome) {
      this.renderer.banner(B.name, n.biome >= 3 ? 'Beyond the last Seal' : `Area ${n.biome + 1} of ${r.dungeon.biomes}`, B.color, 1.5);
      if (this.lastBiome >= 0) au?.cue('areaEnter');
    } else if (w.objective) {
      const o = w.objective;
      this.renderer.banner(o.kind === 'survive' ? 'Survive' : 'Uplink', o.kind === 'survive' ? `Hold out for ${o.total} seconds` : 'Stand on the pad to transmit', o.kind === 'survive' ? '#ffd23c' : '#5cff8a', 1.8);
      au?.cue('objStart');
    } else if (n.kind === 'elite') this.renderer.banner('Elite', 'Tougher enemies, bonus Shards', '#ffd23c', 1.5);
    this.lastBiome = n.biome;
    au?.setIntensity(n.kind === 'boss' ? 2 : 1, n.biome, true);
  }
  /** Cues that depend on watching the room rather than on a single engine event. */
  private watchRoom(w: World): void {
    const au = this.audio, p = w.player, r = this.run!;
    const o = w.objective;
    if (o && !w.cleared) {
      const left = Math.ceil(o.total - o.t);
      if (left !== this.objSec) { this.objSec = left; if (left <= 3 && left >= 1 && o.inside) au?.cue('objTick'); }
    } else if (this.objLive && w.cleared) { this.objLive = false; au?.cue('objDone'); this.renderer.banner(o?.kind === 'uplink' ? 'Uplink Complete' : 'Survived', '', '#5cff8a', 1.4); }
    if (p.alive && !r.over && p.hp / w.build.stats.maxHp < 0.3) au?.cue('heartbeat', p.hp / w.build.stats.maxHp < 0.15 ? 1 : 0.7);
    if (w.kind === 'boss' && w.cleared && !r.over) au?.setIntensity(1, r.node.biome, true);
  }

  private tick(): void {
    if (this.hitstop > 0) { this.hitstop--; return; }
    const inp = this.buildInput();
    if (this.mode === 'run' && this.run) {
      const r = this.run, w0 = r.world;
      r.step(inp);
      this.drain(w0);
      this.watchRoom(w0);
      this.syncPhase();
    } else {
      this.world.step(inp);
      this.drain(this.world);
      const p = this.world.player;
      this.near = null;
      for (const s of STATIONS) if ((s.x - p.x) ** 2 + (s.y - p.y) ** 2 < 80 * 80) this.near = s;
    }
  }
  private drain(w: World): void {
    for (const e of w.fx) {
      if (this.fx) this.hitstop = Math.max(this.hitstop, this.fx.handle(e, w));
      this.audio?.handle(e, w);
      if (e.t === 'bossDie' && this.bossName) this.renderer.banner(`${this.bossName} destroyed`, '', '#ffd23c', 2);
      else if (e.t === 'hurt' && !this.taught && this.run && this.save.stats.runs === 0) { this.taught = true; this.ui.toast('Tip: dashing (Space) passes straight through bullets'); }
    }
    // the queue is cosmetic output: consume it so a paused or finished world can never replay it
    w.fx.length = 0;
  }

  /** Called by the UI after a draft pick so the modal chain continues. */
  afterChoice(): void { if (this.run) this.drain(this.run.world); this.lastPhase = ''; this.syncPhase(); }

  frame = (now: number): void => {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0);
    this.last = now; this.time += dt;
    try {
      this.handleKeys();
      if (this.ui.modal) this.input.clearTaps();
      if (!this.ui.modal) this.loop.advance(dt, () => this.tick());
      if (this.endTimer > 0 && !this.ui.modal) { this.endTimer -= dt; if (this.endTimer <= 0) this.finishRun(); }
      this.fx?.update(this.ui.modal ? 0 : dt, this.world);
      this.renderer.draw({ world: this.world, run: this.run, stations: this.mode === 'hub' ? STATIONS : null, near: this.near, time: this.time, autoAim: this.save.settings.autoAim, shards: this.save.shards, badges: this.badges });
    } catch (err) {
      this.errors.push(String((err as Error)?.stack ?? err));
      console.error(err);
    }
    this.input.consume();
    requestAnimationFrame(this.frame);
  };

  private handleKeys(): void {
    const k = this.input;
    if (k.hit('KeyM')) this.toggleMute();
    if (k.hit('KeyT')) this.toggleAutoAim();
    if (this.ui.modal) { this.ui.key(k); return; }
    if (k.hit('Escape', 'KeyP')) { if (this.mode === 'run') this.ui.showPause(); else this.ui.openPanel('settings'); return; }
    if (this.mode === 'hub') {
      if (k.hit('KeyE', 'Enter') && this.near) this.ui.openPanel(this.near.id);
    }
  }

  private finishRun(): void {
    const r = this.run!;
    const summary = r.summary();
    if (this.abandoned) {
      // walking out before clearing a room is not a run: nothing banked, nothing counted
      if (r.roomsCleared === 0) { this.enterHub(); this.ui.toast('Run abandoned'); return; }
      // and an abandoned run never pays out the unspent starting stipend
      summary.shards = Math.max(0, summary.shards - Math.floor(Math.min(r.build.shards, r.build.meta.startShards) * r.heatMult));
    }
    const dmgBy: Record<string, number> = { ...r.dmgBy };
    for (const k in r.world.dmgBy) dmgBy[k] = (dmgBy[k] ?? 0) + r.world.dmgBy[k];
    const res = Meta.applyRun(this.save, summary, r.seen);
    this.persist();
    const au = this.audio;
    au?.setIntensity(0, 0, true);
    au?.cue(res.gameJustBeaten ? 'ending' : summary.won ? 'victory' : 'defeat');
    if (res.sealBroken || res.newFeats.length) au?.cue('unlock');
    this.renderer.clearBanner();
    this.ui.showSummary(summary, res, { dmgBy, abandoned: this.abandoned, node: { biome: r.node.biome, depth: r.node.depth } });
  }

  start(): void {
    this.last = performance.now(); requestAnimationFrame(this.frame);
    if (!this.save.settings.seenIntro && this.save.stats.runs === 0) this.ui.openPanel('intro');
  }
}
export { STATIONS, VIEW_W, VIEW_H };
