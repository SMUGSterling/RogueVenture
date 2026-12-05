import type { Game } from '../game';
import type { InputState } from './input';
import type { RunSummary } from '../engine/run';
import * as Meta from '../engine/meta';
import { UPGRADES, HEAT } from '../data/metaUpgrades';
import { WEAPONS, WEAPON_IDS, MOD_BY_ID } from '../data/weapons';
import { RELICS, RELIC_BY_ID, DUOS } from '../data/relics';
import { FEATS, FEAT_BY_ID, RELIC_LOCKS } from '../data/feats';
import { BIOMES } from '../data/bosses';
import { BALANCE } from '../data/balance';
import { TAG_COLOR } from '../render/palette';
import { heatPoints } from '../engine/player';
import './style.css';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const tagChips = (tags: readonly string[]) => tags.map(t => `<span class="tag" style="--c:${TAG_COLOR[t as keyof typeof TAG_COLOR] ?? '#fff'}">${esc(t)}</span>`).join('');
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const PANELS: [string, string][] = [['forge', 'Forge'], ['armory', 'Armory'], ['heat', 'Ascension'], ['codex', 'Codex'], ['archive', 'Archive'], ['settings', 'Settings']];

/** DOM overlays: hub bar + panels, draft modal, pause, run summary. All text is escaped; actions use data-act delegation. */
export class UI {
  /** id of the open blocking modal, or null */
  modal: string | null = null;
  private bar: HTMLElement; private layer: HTMLElement; private toastEl: HTMLElement; private help: HTMLElement;
  private toastT = 0; private lastFocus: Element | null = null;
  private summary: { s: RunSummary; res: { newRelics: string[]; heatJustUnlocked: boolean } } | null = null;

  constructor(private root: HTMLElement, private g: Game) {
    root.innerHTML = `<nav class="hubbar" aria-label="Hub navigation"></nav><div class="help" aria-hidden="true"></div><div class="toast" role="status" aria-live="polite"></div><div class="layer"></div>`;
    this.bar = root.querySelector('.hubbar')!; this.layer = root.querySelector('.layer')!; this.toastEl = root.querySelector('.toast')!; this.help = root.querySelector('.help')!;
    root.addEventListener('click', e => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!t || (t as HTMLButtonElement).disabled) return;
      this.act(t.dataset.act!, t.dataset.arg ?? '', t);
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
    this.help.textContent = 'WASD move · Mouse aim · LMB fire · RMB special · Space/Shift dash · E interact · T auto-aim · M mute';
    this.help.hidden = false;
  }
  showRun(): void {
    this.close(); this.bar.hidden = true;
    this.help.textContent = 'WASD · LMB fire · RMB special · Space dash · Esc pause';
    this.help.hidden = false;
    window.setTimeout(() => { if (this.g.mode === 'run') this.help.hidden = true; }, 9000);
  }

  private open(id: string, html: string, cls = ''): void {
    if (!this.modal) this.lastFocus = document.activeElement;
    this.modal = id;
    this.layer.innerHTML = `<div class="scrim"><section class="panel ${cls}" role="dialog" aria-modal="true" aria-label="${esc(id)}">${html}</section></div>`;
    this.layer.querySelector<HTMLElement>('[autofocus], button:not([disabled])')?.focus();
  }
  close(): void {
    this.modal = null; this.layer.innerHTML = '';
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
    if (m === 'summary') { if (k.hit('Enter', 'Space')) this.act('hub', ''); return; }
    if (m === 'launch' && k.hit('Enter')) { this.act('start', ''); return; }
    if (k.hit('Escape') || (m === 'pause' && k.hit('KeyP'))) this.act('close', '');
  }

