/* Copy dist/pro-pool.html and auxiliary static assets into mobile/www/ for Capacitor packaging.
 * Run `node scripts/build-standalone.mjs` from the repo root first. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(mobileDir, '..');
const src = path.join(repoRoot, 'dist', 'pro-pool.html');
const wwwDir = path.join(mobileDir, 'www');
const dest = path.join(wwwDir, 'index.html');

if (!fs.existsSync(src)) {
  console.error('Missing dist/pro-pool.html. Run `node scripts/build-standalone.mjs` in the repo root first.');
  process.exit(1);
}

const WS_URL = process.env.PRO_POOL_WS_URL || 'wss://www.xingshuwen.com/pool-ws/';
let html = fs.readFileSync(src, 'utf8');
const inject = `<script>window.__POOL_WS_URL__=${JSON.stringify(WS_URL)};window.__POOL_ANDROID_APP__=true;</script>`;

if (html.includes('</title>')) {
  html = html.replace('</title>', `</title>\n${inject}`);
} else if (html.includes('</head>')) {
  html = html.replace('</head>', `${inject}\n</head>`);
} else {
  throw new Error('Unexpected dist/pro-pool.html structure: missing </head>.');
}

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(wwwDir, { recursive: true });
fs.writeFileSync(dest, html, 'utf8');

for (const name of ['privacy.html', 'privacy-en.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
  const from = path.join(repoRoot, name);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, path.join(wwwDir, name));
  }
}

console.log(`mobile/www/index.html <- ${path.relative(repoRoot, src)} (${fs.statSync(dest).size} bytes, ws=${WS_URL})`);
