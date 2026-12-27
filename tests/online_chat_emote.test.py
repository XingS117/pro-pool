# -*- coding: utf-8 -*-
"""全模式多轮用户模拟验收（单人AI / 本地PVP触控 / 关卡 / 商店双分页 / 在线多局+重连+再来一局+聊天表情）。"""
from pool_local import LocalPool, finish_game
import time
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


def boot(ctx, coins=900):
    g = ctx.new_page()
    g.add_init_script(f"""
      window.__POOL_WS_URL__ = 'ws://127.0.0.1:{PORT_WS}';
      try {{
        var s = JSON.parse(localStorage.getItem('propool_save_v1') || '{{}}');
        if (typeof s.coins !== 'number') s.coins = {coins};
        localStorage.setItem('propool_save_v1', JSON.stringify(s));
      }} catch (e) {{}}
    """)
    g.on('pageerror', lambda e: ERRS.append('pageerror:' + str(e)[:160]))
    g.on('console', lambda m: ERRS.append('console:' + m.text[:160]) if m.type == 'error' else None)
    g.goto(URL, wait_until='load')
    for _ in range(100):
        if g.evaluate('()=>!!window.__PROPOOL__'):
            return g
        g.wait_for_timeout(100)
    raise RuntimeError('boot failed')


def wait_settled(page, timeout_ms=20000):
    page.wait_for_function("()=>{const G=window.__PROPOOL__&&window.__PROPOOL__.game;return G&&G.phase!=='shooting';}", timeout=timeout_ms)
    page.wait_for_timeout(200)


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx_pc = browser.new_context(viewport={'width': 1280, 'height': 800})
        ctx_mob = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)

        A = boot(ctx_pc, coins=900)
        B = boot(ctx_mob, coins=800)

        # ---------------- 轮次 1：商店双分页 + 购买确认弹窗（确认/取消）+ 持久化 ----------------
        A.click('[data-action="shop"]')
        A.wait_for_timeout(200)
        check('商店默认显示球杆装备分页', A.locator('#shop-grid [data-cue-id]').count() >= 5)
        # 球杆购买弹窗：点取消不扣钱，点确认才扣款解锁
        A.click('[data-cue-id="maple"][data-cue-action="buy"]')
        A.wait_for_selector('#screen-shop-confirm.active')
        check('点击购买球杆弹出确认窗且未扣金币', A.evaluate("()=>window.__PROPOOL__.save.coins") == 900)
        A.click('#btn-shop-confirm-cancel')
        A.wait_for_timeout(120)
        check('球杆确认窗点取消不购买不扣币', A.evaluate("()=>window.__PROPOOL__.save.coins") == 900 and not A.evaluate("()=>window.__PROPOOL__.game.isCueOwned('maple')"))
        A.click('[data-shop-tab="emotes"]')
        A.wait_for_timeout(200)
        emote_cards = A.locator('#shop-grid .shop-card').count()
        check('商店互动表情分页渲染8个表情', emote_cards == 8, emote_cards)
        # 表情购买弹窗：取消不扣钱，确认才购买
        A.click('[data-emote-shop-buy="tsundere"]')
        A.wait_for_selector('#screen-shop-confirm.active')
        A.click('#btn-shop-confirm-cancel')
        A.wait_for_timeout(120)
        check('表情确认窗点取消不扣金币', A.evaluate("()=>window.__PROPOOL__.save.coins") == 900 and 'tsundere' not in A.evaluate("()=>window.__PROPOOL__.save.unlockedEmotes"))
        A.click('[data-emote-shop-buy="tsundere"]')
        A.wait_for_selector('#screen-shop-confirm.active')
        A.click('#btn-shop-confirm-ok')
        A.wait_for_timeout(200)
        A.click('[data-emote-shop-buy="flower"]')
        A.wait_for_selector('#screen-shop-confirm.active')
        A.click('#btn-shop-confirm-ok')
        A.wait_for_timeout(200)
        coins_after_shop = A.evaluate("()=>window.__PROPOOL__.save.coins")
        check('商店确认购买傲娇(100)+鲜花(300)扣400金币', coins_after_shop == 500, coins_after_shop)
        A.screenshot(path=os.path.join(SCRATCH, 'verify_shop_emotes.png'))
        # 刷新页面验证持久化
        A.reload(wait_until='load')
        A.wait_for_function('()=>!!window.__PROPOOL__')
        persisted = A.evaluate("()=>({coins:window.__PROPOOL__.save.coins, emotes:window.__PROPOOL__.save.unlockedEmotes})")
        check('刷新后金币与已解锁表情持久化', persisted['coins'] == 500 and 'tsundere' in persisted['emotes'] and 'flower' in persisted['emotes'], persisted)
        # 补测球杆确认购买（先补足 600 金币再确认买下 maple）
        A.evaluate("()=>{const s=window.__PROPOOL__.save;s.coins=650;localStorage.setItem('propool_save_v1',JSON.stringify(s));}")
        A.reload(wait_until='load')
        A.wait_for_function('()=>!!window.__PROPOOL__')
        A.click('[data-action="shop"]')
        A.wait_for_timeout(200)
        A.click('[data-cue-id="maple"][data-cue-action="buy"]')
        A.wait_for_selector('#screen-shop-confirm.active')
        A.click('#btn-shop-confirm-ok')
        A.wait_for_timeout(200)
        cue_bought = A.evaluate("()=>({coins:window.__PROPOOL__.save.coins, owned:window.__PROPOOL__.game.isCueOwned('maple'), eq:window.__PROPOOL__.save.equipped})")
        check('球杆确认窗点确认成功购买并装备', cue_bought['coins'] == 50 and cue_bought['owned'] and cue_bought['eq'] == 'maple', cue_bought)
        A.click('#screen-shop [data-action="back"]')
        A.wait_for_timeout(150)

        # ---------------- 轮次 2：单人AI开局击球 + 关卡摆球出杆 ----------------
        A.click('[data-action="solo"]')
        A.wait_for_timeout(150)
        A.click('#btn-start-solo')
        A.wait_for_timeout(400)
        solo_chat_visible = A.evaluate("()=>getComputedStyle(document.getElementById('btn-chat')).display !== 'none'")
        check('单人模式隐藏聊天入口', not solo_chat_visible)
        A.evaluate("()=>{window.__PROPOOL__.game.shoot(0.65,0,0);}")
        wait_settled(A)
        check('单人模式出杆正常结算', A.evaluate("()=>window.__PROPOOL__.game.shots >= 1"))
        A.click('#btn-pause')
        A.wait_for_timeout(150)
        A.click('#screen-pause [data-action="quit"]')
        A.wait_for_timeout(250)

        # 关卡模式 l1
        A.click('[data-action="levels"]')
        A.wait_for_timeout(200)
        A.click('[data-level-id="l1"]')
        A.wait_for_timeout(400)
        check('关卡模式隐藏聊天入口', A.evaluate("()=>getComputedStyle(document.getElementById('btn-chat')).display === 'none'"))
        A.evaluate("()=>{const G=window.__PROPOOL__.game;if(G.ballInHand)G.placeCueAt(0.7,0.635);G.shoot(0.5,0,0);}")
        wait_settled(A)
        A.click('#btn-pause')
        A.wait_for_timeout(150)
        A.click('#screen-pause [data-action="quit"]')
        A.wait_for_timeout(250)

        # ---------------- 轮次 3：手机竖屏本地 PVP 触控力度条真实出杆 ----------------
        B.click('[data-action="pvp"]')
        B.wait_for_timeout(400)
        check('手机PVP模式隐藏聊天角标', B.evaluate("()=>{const el=document.getElementById('avatar-chat-badge');return !el||getComputedStyle(el).display==='none';}"))
        tr = B.evaluate("()=>{const r=document.getElementById('power-track').getBoundingClientRect();return {x:r.left+r.width/2,y1:r.top+12,y2:r.top+r.height*0.6};}")
        B.mouse.move(tr['x'], tr['y1'])
        B.mouse.down()
        B.mouse.move(tr['x'], tr['y2'], steps=6)
        B.mouse.up()
        wait_settled(B)
        check('手机竖屏力度条滑动出杆成功', B.evaluate("()=>window.__PROPOOL__.game.shots >= 1"))
        B.click('#btn-pause')
        B.wait_for_timeout(150)
        B.click('#screen-pause [data-action="quit"]')
        B.wait_for_timeout(250)

        # ---------------- 轮次 4：在线对战 第1局（建房+实杆+聊天+飞掷+暂停+重连+结算） ----------------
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
        A.wait_for_timeout(1400)

        pc_btn_box = A.evaluate("()=>{const r=document.getElementById('btn-chat').getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,top:r.top,right:r.right}}")
        check('桌面端聊天按钮可见', pc_btn_box['w'] >= 24 and pc_btn_box['h'] >= 24, pc_btn_box)

        mob_badge = B.evaluate("""()=>{
          const b=document.getElementById('avatar-chat-badge').getBoundingClientRect();
          const bs=getComputedStyle(document.getElementById('avatar-chat-badge'));
          const av=document.getElementById('avatar-0').getBoundingClientRect();
          const cardIdle=document.getElementById('player-card-0').classList.contains('is-idle');
          const btn=getComputedStyle(document.getElementById('btn-chat')).display;
          const tools=[...document.querySelectorAll('.hud-tools .icon-btn')].slice(0,4).map(el=>{
            const r=el.getBoundingClientRect(); return {id:el.id,top:r.top,right:r.right,w:r.width};
          });
          return {w:b.width,h:b.height,bg:bs.backgroundColor,opacity:bs.opacity,cardIdle,bRight:b.right,avRight:av.right,btnDisplay:btn,tools};
        }""")
        check('手机端非击球态头像右上角纯气泡图标亮白且无外圈',
              mob_badge['btnDisplay'] == 'none' and 12 <= mob_badge['w'] <= 15 and mob_badge['bg'] == 'rgba(0, 0, 0, 0)' and mob_badge['opacity'] == '1' and mob_badge['cardIdle'] and mob_badge['bRight'] >= mob_badge['avRight'] - 2,
              mob_badge)
        B.screenshot(path=os.path.join(SCRATCH, 'verify_mob_idle_badge.png'))
        check('手机端右栏4个功能按钮未移位',
              all(t['w'] >= 36 and t['right'] > 370 for t in mob_badge['tools']),
              mob_badge['tools'])

        # 真实在线开球出杆同步（A 先手）
        A.evaluate("()=>{window.__PROPOOL__.game.shoot(0.68,0,0);}")
        wait_settled(A)
        wait_settled(B)
        sync_ab = (A.evaluate("()=>window.__PROPOOL__.game.shots"), B.evaluate("()=>window.__PROPOOL__.game.shots"))
        check('在线第1杆物理同步一致', sync_ab[0] == 1 and sync_ab[1] == 1, sync_ab)

        # 快捷键 C + 真实鼠标点击输入框打字 + XSS + 屏蔽Space/G + Esc
        A.keyboard.press('c')
        A.wait_for_timeout(150)
        check('快捷键C打开桌面聊天面板', not A.evaluate("()=>document.getElementById('chat-panel').hidden"))
        guide_before = A.evaluate("()=>window.__PROPOOL__.game.guideEnabled")
        A.click('#chat-input')
        A.wait_for_timeout(80)
        check('桌面端真实点击聊天输入框成功获得焦点', A.evaluate("()=>document.activeElement && document.activeElement.id === 'chat-input'"))
        A.keyboard.type('<img src=x onerror=alert(1)> 好球 g ')
        A.keyboard.press('Space')
        A.keyboard.press('g')
        A.wait_for_timeout(100)
        check('输入框聚焦时屏蔽Space和G快捷键', guide_before == A.evaluate("()=>window.__PROPOOL__.game.guideEnabled") and not A.evaluate("()=>window.__PROPOOL__.game.charging"))
        A.click('#chat-send-btn')
        A.wait_for_timeout(450)
        check('桌面端发送文字后自动收起聊天面板', A.evaluate("()=>document.getElementById('chat-panel').hidden"))

        b_bubble = B.evaluate("""()=>{
          const b=document.getElementById('chat-bubble-1');
          const badge=document.getElementById('avatar-chat-badge');
          return {hidden:b.hidden, text:b.textContent, hasImg:b.querySelectorAll('img').length, unread:badge.classList.contains('has-unread')};
        }""")
        check('对手收到文字气泡且XSS安全渲染并触发未读红点',
              not b_bubble['hidden'] and '<img' in b_bubble['text'] and b_bubble['hasImg'] == 0 and b_bubble['unread'],
              b_bubble)
        A.screenshot(path=os.path.join(SCRATCH, 'verify_pc_chat.png'))

        # 重新打开再按 Esc 优先关闭面板而非暂停
        A.keyboard.press('c')
        A.wait_for_timeout(120)
        A.keyboard.press('Escape')
        A.wait_for_timeout(150)
        check('Esc优先关闭聊天面板而不弹暂停',
              A.evaluate("()=>document.getElementById('chat-panel').hidden") and not A.evaluate("()=>document.getElementById('screen-pause').classList.contains('active')"))

        # 手机端非全屏短视口（390x660 与 390x600）检查右侧6个控件两两互不遮挡
        for vh in (660, 600, 844):
            B.set_viewport_size({'width': 390, 'height': vh})
            B.wait_for_timeout(250)
            rail = B.evaluate("""()=>{
              const ids=['btn-guide','btn-sound','btn-spin','power-block','btn-fullscreen','btn-pause'];
              const boxes=ids.map(id=>{const r=document.getElementById(id).getBoundingClientRect();return {id,top:Math.round(r.top),bottom:Math.round(r.bottom)};});
              const gaps=[];
              for(let i=0;i<boxes.length-1;i++) gaps.push({pair:boxes[i].id+'->'+boxes[i+1].id,gap:boxes[i+1].top-boxes[i].bottom});
              return {vh:window.innerHeight,boxes,gaps};
            }""")
            check(f'手机竖屏({vh}px高)右侧按钮与击球点互不遮挡',
                  all(g['gap'] >= 4 for g in rail['gaps']) and rail['boxes'][-1]['bottom'] <= vh - 4,
                  rail)
            if vh == 620 or vh == 600:
                B.screenshot(path=os.path.join(SCRATCH, 'verify_mob_nonfullscreen_600.png'))

        # 手机端点击头像打开面板 + 真实触控点击输入框打字发送(发完自动收起) + 局内购买臭鸡蛋 + 飞掷
        B.click('#avatar-0')
        B.wait_for_timeout(200)
        mob_panel = B.evaluate("""()=>{
          const p=document.getElementById('chat-panel');
          const r=p.getBoundingClientRect();
          const badge=document.getElementById('avatar-chat-badge');
          return {hidden:p.hidden, top:r.top, bottom:r.bottom, unread:badge.classList.contains('has-unread')};
        }""")
        check('手机端点击头像打开面板且清除未读点(顶栏下方不挡软键盘)',
              not mob_panel['hidden'] and 40 <= mob_panel['top'] <= 80 and mob_panel['bottom'] < 420 and not mob_panel['unread'],
              mob_panel)
        B.locator('#chat-input').tap()
        B.wait_for_timeout(100)
        check('手机端真实点击聊天输入框成功获得焦点', B.evaluate("()=>document.activeElement && document.activeElement.id === 'chat-input'"))
        B.keyboard.type('手机也能打字啦')
        B.wait_for_timeout(80)
        B.tap('#chat-send-btn')
        B.wait_for_timeout(450)
        check('手机端发送文字后自动收起面板且对方收到',
              B.evaluate("()=>document.getElementById('chat-panel').hidden") and '手机也能打字啦' in A.evaluate("()=>document.getElementById('chat-bubble-1').textContent"))
        B.screenshot(path=os.path.join(SCRATCH, 'verify_mob_panel.png'))

        B.click('#avatar-0')
        B.wait_for_timeout(150)

        B.click('[data-emote-id="egg"]')
        B.wait_for_timeout(150)
        ub_h = B.evaluate("()=>Math.round(document.getElementById('chat-unlock-bar').getBoundingClientRect().height)")
        check('局内点击未解锁表情弹出紧凑单行确认条(高度<=38px)',
              not B.evaluate("()=>document.getElementById('chat-unlock-bar').hidden") and 24 <= ub_h <= 38,
              ub_h)
        B.screenshot(path=os.path.join(SCRATCH, 'verify_unlock_bar.png'))
        B.click('#chat-unlock-confirm')
        B.wait_for_timeout(200)
        check('局内确认购买臭鸡蛋扣400金币', B.evaluate("()=>window.__PROPOOL__.save.coins") == 400)

        B.click('[data-emote-id="egg"]')
        B.wait_for_timeout(150)
        check('点击已解锁表情后自动收起面板', B.evaluate("()=>document.getElementById('chat-panel').hidden"))
        A.wait_for_timeout(180)
        has_fx = A.evaluate("""()=>({
          bubbleVisible: !document.getElementById('chat-bubble-1').hidden,
          bubbleText: document.getElementById('chat-bubble-1').textContent,
          fxCount: document.querySelectorAll('#chat-fx-layer .chat-throw-proj, #chat-fx-layer .chat-impact-burst').length
        })""")
        check('桌面端收到臭鸡蛋飞掷动效与短文案气泡',
              has_fx['bubbleVisible'] and '接招' in has_fx['bubbleText'] and has_fx['fxCount'] >= 1,
              has_fx)
        A.wait_for_timeout(350)
        A.screenshot(path=os.path.join(SCRATCH, 'verify_pc_egg_impact.png'))

        # 暂停触发时对方打开着面板也能自动关闭，再强制恢复
        B.click('#avatar-0')
        B.wait_for_timeout(150)
        A.click('#btn-pause')
        A.wait_for_timeout(350)
        check('对方暂停时己方打开的聊天面板自动关闭', B.evaluate("()=>document.getElementById('chat-panel').hidden"))
        B.click('#pause-resume-btn')
        B.wait_for_timeout(450)
        check('强制恢复后双方解除暂停遮罩', not A.evaluate("()=>window.__PROPOOL__.game.paused") and B.evaluate("()=>document.getElementById('pause-mask').hidden"))

        # 断线自动重连后互动聊天依旧可用
        B.evaluate("()=>{window.Pool.Net.drop();}")
        A.wait_for_timeout(1600)
        B.wait_for_timeout(1000)
        A.evaluate("()=>{window.__PROPOOL__.game.finishMatch && 1;}")  # noop sanity
        A.keyboard.press('c')
        A.wait_for_timeout(150)
        A.fill('#chat-input', '重连后继续打！')
        A.click('#chat-send-btn')
        A.wait_for_timeout(500)
        check('断线重连后双方文字广播正常', '重连后继续打' in B.evaluate("()=>document.getElementById('chat-bubble-1').textContent"))
        check('断线重连后发送文字也自动收起面板', A.evaluate("()=>document.getElementById('chat-panel').hidden"))

        # 屏蔽开关测试
        A.click('#btn-chat')
        A.wait_for_timeout(150)
        A.click('#chat-mute-btn')
        A.wait_for_timeout(150)
        A.click('#chat-close-btn')
        A.evaluate("()=>{document.getElementById('chat-bubble-1').hidden=true;}")
        A.wait_for_timeout(1300)
        B.click('#avatar-0')
        B.wait_for_timeout(100)
        B.fill('#chat-input', '这句应该被屏蔽')
        B.click('#chat-send-btn')
        A.wait_for_timeout(450)
        check('屏蔽对方后不再弹出对方气泡', A.evaluate("()=>document.getElementById('chat-bubble-1').hidden"))
        # 恢复屏蔽开关
        A.click('#btn-chat')
        A.wait_for_timeout(100)
        A.click('#chat-mute-btn')
        A.wait_for_timeout(100)
        A.click('#chat-close-btn')

        # ---------------- 轮次 5：终局结算 + 再来一局（第2局）清理与继续互动 ----------------
        finish_game(A, B)
        A.wait_for_timeout(850)
        B.wait_for_timeout(850)
        check('双方进入结算弹窗', A.evaluate("()=>document.getElementById('screen-result').classList.contains('active')") and B.evaluate("()=>document.getElementById('screen-result').classList.contains('active')"))
        A.click('#result-actions [data-action="rematch"]')
        B.wait_for_timeout(400)
        B.click('#result-actions [data-action="rematch"]')
        A.wait_for_timeout(900)
        B.wait_for_timeout(900)
        check('再来一局开新局且清理旧气泡与历史',
              A.evaluate("()=>window.__PROPOOL__.game.shots===0 && document.getElementById('chat-bubble-0').hidden && document.getElementById('chat-history').textContent.includes('暂无互动记录')"))

        # 第2局双方送鲜花
        A.keyboard.press('c')
        A.wait_for_timeout(150)
        A.click('[data-emote-id="flower"]')
        B.wait_for_timeout(500)
        check('第2局桌面端向手机端送鲜花动效正常', '漂亮' in B.evaluate("()=>document.getElementById('chat-bubble-1').textContent"))

        # ---------------- 轮次 6：手机横屏(844x390)下面板不溢出视口 ----------------
        B.set_viewport_size({'width': 844, 'height': 390})
        B.wait_for_timeout(300)
        B.click('#btn-chat')
        B.wait_for_timeout(200)
        land_box = B.evaluate("()=>{const r=document.getElementById('chat-panel').getBoundingClientRect();return {top:r.top,bottom:r.bottom,vh:window.innerHeight};}")
        check('手机横屏下聊天面板不溢出屏幕高度', land_box['bottom'] <= land_box['vh'], land_box)

        check('全程零 JS 报错与控制台异常', len(ERRS) == 0, ERRS)
        browser.close()
finally:
    pool.close()

print(f'SUMMARY PASS={len(PASSES)} FAIL={len(FAILS)}')
if FAILS:
    print('FAILED:', FAILS)
    sys.exit(1)