  openPanel(id: string): void {
    this.g.audio?.ui('open');
    const s = this.save;
    const head = (title: string, sub = '') => `<header><h2>${esc(title)}</h2><span class="sub">${esc(sub)}</span><span class="shards" title="Shards">◆ ${Math.floor(s.shards)}</span><button class="x" data-act="close" aria-label="Close">✕</button></header>`;
    let body = '';
    if (id === 'forge') {
      body = head('Upgrade Forge', 'Permanent upgrades') + `<div class="list">` + UPGRADES.map(u => {
        const r = Meta.rank(s, u.id), cost = Meta.upgradeCost(s, u.id);
        const pips = u.costs.map((_, i) => `<i class="${i < r ? 'on' : ''}"></i>`).join('');
        return `<div class="row"><span class="glyph">${u.glyph}</span><div class="grow"><b>${esc(u.name)}</b><p>${esc(u.desc)}</p></div><span class="pips" aria-label="Rank ${r} of ${u.costs.length}">${pips}</span>
          <button data-act="buy" data-arg="${u.id}" ${cost === null || s.shards < cost ? 'disabled' : ''}>${cost === null ? 'MAX' : `◆ ${cost}`}</button></div>`;
      }).join('') + `</div>`;
    } else if (id === 'armory') {
      body = head('Armory', 'Choose your weapon') + `<div class="cards four">` + WEAPON_IDS.map(wid => {
        const w = WEAPONS[wid], own = s.weapons.includes(wid), sel = s.selectedWeapon === wid;
        return `<article class="card ${sel ? 'sel' : ''} ${own ? '' : 'locked'}"><h3>${esc(w.name)}</h3><p>${esc(w.desc)}</p><p class="alt"><b>RMB · ${esc(w.altName)}</b><br>${esc(w.altDesc)}</p>
          ${sel ? `<button disabled>Equipped</button>` : own ? `<button data-act="equip" data-arg="${wid}">Equip</button>` : `<button data-act="unlock" data-arg="${wid}" ${s.shards < w.unlockCost ? 'disabled' : ''}>Unlock ◆ ${w.unlockCost}</button>`}</article>`;
      }).join('') + `</div>`;
    } else if (id === 'heat') {
      const pts = heatPoints(s.heat);
      body = head('Ascension Altar', s.heatUnlocked ? `Heat ${pts} · Shards ×${(1 + pts * BALANCE.heat.shardPerPoint).toFixed(2)}` : 'Locked');
      body += s.heatUnlocked ? `<div class="list">` + HEAT.map(h => {
        const r = s.heat[h.id];
        const pips = Array.from({ length: h.max }, (_, i) => `<i class="${i < r ? 'on hot' : ''}"></i>`).join('');
        return `<div class="row"><span class="glyph hot">♨</span><div class="grow"><b>${esc(h.name)}</b> <small>+${h.points} heat / rank</small><p>${esc(h.desc)}</p></div><span class="pips">${pips}</span>
          <button data-act="heat" data-arg="${h.id}:-1" ${r <= 0 ? 'disabled' : ''} aria-label="Lower ${esc(h.name)}">−</button><button data-act="heat" data-arg="${h.id}:1" ${r >= h.max ? 'disabled' : ''} aria-label="Raise ${esc(h.name)}">+</button></div>`;
      }).join('') + `</div><p class="note">Best Heat cleared: ${s.bestHeatCleared < 0 ? '—' : s.bestHeatCleared}. Every Heat point adds +${Math.round(BALANCE.heat.shardPerPoint * 100)}% Shards.</p>`
        : `<p class="note big">Clear all three biomes once to unlock Ascension.<br>Stackable difficulty modifiers trade danger for a Shard multiplier.</p>`;
    } else if (id === 'codex') {
      const got = new Set(s.codex.relics), gd = new Set(s.codex.duos);
      const upRanks = UPGRADES.reduce((a, u) => a + Meta.rank(s, u.id), 0), upMax = UPGRADES.reduce((a, u) => a + u.costs.length, 0);
      body = head('Relic Codex', `${got.size} / ${RELICS.length} relics · ${gd.size} / ${DUOS.length} duos`) +
        `<div class="tracker"><span>Weapons <b>${s.weapons.length}/${WEAPON_IDS.length}</b></span><span>Upgrades <b>${upRanks}/${upMax}</b></span><span>Ascension <b>${s.heatUnlocked ? 'Unlocked' : 'Locked'}</b></span><span>Deepest biome <b>${s.stats.bestBiome ? esc(BIOMES[s.stats.bestBiome - 1].name) : '—'}</b></span></div>
        <h3>Duo Synergies</h3><div class="grid duo">` + DUOS.map(d => `<article class="entry ${gd.has(d.id) ? '' : 'unk'}"><b>✦ ${esc(d.name)}</b><div>${tagChips(d.tags)}</div><p>${esc(d.desc)}</p></article>`).join('') +
        `</div><h3>Relics</h3><div class="grid">` + RELICS.map(r => got.has(r.id)
          ? `<article class="entry r${r.rarity}"><b>${esc(r.name)}</b><div>${tagChips(r.tags)}</div><p>${esc(r.desc)}</p></article>`
          : `<article class="entry unk"><b>???</b><div>${tagChips(r.tags)}</div><p>${r.id in RELIC_LOCKS && !s.feats.includes(RELIC_LOCKS[r.id]) ? `Locked · Feat: ${esc(FEAT_BY_ID[RELIC_LOCKS[r.id]].name)}` : 'Undiscovered'}</p></article>`).join('') + `</div>`;
    } else if (id === 'archive') {
      const st = s.stats;
      const feats = `<h3>Feats <small>${s.feats.length} / ${FEATS.length}</small></h3><div class="grid feats">` + FEATS.map(f => { const done = s.feats.includes(f.id); return `<article class="entry ${done ? 'done' : 'unk'}"><b>${done ? '✔' : '○'} ${esc(f.name)}</b><p>${esc(f.desc)}</p><p class="reward">◆ ${f.shards}${f.relic ? ` · unlocks ${done ? esc(RELIC_BY_ID[f.relic].name) : 'a relic'}` : ''}</p></article>`; }).join('') + `</div>`;
      body = head('Archive', `Feats ${s.feats.length}/${FEATS.length} · Seals ${s.seals.length}/4${Meta.gameBeaten(s) ? ' · The Origin defeated' : ''}`) + feats + `<h3>Run history</h3>` +
        `<div class="tracker"><span>Runs <b>${st.runs}</b></span><span>Wins <b>${st.wins}</b></span><span>Kills <b>${st.kills}</b></span><span>Fastest win <b>${st.fastestWin ? fmtTime(st.fastestWin) : '—'}</b></span><span>Lifetime Shards <b>${s.totalShards}</b></span></div>` +
        (s.history.length ? `<table><thead><tr><th>Result</th><th>Weapon</th><th>Reached</th><th>Rooms</th><th>Kills</th><th>Relics</th><th>Heat</th><th>Time</th><th>Shards</th></tr></thead><tbody>` +
          s.history.map(h => `<tr class="${h.won ? 'win' : ''}"><td>${h.won ? 'VICTORY' : 'Defeat'}</td><td>${esc(WEAPONS[h.weapon]?.name ?? h.weapon)}</td><td>${esc(BIOMES[h.biomeReached - 1]?.name ?? '')}</td><td>${h.roomsCleared}</td><td>${h.kills}</td><td>${h.relics.length}</td><td>${h.heat}</td><td>${fmtTime(h.seconds)}</td><td>◆ ${h.shards}</td></tr>`).join('') + `</tbody></table>`
          : `<p class="note big">No runs logged yet. The gate is to the north.</p>`);
    } else if (id === 'settings' || id === 'pause') {
      const t = s.settings, pause = id === 'pause';
      const slider = (k: string, label: string, v: number) => `<label class="slider"><span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${v}" data-set="${k}" aria-label="${label} volume"><output>${Math.round(v * 100)}</output></label>`;
      body = head(pause ? 'Paused' : 'Terminal', pause ? '' : 'Settings & save data') +
        `<div class="cols"><div><h3>Audio</h3>${slider('master', 'Master', t.master)}${slider('sfx', 'SFX', t.sfx)}${slider('music', 'Music', t.music)}
          <label class="check"><input type="checkbox" data-set="muted" ${t.muted ? 'checked' : ''}> Mute all (M)</label>
          <h3>Controls</h3><label class="check"><input type="checkbox" data-set="autoAim" ${t.autoAim ? 'checked' : ''}> Auto-aim at nearest enemy (T)</label>
          <label class="check"><input type="checkbox" data-set="lighting" ${this.g.renderer.lighting ? 'checked' : ''}> Dynamic lighting</label>
          <p class="note">WASD/arrows move · Mouse aim · LMB or J fire · RMB or K special · Space/Shift dash · Esc pause</p></div>` +
        (pause ? `<div><h3>Run</h3><p class="note">${esc(this.runBlurb())}</p><button class="primary" data-act="close" autofocus>Resume</button> <button class="danger" data-act="abandon">Abandon run</button></div>`
          : `<div><h3>Save data</h3><p class="note">Progress is stored in this browser. Export a string to back it up or move it.</p>
            <textarea id="savestr" rows="4" aria-label="Save string" placeholder="Paste a save string here to import"></textarea>
            <div class="btns"><button data-act="export">Export</button><button data-act="import">Import</button><button class="danger" data-act="reset">Reset save</button></div></div>`) + `</div>`;
    } else if (id === 'launch') {
      const pts = heatPoints(s.heat), w = WEAPONS[s.selectedWeapon];
      const open = Meta.originUnlocked(s), go = open && s.originRun, need = Meta.sealHeat(s), sealed = s.seals.includes(s.selectedWeapon);
      const route = BIOMES.slice(0, go ? 4 : 3);
      const seals = WEAPON_IDS.map(id => `<span class="seal ${s.seals.includes(id) ? 'on' : ''}" title="${esc(WEAPONS[id].name)}">${s.seals.includes(id) ? '◈' : '◇'} ${esc(WEAPONS[id].name)}</span>`).join('');
      const goal = Meta.gameBeaten(s) ? 'The Origin has fallen. Higher Heat still pays more Shards.'
        : open ? 'All four Seals are broken. The Origin lies beyond the Void Core.'
        : !s.stats.wins ? 'Clear the Void Core to break your first Seal.'
        : sealed ? `This weapon's Seal is already broken. Clear with another weapon at Heat ${need}+ to break the next.`
        : pts >= need ? `A clear with this weapon breaks the next Seal.` : `Next Seal needs a clear at Heat ${need} or higher with this weapon (currently ${pts}). Raise it at the Ascension Altar.`;
      body = head('Run Gate', go ? 'Four areas. Twenty rooms. Four bosses.' : 'Three biomes. Fifteen rooms. Three bosses.') +
        `<div class="launch"><p>Weapon: <b>${esc(w.name)}</b></p><p>Heat: <b>${pts}</b> ${pts ? `(Shards ×${(1 + pts * BALANCE.heat.shardPerPoint).toFixed(2)})` : ''}</p>
        <p class="note">${route.map(b => `<span style="color:${b.color}">${esc(b.name)}</span>`).join(' → ')}</p>
        <div class="seals" aria-label="Seals broken: ${s.seals.length} of 4">${seals}</div>
        <p class="note ${open ? 'gold' : ''}">${esc(goal)}</p>
        ${open ? `<label class="check mid"><input type="checkbox" data-set="originRun" ${s.originRun ? 'checked' : ''}> Continue into The Origin</label>` : ''}
        <button class="primary big" data-act="start" autofocus>Descend ▶</button></div>`;
    } else return;
    this.open(id, body, id);
  }

