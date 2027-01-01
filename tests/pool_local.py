"""Web acceptance fixture: current standalone build, loopback only, ephemeral ports."""
import atexit
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
import threading

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class LocalPool:
    def __init__(self, turn_ms=45000, pause_ms=180000, tick_ms=100, disconnect_s=10):
        assert (ROOT / 'dist/pro-pool.html').exists(), 'Run node scripts/build-standalone.mjs first'
        env = dict(os.environ, POOL_WS_HOST='127.0.0.1', POOL_WS_PORT='0', POOL_WS_NO_BUSY='0',
                   POOL_WS_TURN_MS=str(turn_ms), POOL_WS_TICK_MS=str(tick_ms),
                   POOL_WS_PAUSE_TIMEOUT_MS=str(pause_ms), POOL_WS_DISCONNECT_TTL=str(disconnect_s))
        self.proc = subprocess.Popen(['node', 'server/pool-ws.mjs'], cwd=ROOT, env=env,
                                     stdout=subprocess.PIPE, text=True)
        atexit.register(self.close)
        ready = self.proc.stdout.readline().strip()
        assert ready.startswith('pool-ws listening on 127.0.0.1:'), ready
        self.port = int(ready.rsplit(':', 1)[1])
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(ROOT / 'dist')))
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.url = f'http://127.0.0.1:{self.http.server_port}/pro-pool.html'

    def close(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            self.proc.wait(timeout=5)
        if getattr(self, 'http', None):
            self.http.shutdown()
            self.http.server_close()
            self.http = None


def activate(page, selector, has_touch=True):
    # WebKit 的 locator.tap 在菜单入场时偶发卡在稳定性检查。等目标和上层的有限动画结束，
    # 只对视口内、真实命中目标的坐标发送输入；不滚动、不强制点击、不向节点派发事件。
    point=page.wait_for_function("""selector=>{
      const btn=document.querySelector(selector);
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled')==='true') return false;
      for(let el=btn;el;el=el.parentElement) {
        if(el.getAnimations().some(a=>a.playState==='running' && Number.isFinite(a.effect.getComputedTiming().endTime)))
          return false;
      }
      const r=btn.getBoundingClientRect(), x=Math.round(r.x+r.width/2), y=Math.round(r.y+r.height/2);
      return r.width>0 && r.height>0 && btn.contains(document.elementFromPoint(x,y)) && {x,y};
    }""",arg=selector,polling=50).json_value()
    if has_touch: page.touchscreen.tap(point['x'],point['y'])
    else: page.mouse.click(point['x'],point['y'])


def finish_game(a, b):
    """Prepare a final straight eight, then exercise actual strike, relay and result confirmation."""
    actor = (a, b)[a.evaluate('() => __PROPOOL__.game.activePlayer')]
    if not actor.evaluate("() => __PROPOOL__.game.phase === 'over'"):
        assert actor.evaluate('''() => {
          const g = __PROPOOL__.game;
          g.breakShot = g.openTable = g.ballInHand = false;
          g.players[0].group = 'solid'; g.players[1].group = 'stripe';
          for (const ball of g.world.balls) {
            ball.active = ball.id === 'cue' || ball.id === 'b8';
            ball.pocketed = !ball.active;
            if (ball.active) { ball.x = 1.27; ball.y = ball.id === 'cue' ? .64 : .18; }
          }
          g.aimAngle = -Math.PI/2;
          return g.shoot(.24, 0, 0);
        }'''), 'last shot refused'
    for page in (a, b):
        page.wait_for_selector('#screen-result.active', timeout=10000)
    results = [page.evaluate('() => __PROPOOL__.game.matchResult.winner') for page in (a, b)]
    assert results[0] == results[1], results
    return results[0]
