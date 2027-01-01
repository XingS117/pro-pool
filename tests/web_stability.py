"""Release blockers from b17e994: actual standalone pages, independent contexts and real local WS."""
from contextlib import contextmanager
from playwright.sync_api import sync_playwright
from pool_local import LocalPool, activate, finish_game

errors = []


def boot(ctx, server, replace=False):
    p = ctx.new_page()
    p.set_default_timeout(12000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text) if m.type=='error' and m.text.startswith(('[listener]', 'update error', 'render error')) else None)
    p.add_init_script(f"window.__POOL_WS_URL__='ws://127.0.0.1:{server.port}'")
    if replace:
        p.evaluate('url => location.replace(url)', server.url)
        p.wait_for_url(server.url)
    else:
        p.goto(server.url)
    p.wait_for_function('() => !!window.__PROPOOL__')
    p.evaluate('''() => {
      window.G=__PROPOOL__.game; window.msgs=[]; window.turns=0; window.results=0;
      Pool.Net.on('message', m => msgs.push(m.type)); G.on('matchOver', () => results++);
      const a=__PROPOOL__.audio, real=a.turnSwitch;
      a.turnSwitch=function(){ turns++; real.apply(this,arguments); };
    }''')
    return p


@contextmanager
def room(browser, server, guest=None):
    contexts = [engine.new_context(viewport={'width':1320,'height':850}) for engine in (browser, guest or browser)]
    try:
        a,b = [boot(ctx, server) for ctx in contexts]
        for p in (a,b):
            activate(p,'[data-action="online"]',False)
            p.wait_for_selector('#screen-online.active')
        activate(a,'#online-create',False)
        a.wait_for_function('() => Pool.Net.state.roomCode.length===4')
        b.fill('#online-code', a.evaluate('() => Pool.Net.state.roomCode'))
        activate(b,'#online-join-btn',False)
        for i,p in enumerate((a,b)):
            p.wait_for_function('i => G.phase==="aim" && G.onlineSeat===i && !!G.onlineMatchId', arg=i)
        yield a, b
    finally:
        for ctx in contexts:
            ctx.close()


def same_board(a,b,shots):
    for page in (a,b):
        page.wait_for_function('n => G.shots===n && G.phase==="aim" && !G._onlinePaused && !G._awaitingSync && G.world.allStopped()',arg=shots,timeout=25000)
    state = '''()=>{const s=G.exportState(); delete s.ballInHand;delete s.ballReAdjust;return s}'''
    assert a.evaluate(state)==b.evaluate(state), 'board / rule state mismatch'
    assert sum(p.evaluate('()=>G.isHumanTurn()') for p in (a,b))==1


