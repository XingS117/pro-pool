# -*- coding: utf-8 -*-
"""在线对战「对手实时状态」浏览器端到端验收（参考微信小游戏）：
等待方不再只看到本机操作提示，而是实时看到对手：正在瞄准球路 / 蓄力百分比 / 自由球摆球预览 / 出杆滚球 / 等待出杆。
真实鼠标输入驱动出杆方（移动瞄准、按住蓄力、松开出杆、悬停摆球、点击放球），等待方为手机竖屏页面。"""
from pool_local import LocalPool
import math
import os
import sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRATCH = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tests')
pool = LocalPool()
PORT_WS, URL = pool.port, pool.url
FAILS = []
PASSES = []
ERRS = []


def check(name, cond, detail=''):
    (PASSES if cond else FAILS).append(name)
    print(('PASS ' if cond else 'FAIL ') + name + (' :: ' + str(detail) if detail else ''), flush=True)


def boot(ctx):
    g = ctx.new_page()
    g.add_init_script(f"window.__POOL_WS_URL__ = 'ws://127.0.0.1:{PORT_WS}';")
    g.on('pageerror', lambda e: ERRS.append('pageerror:' + str(e)[:160]))
    g.on('console', lambda m: ERRS.append('console:' + m.text[:160]) if m.type == 'error' else None)
    g.goto(URL, wait_until='load')
    for _ in range(100):
        if g.evaluate('()=>!!window.__PROPOOL__'):
            return g
        g.wait_for_timeout(100)
    raise RuntimeError('boot failed')


STATE_JS = """() => {
  const g = window.__PROPOOL__.game;
  const ra = g.remoteAim;
  const r = g.getRenderState();
  const cp = g.cuePreview;
  const cue = g.world && g.world.getBall('cue');
  return {
    phase: g.phase, mode: g.mode, active: g.activePlayer, seat: g.onlineSeat,
    human: g.isHumanTurn(), shots: g.shots, paused: g.paused, awaiting: !!g._awaitingSync,
    bih: g.ballInHand, freeSeat: g.freeBallSeat, reAdjust: !!g.ballReAdjust,
    charging: !!g.charging, power: +(g.power || 0).toFixed(4), aimAngle: g.aimAngle,
    cue: cue ? {x: cue.x, y: cue.y, active: !!cue.active} : null,
    cueId: r.cue ? r.cue.id : null, localCueId: g.cue ? g.cue.id : null,
    activeCueId: g.getState().activeCue ? g.getState().activeCue.id : null,
    remoteAim: ra ? {angle: ra.angle, target: ra.targetAngle, power: ra.power, charging: !!ra.charging,
                     bih: !!ra.ballInHand, dragging: !!ra.dragging, age: Date.now() - ra.updatedAt} : null,
    aim: {visible: !!r.aim.visible, isOpponent: !!r.aim.isOpponent, guide: r.aim.guide, angle: r.aim.angle,
          power: r.aim.power, charging: !!r.aim.charging, remoteBih: !!r.aim.remoteBallInHand,
          showCue: !!r.aim.showCue, illegal: r.aim.illegal},
    cuePreview: cp ? {x: cp.x, y: cp.y} : null,
    hint: document.getElementById('hint-text').textContent,
    turn: document.getElementById('turn-label').textContent,
    toast: (document.getElementById('toast') || {}).textContent || ''
  };
}"""


def st(page):
    return page.evaluate(STATE_JS)


def hud(page):
    return page.evaluate("""() => {
      const cs = getComputedStyle(document.documentElement);
      return {
        name: document.getElementById('cue-name').textContent,
        shaft: cs.getPropertyValue('--cue-shaft').trim(),
        butt: cs.getPropertyValue('--cue-butt').trim()
      };
    }""")


def pct(power):
    return int(math.floor(power * 100 + 0.5))   # 与 JS Math.round 一致


def client_xy(page, wx, wy):
    """世界坐标 → 页面客户端坐标（竖屏旋转由 renderer 处理），并确认该点确实命中球台画布。"""
    return page.evaluate("""([wx, wy]) => {
      const r = window.__PROPOOL__.renderer;
      const c = document.getElementById('game-canvas').getBoundingClientRect();
      const s = r.worldToScreen(wx, wy);
      const x = c.left + s.x, y = c.top + s.y;
      const top = document.elementFromPoint(x, y);
      return {x, y, hit: top ? (top.id || top.tagName) : null};
    }""", [wx, wy])


