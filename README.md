# 一杆入袋 · PRO POOL
[![Play Online](https://img.shields.io/badge/▶_Play_Online-xingshuwen.com-2ea44f?style=for-the-badge)](https://xingshuwen.com/games/pool/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[Testing](#testing)
[![No frontend dependencies](https://img.shields.io/badge/frontend_deps-0-orange)](#quick-start)

**English** | [简体中文](README.zh-CN.md)

> A real-physics 8-ball pool game that runs entirely in your browser.
> Offline in one HTML file, no ads or registration. Online play requires a separate room service.

![Gameplay: break, scatter and pot](docs/assets/play.gif)

## ▶ Play it now

**<https://xingshuwen.com/games/pool/>** — free, instant, desktop & mobile. No install, no signup.

## Screenshots

| Desktop match | Mobile portrait |
|---|---|
| ![Desktop](docs/screenshots/game.png) | ![Mobile](docs/screenshots/mobile-game.png) |

| 11 cue contact points | Puzzle levels |
|---|---|
| ![Spin panel](docs/screenshots/spin.png) | ![Levels](docs/screenshots/level.png) |

| Cue shop | Ghost cue-ball aim |
|---|---|
| ![Shop](docs/screenshots/shop.png) | ![Ghost ball](docs/ghost-ball-preview.png) |

## Features

- **Real physics, not canned animation.** Fixed 1/600 s substeps with continuous collision detection (contact-time normals), separate sliding/rolling friction, spin decay, cushion restitution and true pocket jaws. Fast shots never tunnel.
- **Aim assist that agrees with the physics.** A translucent *ghost cue ball* (rendered with the same sprite as the real cue ball) shows the exact contact position, plus target path and cue separation line.
- **11 named cue contact points** — centre, follow, draw, half-follow/half-draw, left/right english and the four corners — each with a plain-language effect description.
- **Four AI tiers:** Rookie → Pro Sparring → 8-Ball Master → Legend.
- **Modes:** solo vs AI, local and online two-player, 12 hand-placed puzzle levels with star/coin rewards, and a cue shop (10 cues including novelty shapes) that changes power/spin/assist.
- **Full 8-ball rules:** open table after the break, pot or drive four distinct object balls to a rail on the break, ball-in-hand fouls, group assignment on first legal pot, 8-ball win/loss conditions.
- **Desktop + mobile.** Portrait phones get a vertical table, with separate controls for charging and selecting power. Fine angle ruler (±0.05°/±0.5°) and keyboard shortcuts.
- **Sound without downloads.** WebAudio synthesis plus short embedded Creative Commons samples (base64). No external audio files are requested.
- **Single-file build.** `node scripts/build-standalone.mjs` produces one self-contained `dist/pro-pool.html` (~1.02 MiB) you can drop on any static host.

## Quick start

| Goal | Command / action |
|---|---|
| Play online | open **<https://xingshuwen.com/games/pool/>** |
| Play locally | double-click `index.html` (or `启动游戏.bat` on Windows) |
| Build single file | `node scripts/build-standalone.mjs` → `dist/pro-pool.html` |
| Run the test suite | `node tests/run_all.mjs` |

No build step is required to play or develop — the game is plain classic `<script>` files on `window.Pool`.

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Aim | move mouse | drag on table |
| Fine angle | bottom ruler / ±0.05° ±0.5° buttons / ← → (Shift = finer) | ±0.05° ±0.5° buttons / drag ruler |
| Power + shoot | hold left mouse (or Space), release | drag the power bar or hold the shot button, then release |
| Cue contact point | click the spin orb / press `S` | tap the spin orb |
| Ball-in-hand | drag the cue ball | drag the cue ball |
| Guide / sound / pause / fullscreen | `G` / `M` / `Esc` / `F` | on-screen buttons |

## Testing

With Node.js 22+ and Python 3 installed, run in the project root:

```bash
npm ci --prefix server --ignore-scripts
python -m pip install playwright
python -m playwright install chromium firefox webkit
node tests/run_all.mjs
```

The suite builds this checkout and uses local servers only. A failed build or test returns a nonzero exit status. See `tests/web_suites.mjs` for the web test manifest.

- physics unit + **contract invariants** (collision direction matches the aim ray, no overlap/out-of-bounds, energy never increases)
- **physics fingerprint snapshot** (golden master: UI-only changes must not alter physics; intentional physics changes require an explicit `--update`)
- **player-perspective acceptance** (aim with the on-screen ghost ball at normal powers → must pot)
- **AI tier gradient** (attempt-rate, run-out length, clear-table ability across all four difficulties)
- Regression cases, jitter sweep, 11-point spin UI, browser boot/audio/DOM audit, touch interaction and a 24-shot soak.
- Two-page play: cue modifiers, reconnect mid-shot, pause, timeouts, rollback, confirmed rewards, and concurrent local saves. Chromium also plays against Firefox and WebKit with the shooter tab closed and reopened mid-shot.

## Project layout

```
index.html            page + HUD + menus
css/style.css         all styling (desktop + portrait)
js/config.js          table/physics/economy/cue definitions
js/physics.js         substepped physics + CCD + pockets + castRay
js/renderer.js        Canvas 2D table/balls/cues/aim guides
js/audio.js           WebAudio synth + embedded samples
js/ai.js              candidate search + simulation + difficulty tiers
js/levels.js          12 puzzle layouts
js/game.js            rules, turns, fouls, scoring
js/main.js            input, UI wiring, loop
js/net.js + server/   multiplayer client and WebSocket room service
scripts/              single-file build + open-source export
tests/                Node + Playwright
docs/                 deploy guide, credits, screenshots, assets
```

## Deploy your own copy

Solo, puzzle and local multiplayer run from a static host or `file://`. For online play, proxy `/pool-ws/` to the matching Node.js service. See [deployment](docs/DEPLOY.md) and the [web privacy notice](privacy.html).

## Credits & license

- Code: **MIT** — see [LICENSE](LICENSE).
- Sound samples: Creative Commons, attributed in [docs/CREDITS.md](docs/CREDITS.md).
- All table/ball/cue/UI art is procedurally drawn in Canvas. **No assets from any commercial game are included.**

## Contributing

Issues and PRs welcome. Please run `node tests/run_all.mjs` before submitting; if you intentionally change physics, update the fingerprint snapshot with `node tests/physics_snapshot.test.js --update` and explain why in the PR.
