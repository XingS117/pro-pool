import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

// Let the tested server claim its own ephemeral port before any client connects.
export async function startLocalWS(overrides = {}) {
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../server/pool-ws.mjs', import.meta.url))], {
    env: { ...process.env, POOL_WS_NO_BUSY: '0', ...overrides, POOL_WS_HOST: '127.0.0.1', POOL_WS_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  const lines = createInterface({ input: proc.stdout });
  const stop = () => proc.kill();
  process.once('exit', stop);
  proc.once('exit', () => process.off('exit', stop));
  try {
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Local pool server did not start')), 10000);
      const finish = value => { clearTimeout(timer); resolve(value); };
      lines.once('line', finish);
      lines.once('close', () => finish(''));
      proc.once('error', reject);
    });
    const ready = /^pool-ws listening on 127\.0\.0\.1:(\d+)$/.exec(line);
    if (!ready) throw new Error('Local pool server failed before listening: ' + line);
    return { proc, url: 'ws://127.0.0.1:' + ready[1] };
  } catch (e) {
    stop();
    throw e;
  } finally {
    lines.close();
  }
}