def test_online(browser, server):
    with room(browser,server) as (a,b):
        b.evaluate("()=>G.cue=G.findCue('dragon')")
        assert a.evaluate('()=>{G.aimAngle=-.038;return G.shoot(.92/1.26,0,-.35/1.24)}')
        b.wait_for_function("()=>msgs.includes('opponent_shot')")
        assert a.evaluate('()=>G.shotCtx.power')==b.evaluate('()=>G.shotCtx.power')
        same_board(a,b,1)
        b.wait_for_timeout(550)
        for page in (a,b):
            assert page.evaluate("()=>!results && !G.matchResult && !G.save.coins && !document.querySelector('#screen-result.active') && G.activePlayer===1")
        winner=finish_game(a,b)
        assert winner==1
        for i,p in enumerate((a,b)):
            assert p.evaluate('()=>results')==1
            assert p.evaluate("()=>JSON.parse(localStorage.propool_save_v1).coins")== (60 if i==winner else 0)
        print('PASS different cues, no early reward, real eight and one confirmed reward')
    with room(browser, server) as (a,b):
        assert a.evaluate('()=>G.shoot(1,0,.1)')
        b.wait_for_function("()=>G.phase==='shooting'")
        a.evaluate('()=>Pool.Net.drop()')
        a.wait_for_function("()=>msgs.includes('resume')")
        same_board(a,b,1)
        assert a.evaluate('()=>G.shotsByPlayer[0]===1')
        actor = a if a.evaluate('()=>G.isHumanTurn()') else b
        assert actor.evaluate('''()=>{
            if (G.ballInHand){const pos=G.findSafeSpot(.32,.25); G.placeCueAt(pos.x,pos.y)}
            return G.canShoot() && G.shoot(.12,0,0);
        }''')
        same_board(a,b,2)
        print('PASS shooter drops mid-roll, exact one-shot settlement and next shot')
    with room(browser, server) as (a,b):
        for p in (a,b):
            p.evaluate('()=>Pool.Net.drop()')
        for p in (a,b):
            p.wait_for_function("()=>msgs.includes('resume')")
        same_board(a,b,0)
        assert all(p.evaluate('()=>!results && !G.matchResult') for p in (a,b))
        assert a.evaluate('()=>G.canShoot()')
        print('PASS both disconnected and resumed without loss')
    with room(browser, server) as (a,b):
        a.click('#btn-pause')
        b.wait_for_selector('#pause-mask:not([hidden])')
        b.evaluate('''()=>{Object.defineProperty(document,'hidden',{value:true, configurable:true});document.dispatchEvent(new Event('visibilitychange'))}''')
        for page in (a,b):
            page.wait_for_function('()=>!!G.matchResult')
            assert page.evaluate('()=>G.matchResult.winner===1 && results===1')
        assert b.evaluate('()=>G.save.coins')==60
        print('PASS passive backgrounding preserves original pause owner')
    with room(browser, server) as (a,b):
        assert a.evaluate('()=>G.shoot(.06,0,0)')
        same_board(a,b,1)
        assert b.evaluate('()=>G.ballInHand && G.kitchenOnly')
        x,y=b.evaluate('''()=>{const p=__PROPOOL__.renderer.worldToScreen(.38,.36),r=document.querySelector('canvas#game-canvas').getBoundingClientRect();return [p.x+r.left,p.y+r.top]}''')
        b.mouse.click(x,y)
        a.wait_for_function("()=>msgs.includes('cue_placed')")
        same_board(a,b,1)
        assert a.evaluate("()=>Math.abs(G.world.getBall('cue').x-.38)<.002 && !G.breakFoulChoice")
        before=[p.evaluate('()=>turns') for p in (a,b)]
        for p in (a,b):
            p.wait_for_function("()=>msgs.includes('turn_timeout')")
            assert p.evaluate('()=>!G.breakFoulChoice && !G.kitchenOnly && !G.ballReAdjust && G.freeBallSeat===-1 && G.activePlayer===0')
        assert [p.evaluate('()=>turns') for p in (a,b)]==[v+1 for v in before]
        print('PASS real cue placement, timeout clears choices, one switch sound')
    with room(browser, server) as (a,b):
        assert a.evaluate('()=>G.shoot(.06,0,0)')
        same_board(a,b,1)
        b.click('#btn-break-rebreak')
        a.wait_for_function('()=>G.breakShot && !G.breakFoulChoice')
        same_board(a,b,1)
        assert b.evaluate('()=>G.canShoot() && !G.ballInHand && G.freeBallSeat===-1 && !G.kitchenOnly')
        assert b.evaluate('()=>{G.aimAngle=Math.PI+.01;return G.shoot(.08,0,0)}')
        same_board(a,b,2)
        print('PASS synchronized rebreak, next turn and fine aim across pi')
    with room(browser, server) as (a,b):
        a.wait_for_function('()=>G.deadlineAt-Date.now()<550')
        b.evaluate('()=>Pool.Net.drop()')
        a.wait_for_function('()=>G._onlinePaused')
        a.wait_for_function("()=>msgs.includes('opponent_reconnected')")
        assert a.evaluate("()=>!msgs.includes('turn_timeout') && G.canShoot()")
        a.wait_for_function("()=>msgs.includes('turn_timeout')", timeout=2000)
        assert b.evaluate('()=>G.canShoot()')
        print('PASS waiting for reconnect freezes remaining time and resumes it')
    with room(browser,server) as (a,b):
        # Simulate a stale version after a delayed input. No local result is allowed to survive rejection.
        assert a.evaluate('''()=>{const send=Pool.Net.sendShot;Pool.Net.sendShot=p=>send({...p,version:p.version-1});return G.shoot(.6,0,0)}''')
        a.wait_for_function("()=>msgs.includes('error')")
        same_board(a,b,0)
        assert a.evaluate('()=>G.canShoot() && !results')
        assert a.evaluate('()=>{Pool.Net.sendShot=()=>false;return !G.shoot(.7,0,0) && G.shots===0}')
        a.wait_for_function("()=>msgs.includes('resume')")
        same_board(a,b,0)
        print('PASS rejected and unsent shots restore the last stable board')


