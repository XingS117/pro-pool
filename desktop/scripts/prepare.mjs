/* Copy the single-file web build (dist/pro-pool.html) into desktop/web/ for packaging.
 * Run `node scripts/build-standalone.mjs` from the repo root first. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(desktopDir, '..');
const src = path.join(repoRoot, 'dist', 'pro-pool.html');
const outDir = path.join(desktopDir, 'web');
const dest = path.join(outDir, 'pro-pool.html');

if (!fs.existsSync(src)) {
  console.error('Missing dist/pro-pool.html. Run `node scripts/build-standalone.mjs` in the repo root first.');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
fs.copyFileSync(src, dest);
console.log(`desktop/web/pro-pool.html <- ${path.relative(repoRoot, src)} (${fs.statSync(dest).size} bytes)`);
