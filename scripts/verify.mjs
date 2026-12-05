// End-to-end smoke test: builds the game, serves the production bundle, and drives it in headless
// Chromium the way a player would. Fails (exit 1) on any console error, page error, or broken step.
// Writes verify_hub.png, verify_combat.png, verify_summary.png, verify_campaign.png and verify_draft.png to the repo root.
//
//   npm run verify
//
// Playwright is not a project dependency. The script uses whichever copy is installed
// (project, global, or PLAYWRIGHT_PATH); Chromium must already be available to it.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { build, preview } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = (f) => resolve(root, f);

async function loadPlaywright() {
  const tries = [() => import('playwright').then((m) => m.default ?? m)];
  const globals = [process.env.PLAYWRIGHT_PATH];
  try { globals.push(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()); } catch { /* npm not on PATH */ }
  for (const g of globals.filter(Boolean)) tries.push(async () => createRequire(g + '/')('playwright'));
  for (const t of tries) { try { const pw = await t(); if (pw?.chromium) return pw; } catch { /* try the next location */ } }
  throw new Error('Playwright not found. Install it (npm i -g playwright && npx playwright install chromium) or set PLAYWRIGHT_PATH to a node_modules directory that contains it.');
}

const steps = [];
function check(name, ok, detail = '') {
  steps.push({ name, ok, detail });
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`);
}

const { chromium } = await loadPlaywright();
console.log('Building production bundle...');
await build({ root, logLevel: 'error' });
const server = await preview({ root, logLevel: 'error', preview: { port: 4173, strictPort: false, host: '127.0.0.1' } });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const errors = [];
let exit = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
  const game = (fn, arg) => page.evaluate(fn, arg);
  const until = async (fn, ms = 8000) => { try { await page.waitForFunction(fn, null, { timeout: ms, polling: 50 }); return true; } catch { return false; } };

  console.log(`Driving ${url}`);
  await page.goto(url);
  check('game boots into the hub', await until(() => window.__game && window.__game.mode === 'hub' && window.__game.time > 0.3));
  check('first boot shows the briefing', await until(() => window.__game.ui.modal === 'intro' && !!document.querySelector('[data-act="intro-ok"]'), 3000));
  await page.keyboard.press('Enter');
  check('Enter dismisses the briefing for good', await until(() => !window.__game.ui.modal && window.__game.save.settings.seenIntro === true, 3000));
  await page.mouse.move(640, 200);
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('verify_hub.png') });
  check('hub screenshot saved', true, 'verify_hub.png');

  // ---- hub: fire at the training dummies, then walk to the Run Gate and start a run through the UI
  const start = await game(() => ({ x: window.__game.world.player.x, y: window.__game.world.player.y }));
  await page.keyboard.down('KeyW');
  const atGate = await until(() => window.__game.near && window.__game.near.id === 'launch', 9000);
  await page.keyboard.up('KeyW');
  const moved = await game(() => ({ x: window.__game.world.player.x, y: window.__game.world.player.y }));
  check('WASD moves the player', Math.hypot(moved.x - start.x, moved.y - start.y) > 200, `${Math.round(Math.hypot(moved.x - start.x, moved.y - start.y))}px`);
  check('reached the Run Gate', atGate);
  await page.keyboard.press('KeyE');
  check('launch panel opens', await until(() => !!document.querySelector('[data-act="start"]'), 3000));
  check('the Descend button has focus, not the close button', await game(() => document.activeElement?.dataset?.act === 'start'));
  await page.keyboard.press('Enter');
  check('run starts in a combat room', await until(() => window.__game.mode === 'run' && window.__game.run && window.__game.run.phase === 'combat'));
  check('audio context unlocked by the first gesture', await game(() => !!window.__game.audio && !!window.__game.audio.ctx));

  // ---- combat: move, aim, shoot, dash
  await until(() => window.__game.world.enemies.some((e) => e.alive && e.state !== 'spawn'), 6000);
  const before = await game(() => { const g = window.__game, w = g.world; window.__seen = { shoot: 0, dash: 0, hit: 0 }; const d = g.drain.bind(g); g.drain = (ww) => { for (const e of ww.fx) if (e.t in window.__seen && (e.t !== 'shoot' || e.v !== 9)) window.__seen[e.t]++; d(ww); }; return { x: w.player.x, y: w.player.y }; });
  const aim = async () => { // put the cursor on the nearest enemy, like a player would
    const t = await game(() => { const g = window.__game, w = g.world, p = w.player, r = g.renderer; let b = null, bd = 1e9; for (const e of w.enemies) { if (!e.alive) continue; const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < bd) { bd = d; b = e; } } return b ? { x: b.x - r.camX + 640, y: b.y - r.camY + 360 } : null; });
    if (t) await page.mouse.move(Math.max(5, Math.min(1275, t.x)), Math.max(5, Math.min(715, t.y)));
  };
  await aim();
  await page.mouse.down();
  const keys = ['KeyA', 'KeyD', 'KeyA', 'KeyS', 'KeyD', 'KeyW'];
  for (let i = 0; i < 9; i++) {
    const k = keys[i % keys.length];
    await page.keyboard.down(k); await aim(); await page.waitForTimeout(260);
    if (i === 1 || i === 5) { await page.keyboard.press('Space'); await page.waitForTimeout(80); }
    if (i === 6) await page.screenshot({ path: out('verify_combat.png') });
    await page.keyboard.up(k);
  }
  await page.mouse.down({ button: 'right' }); await page.waitForTimeout(120); await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  const after = await game(() => { const g = window.__game, w = g.world; return { x: w.player.x, y: w.player.y, seen: window.__seen, mode: g.mode, dmg: w.stats.dmgDealt, fx: g.fx.counts, alive: w.player.alive }; });
  check('player moved during combat', Math.hypot(after.x - before.x, after.y - before.y) > 20 || !after.alive);
  check('LMB fires the weapon', after.seen.shoot > 5, `${after.seen.shoot} shots`);
  check('shots connect', after.seen.hit > 0 && after.dmg > 0, `${after.seen.hit} hits, ${Math.round(after.dmg)} damage`);
  check('Space dashes', after.seen.dash >= 1, `${after.seen.dash} dashes`);
  check('combat screenshot saved', true, 'verify_combat.png');

  // ---- pause menu, mute hotkey, abandon back to the hub
  if (after.mode === 'run' && after.alive) {
    await page.keyboard.press('Escape');
    check('Esc opens the pause menu', await until(() => !!document.querySelector('[data-act="abandon"]'), 3000));
    await page.click('.slider input');
    await page.keyboard.press('Escape');
    check('Esc still resumes after touching a slider', await until(() => !window.__game.ui.modal, 3000));
    await game(() => window.dispatchEvent(new Event('blur')));
    check('losing window focus pauses the run', await until(() => window.__game.ui.modal === 'pause', 3000));
    await game(() => { window.__game.run.roomsCleared = Math.max(1, window.__game.run.roomsCleared); });
    await page.click('[data-act="abandon"]');
    check('abandon asks for a second click', await game(() => window.__game.ui.modal === 'pause' && document.querySelector('[data-act="abandon"]').dataset.armed === '1'));
    await page.click('[data-act="abandon"]');
  }
  check('run summary appears', await until(() => !!document.querySelector('[data-act="hub"]'), 8000));
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('verify_summary.png') });
  await page.keyboard.press('Enter');
  check('Enter returns to the hub and does not reopen a panel', await until(() => window.__game.mode === 'hub', 4000) && await game(() => !window.__game.ui.modal));
  const m0 = await game(() => window.__game.save.settings.muted);
  await page.keyboard.press('KeyM');
  const mutedOn = await until(() => window.__game.save.settings.muted === true, 2000);
  await page.keyboard.press('KeyM');
  const mutedOff = await until(() => window.__game.save.settings.muted === false, 2000);
  check('M toggles mute', m0 === false && mutedOn && mutedOff);
  check('run was written to the save', await game(() => { try { return JSON.parse(localStorage.getItem(Object.keys(localStorage)[0])).stats.runs === 1; } catch { return false; } }));

  // ---- campaign: Seals on the launch panel, Feats in the Archive, and the fourth area once all Seals are broken
  await game(() => window.__game.ui.openPanel('launch'));
  check('launch panel shows four Seals and no Origin toggle on a new save', await game(() => document.querySelectorAll('.seal').length === 4 && document.querySelectorAll('.seal.on').length === 0 && !document.querySelector('[data-set="originRun"]')));
  await game(() => { const g = window.__game; g.save.seals = ['rifle', 'blade', 'lance', 'drones']; g.save.originRun = false; g.persist(); g.ui.openPanel('launch'); });
  check('Origin toggle appears when all Seals are broken', await until(() => document.querySelectorAll('.seal.on').length === 4 && !!document.querySelector('[data-set="originRun"]'), 3000));
  await page.click('[data-set="originRun"]');
  check('toggle opts the next run into The Origin', await until(() => window.__game.save.originRun === true && document.querySelector('[data-set="originRun"]').checked, 3000));
  await page.waitForTimeout(250);
  await page.screenshot({ path: out('verify_campaign.png') });
  check('campaign screenshot saved', true, 'verify_campaign.png');
  await game(() => window.__game.ui.openPanel('archive'));
  check('Archive lists every Feat', await game(() => document.querySelectorAll('.feats .entry').length >= 20));
  await page.keyboard.press('Escape');
  check('Esc closes the panel', await until(() => !window.__game.ui.modal, 3000));

  // ---- draft: grant the Heirloom Cache upgrade so the next run opens on a relic draft
  await game(() => { const g = window.__game; g.save.upgrades.startrelic = 1; g.persist(); g.refreshHub(); g.startRun(20260); });
  check('the run is routed through four areas', await game(() => window.__game.run.origin === true && window.__game.run.dungeon.biomes === 4));
  check('relic draft is offered', await until(() => document.querySelectorAll('[data-act="pick"]').length >= 2, 4000));
  await page.waitForTimeout(350);
  await page.screenshot({ path: out('verify_draft.png') });
  check('draft screenshot saved', true, 'verify_draft.png');
  await page.keyboard.press('Digit1');
  check('picking a card adds the relic and resumes play', await until(() => window.__game.run.build.relics.length === 1 && window.__game.run.phase === 'combat' && !document.querySelector('[data-act="pick"]'), 4000));
  await page.waitForTimeout(500);

  const gameErrors = await game(() => window.__game.errors);
  check('zero console / page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  check('zero errors caught by the game loop', gameErrors.length === 0, gameErrors.slice(0, 2).join(' | '));
} catch (e) {
  check('script completed', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
const failed = steps.filter((s) => !s.ok);
console.log(`\n${steps.length - failed.length}/${steps.length} checks passed`);
if (failed.length) exit = 1;
process.exit(exit);
