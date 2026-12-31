# 一杆入袋 · PRO POOL — Desktop (Electron)

Cross-platform desktop wrapper around the single-file web build (`dist/pro-pool.html`).
It is the exact same game as <https://www.xingshuwen.com/games/pool/>: real-physics 3D 8-ball
(WebGL2 / Three.js), 10 sculpted cues, 6 languages, online 2-player with chat & emotes, four AI
tiers, 12 puzzle levels and the cue shop. Offline modes run entirely locally; online play connects
to the production relay `wss://www.xingshuwen.com/pool-ws/` (same server as the website).

## Downloads

Prebuilt installers are attached to GitHub Releases:
<https://github.com/XingS117/pro-pool/releases/latest>

| Platform | File |
| --- | --- |
| Windows 10/11 · x64 | `PRO-POOL-<version>-win-x64-Setup.exe` (installer, per-user, desktop & Start Menu shortcuts)<br>`PRO-POOL-<version>-win-x64-Portable.exe` (single-file portable) |
| macOS 11+ · Intel & Apple Silicon | `PRO-POOL-<version>-mac-x64.dmg` / `PRO-POOL-<version>-mac-arm64.dmg` (plus `.zip`) |
| Linux · x64 | `PRO-POOL-<version>-linux-x86_64.AppImage` (portable) / `PRO-POOL-<version>-linux-amd64.deb` |

Prebuilt macOS installers are produced by the [`desktop-build` GitHub Actions workflow](../.github/workflows/desktop-build.yml) (Intel runner, x64 + arm64 targets) and attached to the same release; the game page also has a **下载安装包 / Download apps** button in the top-right corner (next to the language selector) that opens a built-in download page with direct links to every installer.

**Unsigned builds:** no code-signing certificate is configured, so:

- **Windows SmartScreen** may say "Windows protected your PC" → *More info → Run anyway*.
- **macOS Gatekeeper** may block the first launch → right-click the app → *Open*, or run
  `xattr -dr com.apple.quarantine "/Applications/PRO POOL.app"`.
- **Linux AppImage**: `chmod +x PRO-POOL-*.AppImage` and run it (needs FUSE; on minimal systems use
  `--appimage-extract-and-run`). The `.deb` can be installed with `sudo apt install ./PRO-POOL-*.deb`.

## Build from source

Requirements: Node.js 18+ (the GitHub Actions workflow uses Node 22).

```bash
# from the repository root: build the single-file web app → dist/pro-pool.html
node scripts/build-standalone.mjs

cd desktop
npm install

npm run start        # copy-web + launch the Electron app in dev mode
npm run dist:win     # Windows: NSIS installer + portable exe  → desktop/release/
npm run dist:linux   # Linux: AppImage + deb (run on Linux or WSL)
npm run dist:mac     # macOS: dmg + zip for x64 and arm64 (must run on macOS)
```

`.github/workflows/desktop-build.yml` builds all three platforms on GitHub Actions
(workflow_dispatch, or push a `desktop-v*` tag) and attaches the installers to a GitHub Release.

## How it works

- `main.js` — creates the app window (1280×800, min 960×600), loads `web/pro-pool.html` from
  inside the packaged `app.asar`, toggles fullscreen with **F11**, opens external links in the
  system browser, allows a single instance, and keeps `localStorage` saves in the Electron
  user-data folder. `PRO_POOL_DEVTOOLS=1` enables **F12** DevTools.
- `preload.js` — exposes `window.__POOL_WS_URL__` (production `wss://` relay; override with the
  `PRO_POOL_WS_URL` environment variable) because `js/net.js` would otherwise default to the local
  dev server `ws://127.0.0.1:8787` for `file://` pages.
- `scripts/prepare.mjs` — copies `dist/pro-pool.html` into `desktop/web/` before packaging.
- `build/icon.{png,ico,icns}` — app icon generated from the WeChat Mini Game 512×512 icon.
- Uninstalling keeps save data (`deleteAppDataOnUninstall: false`); delete
  `%APPDATA%/pro-pool-desktop` (Windows) or `~/Library/Application Support/pro-pool-desktop`
  (macOS) / `~/.config/pro-pool-desktop` (Linux) to reset saves.