  private runBlurb(): string {
    const r = this.g.run;
    if (!r) return '';
    return `${BIOMES[r.node.biome].name}, room ${Math.min(r.node.depth + 1, 6)} of 6 · ${r.build.relics.length} relics · ${r.build.mods.length} mods · ${Math.floor(r.build.shards)} Shards carried`;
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

  showSummary(s: RunSummary, res: Meta.RunOutcome): void {
    this.summary = { s, res };
    const stat = (k: string, v: string | number) => `<div><small>${k}</small><b>${v}</b></div>`;
    this.open('summary', `<header><h2 class="${s.won ? 'win' : 'lose'}">${res.gameJustBeaten ? 'THE ORIGIN FALLS' : s.won ? 'RUN CLEARED' : 'RUN ENDED'}</h2><span class="sub">${esc(WEAPONS[s.weapon].name)} · ${esc(BIOMES[s.biomeReached - 1].name)}${s.heat ? ` · Heat ${s.heat}` : ''}</span></header>
      <div class="stats">${stat('Rooms cleared', s.roomsCleared)}${stat('Bosses slain', s.bossesKilled)}${stat('Kills', s.kills)}${stat('Damage dealt', s.dmgDealt)}${stat('Damage taken', s.dmgTaken)}${stat('Time', fmtTime(s.seconds))}</div>
      ${res.gameJustBeaten ? `<div class="ending"><p>The first signal goes quiet. Every Seal is broken, every guardian is scrap, and the gate behind you has stopped humming.</p><p>You beat RogueVenture in <b>${this.save.stats.runs}</b> runs. The Altar still burns if you want to go again, hotter.</p></div>` : ''}
      <p class="earned">◆ ${s.shards} Shards banked${res.newFeats.length ? ` · ◆ ${res.newFeats.reduce((a, id) => a + FEAT_BY_ID[id].shards, 0)} from Feats` : ''}</p>
      ${res.sealBroken ? `<p class="note gold big">◈ Seal broken: ${esc(WEAPONS[res.sealBroken].name)} (${this.save.seals.length} of 4)</p>` : ''}
      ${res.originJustUnlocked ? `<p class="note gold big">The Origin is open. Your next run can continue past the Void Core.</p>` : ''}
      ${res.newFeats.map(id => { const f = FEAT_BY_ID[id]; return `<p class="note gold">✔ Feat: ${esc(f.name)}${f.relic ? ` · ${esc(RELIC_BY_ID[f.relic].name)} added to the relic pool` : ''}</p>`; }).join('')}
      ${s.relics.length ? `<p class="note">Relics: ${s.relics.map(id => esc(RELIC_BY_ID[id].name)).join(', ')}</p>` : ''}
      ${s.mods.length ? `<p class="note">Mods: ${s.mods.map(id => esc(MOD_BY_ID[id]?.name ?? id)).join(', ')}</p>` : ''}
      ${s.duos.length ? `<p class="note gold">Duos: ${s.duos.map(id => esc(DUOS.find(d => d.id === id)?.name ?? id)).join(', ')}</p>` : ''}
      ${res.newRelics.length ? `<p class="note">New codex entries: ${res.newRelics.length}</p>` : ''}
      ${res.heatJustUnlocked ? `<p class="note gold big">Ascension unlocked — visit the altar in the Hub.</p>` : ''}
      <footer><button class="primary big" data-act="hub" autofocus>Return to Hub (Enter)</button></footer>`, 'summarypanel');
  }

  private setting(k: string, v: number | boolean): void {
    const t = this.save.settings as unknown as Record<string, number | boolean>;
    if (k === 'lighting') this.g.renderer.lighting = !!v;
    else if (k === 'originRun') { this.save.originRun = !!v; this.g.persist(); this.openPanel('launch'); return; }
    else t[k] = v;
    this.g.persist();
    const out = this.layer.querySelector<HTMLOutputElement>(`[data-set="${k}"] + output`);
    if (out && typeof v === 'number') out.textContent = String(Math.round(v * 100));
  }

  private act(a: string, arg: string, el?: HTMLElement): void {
    const g = this.g, s = this.save, au = g.audio;
    switch (a) {
      case 'panel': this.openPanel(arg); break;
      case 'close': au?.ui('click'); this.close(); break;
      case 'buy': if (Meta.buyUpgrade(s, arg)) { au?.ui('buy'); g.persist(); g.refreshHub(); this.openPanel('forge'); } else au?.ui('deny'); break;
      case 'unlock': if (Meta.unlockWeapon(s, arg)) { Meta.selectWeapon(s, arg); au?.ui('buy'); g.persist(); g.refreshHub(); this.openPanel('armory'); } else au?.ui('deny'); break;
      case 'equip': if (Meta.selectWeapon(s, arg)) { au?.ui('click'); g.persist(); g.refreshHub(); this.openPanel('armory'); } break;
      case 'heat': { const [id, d] = arg.split(':'); if (Meta.setHeat(s, id as never, (s.heat as never)[id] + Number(d))) { au?.ui('click'); g.persist(); this.openPanel('heat'); } break; }
      case 'start': au?.ui('buy'); this.close(); g.startRun(); break;
      case 'pick': { const r = g.run; if (r && r.choose(Number(arg))) { au?.ui('buy'); this.close(); g.afterChoice(); } else au?.ui('deny'); break; }
      case 'reroll': { const r = g.run; if (r && r.reroll()) { au?.ui('click'); this.showDraft(); } else au?.ui('deny'); break; }
      case 'abandon': this.close(); g.abandonRun(); break;
      case 'hub': au?.ui('click'); this.summary = null; g.enterHub(); break;
      case 'export': { const ta = this.layer.querySelector<HTMLTextAreaElement>('#savestr')!; ta.value = Meta.exportSave(s); ta.select(); navigator.clipboard?.writeText(ta.value).catch(() => {}); this.toast('Save string ready (copied if permitted)'); break; }
      case 'import': {
        const ta = this.layer.querySelector<HTMLTextAreaElement>('#savestr')!;
        const imp = Meta.importSave(ta.value);
        if (!imp) { au?.ui('deny'); this.toast('That save string is not valid'); break; }
        g.save = imp; g.persist(); g.enterHub(); this.toast('Save imported');
        break;
      }
      case 'reset':
        if (el && el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = 'Click again to erase'; break; }
        g.save = Meta.defaultSave(); g.persist(); g.enterHub(); this.toast('Save reset');
        break;
    }
  }
}
