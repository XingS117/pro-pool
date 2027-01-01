/* Web distribution only. Never clean or update an existing checkout in place. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeTests, pyTests, fixtures } from '../tests/web_suites.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.argv[2]) throw new Error('Usage: node scripts/export-opensource.mjs <new-or-empty-directory>');
const target = path.resolve(process.argv[2]);
if (fs.existsSync(target) && fs.readdirSync(target).length) {
  throw new Error('Export target must be empty. Existing files have not been changed.');
}
const files = [
  'index.html', 'en/index.html', 'README.md', 'README.zh-CN.md', 'LICENSE', '启动游戏.bat', 'privacy.html', 'privacy-en.html',
  'manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'desktop/package.json', 'desktop/package-lock.json', 'desktop/main.js', 'desktop/preload.js',
  'desktop/README.md', 'desktop/scripts/prepare.mjs',
  'desktop/build/icon.png', 'desktop/build/icon.ico', 'desktop/build/icon.icns',
  '.github/workflows/desktop-build.yml', '.github/workflows/pages.yml',
  'scripts/build-standalone.mjs', 'scripts/export-opensource.mjs',
  'server/package.json', 'server/package-lock.json', 'server/pool-ws.mjs',
  'docs/CREDITS.md', 'docs/DEPLOY.md', 'docs/ghost-ball-preview.png',
  ...nodeTests, ...pyTests, ...fixtures
];
for (const dir of ['css', 'js', 'js/vendor', 'docs/screenshots', 'docs/assets']) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.isFile() && /\.(?:js|css|gif|png|jpe?g|webp)$/i.test(e.name)) files.push(path.join(dir, e.name));
  }
}
for (const file of files) {
  const dest = path.join(target, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(root, file), dest, fs.constants.COPYFILE_EXCL);
}
fs.writeFileSync(path.join(target, '.gitignore'),
  'node_modules/\ndist/\ntests/*.png\ntests/*.jpg\ntests/final/\n__pycache__/\n*.key\n*.pem\n', { flag: 'wx' });
// Skip the Jekyll build on GitHub Pages: deploy the static files as-is.
fs.writeFileSync(path.join(target, '.nojekyll'), '', { flag: 'wx' });
console.log(`Exported ${files.length} web files to ${target}`);
