# RogueVenture

**Play it:** https://smugsterling.github.io/RogueVenture/

A browser-based top-down action roguelite. TypeScript, Canvas 2D and Web Audio; every sprite, particle, sound effect and music loop is generated at runtime. No game framework, no image or audio assets, four dev dependencies (`typescript`, `vite`, `vitest`, `@types/node`).

Three areas (Sunken Foundry, Overgrown Spire, Void Core), each five rooms and a two-phase boss, plus a fourth, The Origin, that opens late in the campaign. Between rooms you pick a door by its reward. Between runs you spend Shards in a playable Hub.

A run takes 5 to 15 minutes. Beating the game takes a weekend: see [Campaign](#campaign).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Every push to `feat/action-roguelite` runs the tests, builds, and deploys to GitHub Pages (`.github/workflows/pages.yml`).

## Controls

| Input | Action |
|---|---|
| `WASD` / arrows | Move |
| Mouse | Aim (`T` toggles auto-aim) |
| `LMB` / `J` | Primary fire |
| `RMB` / `K` | Weapon special |
| `Space` / `Shift` | Dash. You are untouchable mid-dash, so go through bullets |
| `E` / `Enter` | Interact with a Hub station; `Enter` also confirms the focused button |
| `1`–`3`, `R` | Pick a draft card, reroll |
| `Esc` / `P` | Pause. The pause menu lists your full build: relics, mods, duos, seed |
| `Tab` | Move focus inside an open menu |
| `M` | Mute |

Volume sliders (Master, SFX, Music) are in Settings (the Terminal station in the Hub) and in the pause menu. Save export/import is in Settings only. The game pauses itself when the window loses focus.

## Weapons

| Weapon | Primary | Special |
|---|---|---|
| **Pulse Rifle** (starter) | 24-round automatic with reload | Overcharge Shell: explosive round |
| **Arc Blade** | Wide melee cleave that deflects projectiles | Spin slash around you |
| **Rail Lance** | Hold to charge, release a piercing beam | Shock burst that clears space |
| **Orbital Drones** | Two autonomous drones; hold fire to station them at the cursor | Overdrive Burst: each drone detonates |

Weapon mods (11) drop from Mod doors and stack. Weapons unlock at the Armory.

## Relics and duo synergies

34 relics, each tagged (`fire`, `frost`, `shock`, `void`, `crit`, `dash`, `kill`, `blood`, `shield`, `summon`, `proj`). Holding two different relics that cover a tag pair activates a named duo. The draft screen flags cards that would complete one.

| Duo | Tags | Effect |
|---|---|---|
| Thermal Shock | fire + frost | Burning a chilled enemy (or the reverse) detonates both |
| Superconductor | shock + frost | Lightning jumps twice more, double damage to chilled targets |
| Assassin's Tempo | dash + crit | First hit after a dash always crits |
| Event Horizon | kill + void | Every 8th kill implodes into a singularity |
| Plasma Storm | fire + shock | Burn ticks can arc lightning |
| Crimson Bulwark | blood + shield | Overhealing becomes barrier |
| Swarm Protocol | summon + proj | Homing shards and spores hit harder; free shard every 2s |
| Null Brand | void + crit | Crits make enemies Vulnerable |

## Campaign

The game has an ending, and one clear does not reach it.

1. **Clear the Void Core** to break your first Seal.
2. **Break all four Seals.** Each needs a clear with a different weapon at a minimum Heat: 0, 3, 5, then 9. The Run Gate shows which Seals are broken and what the next one needs.
3. **Enter The Origin.** With four Seals broken, runs continue past the Void Core into a fourth area with harder rooms and a three-phase final boss. Defeating it rolls the ending. The Run Gate has a toggle if you want a three-area run instead.

Along the way:

- **Room objectives.** About a third of combat rooms are not kill-everything rooms. *Survival* holds you in the room against endless spawns until a clock runs out. *Uplink* only advances its clock while you stand on a marked pad. Both pay bonus Shards.
- **Feats.** 24 achievements tracked in the Archive, with progress bars for the counted ones. Each pays Shards, and 12 of them add a new relic to the draft pool. A new save drafts from 22 of the 34 relics; the Codex shows which Feat unlocks each of the rest.

## Meta-progression

- **Shards** are banked after every run, win or lose.
- **Upgrade Forge**: 13 upgrades, 48 ranks. Max health, weapon damage, armor, crit chance, move speed, extra dash charge, reroll tokens, starting relic draft, starting weapon mod, starting Shards, shard gain, post-room healing, one revive. Later ranks cost progressively more.
- **Ascension Altar**: after your first clear, six Heat modifiers raise difficulty for +6% Shards per point. Heat also gates Seals.
- **Hub badges** mark a station when you can afford something there or a new system has opened. The Forge shows what each rank does now and next.
- **Run summary** names what killed you, your next campaign goal, the cheapest upgrade in reach and the nearest Feat. Abandoning a run before clearing a room banks nothing and is not counted.
- Saves live in `localStorage`. Settings exports and imports a checksummed save string. A corrupt save falls back to defaults instead of crashing.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build to `dist/` |
| `npm test` | Unit and integration tests (engine, combat, dungeon, meta, sim, fx, audio) |
| `npm run sim` | Headless balance run: 1,000 bot runs per save profile plus 24 full campaigns (new save to ending), writes `BALANCE_REPORT.md`. Takes several minutes. Flags: `--runs=N`, `--campaigns=N` (0 skips them), `--workers=N`, `--out=FILE`, `--check` (exit 1 if a target fails) |
| `npm run sim -- --trace --seed=1000 --weapon=rifle --profile=fresh` | Replay one run with per-room diagnostics |
| `npm run stress` | Engine tick cost at up to 1,500 projectiles and 150 enemies |
| `npm run verify` | Playwright end-to-end check against the production build; writes `verify_hub.png`, `verify_combat.png`, `verify_summary.png`, `verify_campaign.png`, `verify_draft.png`. Needs Playwright and Chromium installed (global is fine, or set `PLAYWRIGHT_PATH`) |

## Layout

```
src/engine/   deterministic 60 Hz simulation: RNG, spatial hash, pools, nav, AI, combat, rooms, runs, saves. No DOM.
src/data/     weapons, relics, enemies, bosses, meta upgrades, feats, and balance.ts (all tuning numbers)
src/sim/      headless bot, run simulator, campaign simulator, balance report, stress test
src/render/   Canvas renderer, procedural sprites, fx.ts (particles, hitstop, shake, decals)
src/audio/    sound recipes, generative score, Web Audio engine
src/ui/       input, DOM overlays (hub, drafts, settings, summary)
```

The simulation is seeded and fixed-step, so a seed plus an input tape reproduces a run exactly. Rendering and audio only read the engine's event stream.

## Balance

`BALANCE_REPORT.md` is generated, not hand-written. The simulator plays with a deliberately imperfect bot (reaction delay, motor latency, limited attention) and checks six targets. Per run: zero crashes or stalls, fresh saves reach the second area on average, saves with half the upgrades win 25–45% of runs, and the four weapons stay within 10 points of each other. Per campaign: a simulated player who starts from a new save, shops between runs and chases Seals reaches the ending in a median of 8–14 hours, and at least 90% of saves finish. Change numbers in `src/data/balance.ts`, then rerun `npm run sim -- --check`.

The bot is a yardstick, not a person. Treat its win rates as relative measures and playtest before trusting the absolute difficulty. The same goes for hours-to-beat: the bot never improves with practice and never tilts, and the estimate adds a flat 60 seconds of Hub time per run.
