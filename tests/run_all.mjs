/* 本地发布回归。只使用当前工作树；不自动安装依赖，不访问正式站。 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { nodeTests, pyTests } from './web_suites.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fail = 0, pass = 0;
function run(cmd, args, label) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 420000,
    env: { ...process.env, PYTHONOPTIMIZE: '0' } });
  if (r.status !== 0 || r.error) {
    fail++;
    console.error('FAIL', label, r.error?.message || r.signal || `exit ${r.status}`);
    console.error(r.stdout || '', r.stderr || '');
    return false;
  }
  pass++;
  const lines = r.stdout.trim().split(/\r?\n/);
  const summary = lines.find(line => line.includes('source hash:')) || lines.at(-1);
  console.log('PASS', label, summary && summary !== '}' && summary.length < 260 ? summary.trim() : '');
  return true;
}
if (!existsSync(path.join(root, 'server/node_modules/ws/package.json'))) {
  console.error('Missing ws: run npm ci --prefix server --ignore-scripts first');
  process.exit(1);
}
if (!run(process.execPath, ['scripts/build-standalone.mjs'], 'standalone build')) process.exit(1);
for (const f of nodeTests) run(process.execPath, [f], f);
// The web-only distribution does not ship the separately maintained mini-game.
if (existsSync(path.join(root, 'wechat-minigame'))) {
  for (const f of ['tests/mg_runtime.test.js','tests/mg_compile_preflight.test.js','tests/mg_online_two_player.test.mjs']) run(process.execPath, [f], f);
}
for (const f of pyTests) run('python', ['-B', '-X', 'utf8', f], f);
console.log(`---- PASS: ${pass}  TOTAL FAILURES: ${fail} ----`);
process.exitCode = fail ? 1 : 0;
