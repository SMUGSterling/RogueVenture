import type { Game } from '../game';
import type { InputState } from './input';
import type { RunSummary } from '../engine/run';
import * as Meta from '../engine/meta';
import { UPGRADES, HEAT } from '../data/metaUpgrades';
import { WEAPONS, WEAPON_IDS, MOD_BY_ID } from '../data/weapons';
import { RELICS, RELIC_BY_ID, DUOS } from '../data/relics';
import { FEATS, FEAT_BY_ID, RELIC_LOCKS } from '../data/feats';
import { BIOMES, BOSSES } from '../data/bosses';
import { ENEMIES } from '../data/enemies';
import { BALANCE } from '../data/balance';
import { TAG_COLOR } from '../render/palette';
import { heatPoints } from '../engine/player';
import './style.css';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const tagChips = (tags: readonly string[]) => tags.map(t => `<span class="tag" style="--c:${TAG_COLOR[t as keyof typeof TAG_COLOR] ?? '#fff'}">${esc(t)}</span>`).join('');
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const num = (v: string | number) => typeof v === 'number' ? v.toLocaleString('en-US') : v;
const PANELS: [string, string][] = [['forge', 'Upgrade Forge'], ['armory', 'Armory'], ['heat', 'Ascension Altar'], ['codex', 'Relic Codex'], ['archive', 'Archive'], ['settings', 'Settings']];
/** A run summary no run-scoped Feat can match, for checking save-scoped Feats outside a run. */
const NO_RUN: RunSummary = { seed: 0, weapon: 'rifle', won: false, biomeReached: 1, roomsCleared: 0, bossesKilled: 0, kills: 0, shards: 0, relics: [], duos: [], mods: [], seconds: 0, heat: 0, dmgDealt: 0, dmgTaken: 0, origin: false, objectives: 0, elitesCleared: 0, hitsTaken: 999 };
const HURT_BY: Record<string, string> = { shot: 'enemy fire', lava: 'molten slag', spikes: 'floor spikes', pool: 'a burning pool', pylon: 'a void pylon', other: 'the dark' };
const hurtName = (id: string) => BOSSES[id]?.name ?? ENEMIES[id]?.name ?? HURT_BY[id] ?? 'the dark';
/** What one more rank of an upgrade changes, read off the real bonus function so the text cannot drift from the rules. */
const BONUS_FMT: Record<string, (v: number | boolean) => string> = {
  hp: v => `+${v} max health`, dmg: v => `+${Math.round(+v * 100)}% damage`, armor: v => `${Math.round(+v * 100)}% damage reduction`, dashCharges: v => `${1 + +v} dash charges`,
  rerolls: v => `${v} reroll${v === 1 ? '' : 's'} per run`, startRelic: v => v ? 'Relic draft at run start' : 'No starting draft', shardMult: v => `+${Math.round(+v * 100)}% Shards`, clearHeal: v => `${(+v * 100).toFixed(1).replace('.0', '')}% heal per room`,
  revives: v => `${v} revive per run`, crit: v => `+${Math.round(+v * 100)}% crit chance`, speed: v => `+${Math.round(+v * 100)}% move speed`, startShards: v => `◆ ${v} at run start`, startMod: v => v ? 'Mod draft at run start' : 'No starting draft',
};
export interface SummaryExtra { dmgBy: Record<string, number>; abandoned: boolean; node: { biome: number; depth: number } }

/** DOM overlays: hub bar + panels, draft modal, pause, run summary. All text is escaped; actions use data-act delegation. */
export class UI {
  /** id of the open blocking modal, or null */
  modal: string | null = null;
  private bar: HTMLElement; private layer: HTMLElement; private toastEl: HTMLElement; private help: HTMLElement;
  private toastT = 0; private lastFocus: Element | null = null; private openedAt = 0;
  private summary: { s: RunSummary; res: Meta.RunOutcome; x: SummaryExtra } | null = null;

