# RogueVenture

A browser-based top-down action roguelite. TypeScript, Canvas 2D and Web Audio; every sprite, particle, sound effect and music loop is generated at runtime. No game framework, no image or audio assets, four dev dependencies (`typescript`, `vite`, `vitest`, `@types/node`).

Three biomes (Sunken Foundry, Overgrown Spire, Void Core), each five rooms and a two-phase boss. Between rooms you pick a door by its reward. Between runs you spend Shards in a playable Hub.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

## Controls

| Input | Action |
|---|---|
| `WASD` / arrows | Move |
| Mouse | Aim (`T` toggles auto-aim) |
| `LMB` / `J` | Primary fire |
| `RMB` / `K` | Weapon special |
| `Space` / `Shift` | Dash (brief invulnerability) |
| `E` / `Enter` | Interact with a Hub station |
| `1`–`3`, `R` | Pick a draft card, reroll |
| `Esc` / `P` | Pause |
| `M` | Mute |

Volume sliders (Master, SFX, Music) and save export/import live at the Hub's Terminal and in the pause menu.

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

## Meta-progression

- **Shards** are banked after every run, win or lose.
- **Upgrade Forge**: max health, weapon damage, armor, extra dash charge, reroll tokens, starting relic draft, shard gain, post-room healing, one revive.
- **Ascension Altar**: after your first clear, six Heat modifiers raise difficulty for +15% Shards per point.
- Saves live in `localStorage`. The Terminal exports and imports a checksummed save string. A corrupt save falls back to defaults instead of crashing.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build to `dist/` |
| `npm test` | Unit and integration tests (engine, combat, dungeon, meta, sim, fx, audio) |
| `npm run sim` | Headless balance run: 1,000 bot runs per save profile, writes `BALANCE_REPORT.md`. Flags: `--runs=N`, `--workers=N`, `--out=FILE`, `--check` (exit 1 if a target fails) |
| `npm run sim -- --trace --seed=1000 --weapon=rifle --profile=fresh` | Replay one run with per-room diagnostics |
| `npm run stress` | Engine tick cost at up to 1,500 projectiles and 150 enemies |
| `npm run verify` | Playwright end-to-end check against the production build; writes `verify_hub.png`, `verify_combat.png`, `verify_draft.png`. Needs Playwright and Chromium installed (global is fine, or set `PLAYWRIGHT_PATH`) |

## Layout

```
src/engine/   deterministic 60 Hz simulation: RNG, spatial hash, pools, nav, AI, combat, rooms, runs, saves. No DOM.
src/data/     weapons, relics, enemies, bosses, meta upgrades, and balance.ts (all tuning numbers)
src/sim/      headless bot, run simulator, balance report, stress test
src/render/   Canvas renderer, procedural sprites, fx.ts (particles, hitstop, shake, decals)
src/audio/    sound recipes, generative score, Web Audio engine
src/ui/       input, DOM overlays (hub, drafts, settings, summary)
```

The simulation is seeded and fixed-step, so a seed plus an input tape reproduces a run exactly. Rendering and audio only read the engine's event stream.

## Balance

`BALANCE_REPORT.md` is generated, not hand-written. The simulator plays with a deliberately imperfect bot (reaction delay, motor latency, limited attention) and checks four targets: zero crashes or stalls, fresh saves reach Biome 2 on average, saves with half the upgrades win 25–45% of runs, and the four weapons stay within 10 points of each other. Change numbers in `src/data/balance.ts`, then rerun `npm run sim -- --check`.

The bot is a yardstick, not a person. Treat its win rates as relative measures and playtest before trusting the absolute difficulty.