def test_reopened_tab(browser, guest, server):
    # Closing a real page may send visibilitychange (Firefox) before socket close.
    # Unlike a transport drop, the original pause must remain actionable after rejoining.
    with room(browser, server, guest) as (a,b):
        b.evaluate("()=>G.cue=G.findCue('dragon')")
        assert a.evaluate('()=>{G.aimAngle=-.038;return G.shoot(.92/1.26,0,-.35/1.24)}')
        same_board(a,b,1)
        for page in (a,b):
            assert page.evaluate('()=>G.activePlayer===1 && !results && !G.matchResult && G.save.coins===0')
        match_id=b.evaluate('()=>G.onlineMatchId')
        assert b.evaluate('()=>G.shoot(.85,0,-.1)')
        a.wait_for_function("()=>G.phase==='shooting'")
        ctx=b.context
        b.close()
        a.wait_for_function("()=>msgs.includes('opponent_disconnected') && G._onlinePaused")
        b=boot(ctx,server)
        activate(b,'[data-action="online"]',False)
        b.wait_for_function("()=>msgs.includes('resume')")
        assert b.evaluate('()=>G.onlineMatchId')==match_id
        if b.evaluate('()=>G.paused'):
            a.wait_for_selector('#pause-mask:not([hidden])')
            activate(b,'#screen-pause [data-action="resume"]',False)
        same_board(a,b,2)
        assert b.evaluate('()=>G.shotsByPlayer[1]===1')
        winner=finish_game(a,b)
        for i,page in enumerate((a,b)):
            assert page.evaluate('()=>results')==1
            assert page.evaluate('()=>JSON.parse(localStorage.propool_save_v1).coins')==(60 if i==winner else 0)
        print('PASS Chromium +',guest.browser_type.name,'close shooter tab, rejoin, settle and reward once')


def test_local(browser,server):
    ctx=browser.new_context()
    a,b=boot(ctx,server),boot(ctx,server)
    a.evaluate("()=>{G.startLevel('l1');G.shots=1;G.finishLevel(true)}")
    a.wait_for_function('()=>!!G.levelResult')
    b.keyboard.press('m')
    a.wait_for_function('()=>JSON.parse(localStorage.propool_save_v1).settings.sound===false')
    stored=a.evaluate('()=>JSON.parse(localStorage.propool_save_v1)')
    assert (stored['coins'],stored['cleared']['l1'],stored['stars']['l1'])==(80,True,3),stored
    for p in (a,b):
        p.evaluate("()=>{G.startLevel('l2');G.shots=1;G.finishLevel(true)}")
    for p in (a,b):
        p.wait_for_function('()=>!!G.levelResult')
    assert sum(p.evaluate('()=>G.levelResult.firstClear') for p in (a,b))==1
    reward=a.evaluate('()=>G.level.rewardCoins')
    assert a.evaluate('()=>JSON.parse(localStorage.propool_save_v1).coins')==80+reward+round(.3*reward)
    ctx.close()
    print('PASS multi-tab save, preference and first-clear rewards')
    ctx=browser.new_context()
    p=boot(ctx,server,True)
    assert p.evaluate('()=>history.length')==1
    p.click('[data-action="pvp"]')
    p.keyboard.down('Space');p.mouse.click(15,15)
    assert p.evaluate('()=>G.charging && !G.shots')
    p.keyboard.up('Space')
    assert p.evaluate('()=>G.shots===1')
    p.evaluate('()=>history.back()'); p.click('#btn-exit-leave')
    p.wait_for_selector('#screen-menu.active');p.click('[data-action="pvp"]')
    assert p.evaluate('()=>G.canShoot()')
    ctx.close()
    print('PASS independent keyboard/pointer charge and direct-entry back navigation')


if __name__ == '__main__':
    server=LocalPool(turn_ms=3200,pause_ms=2000,tick_ms=25)
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            test_local(browser,server)
            test_online(browser,server)
            # Use normal clocks: starting another browser and reopening a page is not a turn-clock test.
            real_clock=LocalPool(disconnect_s=60,pause_ms=180000)
            try:
                for engine in (pw.firefox,pw.webkit):
                    guest=engine.launch()
                    try:
                        test_reopened_tab(browser,guest,real_clock)
                    finally:
                        guest.close()
            finally:
                real_clock.close()
            browser.close()
        assert not errors, errors
    finally:
        server.close()