  constructor(private root: HTMLElement, private g: Game) {
    root.innerHTML = `<nav class="hubbar" aria-label="Hub navigation"></nav><div class="help" aria-hidden="true"></div><div class="toast" role="status" aria-live="polite"></div><div class="layer"></div>`;
    this.bar = root.querySelector('.hubbar')!; this.layer = root.querySelector('.layer')!; this.toastEl = root.querySelector('.toast')!; this.help = root.querySelector('.help')!;
    root.addEventListener('click', e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!t || (t as HTMLButtonElement).disabled) return;
      this.act(t.dataset.act!, t.dataset.arg ?? '', t);
    });
    // keep Tab inside the open dialog
    root.addEventListener('keydown', e => {
      // a held Enter must not auto-repeat the focused button (buying, picking, dismissing)
      if (e.repeat && e.key === 'Enter' && (e.target as HTMLElement).closest?.('button')) { e.preventDefault(); return; }
      if (e.key !== 'Tab' || !this.modal) return;
      const f = [...this.layer.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || !this.layer.contains(cur))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (cur === last || !this.layer.contains(cur))) { e.preventDefault(); first.focus(); }
    });
    root.addEventListener('input', e => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.set) this.setting(t.dataset.set, t.type === 'checkbox' ? t.checked : parseFloat(t.value));
    });
  }

  private get save() { return this.g.save; }

  toast(msg: string): void {
    this.toastEl.textContent = msg; this.toastEl.classList.add('on');
    clearTimeout(this.toastT); this.toastT = window.setTimeout(() => this.toastEl.classList.remove('on'), 1800);
  }

  showHub(): void {
    this.close();
    this.bar.innerHTML = `<span class="brand">ROGUE<b>VENTURE</b></span>` + PANELS.map(([id, n]) => `<button data-act="panel" data-arg="${id}">${n}</button>`).join('') + `<button class="primary" data-act="panel" data-arg="launch">Start Run ▶</button>`;
    this.bar.hidden = false;
    this.help.textContent = 'WASD move · Mouse aim · LMB fire · RMB special · Space dash · E interact · T auto-aim · M mute';
    this.help.hidden = false;
  }
  showRun(): void {
    this.close(); this.bar.hidden = true;
    this.help.textContent = 'WASD move · LMB fire · RMB special · Space dash (passes through bullets) · Esc pause';
    this.help.hidden = false;
    const first = this.save.stats.runs === 0;
    window.setTimeout(() => { if (this.g.mode === 'run') this.help.hidden = true; }, first ? 20000 : 7000);
  }

  private open(id: string, html: string, cls = ''): void {
    // re-rendering the panel that is already open (a purchase, a toggle) must not reset scroll, focus or the open animation
    const old = this.modal === id ? this.layer.querySelector<HTMLElement>('.panel') : null;
    const scroll = old?.scrollTop ?? 0, af = old ? document.activeElement as HTMLElement | null : null;
    const key = af && this.layer.contains(af) ? (af.dataset.act ? `[data-act="${af.dataset.act}"]${af.dataset.arg !== undefined ? `[data-arg="${af.dataset.arg}"]` : ''}` : af.dataset.set ? `[data-set="${af.dataset.set}"]` : '') : '';
    if (!this.modal) this.lastFocus = document.activeElement;
    this.modal = id; this.openedAt = performance.now();
    this.layer.innerHTML = `<div class="scrim ${old ? 'still' : ''}"><section class="panel p-${cls || id} ${old ? 'still' : ''}" role="dialog" aria-modal="true" aria-labelledby="dlg-title">${html}</section></div>`;
    this.layer.querySelector('h2')?.setAttribute('id', 'dlg-title');
    this.bar.inert = true;
    const panel = this.layer.querySelector<HTMLElement>('.panel')!;
    if (old) panel.scrollTop = scroll;
    const again = key ? this.layer.querySelector<HTMLElement>(key) : null;
    const target = again && !(again as HTMLButtonElement).disabled ? again : again?.parentElement?.querySelector<HTMLElement>('button:not([disabled]):not(.x)')
      // on a re-render never jump to an unrelated action: the next Enter would trigger it
      ?? (old ? this.layer.querySelector<HTMLElement>('.x') : null)
      ?? this.layer.querySelector<HTMLElement>('[autofocus]') ?? this.layer.querySelector<HTMLElement>('button:not([disabled]):not(.x)') ?? this.layer.querySelector<HTMLElement>('button');
    target?.focus({ preventScroll: !!old });
  }
  close(): void {
    this.modal = null; this.layer.innerHTML = ''; this.bar.inert = false;
    if (this.lastFocus instanceof HTMLElement) this.lastFocus.blur();
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** Keyboard handling while a modal is open. */
  key(k: InputState): void {
    const m = this.modal;
    if (m === 'draft') {
      for (let i = 0; i < 4; i++) if (k.hit(`Digit${i + 1}`, `Numpad${i + 1}`)) this.act('pick', String(i));
      if (k.hit('KeyR')) this.act('reroll', '');
      return;
    }
    if (m === 'summary') { if (k.hit('Enter')) this.act('hub', ''); return; }
    if (m === 'ending') { if (k.hit('Enter')) this.act('continue', ''); return; }
    if (m === 'intro') { if (k.hit('Enter', 'Escape')) this.act('intro-ok', ''); return; }
    if (m === 'launch' && k.hit('Enter')) { this.act('start', ''); return; }
    if (k.hit('Escape') || (m === 'pause' && k.hit('KeyP'))) this.act('close', '');
  }

  openPanel(id: string): void {
    if (this.modal !== id) this.g.audio?.ui('open');
    const s = this.save;
    const head = (title: string, sub = '', bank = true) => `<header><h2>${esc(title)}</h2><span class="sub">${esc(sub)}</span>${bank ? `<span class="shards" title="Shards banked">◆ ${num(Math.floor(s.shards))}</span>` : ''}<button class="x" data-act="close" aria-label="Close">✕</button></header>`;
    let body = '';
    if (id === 'forge') {
      { const ranks = UPGRADES.reduce((a, u) => a + Meta.rank(s, u.id), 0), max = UPGRADES.reduce((a, u) => a + u.costs.length, 0);
      body = head('Upgrade Forge', `Permanent upgrades · ${ranks} / ${max} ranks`) + `<div class="list">` + UPGRADES.map(u => {
        const r = Meta.rank(s, u.id), cost = Meta.upgradeCost(s, u.id);
        const pips = u.costs.map((_, i) => `<i class="${i < r ? 'on' : ''}"></i>`).join('');
        const short = cost !== null && s.shards < cost ? cost - Math.floor(s.shards) : 0;
        return `<div class="row"><span class="glyph">${u.glyph}</span><div class="grow"><b>${esc(u.name)}</b><p>${esc(u.desc)}</p><p class="now">${this.rankEffect(u.id, r, cost === null)}</p></div><span class="pips" aria-label="Rank ${r} of ${u.costs.length}">${pips}</span>
          <button data-act="buy" data-arg="${u.id}" ${cost === null || short ? 'disabled' : ''} title="${cost === null ? 'Fully upgraded' : short ? `Need ◆ ${short} more` : 'Buy'}">${cost === null ? 'MAX' : `◆ ${num(cost)}`}${short ? `<small>need ${num(short)} more</small>` : ''}</button></div>`;
      }).join('') + `</div>`; }
    } else if (id === 'armory') {
      body = head('Armory', 'Choose your weapon') + `<div class="cards four">` + WEAPON_IDS.map(wid => {
        const w = WEAPONS[wid], own = s.weapons.includes(wid), sel = s.selectedWeapon === wid;
        return `<article class="card ${sel ? 'sel' : ''} ${own || s.shards >= w.unlockCost ? '' : 'locked'} ${!own && s.shards >= w.unlockCost ? 'canbuy' : ''}"><h3>${esc(w.name)}${s.seals.includes(wid) ? ' <span class="gold" title="Seal broken with this weapon">◈</span>' : ''}</h3><p>${esc(w.desc)}</p><p class="alt"><b>RMB · ${esc(w.altName)}</b><br>${esc(w.altDesc)}</p>
          ${sel ? `<button disabled>Equipped</button>` : own ? `<button data-act="equip" data-arg="${wid}">Equip</button>` : `<button data-act="unlock" data-arg="${wid}" ${s.shards < w.unlockCost ? 'disabled' : ''}>Unlock ◆ ${num(w.unlockCost)}${s.shards < w.unlockCost ? `<small>need ${num(w.unlockCost - Math.floor(s.shards))} more</small>` : ''}</button>`}</article>`;
      }).join('') + `</div>`;
    } else if (id === 'heat') {
      const pts = heatPoints(s.heat);
      body = head('Ascension Altar', s.heatUnlocked ? `Heat ${pts} · Shards ×${(1 + pts * BALANCE.heat.shardPerPoint).toFixed(2)}` : 'Locked');
      body += s.heatUnlocked ? `<div class="list">` + HEAT.map(h => {
        const r = s.heat[h.id];
        const pips = Array.from({ length: h.max }, (_, i) => `<i class="hot ${i < r ? 'on' : ''}"></i>`).join('');
        return `<div class="row"><span class="glyph hot">♨</span><div class="grow"><b>${esc(h.name)}</b> <small>+${h.points} heat / rank</small><p>${esc(h.desc)}</p></div><span class="pips">${pips}</span>
          <button data-act="heat" data-arg="${h.id}:-1" ${r <= 0 ? 'disabled' : ''} aria-label="Lower ${esc(h.name)}">−</button><button data-act="heat" data-arg="${h.id}:1" ${r >= h.max ? 'disabled' : ''} aria-label="Raise ${esc(h.name)}">+</button></div>`;
      }).join('') + `</div><p class="note">Best Heat cleared: ${s.bestHeatCleared < 0 ? '—' : s.bestHeatCleared}. Every Heat point adds +${Math.round(BALANCE.heat.shardPerPoint * 100)}% Shards.${Meta.originUnlocked(s) ? '' : ` The next Seal needs a clear at Heat ${Meta.sealHeat(s)} or higher.`}</p>`
        : `<p class="note big">Clear all three areas once to unlock Ascension.<br>Heat modifiers make runs harder, pay more Shards, and are what breaks the later Seals.</p>`;
    } else if (id === 'codex') {
      const got = new Set(s.codex.relics), gd = new Set(s.codex.duos);
      const upRanks = UPGRADES.reduce((a, u) => a + Meta.rank(s, u.id), 0), upMax = UPGRADES.reduce((a, u) => a + u.costs.length, 0);
      body = head('Relic Codex', `${got.size} / ${RELICS.length} relics · ${gd.size} / ${DUOS.length} duos`) +
        `<div class="tracker"><span>Weapons <b>${s.weapons.length}/${WEAPON_IDS.length}</b></span><span>Upgrades <b>${upRanks}/${upMax}</b></span><span>Ascension <b>${s.heatUnlocked ? 'Unlocked' : 'Locked'}</b></span><span>Deepest area <b>${s.stats.bestBiome ? esc(BIOMES[s.stats.bestBiome - 1].name) : '—'}</b></span></div>
        <h3>Duo Synergies</h3><div class="grid duo">` + DUOS.map(d => `<article class="entry ${gd.has(d.id) ? '' : 'unk'}"><b>✦ ${esc(d.name)}</b><div>${tagChips(d.tags)}</div><p>${esc(d.desc)}</p></article>`).join('') +
        `</div><h3>Relics</h3><div class="grid">` + RELICS.map(r => got.has(r.id)
          ? `<article class="entry r${r.rarity}"><b>${esc(r.name)}</b><div>${tagChips(r.tags)}</div><p>${esc(r.desc)}</p></article>`
          : `<article class="entry unk"><b>???</b><div>${tagChips(r.tags)}</div><p>${r.id in RELIC_LOCKS && !s.feats.includes(RELIC_LOCKS[r.id]) ? `Locked · Feat: ${esc(FEAT_BY_ID[RELIC_LOCKS[r.id]].name)}` : 'Undiscovered'}</p></article>`).join('') + `</div>`;
    } else if (id === 'archive') {
      const st = s.stats;
      const feats = `<h3>Feats <small>${s.feats.length} / ${FEATS.length}</small></h3><div class="grid feats">` + [...FEATS].sort((a, b) => +s.feats.includes(a.id) - +s.feats.includes(b.id)).map(f => {
        const done = s.feats.includes(f.id), pr = !done && f.progress ? f.progress(s) : null;
        return `<article class="entry ${done ? 'done' : 'todo'}"><b>${done ? '✔' : '○'} ${esc(f.name)}</b><p>${esc(f.desc)}</p>${pr ? `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${pr[1]}" aria-valuenow="${Math.min(pr[0], pr[1])}"><i style="width:${Math.min(100, pr[0] / pr[1] * 100)}%"></i><span>${num(Math.min(pr[0], pr[1]))} / ${num(pr[1])}</span></div>` : ''}<p class="reward">◆ ${f.shards}${f.relic ? ` · unlocks ${done ? esc(RELIC_BY_ID[f.relic].name) : 'a relic'}` : ''}</p></article>`;
      }).join('') + `</div>`;
      body = head('Archive', `Feats ${s.feats.length}/${FEATS.length} · Seals ${s.seals.length}/4${Meta.gameBeaten(s) ? ' · The Origin defeated' : ''}`) + feats + `<h3>Run history</h3>` +
        `<div class="tracker"><span>Runs <b>${st.runs}</b></span><span>Wins <b>${st.wins}</b></span><span>Kills <b>${num(st.kills)}</b></span><span>Bosses <b>${st.bosses}</b></span><span>Rooms <b>${num(st.rooms)}</b></span><span>Fastest win <b>${st.fastestWin ? fmtTime(st.fastestWin) : '—'}</b></span><span>Lifetime Shards <b>${num(s.totalShards)}</b></span></div>` +
        (s.history.length ? `<table><thead><tr><th>Result</th><th>Weapon</th><th>Reached</th><th>Rooms</th><th>Kills</th><th>Relics</th><th>Heat</th><th>Time</th><th>Shards</th></tr></thead><tbody>` +
          s.history.map(h => `<tr class="${h.won ? 'win' : ''}"><td>${h.won ? 'VICTORY' : 'Defeat'}</td><td>${esc(WEAPONS[h.weapon]?.name ?? h.weapon)}</td><td>${esc(BIOMES[h.biomeReached - 1]?.name ?? '')}</td><td>${h.roomsCleared}</td><td>${h.kills}</td><td>${h.relics.length}</td><td>${h.heat}</td><td>${fmtTime(h.seconds)}</td><td title="Seed ${h.seed}">◆ ${num(h.shards)}</td></tr>`).join('') + `</tbody></table>`
          : `<p class="note big">No runs logged yet. The gate is to the north.</p>`);
    } else if (id === 'settings' || id === 'pause') {
      const t = s.settings, pause = id === 'pause';
      const slider = (k: string, label: string, v: number) => `<label class="slider"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${v}" data-set="${k}" aria-label="${label} volume"><output>${Math.round(v * 100)}</output></label>`;
      body = head(pause ? 'Paused' : 'Settings', pause ? this.runBlurb() : 'Audio, controls and save data', !pause) +
        `<div class="cols"><div><h3>Audio</h3>${slider('master', 'Master', t.master)}${slider('sfx', 'SFX', t.sfx)}${slider('music', 'Music', t.music)}
          <label class="check"><input type="checkbox" data-set="muted" ${t.muted ? 'checked' : ''}> Mute all (M)</label>
          <h3>Controls</h3><label class="check"><input type="checkbox" data-set="autoAim" ${t.autoAim ? 'checked' : ''}> Auto-aim at nearest enemy (T)</label>
          <label class="check"><input type="checkbox" data-set="lighting" ${this.g.renderer.lighting ? 'checked' : ''}> Dynamic lighting</label>
          <p class="note">WASD/arrows move · Mouse aim · LMB or J fire · RMB or K special · Space/Shift dash · Esc pause.<br>Dashing makes you briefly untouchable: go through bullets, not around them.</p></div>` +
        (pause ? `<div><div class="btns"><button class="primary" data-act="close" autofocus>Resume</button><button class="danger" data-act="abandon">Abandon run</button></div>${this.buildRecap()}</div>`
          : `<div><h3>Save data</h3><p class="note">Progress is stored in this browser. Export a string to back it up or move it.</p>
            <textarea id="savestr" rows="4" aria-label="Save string" placeholder="Paste a save string here to import"></textarea>
            <div class="btns"><button data-act="export">Export</button><button data-act="import">Import</button><button class="danger" data-act="reset">Reset save</button></div></div>`) + `</div>`;
    } else if (id === 'launch') {
      const pts = heatPoints(s.heat), w = WEAPONS[s.selectedWeapon];
      const open = Meta.originUnlocked(s), go = open && s.originRun;
      const route = BIOMES.slice(0, go ? 4 : 3);
      const seals = WEAPON_IDS.map(id => `<span class="seal ${s.seals.includes(id) ? 'on' : ''}" title="${esc(WEAPONS[id].name)}">${s.seals.includes(id) ? '◈' : '◇'} ${esc(WEAPONS[id].name)}</span>`).join('');
      const goal = this.goal();
      body = head('Run Gate', go ? 'Four areas. Twenty rooms. Four bosses.' : 'Three areas. Fifteen rooms. Three bosses.') +
        `<div class="launchbody"><p>Weapon: <b>${esc(w.name)}</b>${s.weapons.length > 1 || s.stats.runs > 0 ? ` <button class="mini" data-act="panel" data-arg="armory">Change</button>` : ''}</p><p>Heat: <b>${pts}</b> ${pts ? `(Shards ×${(1 + pts * BALANCE.heat.shardPerPoint).toFixed(2)})` : ''}${s.heatUnlocked ? ` <button class="mini" data-act="panel" data-arg="heat">Change</button>` : ''}</p>
        <p class="note">${route.map(b => `<span style="color:${b.color}">${esc(b.name)}</span>`).join(' → ')}</p>
        <h3>Seals · ${s.seals.length} of 4 broken</h3>
        <p class="note">Clear a run to break a Seal. Each weapon can break one. Break all four to open The Origin.</p>
        <div class="seals" aria-label="Seals broken: ${s.seals.length} of 4">${seals}</div>
        <p class="note ${open ? 'gold' : ''}">${esc(goal)}</p>
        ${open ? `<label class="check mid"><input type="checkbox" data-set="originRun" ${s.originRun ? 'checked' : ''}> Continue into The Origin</label>` : ''}
        ${s.stats.runs === 0 ? `<p class="note">Clear rooms, pick a door by its reward, draft relics. When you fall, your Shards come home with you: spend them at the Forge.</p>` : ''}
        <button class="primary big" data-act="start" autofocus>Descend ▶</button></div>`;
    } else if (id === 'intro') {
      body = `<header><h2>RogueVenture</h2><span class="sub">A signal under the Foundry</span></header>
        <div class="intro"><p>Something below the Sunken Foundry is still transmitting. Four Seals keep it shut away, and the only way to it is down: through the Foundry, the Overgrown Spire and the Void Core.</p>
        <p>You will not make it on the first descent. Every run ends with <b>Shards</b> in your pocket. Spend them here in the Hub on permanent upgrades and new weapons, then go again.</p>
        <div class="tracker"><span>Move <b>WASD</b></span><span>Aim <b>Mouse</b></span><span>Fire <b>LMB</b></span><span>Special <b>RMB</b></span><span>Dash <b>Space</b></span><span>Pause <b>Esc</b></span></div>
        <p class="gold">Dashing makes you untouchable for a moment. Dash through bullets, not away from them.</p>
        <p class="note">Walk north to the Run Gate when you are ready, or shoot the training dummies first.</p>
        <footer><button class="primary big" data-act="intro-ok" autofocus>Enter the Hub</button></footer></div>`;
    } else return;
    this.open(id, body, id);
  }

  private runBlurb(): string {
    const r = this.g.run;
    if (!r) return '';
    return `${BIOMES[r.node.biome].name} · room ${Math.min(r.node.depth + 1, 6)} of 6 · ◆ ${Math.floor(r.build.shards)} carried${heatPoints(r.build.heat) ? ` · Heat ${heatPoints(r.build.heat)}` : ''}`;
  }
  /** The current build in full, for the pause menu: the HUD only has room for initials. */
  private buildRecap(): string {
    const r = this.g.run;
    if (!r) return '';
    const b = r.build, mods = [...new Set(b.mods)];
    const relics = b.relics.map(id => RELIC_BY_ID[id]).map(d => `<article class="entry r${d.rarity}"><b>${esc(d.name)}</b><div>${tagChips(d.tags)}</div><p>${esc(d.desc)}</p></article>`).join('');
    return `<h3>${esc(b.weapon.name)} · ${b.relics.length} relics · ${b.mods.length} mods</h3>` +
      (b.duos.size ? `<p class="gold">${DUOS.filter(d => b.duos.has(d.id)).map(d => `✦ ${esc(d.name)}: ${esc(d.desc)}`).join('<br>')}</p>` : '') +
      (mods.length ? `<p>${mods.map(id => `<span class="nw">⚙ <b>${esc(MOD_BY_ID[id]?.name ?? id)}</b>${b.modCount(id) > 1 ? ` ×${b.modCount(id)}` : ''}</span>`).join(' · ')}</p>` : '') +
      (relics ? `<div class="grid two">${relics}</div>` : `<p class="note">No relics yet. Doors marked ◈ lead to one.</p>`) +
      `<p class="note">Seed ${r.seed}</p>`;
  }
  private rankEffect(id: string, r: number, maxed: boolean): string {
    const at = (k: number) => Meta.metaBonuses({ ...this.save, upgrades: { ...this.save.upgrades, [id]: k } }) as unknown as Record<string, number | boolean>;
    const a = at(r), b = at(r + 1), key = Object.keys(a).find(k => a[k] !== b[k]);
    if (!key || !BONUS_FMT[key]) return '';
    const f = BONUS_FMT[key];
    return maxed ? `Now: ${esc(f(a[key]))}` : r === 0 ? `Next: ${esc(f(b[key]))}` : `Now: ${esc(f(a[key]))} → ${esc(f(b[key]))}`;
  }
  /** One line saying what the campaign wants from the player next. */
  private goal(): string {
    const s = this.save, pts = heatPoints(s.heat), need = Meta.sealHeat(s), sealed = s.seals.includes(s.selectedWeapon);
    return Meta.gameBeaten(s) ? 'The Origin has fallen. Higher Heat still pays more Shards.'
      : Meta.originUnlocked(s) ? 'All four Seals are broken. The Origin lies beyond the Void Core.'
      : !s.stats.wins ? 'Clear the Void Core to break your first Seal.'
      : sealed ? `This weapon's Seal is already broken. Clear with another weapon at Heat ${need}+ to break the next.`
      : pts >= need ? 'A clear with this weapon breaks the next Seal.' : `The next Seal needs a clear at Heat ${need} or higher with this weapon (currently ${pts}). Raise it at the Ascension Altar.`;
  }

  showPause(): void { this.openPanel('pause'); }

  showDraft(): void {
    const r = this.g.run, c = r?.choice;
    if (!r || !c) return;
    this.g.audio?.ui('open');
    const cards = c.options.map((o, i) => {
      const afford = r.canAfford(o);
      const kindLabel = o.kind === 'relic' ? 'Relic' : o.kind === 'mod' ? 'Weapon Mod' : o.kind === 'heal' ? 'Repair' : o.kind === 'maxhp' ? 'Upgrade' : o.kind === 'sacrifice' ? 'Offering' : 'Shards';
      const owned = o.kind === 'mod' && o.id ? r.build.modCount(o.id) : 0;
      return `<button class="card draft r${o.rarity ?? 0} ${afford ? '' : 'locked'}" data-act="pick" data-arg="${i}" ${afford ? '' : 'disabled'} ${i === 0 ? 'autofocus' : ''}>
        <span class="key">${i + 1}</span><small>${kindLabel}${o.rarity === 3 ? ' · Rare' : ''}${owned ? ` · owned ×${owned}` : ''}</small><h3>${esc(o.name)}</h3>
        <div>${tagChips(o.tags ?? [])}</div><p>${esc(o.desc)}</p>${o.cost ? `<span class="cost">◆ ${o.cost}</span>` : ''}</button>`;
    }).join('');
    const duoHint = this.duoHints(c.options.filter(o => o.kind === 'relic').map(o => o.id!));
    this.open('draft', `<header><h2>${esc(c.title)}</h2><span class="sub">${esc(c.subtitle)}</span><span class="shards">◆ ${Math.floor(r.build.shards)}</span></header>
      <div class="cards">${cards}</div>${duoHint}
      <footer>${c.rerollable ? `<button data-act="reroll" ${r.rerolls > 0 ? '' : 'disabled'}>⟳ Reroll (R) · ${r.rerolls} left</button>` : ''}<span class="note">Press 1–${c.options.length} or click to choose</span></footer>`, 'draftpanel');
  }
  /** Tell the player when an offered relic would complete a duo. */
  private duoHints(ids: string[]): string {
    const r = this.g.run!;
    const out: string[] = [];
    for (const id of ids) for (const d of DUOS) {
      if (r.build.duos.has(d.id)) continue;
      const def = RELIC_BY_ID[id];
      const [a, b] = d.tags;
      const has = (t: string) => r.build.relics.some(x => RELIC_BY_ID[x].tags.includes(t as never));
      if ((def.tags.includes(a) && has(b)) || (def.tags.includes(b) && has(a))) out.push(`<span class="duohint">✦ ${esc(def.name)} completes <b>${esc(d.name)}</b></span>`);
    }
    return out.length ? `<div class="hints">${out.slice(0, 4).join('')}</div>` : '';
  }

  showSummary(s: RunSummary, res: Meta.RunOutcome, x: SummaryExtra = { dmgBy: {}, abandoned: false, node: { biome: s.biomeReached - 1, depth: 0 } }): void {
    this.summary = { s, res, x };
    if (res.gameJustBeaten) this.showEnding(); else this.renderSummary();
  }

  /** The ending gets its own screen before the usual numbers. */
  private showEnding(): void {
    const st = this.save.stats, s = this.save;
    const line = (t: string, i: number) => `<p style="animation-delay:${0.4 + i * 1.5}s">${t}</p>`;
    this.open('ending', `<header><h2 class="win">The Origin Falls</h2><span class="sub">Every Seal broken · the signal is silent</span></header>
      <div class="ending">${[
        'The last phase gutters out, and for the first time since you came through the gate, nothing below you is transmitting.',
        'The Foundry cools. The Spire stops growing. The Void Core holds still, as if it is waiting to be told what to do next.',
        'What was sealed down here was never a weapon. It was a question, asked on a loop, to anything stubborn enough to come back four times with four different answers.',
        'You were the answer. The gate behind you has stopped humming.',
      ].map(line).join('')}</div>
      <div class="tracker ending-stats"><span>Runs <b>${st.runs}</b></span><span>Clears <b>${st.wins}</b></span><span>Enemies destroyed <b>${num(st.kills)}</b></span><span>Bosses <b>${st.bosses}</b></span><span>Fastest clear <b>${st.fastestWin ? fmtTime(st.fastestWin) : '—'}</b></span><span>Feats <b>${s.feats.length} / ${FEATS.length}</b></span><span>Relics found <b>${s.codex.relics.length} / ${RELICS.length}</b></span></div>
      <p class="note credit">RogueVenture · every sprite, sound and note generated at runtime · thank you for playing</p>
      <footer><button class="primary big" data-act="continue" autofocus>Continue (Enter)</button></footer>`, 'summarypanel');
  }

  private renderSummary(): void {
    if (!this.summary) return;
    const { s, res, x } = this.summary, save = this.save;
    const stat = (k: string, v: string | number) => `<div><small>${k}</small><b>${num(v)}</b></div>`;
    const area = BIOMES[s.biomeReached - 1].name;
    // what ended it
    const top = Object.entries(x.dmgBy).sort((a, b) => b[1] - a[1]);
    const total = top.reduce((a, [, v]) => a + v, 0);
    const cause = s.won || x.abandoned || !top.length ? '' : `<p class="cause">Brought down in <b>${esc(area)}</b>, room ${Math.min(x.node.depth + 1, 6)} of 6. Most damage came from <b>${esc(hurtName(top[0][0]))}</b> (${Math.round(top[0][1] / total * 100)}%)${top[1] ? ` and ${esc(hurtName(top[1][0]))} (${Math.round(top[1][1] / total * 100)}%)` : ''}.</p>`;
    // what is next
    const costs = UPGRADES.map(u => ({ u, c: Meta.upgradeCost(save, u.id) })).filter((e): e is { u: typeof UPGRADES[number]; c: number } => e.c !== null).sort((a, b) => a.c - b.c);
    const afford = costs.filter(e => e.c <= save.shards);
    const shop = afford.length ? `You can afford ${afford.length} Forge upgrade${afford.length > 1 ? 's' : ''}, starting with <b>${esc(afford[0].u.name)}</b> (◆ ${num(afford[0].c)}).`
      : costs.length ? `◆ ${num(costs[0].c - Math.floor(save.shards))} more buys <b>${esc(costs[0].u.name)}</b> at the Forge.` : '';
    const near = FEATS.filter(f => !save.feats.includes(f.id) && f.progress).map(f => ({ f, p: f.progress!(save) })).filter(e => e.p[0] > 0).sort((a, b) => b.p[0] / b.p[1] - a.p[0] / a.p[1])[0];
    const next = `<div class="next"><h3>Next</h3><p>${esc(this.goal())}</p>${shop ? `<p>${shop}</p>` : ''}${near ? `<p>Feat in reach: <b>${esc(near.f.name)}</b> · ${num(near.p[0])} / ${num(near.p[1])}</p>` : ''}</div>`;
    const unlocks = [
      res.sealBroken ? `<p class="gold big">◈ Seal broken: ${esc(WEAPONS[res.sealBroken].name)} (${save.seals.length} of 4)</p>` : '',
      res.originJustUnlocked ? `<p class="gold big">The Origin is open. Your next run can continue past the Void Core.</p>` : '',
      res.heatJustUnlocked ? `<p class="gold big">Ascension unlocked. Visit the Altar in the Hub.</p>` : '',
      ...res.newFeats.map(id => { const f = FEAT_BY_ID[id]; return `<p class="gold">✔ Feat: ${esc(f.name)} · ◆ ${f.shards}${f.relic ? ` · ${esc(RELIC_BY_ID[f.relic].name)} added to the relic pool` : ''}</p>`; }),
    ].join('');
    const build = [
      s.relics.length ? `<p>Relics: ${s.relics.map(id => esc(RELIC_BY_ID[id].name)).join(', ')}</p>` : '',
      s.mods.length ? `<p>Mods: ${[...new Set(s.mods)].map(id => esc(MOD_BY_ID[id]?.name ?? id) + (s.mods.filter(m => m === id).length > 1 ? ` ×${s.mods.filter(m => m === id).length}` : '')).join(', ')}</p>` : '',
      s.duos.length ? `<p class="gold">Duos: ${s.duos.map(id => esc(DUOS.find(d => d.id === id)?.name ?? id)).join(', ')}</p>` : '',
      res.newRelics.length ? `<p>New Codex entries: ${res.newRelics.length}</p>` : '',
    ].join('');
    const title = Meta.gameBeaten(save) && s.won && s.origin ? 'THE ORIGIN FALLS' : s.won ? 'RUN CLEARED' : x.abandoned ? 'RUN ABANDONED' : 'RUN ENDED';
    this.open('summary', `<header><h2 class="${s.won ? 'win' : 'lose'}">${title}</h2><span class="sub">${esc(WEAPONS[s.weapon].name)} · ${esc(area)}${s.heat ? ` · Heat ${s.heat}` : ''}</span><span class="note" title="Run seed">Seed ${s.seed}</span></header>
      <div class="stats">${stat('Rooms cleared', s.roomsCleared)}${stat('Bosses slain', s.bossesKilled)}${stat('Kills', s.kills)}${stat('Damage dealt', s.dmgDealt)}${stat('Damage taken', s.dmgTaken)}${stat('Time', fmtTime(s.seconds))}</div>
      ${cause}
      <p class="earned">◆ ${num(s.shards)} Shards banked${res.newFeats.length ? ` · ◆ ${num(res.newFeats.reduce((a, id) => a + FEAT_BY_ID[id].shards, 0))} from Feats` : ''}</p>
      ${unlocks ? `<div class="unlocks">${unlocks}</div>` : ''}
      <div class="cols recap">${build ? `<div><h3>Build</h3>${build}</div>` : '<div></div>'}${next}</div>
      <footer><button class="primary big" data-act="hub" autofocus>Return to Hub (Enter)</button></footer>`, 'summarypanel');
  }

  /** Reflect a setting changed by hotkey in whatever panel is open. */
  syncSettings(): void {
    for (const k of ['muted', 'autoAim'] as const) { const el = this.layer.querySelector<HTMLInputElement>(`[data-set="${k}"]`); if (el) el.checked = this.save.settings[k]; }
  }

  private setting(k: string, v: number | boolean): void {
    const t = this.save.settings as unknown as Record<string, number | boolean>;
    if (k === 'originRun') { this.save.originRun = !!v; this.g.persist(); this.openPanel('launch'); return; }
    if (k === 'lighting') this.g.renderer.lighting = !!v;
    t[k] = v;
    this.g.persist();
    if (k === 'sfx' || k === 'master') this.g.audio?.ui('click');
    const out = this.layer.querySelector<HTMLOutputElement>(`[data-set="${k}"] + output`);
    if (out && typeof v === 'number') out.textContent = String(Math.round(v * 100));
  }

  private act(a: string, arg: string, el?: HTMLElement): void {
    const g = this.g, s = this.save, au = g.audio;
    switch (a) {
      case 'panel': this.openPanel(arg); break;
      case 'close': au?.ui('click'); this.close(); g.input.consume(); break;
      case 'buy': if (Meta.buyUpgrade(s, arg)) { au?.ui('buy'); g.persist(); g.refreshHub(); this.openPanel('forge'); } else au?.ui('deny'); break;
      case 'unlock':
        if (Meta.unlockWeapon(s, arg)) {
          Meta.selectWeapon(s, arg); au?.ui('buy');
          // owning every weapon is the one Feat that can complete in the Hub
          const got = Meta.checkFeats(s, NO_RUN);
          if (got.length) this.toast(`Feat: ${got.map(id => `${FEAT_BY_ID[id].name} · ◆ ${FEAT_BY_ID[id].shards}`).join(', ')}`);
          g.persist(); g.refreshHub(); this.openPanel('armory');
        } else au?.ui('deny');
        break;
      case 'equip': if (Meta.selectWeapon(s, arg)) { au?.ui('click'); g.persist(); g.refreshHub(); this.openPanel('armory'); } break;
      case 'heat': { const [id, d] = arg.split(':'); if (Meta.setHeat(s, id as never, (s.heat as never)[id] + Number(d))) { au?.ui('click'); g.persist(); g.refreshHub(); this.openPanel('heat'); } break; }
      case 'start': if (g.mode !== 'hub') break; au?.ui('buy'); this.close(); g.startRun(); break;
      case 'pick': { const r = g.run; if (r && r.choose(Number(arg))) { au?.ui('buy'); this.close(); g.afterChoice(); } else au?.ui('deny'); break; }
      case 'reroll': { const r = g.run; if (r && r.reroll()) { au?.ui('click'); this.showDraft(); } else au?.ui('deny'); break; }
      case 'abandon':
        if (el && el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = 'Click again to abandon'; au?.ui('deny'); break; }
        au?.ui('deny'); this.close(); g.abandonRun();
        break;
      case 'intro-ok': au?.ui('click'); s.settings.seenIntro = true; g.persist(); this.close(); break;
      case 'continue': au?.ui('click'); this.modal = null; this.renderSummary(); break;
      case 'hub':
        // the summary appears on a timer while the player may still be mashing keys: ignore input for a beat
        if (performance.now() - this.openedAt < 450) break;
        au?.ui('click'); this.summary = null; g.enterHub(); break;
      case 'export': { const ta = this.layer.querySelector<HTMLTextAreaElement>('#savestr')!; ta.value = Meta.exportSave(s); ta.select(); navigator.clipboard?.writeText(ta.value).catch(() => {}); this.toast('Save string ready (copied if permitted)'); break; }
      case 'import': {
        const ta = this.layer.querySelector<HTMLTextAreaElement>('#savestr')!;
        const imp = Meta.importSave(ta.value);
        if (!imp) { au?.ui('deny'); this.toast('That save string is not valid'); break; }
        g.save = imp; g.renderer.lighting = imp.settings.lighting !== false; g.persist(); g.enterHub(); this.toast('Save imported');
        break;
      }
      case 'reset':
        if (el && el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = 'Click again to erase'; break; }
        g.save = Meta.defaultSave(); g.save.settings.seenIntro = true; g.renderer.lighting = true; g.persist(); g.enterHub(); this.toast('Save reset');
        break;
    }
  }
}