def wait_turn(page, shots, timeout=25000):
    """等待这一杆在两端都完成：本地回放结算 + 服务器 turn_sync 回到两端。"""
    page.wait_for_function("n => { const g = window.__PROPOOL__.game; return g.shots === n && g.phase !== 'shooting' && !g._awaitingSync && g.world.allStopped(); }", arg=shots, timeout=timeout)


def wait_remote(page, expr, timeout=4000):
    """等待等待方的 remoteAim 满足条件（expr 是参数为 ra 的 JS 表达式）。"""
    page.wait_for_function("e => { const ra = window.__PROPOOL__.game.remoteAim; return !!ra && (new Function('ra', 'return (' + e + ')')(ra)); }", arg=expr, timeout=timeout)


def wait_hint(page, text, timeout=3000):
    page.wait_for_function("t => document.getElementById('hint-text').textContent === t", arg=text, timeout=timeout)


def ang_diff(a, b):
    return abs(math.atan2(math.sin(a - b), math.cos(a - b)))


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx_pc = browser.new_context(viewport={'width': 1280, 'height': 800})
        ctx_mob = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
        A = boot(ctx_pc)   # 桌面端：真实鼠标瞄准 / 蓄力 / 出杆
        B = boot(ctx_mob)  # 手机竖屏：等待方

        # 双方装备不同球杆：A 枫木、B 神龙，验证等待方看到的是出杆方的球杆
        A.evaluate("()=>{const g=window.__PROPOOL__.game;g.save.ownedCues.push('maple');g.equipCue('maple');}")
        B.evaluate("()=>{const g=window.__PROPOOL__.game;g.save.ownedCues.push('dragon');g.equipCue('dragon');}")
        check('双方装备不同球杆', A.evaluate("()=>window.__PROPOOL__.game.cue.id") == 'maple' and B.evaluate("()=>window.__PROPOOL__.game.cue.id") == 'dragon', (A.evaluate("()=>window.__PROPOOL__.game.cue.id"), B.evaluate("()=>window.__PROPOOL__.game.cue.id")))

        # ---------------- 建房 / 加入 ----------------
        A.click('[data-action="online"]')
        A.wait_for_timeout(250)
        A.click('#online-create')
        A.wait_for_timeout(1200)
        code = A.evaluate("()=>document.getElementById('online-room-code').textContent.trim()")
        check('在线建房成功', code.isdigit() and len(code) == 4, code)
        B.click('[data-action="online"]')
        B.wait_for_timeout(250)
        B.fill('#online-code', code)
        B.click('#online-join-btn')
        for page, seat in ((A, 0), (B, 1)):
            page.wait_for_function("s => { const g = window.__PROPOOL__.game; return g.mode === 'online' && g.phase === 'aim' && g.onlineSeat === s && !g._awaitingSync; }", arg=seat, timeout=10000)
        A.wait_for_timeout(300)

        # ---------------- 1) A 还没动鼠标：B 已经能看到 A 在瞄准（开球方就位即同步） ----------------
        a0 = st(A)
        check('开局 A 看到自己的操作提示', a0['turn'] == '你的回合' and '移动鼠标瞄准' in a0['hint'], (a0['turn'], a0['hint']))
        try:
            wait_remote(B, 'ra.active')
        except Exception:
            pass
        b0 = st(B)
        check('开局 B 立即收到对手瞄准状态（不用等 A 动鼠标）', b0['remoteAim'] is not None and b0['aim']['isOpponent'], b0['remoteAim'])
        check('B 不再看到「移动鼠标瞄准」的本机出杆提示', '移动鼠标瞄准' not in b0['hint'] and '按住左键' not in b0['hint'], b0['hint'])
        check('B 的提示与回合标签显示对手在瞄准', b0['hint'] == '对手正在瞄准球路…' and b0['turn'] == '对手瞄准中', (b0['hint'], b0['turn']))
        check('B 渲染态：对手瞄准可见、不画本机完整辅助线', b0['aim']['visible'] and b0['aim']['showCue'] and b0['aim']['guide'] is False and b0['aim']['illegal'] is None, b0['aim'])
        check('B 看到的瞄准角度等于 A 的真实角度', ang_diff(b0['remoteAim']['angle'], a0['aimAngle']) < 0.01, (b0['remoteAim']['angle'], a0['aimAngle']))
        check('B 看到 A 正在使用 A 的枫木球杆瞄准（不是本机神龙球杆）', b0['cueId'] == 'maple' and b0['localCueId'] == 'dragon' and b0['activeCueId'] == 'maple', (b0['cueId'], b0['localCueId'], b0['activeCueId']))
        B.wait_for_timeout(160)
        bh0 = hud(B)
        check('B 的 HUD 球杆卡与主题色同步为 A 的枫木球杆', bh0['name'] == '枫木猎手' and bh0['shaft'] == '#efd9b5' and bh0['butt'] == '#b87a3e', bh0)

        # ---------------- 2) A 真实鼠标移动瞄准 → B 实时跟随 ----------------
        cue = a0['cue']
        p1 = client_xy(A, cue['x'] + 0.25, cue['y'] - 0.45)
        check('瞄准采样点命中球台画布', p1['hit'] == 'game-canvas', p1)
        A.mouse.move(p1['x'], p1['y'])
        A.wait_for_timeout(120)
        a1 = st(A)
        expect1 = math.atan2(-0.45, 0.25)
        check('A 鼠标移动后本机角度更新', ang_diff(a1['aimAngle'], expect1) < 0.02, (a1['aimAngle'], expect1))
        wait_remote(B, f'Math.abs(ra.targetAngle - ({expect1})) < 0.03')
        B.wait_for_timeout(350)
        b1 = st(B)
        check('B 收到新的瞄准方向', ang_diff(b1['remoteAim']['target'], expect1) < 0.03, b1['remoteAim'])
        check('B 的瞄准角度平滑收敛到 A 的真实角度', ang_diff(b1['remoteAim']['angle'], expect1) < 0.01, (b1['remoteAim']['angle'], expect1))
        check('B 渲染用的就是对手角度（不是本机旧角度）', abs(b1['aim']['angle'] - b1['remoteAim']['angle']) < 1e-9 and b1['aim']['isOpponent'], b1['aim'])
        check('B 跟随瞄准时球杆仍为 A 的枫木球杆', b1['cueId'] == 'maple' and b1['localCueId'] == 'dragon', (b1['cueId'], b1['localCueId']))
        check('B 提示保持「对手正在瞄准球路…」/「对手瞄准中」', b1['hint'] == '对手正在瞄准球路…' and b1['turn'] == '对手瞄准中', (b1['hint'], b1['turn']))
        B.screenshot(path=os.path.join(SCRATCH, 'verify_aim_sync_waiting_aim.png'))

        # 瞄准线回到正对球堆（开球角度 0）
        p0 = client_xy(A, cue['x'] + 0.55, cue['y'])
        A.mouse.move(p0['x'], p0['y'])
        wait_remote(B, 'Math.abs(ra.targetAngle) < 0.02')
        B.wait_for_timeout(300)
        b2 = st(B)
        check('A 瞄准回正后 B 同步回正', abs(b2['remoteAim']['angle']) < 0.02, b2['remoteAim'])

        # ---------------- 3) A 真实按住左键蓄力 → B 看到蓄力百分比；松开出杆 → B 看到球在滚动 ----------------
        # 按下点与球堆、母球在同一条水平线上：按下瞬间鼠标位置即瞄准点，保持开球角 0（直线开球）
        down = client_xy(A, cue['x'] + 0.6, cue['y'])
        check('蓄力按下点命中球台画布', down['hit'] == 'game-canvas', down)
        A.mouse.move(down['x'], down['y'])
        A.mouse.down()
        A.wait_for_function("()=>window.__PROPOOL__.game.charging", timeout=2000)
        wait_remote(B, 'ra.charging === true')
        b3 = st(B)
        check('B 看到对手开始蓄力（标志位）', b3['remoteAim']['charging'] and b3['aim']['charging'] and b3['aim']['visible'], b3['remoteAim'])
        check('B 提示显示「对手蓄力出杆中… (N%)」', b3['hint'].startswith('对手蓄力出杆中… (') and b3['hint'].endswith('%)'), b3['hint'])
        check('B 回合标签显示「对手蓄力中」', b3['turn'] == '对手蓄力中', b3['turn'])
        check('提示里的百分比与对手力度一致', b3['hint'] == '对手蓄力出杆中… (' + str(pct(b3['remoteAim']['power'])) + '%)', (b3['hint'], b3['remoteAim']['power']))
        # 先在中段采集蓄力同步与滞后指标（不插耗时截图，以免慢速设备上突破 0.88 导致直线开球进球不换手）
        A.wait_for_function("()=>window.__PROPOOL__.game.power >= 0.28", timeout=3000)
        a4, b4 = st(A), st(B)
        check('B 的力度百分比随 A 蓄力上涨', b4['remoteAim']['power'] > 0.15 and a4['power'] >= 0.28, (b4['remoteAim']['power'], a4['power']))
        check('B 看到的力度紧跟 A（滞后 < 0.35）', abs(b4['remoteAim']['power'] - a4['power']) < 0.35, (b4['remoteAim']['power'], a4['power']))
        check('蓄力中 B 的球杆后拉可见（aim.power 用对手力度）', abs(b4['aim']['power'] - b4['remoteAim']['power']) < 1e-9 and b4['aim']['power'] > 0.15, b4['aim'])
        A.wait_for_function("()=>window.__PROPOOL__.game.power >= 0.67", timeout=2000)
        A.mouse.up()
        B.wait_for_function("()=>document.getElementById('hint-text').textContent === '球在滚动 · 等待停稳'", timeout=2500)
        b5 = st(B)
        check('A 松开左键出杆后 B 立刻看到「球在滚动 · 等待停稳」', b5['phase'] == 'shooting' and b5['hint'] == '球在滚动 · 等待停稳', (b5['phase'], b5['hint']))
        check('滚球期间 B 不再显示对手瞄准/球杆（残留已清空）', b5['remoteAim'] is None and b5['aim']['visible'] is False and b5['aim']['isOpponent'] is False, b5['aim'])

        # ---------------- 4) 开球结算：换到 B 回合，双方各自看到正确的状态 ----------------
        wait_turn(A, 1)
        wait_turn(B, 1)
        a6, b6 = st(A), st(B)
        check('直线开球合法且换手到座位 1', a6['active'] == 1 and b6['active'] == 1 and not a6['bih'] and not b6['bih'] and not b6['freeSeat'] >= 0, (a6['active'], b6['active'], a6['bih'], b6['bih'], b6['freeSeat']))
        check('B 轮到自己：提示切回本机操作、回合标签「你的回合」', b6['human'] and b6['turn'] == '你的回合' and '对手' not in b6['hint'] and '瞄准' in b6['hint'], (b6['turn'], b6['hint']))
        check('B 轮到自己后恢复渲染本机神龙球杆', b6['cueId'] == 'dragon' and b6['localCueId'] == 'dragon', (b6['cueId'], b6['localCueId']))
        try:
            wait_remote(A, 'ra.active')
        except Exception:
            pass
        A.wait_for_timeout(150)   # 等一帧：HUD 提示/回合标签在 rAF 里跟着 remoteAim 刷新
        a7 = st(A)
        check('A 轮到等待：不再显示本机出杆提示', (not a7['human']) and '移动鼠标瞄准' not in a7['hint'] and '按住左键' not in a7['hint'], a7['hint'])
        check('A 看到对手 B 已在瞄准（状态实时反方向同步）', a7['remoteAim'] is not None and a7['aim']['visible'] and a7['aim']['isOpponent'] and a7['hint'] == '对手正在瞄准球路…' and a7['turn'] == '对手瞄准中', (a7['hint'], a7['turn'], a7['remoteAim']))
        check('A 看到的瞄准角度等于 B 的真实角度', a7['remoteAim'] is not None and ang_diff(a7['remoteAim']['angle'], b6['aimAngle']) < 0.01, (a7['remoteAim'] and a7['remoteAim']['angle'], b6['aimAngle']))
        check('A 看到 B 正在使用 B 的神龙球杆瞄准（不是本机枫木球杆）', a7['cueId'] == 'dragon' and a7['localCueId'] == 'maple' and a7['activeCueId'] == 'dragon', (a7['cueId'], a7['localCueId'], a7['activeCueId']))
        ah = hud(A)
        check('A 的 HUD 球杆卡与主题色同步为 B 的神龙球杆', ah['name'] == '神龙球杆' and ah['shaft'] == '#24221b' and ah['butt'] == '#1a1d20', ah)
        bh6 = hud(B)
        check('B 自己回合 HUD 恢复本机神龙球杆', bh6['name'] == '神龙球杆' and bh6['shaft'] == '#24221b', bh6)

        # ---------------- 5) B 瞄准 / 蓄力 / 取消蓄力 / 出杆 → A 实时看到每一步 ----------------
        target2 = math.atan2(-0.30, 0.35)
        B.evaluate("()=>{const g=window.__PROPOOL__.game,c=g.world.getBall('cue');g.aimAt(c.x+0.35,c.y-0.30);}")
        wait_remote(A, f'Math.abs(ra.targetAngle - ({target2})) < 0.03')
        A.wait_for_timeout(300)
        a8 = st(A)
        check('B 改变瞄准 → A 跟随并显示「对手正在瞄准球路…」', ang_diff(a8['remoteAim']['angle'], target2) < 0.02 and a8['hint'] == '对手正在瞄准球路…' and a8['turn'] == '对手瞄准中', (a8['remoteAim'], a8['hint']))
        B.evaluate("()=>window.__PROPOOL__.game.beginCharge()")
        wait_remote(A, 'ra.charging === true')
        A.wait_for_timeout(450)
        a9 = st(A)
        A.screenshot(path=os.path.join(SCRATCH, 'verify_aim_sync_waiting_charge.png'))
        check('B 蓄力 → A 看到蓄力百分比上涨', a9['remoteAim']['charging'] and a9['remoteAim']['power'] > 0.15 and a9['hint'].startswith('对手蓄力出杆中… (') and a9['turn'] == '对手蓄力中', (a9['remoteAim'], a9['hint'], a9['turn']))
        check('A 的蓄力百分比与对手力度一致（同帧读取）', a9['hint'] == '对手蓄力出杆中… (' + str(pct(a9['remoteAim']['power'])) + '%)', a9['hint'])
        B.evaluate("()=>window.__PROPOOL__.game.cancelCharge()")
        wait_remote(A, 'ra.charging === false && ra.power === 0')
        wait_hint(A, '对手正在瞄准球路…', timeout=2000)
        a10 = st(A)
        check('B 取消蓄力 → A 的提示从蓄力退回瞄准', a10['hint'] == '对手正在瞄准球路…' and a10['turn'] == '对手瞄准中', (a10['hint'], a10['turn']))
        B.evaluate("()=>window.__PROPOOL__.game.shoot(0.18, 0, 0)")
        wait_hint(A, '球在滚动 · 等待停稳', timeout=2500)
        a11 = st(A)
        check('B 出杆 → A 看到「球在滚动 · 等待停稳」且瞄准残留清空', a11['phase'] == 'shooting' and a11['remoteAim'] is None and a11['aim']['visible'] is False, (a11['phase'], a11['aim']))
        wait_turn(A, 2)
        wait_turn(B, 2)

        # ---------------- 6) 自由球：摆球方悬停/点击 → 等待方看到半透明母球预览跟着走 ----------------
        a12, b12 = st(A), st(B)
        check('第 2 杆后两端回合一致', a12['active'] == b12['active'] and a12['shots'] == 2 and b12['shots'] == 2, (a12['active'], b12['active']))
        turn_seat = a12['active']
        T = A if turn_seat == 0 else B          # 当前回合方
        O = B if T is A else A
        if not st(T)['bih']:
            # 当前回合方打一杆母球落袋（非开球犯规）→ 对手获得自由球
            scratched = T.evaluate("""() => {
              const g = window.__PROPOOL__.game;
              if (!g.isHumanTurn() || g.phase !== 'aim' || g.ballInHand) return false;
              const cue = g.world.getBall('cue');
              cue.x = 0.07; cue.y = 0.07; cue.vx = 0; cue.vy = 0;
              g.aimAngle = Math.atan2(-0.07, -0.07);
              return g.shoot(0.2, 0, 0);
            }""")
            check('犯规球（母球落袋）已出杆', scratched is True)
            try:
                O.wait_for_function("()=>document.getElementById('hint-text').textContent === '球在滚动 · 等待停稳'", timeout=1500)
            except Exception:
                pass
            wait_turn(A, 3)
            wait_turn(B, 3)
            owner_seat = 1 - turn_seat
        else:
            # 上一杆对手已经犯规：当前回合方手里就是自由球，直接验收
            check('上一杆对手犯规，当前回合方已获自由球', True)
            owner_seat = turn_seat
        owner, watcher = (A, B) if owner_seat == 0 else (B, A)
        a13, b13 = st(A), st(B)
        o13, w13 = st(owner), st(watcher)
        check('犯规后换手且对手获得自由球', a13['active'] == owner_seat and b13['active'] == owner_seat and o13['freeSeat'] == owner_seat and w13['freeSeat'] == owner_seat and o13['bih'] and not w13['bih'], (a13['active'], b13['active'], o13['freeSeat'], w13['freeSeat'], o13['bih'], w13['bih']))
        check('拿到自由球的一方看到自己的摆球提示', o13['human'] and o13['turn'] == '你的回合' and '自由球' in o13['hint'], (o13['turn'], o13['hint']))
        check('等待方看到「对手获得自由球 · 正在摆球…」/「对手摆球中」', w13['hint'] == '对手获得自由球 · 正在摆球…' and w13['turn'] == '对手摆球中', (w13['hint'], w13['turn']))
        check('等待方渲染态进入对手摆球模式（不画球杆/瞄准线）', w13['aim']['remoteBih'] and w13['aim']['isOpponent'] and w13['aim']['visible'] is False, w13['aim'])

        # 摆球方真实鼠标悬停 → 等待方看到半透明母球预览跟着走
        pos = owner.evaluate("()=>{const g=window.__PROPOOL__.game;const s=g.findSafeSpot(0.45, 0.45);return {x:s.x,y:s.y};}")
        hover = client_xy(owner, pos['x'], pos['y'])
        check('摆球悬停点命中球台画布', hover['hit'] == 'game-canvas', hover)
        owner.mouse.move(hover['x'], hover['y'])
        owner.wait_for_function("()=>!!window.__PROPOOL__.game.cuePreview", timeout=2000)
        o14 = st(owner)
        wait_remote(watcher, 'ra.ballInHand === true')
        watcher.wait_for_timeout(150)
        w14 = st(watcher)
        check('摆球方悬停处生成摆球预览', o14['cuePreview'] is not None and abs(o14['cuePreview']['x'] - pos['x']) < 0.03 and abs(o14['cuePreview']['y'] - pos['y']) < 0.03, (o14['cuePreview'], pos))
        check('等待方收到对手的摆球预览坐标（与悬停位置一致）', w14['cuePreview'] is not None and abs(w14['cuePreview']['x'] - o14['cuePreview']['x']) < 1e-3 and abs(w14['cuePreview']['y'] - o14['cuePreview']['y']) < 1e-3, (w14['cuePreview'], o14['cuePreview']))
        check('预览期间等待方保持「对手摆球中」且不显示瞄准', w14['hint'] == '对手获得自由球 · 正在摆球…' and w14['turn'] == '对手摆球中' and w14['aim']['remoteBih'] and w14['aim']['visible'] is False, (w14['hint'], w14['turn']))
        watcher.screenshot(path=os.path.join(SCRATCH, 'verify_aim_sync_freeball_preview.png'))
        owner.screenshot(path=os.path.join(SCRATCH, 'verify_aim_sync_freeball_owner.png'))

        # 摆球方真实点击放下母球 → 等待方收到 cue_placed 并恢复瞄准展示
        owner.mouse.click(hover['x'], hover['y'])
        owner.wait_for_function("()=>{const g=window.__PROPOOL__.game;return !g.ballInHand && !g.cueDragging && g.freeBallSeat === -1 && g.ballReAdjust;}", timeout=3000)
        watcher.wait_for_function("()=>{const g=window.__PROPOOL__.game;return g.freeBallSeat === -1 && g.cuePreview === null && !g.getRenderState().aim.remoteBallInHand;}", timeout=3000)
        o15, w15 = st(owner), st(watcher)
        check('摆球方点击后母球落在点击处', o15['cue'] is not None and abs(o15['cue']['x'] - o14['cuePreview']['x']) < 0.02 and abs(o15['cue']['y'] - o14['cuePreview']['y']) < 0.02, (o15['cue'], o14['cuePreview']))
        check('等待方收到「对手已摆放母球」提示且两端母球位置一致', '对手已摆放母球' in w15['toast'] and abs(w15['cue']['x'] - o15['cue']['x']) < 1e-6 and abs(w15['cue']['y'] - o15['cue']['y']) < 1e-6, (w15['toast'], w15['cue'], o15['cue']))
        wait_remote(watcher, 'ra.ballInHand === false && ra.dragging === false')
        wait_hint(watcher, '对手正在瞄准球路…', timeout=3000)
        watcher.wait_for_timeout(250)
        w16 = st(watcher)
        check('等待方在对手放好球后恢复「对手正在瞄准球路…」并显示对手球杆', w16['hint'] == '对手正在瞄准球路…' and w16['turn'] == '对手瞄准中' and w16['aim']['visible'] and w16['aim']['isOpponent'] and w16['aim']['remoteBih'] is False, (w16['hint'], w16['turn'], w16['aim']))
        check('等待方看到的瞄准角度等于摆球方的真实角度', ang_diff(w16['remoteAim']['angle'], o15['aimAngle']) < 0.01, (w16['remoteAim'], o15['aimAngle']))

        # ---------------- 7) 对手长时间无动作（如切后台）→ 退回「对手回合 · 等待对手出杆」，再动一下立刻恢复 ----------------
        watcher.evaluate("()=>{const g=window.__PROPOOL__.game;if(g.remoteAim)g.remoteAim.updatedAt=Date.now()-5000;}")
        wait_hint(watcher, '对手回合 · 等待对手出杆', timeout=1500)
        w17 = st(watcher)
        check('对手状态超过 2.5 秒未更新 → 提示退回「对手回合 · 等待对手出杆」', w17['hint'] == '对手回合 · 等待对手出杆' and w17['turn'] == '对手回合', (w17['hint'], w17['turn']))
        owner.evaluate("()=>{const g=window.__PROPOOL__.game,c=g.world.getBall('cue');g.aimAt(c.x-0.3,c.y+0.2);}")
        wait_hint(watcher, '对手正在瞄准球路…', timeout=2500)
        w18 = st(watcher)
        check('对手再次瞄准 → 立刻恢复「对手正在瞄准球路…」', w18['hint'] == '对手正在瞄准球路…' and w18['turn'] == '对手瞄准中' and w18['remoteAim']['age'] < 1500, (w18['hint'], w18['turn'], w18['remoteAim']))

        # ---------------- 8) 暂停/断线遮罩期间不展示过期瞄准 ----------------
        watcher.evaluate("()=>{const g=window.__PROPOOL__.game;g._onlinePaused=true;}")
        watcher.wait_for_timeout(120)
        w19 = st(watcher)
        check('暂停/重连遮罩期间不渲染对手瞄准', w19['aim']['visible'] is False and w19['aim']['isOpponent'] is False, w19['aim'])
        watcher.evaluate("()=>{const g=window.__PROPOOL__.game;g._onlinePaused=false;}")
        watcher.wait_for_timeout(120)
        w20 = st(watcher)
        check('恢复后重新显示对手瞄准', w20['aim']['visible'] is True and w20['aim']['isOpponent'] is True, w20['aim'])

        check('全程零 JS 报错与控制台异常', len(ERRS) == 0, ERRS)
        browser.close()
finally:
    pool.close()

print(f'SUMMARY PASS={len(PASSES)} FAIL={len(FAILS)}')
if FAILS:
    print('FAILED:', FAILS)
    sys.exit(1)
