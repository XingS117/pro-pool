# Deploying PRO POOL

Solo, puzzle and local multiplayer are static. Online rooms require the matching signaling server below.

## Option A — single file (recommended)

```bash
node scripts/build-standalone.mjs   # writes dist/pro-pool.html
```

Upload `dist/pro-pool.html` as `index.html` to any static host:

- GitHub Pages / Netlify / Cloudflare Pages / Vercel (static)
- nginx / Apache / Caddy static directory
- Object storage + CDN (S3, OSS, COS…) with static website hosting

The file inlines its CSS and JS. Offline modes also work directly from disk (`file://`). Publish `privacy.html` and the English policy `privacy-en.html` alongside the game.

### English landing page and social images

- `en/index.html` is a static English entry page (English `<title>`, description, Open Graph/Twitter tags, JSON-LD, canonical `/games/pool/en/`, hreflang alternates). It embeds the game in a full-viewport iframe pointing at `../?lang=en`, so it keeps working under any sub-path (`/games/pool/en/` on the official site, `/pro-pool/en/` on GitHub Pages). Publish it as `<game dir>/en/index.html`; the game's own `index.html` links to it via `<link rel="alternate" hreflang="en">` and `og:locale:alternate`.
- The wrapper relies on the framed game page being embeddable by its own origin. The official `/games/pool/` location currently sends no `X-Frame-Options`/`frame-ancestors`; if a host adds `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'` to the game URL, relax it to same-origin (`frame-ancestors 'self'`, no `X-Frame-Options: DENY`) or drop `en/index.html` and use the root page with `?lang=en`.
- Social preview images: keep `og-cover-pool.png` (Chinese, 1200×630) next to `index.html`; upload `og-cover-pool-en.png` (English, 1200×630, repo: `docs/assets/og-cover-pool-en.png`) to the same directory (`/games/pool/og-cover-pool-en.png`), referenced by `en/index.html`.
- Switching language in-game updates the page URL to `?lang=<code>` (via `history.replaceState`), so a reload or shared link keeps the chosen language.
- Third-party HTML portals (itch.io, etc.) can host the same single-file build as `index.html` at the archive root; the store cover, screenshots and English store copy are packaging assets kept outside the runtime files.

### Optional PWA (installable / offline on phones)

To let visitors "Add to Home Screen" / "Install app", publish `manifest.webmanifest`, `sw.js`, `icon-192.png`, `icon-512.png` and `apple-touch-icon.png` (repository root) next to `index.html`. The page registers the service worker only on `xingshuwen.com` and `*.github.io` hosts — adjust the host check in `index.html` if you self-host elsewhere. Serve `.webmanifest` as `application/manifest+json` and `sw.js` with `Cache-Control: no-cache` (the worker itself is network-first for HTML, cache-first for the app shell; bump `VERSION` in `sw.js` whenever shell assets change — currently `1.3.0-r5`).

### Desktop installers

`desktop/` wraps the single-file build in an Electron shell for Windows (NSIS installer + portable), Linux (AppImage + deb) and macOS (dmg/zip, built on macOS). See `desktop/README.md` and `.github/workflows/desktop-build.yml`.

### Android APK

`mobile/` wraps the single-file build with Capacitor (`mobile/android/`) into a signed release APK (`PRO-POOL-<version>-android.apk`) that connects online play to `wss://www.xingshuwen.com/pool-ws/`. See `mobile/README.md` and `.github/workflows/android-build.yml`.

## Option B — source tree

For an unbundled site, copy only `index.html`, `en/index.html`, `privacy.html`,
`privacy-en.html`, `css/` and `js/` into a clean static directory (add the PWA
files and `og-cover-*.png` from the list above if wanted). Do not expose the
repository root, `server/`, tests or internal deployment files. The offline
modes need no backend or database.

## Requirements & notes

- A modern browser (Chrome / Edge / Firefox / Safari). Canvas 2D + WebAudio; WebGL2 is used for the optional 3D renderer and falls back to classic 2D when unavailable or slow.
- Fullscreen uses the standard Fullscreen API; grant it if embedding in an iframe
  (`allow="fullscreen"`).
- Progress (coins/stars/owned cues) is stored in `localStorage` under a single key;
  it is per-origin and never leaves the browser.
- The optional first-party analytics beacon fires on the author's own domain
  (same-origin) and in the itch.io distribution (cross-origin to www.xingshuwen.com
  with `src=itch`); self-hosted and local copies do not send these analytics.

## Embedding in a page

```html
<iframe src="/games/pool/index.html" allow="fullscreen" style="width:100%;height:100vh;border:0"></iframe>
```

## Online play (optional)

Use Node.js 22+ and the locked server dependency. In the project root:

```bash
npm ci --prefix server --ignore-scripts
node server/pool-ws.mjs
```

For a local two-page test, open the standalone file from disk with the server on
`127.0.0.1:8787`. For hosted pages use HTTPS, and reverse-proxy same-origin
`/pool-ws/` to this loopback listener with WebSocket upgrades enabled. Set the
proxy idle timeout beyond the longest idle period (including lobby waiting).
`GET /health` on the listener should return `ok`. Use a single instance: rooms
are in memory and are not shared across processes. Do not enable test overrides.

## Release and rollback

1. Run `node tests/run_all.mjs` as described in the README. It builds the local
   client, verifies the physics fingerprint, and runs local browser and WS tests.
   Additional historical live-site scripts are not local regression tests.
2. Back up both current artifacts. Drain active games before a restart: restarting
   the service destroys in-memory rooms. Deploy the matching server first and
   restart the process, then replace the HTML and privacy notice. Use no-store or
   revalidation for HTML. The v2 client needs shot acknowledgments and atomic
   settlements; players on different protocol versions must refresh before joining.
3. After approval, verify in fresh browser contexts: room creation, joining,
   different cues, foul placement, reconnect during a shot, a win and rematch.
   Check landscape and portrait on actual target devices, including audio resume.
4. If a release check fails, restore both previous artifacts and restart the
   matching server. Do not edit the physics baseline to make regression tests pass.

For a source export, supply a **new or empty staging directory** to
`node scripts/export-opensource.mjs <directory>` and review its contents before
publishing. The script does not delete or update existing checkouts.
