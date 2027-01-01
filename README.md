# 一杆入袋 · PRO POOL

[![Play Online](https://img.shields.io/badge/▶_Play_Online-xingshuwen.com-2ea44f?style=for-the-badge)](https://xingshuwen.com/games/pool/?utm_source=github)
[![Download](https://img.shields.io/badge/⬇_Download-Win_·_Mac_·_Linux_·_APK-8957e5?style=for-the-badge)](https://github.com/XingS117/pro-pool/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![3D WebGL2](https://img.shields.io/badge/3D-WebGL2_·_Three.js-7b5cff)](#3d-table--cues)
[![i18n](https://img.shields.io/badge/i18n-6_languages-e3a33d)](#six-languages)
[![Tests](https://img.shields.io/badge/tests-48_suites_passing-brightgreen)](#testing)
[![No frontend dependencies](https://img.shields.io/badge/frontend_deps-0-orange)](#quick-start)

**English** | [简体中文](README.zh-CN.md)

> A real-physics 8-ball pool game that runs entirely in your browser — now with a **3D WebGL2 table and 10 sculpted 3D cues**, **6 languages**, **online 2-player with chat & emotes**, four AI tiers, 12 puzzle levels and a cue shop.
> Free, no ads, no signup. Offline in one HTML file; online play uses a tiny open-source room service.

![PRO POOL 3D table with English HUD](docs/screenshots/hero-3d-en.jpg)

## ▶ Play it now

**<https://xingshuwen.com/games/pool/?utm_source=github>** — free, instant, desktop & mobile. No install, no signup.

- Static mirror (solo, pass & play, puzzle, shop, 3D): **<https://xings117.github.io/pro-pool/>**
- itch.io (solo, pass & play, puzzle, shop, 3D): **<https://xings117.itch.io/pro-pool>**
- Languages: open the site with `?lang=en` · `zh-CN` · `zh-TW` · `ja` · `ko` · `es`, or switch anytime from the language button in the menu / pause panel.

## ⬇ Download & install

Prebuilt packages are attached to the **[GitHub Releases page](https://github.com/XingS117/pro-pool/releases/latest)** — everyone can download them straight from GitHub. The desktop app bundles the same offline single-file game in an Electron shell and connects to the same online room server as the website. On the game page, the **Download apps** button in the top-right corner (next to the language selector) opens a built-in download page with one-click links for every installer.

| Platform | Package | Notes |
|---|---|---|
| **Windows** 10/11 · x64 | `PRO-POOL-1.3.0-win-x64-Setup.exe` (installer: desktop + Start Menu shortcuts) · `PRO-POOL-1.3.0-win-x64-Portable.exe` (single-file portable) | Verified: silent install, launch, 3D renderer, uninstall |
| **Linux** · x64 | `PRO-POOL-1.3.0-linux-x86_64.AppImage` (portable) · `PRO-POOL-1.3.0-linux-amd64.deb` | `chmod +x` the AppImage, or `sudo apt install ./PRO-POOL-*.deb` |
| **macOS** 11+ · Intel & Apple Silicon | `PRO-POOL-1.3.0-mac-x64.dmg` / `PRO-POOL-1.3.0-mac-arm64.dmg` (plus `.zip`) | Apple Silicon → `arm64`, Intel → `x64`. Built by GitHub Actions (the [`desktop-build` workflow](.github/workflows/desktop-build.yml)); unsigned — right-click the app → *Open* on first launch |
| **Android** 7.0+ | `PRO-POOL-1.3.0-android.apk` | Signed release APK built via Capacitor & GitHub Actions (the [`android-build` workflow](.github/workflows/android-build.yml)). Tap to install on Android phones/tablets (allow installing from your browser/files app if prompted) |
| **iPhone · iPad · HarmonyOS · PWA** | Install as an app (PWA) — no store needed | Open <https://xingshuwen.com/games/pool/?utm_source=github> → **Safari (iOS)**: Share → *Add to Home Screen*; **Huawei browser (HarmonyOS)**: *Add to Home screen*; **Chrome / Edge**: menu → *Install app*. Adds a home-screen icon, standalone window and offline play. |

- **Self-signed / unsigned packages** (no commercial EV/Apple/store signing): on Windows choose *More info → Run anyway*; on macOS right-click the app → *Open* (or `xattr -dr com.apple.quarantine "/Applications/PRO POOL.app"`); on Android tap *Install anyway* if Play Protect / system installer asks about apps outside Google Play.
- Desktop source & scripts: [`desktop/README.md`](desktop/README.md) · Android APK source & scripts: [`mobile/README.md`](mobile/README.md).

## What's new in 1.3.0

- **3D rendering (WebGL2 + Three.js)** — full 3D table, walnut frame, six true pockets, anti-fog studio balls with crisp medallions, and **10 procedurally modelled 3D cues** with lunge/recoil strike animation and soft table shadows.
- **Camera & quality** — toggle **Standard top-down (0°)** / **3D tilt (10°)** with a smooth transition, optional gentle camera motion (break pull-back, rolling follow, pocket pulse) that locks to zero during aiming, and automatic quality tiers (`high → balanced → lite → 2D`) on low-end devices. Classic Canvas 2D is always one switch away (Pause → Render: 3D / Classic 2D).
- **Six languages** — English, 简体中文, 繁體中文, 日本語, 한국어, Español. Auto-detected from the browser (non-CJK overseas browsers default to English), overridable by URL or the in-game picker, persisted locally, and switchable live mid-match — **two players on different languages can share an online room**.
- **Online match** — 4-digit room code, live opponent aim/charge preview, text chat, quick phrases, 8 throwable emotes, pause/resume, reconnect mid-shot, rematch, 45-second shot clock.
- **WeChat Mini Game parity** — the WeChat Mini Game version (1.3.0) runs the same Three.js renderer on its main WebGL2 canvas with an offscreen UI composite; **1.3.0 passed review and is live on WeChat since 2026-12-31**.

## Screenshots

| Desktop 3D match (Chinese) | Mobile portrait 3D |
|---|---|
| ![Desktop 3D](docs/screenshots/hero-3d-zh.jpg) | ![Mobile 3D](docs/screenshots/mobile-3d.jpg) |

| Language picker (6 languages) | Online match: chat & emotes |
|---|---|
| ![Languages](docs/screenshots/languages.jpg) | ![Online](docs/screenshots/online-en.jpg) |

| 10 sculpted 3D cues | 11 cue contact points |
|---|---|
| ![3D cues](docs/screenshots/cues-3d.jpg) | ![Spin panel](docs/screenshots/spin-en.jpg) |

| Challenge levels | Cue & emote shop |
|---|---|
| ![Levels](docs/screenshots/levels-en.jpg) | ![Shop](docs/screenshots/shop-en.jpg) |

| English main menu | Chinese main menu |
|---|---|
| ![Menu EN](docs/screenshots/menu-en.jpg) | ![Menu ZH](docs/screenshots/menu-zh.jpg) |

![Gameplay: 3D break, scatter and settle](docs/assets/play.gif)

## Features

### 3D table & cues
- **Three.js WebGL2 renderer** trimmed and bundled locally (`js/vendor/three.pool.min.js`, no CDN). Dual-canvas pipeline: WebGL2 scene + Canvas 2D aim/guide overlay.
- **10 sculpted 3D cues** — Classic Oak, Maple Hunter, Carbon Edge, Rosewood Heritage, Gold Champion, Long Cast Rod, Judgement Pistol, Starlight Wand, Green Putter and Dragon Sovereign — each with its own 3D geometry and lunge/fade strike animation.
- **Crisp ball medallions** — supersampled, resolution-matched number textures with a subtle emissive lift so digits stay sharp at both desktop and phone DPRs.
- **0° / 10° tilt, gentle camera motion, two quality tiers** (`balanced`, `lite`) and automatic fallback to the classic 2D renderer on sustained low FPS or WebGL context loss; the WebGL context is rebuilt automatically when the browser restores it.

### Real physics, not canned animation
- Fixed `1/600 s` substeps with continuous collision detection (contact-time normals), separate sliding/rolling friction, spin decay, cushion restitution and true pocket jaws. Fast shots never tunnel.
- **Aim assist that agrees with the physics.** A translucent *ghost cue ball* (rendered with the same sprite as the real cue ball) shows the exact contact position, plus target path and cue separation line.
- **11 named cue contact points** — centre, follow, draw, half-follow/half-draw, left/right english and the four corners — each with a plain-language effect description.
- **Full 8-ball rules:** open table after the break, pot or drive four distinct object balls to a rail on the break, ball-in-hand fouls, group assignment on first legal pot, 8-ball win/loss conditions.

### Modes & progression
- **Solo vs AI** — four tiers: Club Rookie → Club Pro → 8-Ball Master → Cue Legend, with distinct aim error, cue-ball control and run-out planning.
- **Pass & Play** — local two-player match on one screen.
- **Online Match** — create/join a room with a 4-digit code; server-authoritative 45 s shot clock, live aim & charge sync, pause (3 min), mid-shot reconnect, confirmed settlements and rematch. The server only relays state and timing — physics is deterministic on every client.
- **Challenge Mode** — 12 hand-placed puzzle levels with star and coin rewards.
- **Cue Shop & Emote Shop** — buy 10 cues (power / spin / guide stats) and 8 animated emotes (bubbles and throwables) with earned coins. Progress is stored locally in `localStorage`.

### Six languages
- Complete packs for **English, 简体中文, 繁體中文, 日本語, 한국어, Español** — UI, menu, HUD, shop, levels, help, pause, result, toasts, cue names, emote captions and error/reason messages (100% key parity, verified by tests).
- Detection order: `?lang=` / `#lang=` → saved preference → browser languages → English fallback for non-CJK locales.
- Live switching from the main menu or pause panel; `document.title` / meta description / OG tags update with the language.

### Desktop + mobile
- Portrait phones get a vertical table, symmetric 34 px control rails, dedicated hold-to-charge SHOOT button and pull-down power bar, plus ±0.05° / ±0.01° fine-angle controls.
- Desktop gets a fine angle ruler, keyboard shortcuts and an 11-point spin panel overlay.
- **Installable everywhere** — the website ships a PWA manifest and a service worker (cache-first app shell, network-first HTML, offline reload verified), so Android, iPhone/iPad and HarmonyOS phones can *Add to Home Screen* / *Install app* without any app store; Chrome/Edge on desktop can install it as a windowed app too.
- **Native desktop packages** — an Electron shell (`desktop/`) wraps the single-file build for Windows (NSIS installer + portable), Linux (AppImage + deb) and macOS (dmg/zip via the `desktop-build` workflow): F11 fullscreen, single-instance, external links in the system browser, and online play through the production relay.

### Sound without downloads
- WebAudio synthesis plus short embedded Creative Commons samples (base64). No external audio files are requested.

### Single-file build
- `node scripts/build-standalone.mjs` produces one self-contained `dist/pro-pool.html` (~2.0 MB raw, ~0.67 MB gzipped) you can drop on any static host or run offline from `file://`.

## Quick start

| Goal | Command / action |
|---|---|
| Play online | open **<https://xingshuwen.com/games/pool/?utm_source=github>** |
| Install desktop app | download from **[GitHub Releases](https://github.com/XingS117/pro-pool/releases/latest)** (Windows / Linux / macOS) |
| Install on a phone | open the site → *Install app* / *Add to Home Screen* (Android · iOS · HarmonyOS) |
| Play locally | double-click `index.html` (or `启动游戏.bat` on Windows) |
| Build single file | `node scripts/build-standalone.mjs` → `dist/pro-pool.html` |
| Build desktop packages | `cd desktop && npm install && npm run dist:win` (`dist:linux`, `dist:mac`) |
| Run the test suite | `node tests/run_all.mjs` |

No build step is required to play or develop — the game is plain classic `<script>` files on `window.Pool`. `index.html` also works when served as static files (GitHub Pages does exactly that).

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Aim | move mouse | drag on table |
| Fine angle | bottom ruler / ±0.05° ±0.5° buttons / ← → (Shift = finer) | ±0.05° ±0.01° buttons / drag ruler |
| Power + shoot | hold left mouse (or Space), release | drag the power bar or hold the shot button, then release |
| Cue contact point | click the spin orb / press `S` | tap the spin orb |
| Ball-in-hand | drag the cue ball | drag the cue ball |
| Chat (online) | `C` or chat button | chat button |
| Render 3D / 2D, tilt, camera motion | Pause panel → 画面效果 / 球台视角 / 镜头运镜 | same, in the pause panel |
| Guide / sound / pause / fullscreen | `G` / `M` / `Esc` / `F` | on-screen buttons |

## Languages & runtime options

| Option | Values |
|---|---|
| `?lang=` / `#lang=` | `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es` |
| `?render=` | `3d` or `2d` (overrides the saved renderer choice) |
| `?perfWatch=1` | forces the 3D frame-rate watchdog on (it is also enabled on low-end touch devices) |
| Saved in `localStorage` (`propool_save_v1`) | coins, stars, owned cues/emotes, language, renderer, tilt, camera motion, guide/sound/chat-muted |

## Testing

With Node.js 22+ and Python 3 installed, run in the project root:

```bash
npm ci --prefix server --ignore-scripts
python -m pip install playwright
python -m playwright install chromium firefox webkit
node tests/run_all.mjs
```

The suite builds this checkout and uses local servers only. A failed build or test returns a nonzero exit status. See `tests/web_suites.mjs` for the web test manifest. Current run: **48/48 suites passing, 0 failures**.

- physics unit + **contract invariants** (collision direction matches the aim ray, no overlap/out-of-bounds, energy never increases)
- **physics fingerprint snapshot** (golden master: UI-only changes must not alter physics; intentional physics changes require an explicit `--update`)
- **player-perspective acceptance** (aim with the on-screen ghost ball at normal powers → must pot)
- **AI tier gradient** (attempt-rate, run-out length, clear-table ability across all four difficulties)
- **3D P0–P2 checks**: crisp ball medallions at desktop and phone DPRs, 10 3D cues, smooth 0°/10° tilt, zero aim drift under camera motion, five 2D↔3D round-trips with no GPU resource leak, `lite` downshift, low-FPS 2D fallback and `webglcontextlost` protection
- **i18n end-to-end**: browser detection, `?lang=`/`#lang=` overrides, menu/pause switching and persistence, zero leaked Chinese in English/Spanish screens, mobile 390×680 single-screen modals in four languages, cross-language online room (English host + Japanese guest), 100% key parity across six packs
- **online play**: two-page play with cue modifiers, reconnect mid-shot, pause, timeouts, rollback, confirmed rewards, chat/emote/quick-phrase sync and concurrent local saves; Chromium plays against Firefox and WebKit with the shooter tab closed and reopened mid-shot
- **WeChat Mini Game**: compile preflight (main package size budget), runtime harness (28 checks), online two-player E2E

## Project layout

```
index.html            page + HUD + menus + i18n attributes
css/style.css         all styling (desktop + portrait, per-language layout tweaks)
js/i18n.js            six language packs, detection, DOM binding, cross-language reason/error maps
js/config.js          table/physics/economy/cue/emote definitions
js/physics.js         substepped physics + CCD + pockets + castRay
js/vendor/three.pool.min.js  locally trimmed Three.js bundle (no CDN)
js/renderer3d.js      WebGL2 3D table, balls, pockets, 10 cues, camera & quality tiers
js/renderer.js        Canvas 2D renderer/fallback + aim guides + HUD projection
js/audio.js           WebAudio synth + embedded samples
js/ai.js              candidate search + simulation + difficulty tiers
js/levels.js          12 puzzle layouts
js/game.js            rules, turns, fouls, scoring, online state hooks
js/main.js            input, UI wiring, i18n live updates, loop
js/net.js + server/   multiplayer client and WebSocket room service
manifest.webmanifest, sw.js, icon-*.png, apple-touch-icon.png   PWA install + offline service worker
en/index.html         static English landing page (English meta/OG, embeds ../?lang=en); privacy-en.html is the English policy
desktop/              Electron shell for Windows / macOS / Linux installers (see desktop/README.md)
mobile/               Capacitor Android project for PRO-POOL-*.apk (see mobile/README.md)
.github/workflows/    Pages deploy + desktop installers + Android APK builds
scripts/              single-file build, minigame build, open-source export
tests/                Node + Playwright suites (web + minigame)
docs/                 deploy guide, credits, screenshots, assets
wechat-minigame/      WeChat Mini Game runtime (kept in the full development repo)
```

## Deploy your own copy

Solo, puzzle, pass & play, 3D and all six languages run from a static host or `file://` — no backend required. For online play, proxy same-origin `/pool-ws/` to the matching Node.js service (`server/pool-ws.mjs`). See [deployment](docs/DEPLOY.md), the [web privacy notice](privacy.html) and the [English privacy policy](privacy-en.html).

```html
<iframe src="/games/pool/index.html" allow="fullscreen" style="width:100%;height:100vh;border:0"></iframe>
```

## Credits & license

- Code: **MIT** — see [LICENSE](LICENSE).
- Sound samples: Creative Commons, attributed in [docs/CREDITS.md](docs/CREDITS.md).
- All table/ball/cue/UI art is procedurally generated (Canvas 2D + Three.js geometry and canvas textures). **No assets from any commercial game are included.**

## Contributing

Issues and PRs are welcome — bug reports, extra languages, physics/AI ideas and visual polish all help. Please run `node tests/run_all.mjs` before submitting; if you intentionally change physics, update the fingerprint snapshot with `node tests/physics_snapshot.test.js --update` and explain why in the PR.

If you enjoy PRO POOL, consider giving the repo a ⭐ — it helps more players find the game.
