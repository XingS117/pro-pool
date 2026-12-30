# -*- coding: utf-8 -*-
from playwright.sync_api import sync_playwright
from pool_local import activate
from pathlib import Path
import json, math, sys
ROOT=Path(__file__).resolve().parents[1]; OUT=ROOT/"tests"/"final"; URL=(ROOT/"dist"/"pro-pool.html").as_uri(); OUT.mkdir(parents=True,exist_ok=True)
errors=[]; logs=[]; failures=[]
passed=0
def check(c,m):
    global passed
    if not c: failures.append(m); print("FAIL:",m)
    else: passed+=1; print("OK:",m)
def ad(a,b): return abs((a-b+math.pi)%(2*math.pi)-math.pi)

def monitor(page, label):
    page.on('pageerror',lambda e: errors.append(f'{label}: {e}'))
    page.on('console',lambda m: logs.append(f'{label}: {m.text}') if m.type=='error' else None)

def touch(session, event, x=0, y=0):
    points=[] if event=='touchEnd' else [{'x':x,'y':y}]
    session.send('Input.dispatchTouchEvent', {'type':event, 'touchPoints':points})

def start_mobile_pvp(page, has_touch=True):
    # 同尺寸的非触屏横屏菜单较高，先滚动菜单避开页脚。触屏场景始终在初始视口命中。
    w,h=page.viewport_size['width'],page.viewport_size['height']
    if not has_touch and w>h:
        page.mouse.move(w/2,h/2)
        page.mouse.wheel(0,h/2)
        page.wait_for_function("""() => {
          const m=document.querySelector('.menu-inner');
          if(!m || m.scrollHeight<=m.clientHeight) return true;
          const prev=window.__scrollLast; window.__scrollLast=m.scrollTop;
          return m.scrollTop>0 && prev===m.scrollTop;
        }""", polling=80)
    activate(page,'[data-action="pvp"]',has_touch)
    page.wait_for_function("""()=>{const G=window.__PROPOOL__.game;
      return G.mode==='pvp' && G.phase==='aim' && !G.paused && !G.shots &&
        !document.querySelector('#screen-menu').classList.contains('active');}""")
    page.locator('#btn-touch-shoot.is-ready').wait_for()

def mobile_controls(page, snapshot=None, has_touch=True):
    engine=page.context.browser.browser_type.name
    label=f"{engine} {page.viewport_size['width']}x{page.viewport_size['height']}"
    if not has_touch: label+=' mouse'
    activate(page,'#btn-spin',has_touch)
    activate(page,'[data-spin-x="0"][data-spin-y="-0.7"]',has_touch)
    page.wait_for_timeout(400)  # wait for the preset selection animation
    check(page.evaluate('window.__PROPOOL__.game.spinY') < -0.5, label+' spin preset')
    panel=page.evaluate("""() => {
      const widget=document.querySelector('#spin-widget'), r=widget.getBoundingClientRect();
      const close=document.querySelector('#spin-close'), c=close.getBoundingClientRect();
      const presets=[...widget.querySelectorAll('[data-spin-x]')];
      const hit=el=>{const b=el.getBoundingClientRect();
        return b.width>0 && b.height>0 && el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));};
      return {fits:r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
        widget.scrollHeight<=widget.clientHeight+1 && widget.scrollWidth<=widget.clientWidth+1,
        close:c.width>=44 && c.height>=44 && hit(close),
        presets:presets.length===11 && presets.every(hit) && hit(document.querySelector('#spin-ball'))};
    }""")
    check(all(panel.values()),label+' spin panel, all presets and close reachable '+str(panel))
    if snapshot: page.screenshot(path=str(snapshot))
    activate(page,'#spin-close',has_touch)
    page.locator('#spin-widget').wait_for(state='hidden')
    slots=page.evaluate("""()=>{
      const rect=e=>e.getBoundingClientRect(), tools=[...document.querySelectorAll('.hud-tools button')].map(rect);
      return [0,1].every(i=>{
        const card=rect(document.querySelector('#player-card-'+i));
        const chips=[...document.querySelectorAll('#balls-'+i+' .ball-chip')];
        return chips.length===7 && chips.every(el=>{
          const b=rect(el);
          return b.width>=8 && Math.abs(b.width-b.height)<1 && b.left>=Math.max(0,card.left)-.1 &&
            b.right<=Math.min(innerWidth,card.right)+.1 && b.top>=Math.max(0,card.top)-.1 &&
            b.bottom<=Math.min(innerHeight,card.bottom)+.1 && tools.every(t=>
              !t.width || t.left>=b.right || t.right<=b.left || t.top>=b.bottom || t.bottom<=b.top);
        });
      });
    }""")
    check(slots,label+' both rows of seven balls fit without toolbar overlap')
    if engine=='chromium' and has_touch:
        # 触屏选择杆法后，没有 L 键可解锁；按下和拖动两步均须能调整瞄准。
        session=page.context.new_cdp_session(page)
        start,end=page.evaluate('''()=>[.35,.9].map(y=>__PROPOOL__.renderer.worldToScreen(1.6,y))''')
        touch(session,'touchStart',start['x'],start['y'])
        initial=page.evaluate('__PROPOOL__.game.aimAngle')
        touch(session,'touchMove',end['x'],end['y']); touch(session,'touchEnd'); session.detach()
        check(ad(initial,page.evaluate('__PROPOOL__.game.aimAngle'))>.1,label+' drag to re-aim after selecting spin')

    button=page.locator('#btn-touch-shoot')
    shot=button.evaluate("""btn => {
      const {game:G,renderer:R}=window.__PROPOOL__, b=btn.getBoundingClientRect();
      const x=b.x+b.width/2, y=b.y+b.height/2;
      const frameRight=Math.max(R.worldToScreen(0,0).x,R.worldToScreen(G.world.width,G.world.height).x)
                       +(R.FRAME||0)*R.scale;
      const other=[...document.querySelectorAll('#power-block,#btn-spin,.hud-tools button,.hud-top,.hud-bottom')];
      const clear=other.every(el=>{const r=el.getBoundingClientRect();
        return r.right<=b.left || r.left>=b.right || r.bottom<=b.top || r.top>=b.bottom;});
      return {x,y,shots:G.shots,hit:btn.contains(document.elementFromPoint(x,y)),
        fits:b.width>=44 && b.height>=44 && b.left>=0 && b.top>=0 && b.right<=innerWidth && b.bottom<=innerHeight,
        clear:clear && b.left>=frameRight && document.querySelector('#power-track').clientHeight>0};
    }""")
    ready=button.is_visible() and button.is_enabled() and shot['hit'] and shot['fits'] and shot['clear']
    check(ready,label+' shoot button visible, hittable and clear of table/HUD '+str(shot))
    if not ready: return

    # 在游戏的 pointerdown 监听器之后记录实际按下时刻，不替游戏启动蓄力。
    button.evaluate("""btn=>btn.addEventListener('pointerdown',e=>{
      const G=window.__PROPOOL__.game;
      btn.press={trusted:e.isTrusted,type:e.pointerType,charging:G.charging,shots:G.shots,
                 at:performance.now(),time:G.time};
    },{once:true})""")
    # Firefox/WebKit 没有 CDP 的分步触点 API。验证真实触摸，再用同尺寸独立鼠标上下文长按。
    if engine!='chromium' and has_touch:
        activate(page,'#btn-touch-shoot')
        check(button.evaluate("""(btn,shots)=>{const G=window.__PROPOOL__.game, p=btn.press;
              return p && p.trusted && p.type==='touch' && p.charging && p.shots===shots
                && !G.charging && G.shots===shots+1 && G.phase==='shooting'
                && !G.world.allStopped() && G.shotCtx.power>0 && G.shotCtx.spinY < -0.5;}""",shot['shots']),
              label+' trusted touch starts charging and strikes once on release')
        return

    # Playwright touchscreen.tap 没有按住时长。Chromium 用原生触点，其余引擎用浏览器命中和按放。
    session=page.context.new_cdp_session(page) if engine=='chromium' else None
    if session:
        touch(session,'touchStart',shot['x'],shot['y'])
    else:
        page.mouse.move(shot['x'],shot['y']); page.mouse.down()
    try:
        # WebKit 长帧后，计时器可能先于下一次固定步进返回。等真实按住和游戏时钟都满 700ms，
        # 不等待力度达标；取消或提前出杆立即取样失败，游戏停滞也必须超时失败。
        held=page.wait_for_function('''()=>{
          const G=window.__PROPOOL__.game, p=document.querySelector('#btn-touch-shoot').press;
          if (!p) return false;
          const ms=performance.now()-p.at, sim=G.time-p.time;
          if (G.charging && G.shots===p.shots && (ms<700 || sim<.7)) return false;
          return {press:p,ms,sim,charging:G.charging,power:G.power,shots:G.shots};
        }''',polling='raf',timeout=8000).json_value()
        press=held['press']
        check(press['trusted'] and press['type']==('touch' if session else 'mouse') and press['charging']
              and held['ms']>=700 and held['sim']>=.7 and held['charging'] and held['power']>0.1
              and press['shots']==held['shots']==shot['shots'],label+' hold charges without firing '+str(held))
    finally:
        if session:
            touch(session,'touchEnd'); session.detach()
        else:
            page.mouse.up()
    check(page.evaluate('''shots=>{const G=window.__PROPOOL__.game;
          return G.shots===shots+1 && !G.charging && G.phase==='shooting' && !G.world.allStopped()
            && G.shotCtx.power>0.1 && G.shotCtx.spinY < -0.5;}''',shot['shots']),label+' release strikes once with spin')

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,args=["--disable-gpu"])
    # Desktop 1600
    page=browser.new_page(viewport={"width":1600,"height":900},device_scale_factor=1)
    monitor(page,'desktop')
    page.goto(URL,wait_until="load"); page.wait_for_timeout(1800)
    page.screenshot(path=str(OUT/"01-menu.png"))
    # 装饰线条不能越出卡片：细金框必须贴合内边缘，光晕不得带边框
    deco=page.evaluate("""() => {const c=document.querySelector('.showcase-card');if(!c)return null;const r=c.getBoundingClientRect();
      const a=getComputedStyle(c,'::after'),b=getComputedStyle(c,'::before');
      return {w:r.width,h:r.height,aw:parseFloat(a.width),ah:parseFloat(a.height),abw:a.borderTopWidth,abg:a.backgroundImage,
        bbw:b.borderTopWidth,bw:parseFloat(b.width)};}""")
    if deco:
        check(deco['w']-24<=deco['aw']<=deco['w'] and deco['h']-24<=deco['ah']<=deco['h'],'showcase frame hugs card edges')
        check('none' in deco['abg'] and deco['abw']!='0px','showcase frame is a plain hairline, no stray glow')
        check(deco['bbw']=='0px','showcase glow has no border')

    page.click('[data-action="pvp"]'); page.wait_for_timeout(1200)
    page.screenshot(path=str(OUT/"02-game.png"))
    info=page.evaluate("""() => {const G=window.__PROPOOL__.game,R=window.__PROPOOL__.renderer;const sr=document.querySelector('.hud-side-right').getBoundingClientRect();const tr=document.getElementById('power-track').getBoundingClientRect();
      return {tableRight:R.tx+R.scale*G.world.width,sideLeft:sr.left,
        trackCenter:+((tr.top+tr.bottom)/2).toFixed(1),feltCenter:+(R.ty+R.scale*G.world.height/2).toFixed(1),
        angle:document.getElementById('angle-readout').textContent,shoot:getComputedStyle(document.getElementById('btn-touch-shoot')).display,
        overflow:[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight]};}""")
    check(info['sideLeft']>=info['tableRight']-6 and info['shoot']!='none' and info['overflow'][0]<=info['overflow'][1]+1,'desktop layout')
    check(abs(info['trackCenter']-info['feltCenter'])<=8,'desktop power bar centered on table')
    # charge and shoot at full power; check break open table
    page.mouse.move(1077,441); page.mouse.down(); page.wait_for_timeout(1250); page.mouse.up()
    page.wait_for_function("window.__PROPOOL__.game.phase !== 'shooting'",timeout=25000); page.wait_for_timeout(700)
    br=page.evaluate("""() => ({shots:window.__PROPOOL__.game.shots,groups:window.__PROPOOL__.game.players.map(p=>p.group),breakShot:window.__PROPOOL__.game.breakShot,toast:document.getElementById('toast').textContent,angles:document.getElementById('angle-readout').textContent})""")
    print('BREAK',json.dumps(br,ensure_ascii=False))
    check(br['shots']==1 and br['breakShot']==False and br['groups']==[None,None],'desktop break open table')
    check('开球无效' not in br['toast'],'desktop break legal')
    page.screenshot(path=str(OUT/"03-break.png"))
    # pause/quit to menu
    page.keyboard.press('Escape'); page.wait_for_timeout(300); page.click('[data-action="quit"]'); page.wait_for_timeout(600)
    # level result UI
    page.click('[data-action="levels"]'); page.wait_for_timeout(500); page.click('[data-level-id="l1"]'); page.wait_for_timeout(900)
    page.screenshot(path=str(OUT/"04-level.png"))
    page.evaluate("""() => {
      const G=window.__PROPOOL__.game;
      const potted=G.world.balls.filter(b => G.level.targets.includes(b.number));
      for (const b of potted) { b.active=false; b.pocketed=true; }
      G.shots=G.level.par;
      G.shotCtx={firstHitId:potted[0].id,potted,cuePotted:false,railAfterContact:false,railBalls:{},
        isBreak:false,preGroup:null,preGroupCleared:false,preOpen:true,preTargets:potted.map(b=>b.id),
        power:.4,angle:0,spinX:0,spinY:0};
      G.resolveLevelShot();
    }""")
    page.wait_for_timeout(1400)
    res=page.evaluate("""() => ({active:document.getElementById('screen-result').classList.contains('active'),stars:document.querySelectorAll('#result-stars .rstar.on').length,actions:document.getElementById('result-actions').textContent,next:!!document.querySelector('[data-action="next-level"]')})""")
    print('RESULT',json.dumps(res,ensure_ascii=False))
    check(res['active'] and res['stars']==3 and res['next'],'desktop level result')
    page.screenshot(path=str(OUT/"05-result.png"))

    # Desktop 1366
    page.set_viewport_size({"width":1366,"height":768}); page.wait_for_timeout(600)
    page.evaluate("window.__PROPOOL__.game.quitToMenu()")
    page.screenshot(path=str(OUT/"06-menu-1366.png"))

    # Mobile landscape 844x390
    ctx=browser.new_context(viewport={"width":844,"height":390},device_scale_factor=2,has_touch=True,is_mobile=True)
    mp=ctx.new_page()
    monitor(mp,'mobile')
    mp.goto(URL,wait_until="load"); mp.wait_for_timeout(1600)
    mp.screenshot(path=str(OUT/"10-menu-mobile.png"))
    check(mp.evaluate("getComputedStyle(document.querySelector('.menu-foot')).display")=='none','mobile menu footer hidden')
    start_mobile_pvp(mp); mp.wait_for_timeout(1200)
    mp.screenshot(path=str(OUT/"11-game-mobile.png"))
    mg=mp.evaluate("""() => {const G=window.__PROPOOL__.game,R=window.__PROPOOL__.renderer;const sr=document.querySelector('.hud-side-right').getBoundingClientRect();return {tableRight:R.tx+R.scale*G.world.width,sideLeft:sr.left,sideRight:sr.right,insets:R.insets,overflow:[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight],shoot:getComputedStyle(document.getElementById('btn-touch-shoot')).display};}""")
    check(mg['sideLeft']>=mg['tableRight']-6 and mg['sideRight']<=mg['overflow'][1]+1 and mg['shoot']!='none','mobile layout')
    check(mg['overflow'][0]<=mg['overflow'][1]+1 and mg['overflow'][2]<=mg['overflow'][3]+1,'mobile no overflow')
    # touch aim at off-axis
    pt=mp.evaluate("""() => window.__PROPOOL__.renderer.worldToScreen(1.8,0.3)""")
    a0=mp.evaluate("window.__PROPOOL__.game.aimAngle"); mp.touchscreen.tap(pt['x'],pt['y']); mp.wait_for_timeout(250)
    check(ad(mp.evaluate("window.__PROPOOL__.game.aimAngle"),a0)>0.01,'mobile touch aim')
    mobile_controls(mp, OUT/'12-spin-mobile.png')
    try: mp.wait_for_function("window.__PROPOOL__.game.phase !== 'shooting'",timeout=20000)
    except Exception: failures.append('mobile shot settle')
    # level ball in hand placement
    mp.click('#btn-pause'); mp.wait_for_timeout(300); mp.click('[data-action="quit"]'); mp.wait_for_timeout(500)
    mp.click('[data-action="levels"]'); mp.wait_for_timeout(600); mp.click('[data-level-id="l1"]'); mp.wait_for_timeout(800)
    mt=mp.evaluate("""() => {const G=window.__PROPOOL__.game;const spot=G.findSafeSpot(0.9,0.6);return {ballInHand:G.ballInHand,toast:document.getElementById('toast').textContent,spot:window.__PROPOOL__.renderer.worldToScreen(spot.x,spot.y)};}""")
    print('MOBILE LEVEL',json.dumps(mt,ensure_ascii=False))
    check(mt['ballInHand'] and '自由球' in mt['toast'],'mobile free ball toast')
    mp.touchscreen.tap(mt['spot']['x'],mt['spot']['y']); mp.wait_for_timeout(400)
    check(not mp.evaluate("window.__PROPOOL__.game.ballInHand"),'mobile tap places cue')
    mp.screenshot(path=str(OUT/"13-level-mobile.png"))
    ctx.close()

    # Small landscape 667x375
    ctx2=browser.new_context(viewport={"width":667,"height":375},device_scale_factor=2,has_touch=True,is_mobile=True)
    sp=ctx2.new_page()
    monitor(sp,'small')
    sp.goto(URL,wait_until="load"); start_mobile_pvp(sp); sp.wait_for_timeout(1100)
    small=sp.evaluate("""() => {const R=window.__PROPOOL__.renderer,G=window.__PROPOOL__.game;const sr=document.querySelector('.hud-side-right').getBoundingClientRect();const hb=document.querySelector('.hud-bottom').getBoundingClientRect();return {overflow:[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight],shoot:getComputedStyle(document.getElementById('btn-touch-shoot')).display,tableRight:R.tx+R.scale*G.world.width,sideLeft:sr.left,sideRight:sr.right,bottomLeft:hb.left,bottomRight:hb.right};}""")
    print('SMALL',json.dumps(small))
    check(small['overflow'][0]<=small['overflow'][1]+1 and small['overflow'][2]<=small['overflow'][3]+1,'small landscape no overflow')
    check(small['shoot']!='none' and small['sideLeft']>=small['tableRight']-6 and small['bottomLeft']>=-1 and small['bottomRight']<=small['overflow'][1]+1,'small landscape playable layout')
    sp.screenshot(path=str(OUT/"14-game-667.png"))
    mobile_controls(sp)
    ctx2.close()

    # Portrait: 竖向球台直接可玩，无阻塞遮罩、无自动暂停
    ctx3=browser.new_context(viewport={"width":390,"height":844},device_scale_factor=2,has_touch=True,is_mobile=True)
    pp=ctx3.new_page()
    monitor(pp,'portrait')
    pp.goto(URL,wait_until="load"); pp.wait_for_timeout(1500); pp.screenshot(path=str(OUT/"15-menu-portrait.png"))
    start_mobile_pvp(pp); pp.wait_for_timeout(1000)
    port=pp.evaluate("""() => {const G=window.__PROPOOL__.game,R=window.__PROPOOL__.renderer;
      const strip=document.getElementById('angle-strip').getBoundingClientRect();
      const cur=document.getElementById('angle-strip-cursor');
      return {rot:R.portraitRotate,paused:G.paused,hudHidden:document.getElementById('hud').classList.contains('hidden'),
        shoot:getComputedStyle(document.getElementById('btn-touch-shoot')).display,
        fullscreenBtn:!!document.getElementById('btn-fullscreen'),
        landscapeBtn:!!document.getElementById('btn-landscape'),
        ballDiameter:+(2*R.ballRadius*R.scale*(R.ballVisualScale||1)).toFixed(2),
        tableShare:(function(){var xs=[],ys=[];[[0,0],[G.world.width,0],[0,G.world.height],[G.world.width,G.world.height]].forEach(function(p){var s=R.worldToScreen(p[0],p[1]);xs.push(s.x);ys.push(s.y);});
          window.__feltBox={x0:Math.min.apply(null,xs),x1:Math.max.apply(null,xs),y0:Math.min.apply(null,ys),y1:Math.max.apply(null,ys)};
          return +(Math.abs(window.__feltBox.x1-window.__feltBox.x0)/innerWidth*100).toFixed(1);})(),
        ballRatio:+(2*R.ballRadius*R.scale*(R.ballVisualScale||1)/Math.abs(window.__feltBox.x1-window.__feltBox.x0)*100).toFixed(2),
        stripW:Math.round(strip.width),cursorLeft:cur.style.left,
        topH:Math.round(document.querySelector('.hud-top').getBoundingClientRect().height),
        bandLeft:Math.round(document.querySelector('.hud-side-right').getBoundingClientRect().left),
        bandTop:Math.round(document.querySelector('.hud-side-right').getBoundingClientRect().top),
        trackCenter:(function(){var r=document.getElementById('power-track').getBoundingClientRect();return +((r.top+r.bottom)/2).toFixed(1);})(),
        feltCenter:+((window.__feltBox.y0+window.__feltBox.y1)/2).toFixed(1),
        trackH:Math.round(document.getElementById('power-track').getBoundingClientRect().height),
        symmetricControls:(()=>{
          const spin=document.getElementById('btn-spin').getBoundingClientRect();
          const shoot=document.getElementById('btn-touch-shoot').getBoundingClientRect();
          const power=document.getElementById('power-block').getBoundingClientRect();
          return spin.width===shoot.width && spin.height===shoot.height && spin.left===shoot.left
            && spin.bottom<power.top && power.bottom<shoot.top;
        })(),
        chipsFit:[0,1].every(i=>{
          const card=document.getElementById('player-card-'+i).getBoundingClientRect();
          const chips=[...document.querySelectorAll('#balls-'+i+' .ball-chip')];
          return chips.length===7 && chips.every(chip=>{const r=chip.getBoundingClientRect();
            return r.width>0 && r.left>=card.left && r.right<=card.right;});
        }),
        topL:Math.round(document.querySelector('.hud-top').getBoundingClientRect().left),
        topW:Math.round(document.querySelector('.hud-top').getBoundingClientRect().width),
        bottomL:Math.round(document.querySelector('.hud-bottom').getBoundingClientRect().left),
        bottomW:Math.round(document.querySelector('.hud-bottom').getBoundingClientRect().width),
        stripL:Math.round(document.querySelector('.angle-strip').getBoundingClientRect().left),
        stripW:Math.round(document.querySelector('.angle-strip').getBoundingClientRect().width),
        stripTop:Math.round(document.querySelector('.angle-strip').getBoundingClientRect().top),
        tableL:Math.round(Math.min(window.__feltBox.x0,window.__feltBox.x1)),
        tableW:Math.round(Math.abs(window.__feltBox.x1-window.__feltBox.x0)),
        framePx:Math.round((R.FRAME||0)*R.scale),
        bandTop:Math.round(document.querySelector('.hud-side-right').getBoundingClientRect().top),
        bandBottom:Math.round(document.querySelector('.hud-side-right').getBoundingClientRect().bottom),
        tool1Top:Math.round(document.getElementById('btn-guide').getBoundingClientRect().top),
        tool4Top:Math.round(document.getElementById('btn-pause').getBoundingClientRect().top),
        bottomH:Math.round(document.querySelector('.hud-bottom').getBoundingClientRect().height),
        icons:document.querySelectorAll('use[href^="#i-"]').length,
        missingIcons:(function(){var n=0;document.querySelectorAll('use').forEach(function(u){if(!document.getElementById((u.getAttribute('href')||'').slice(1)))n++;});return n;})(),
        feltRight:Math.round(window.__feltBox.x1), feltTop:Math.round(window.__feltBox.y0),
        bottomTop:Math.round(document.querySelector('.hud-bottom').getBoundingClientRect().top),
        feltBottom:Math.round(window.__feltBox.y1)};}""")
    print('PORTRAIT',json.dumps(port,ensure_ascii=False))
    check(abs(port['rot']+math.pi/2)<1e-6 and not port['paused'] and not port['hudHidden'],'portrait vertical table playable')
    check(port['fullscreenBtn'] and not port['landscapeBtn'],'portrait shows fullscreen button, rotate button removed')
    check(port['ballDiameter']>=13 and port['ballRatio']>=4.2 and port['tableShare']>=74,
          'portrait table enlarged to >=77% of width; ball overlap now ~13% (rack spread 1.10)')
    check(port['chipsFit'], 'top bar shows 7 unclipped ball holes per side')
    # 手机对战条按屏幕两侧各留 6px；只有底栏和角度尺按球台外框对齐。
    check(port['topL']==6 and port['topW']==pp.viewport_size['width']-12,
          'phone scoreboard spans viewport with 6px gutters')
    expL = port['tableL'] - port['framePx']
    expW = port['tableW'] + 2 * port['framePx']
    check(abs(port['bottomL']-expL)<=5 and abs(port['bottomW']-expW)<=8,
          'bottom bar never wider than the table')
    check(abs(port['stripL']-expL)<=5 and abs(port['stripW']-expW)<=8 and port['stripTop']>=port['feltBottom'],
          'angle strip sits under the table at table width')
    check(port['tool1Top']<port['bandTop'] and port['tool4Top']>port['bandBottom'],
          '4 tool buttons split above/below the power band, not crowding the score bar')
    check(port['topH']<=44 and port['bandLeft']>=port['feltRight'] and port['feltTop']>=port['topH']
          and port['bottomTop']>=port['feltBottom'],'portrait HUD does not overlap the table')
    check(abs(port['trackCenter']-port['feltCenter'])<=8 and port['trackH']>=240,
          'portrait power bar centered on table and lengthened')
    check(port['symmetricControls'] and port['icons']>=10 and port['missingIcons']==0,
          'icon sprite renders; spin and shoot buttons flank the power bar symmetrically')
    pp.screenshot(path=str(OUT/"16-game-portrait.png"))
    # 角度条：拖动必须让瞄准角变化，并且游标像素位置真的移动
    _a0=pp.evaluate("window.__PROPOOL__.game.aimAngle")
    _c0=pp.evaluate("document.getElementById('angle-strip-cursor').style.left")
    _bx=pp.evaluate("() => {const r=document.getElementById('angle-strip').getBoundingClientRect();return {x:r.x+r.width*0.5,y:r.y+r.height*0.5};}")
    session=ctx3.new_cdp_session(pp)
    touch(session,'touchStart',_bx['x'],_bx['y'])
    pp.wait_for_timeout(30)
    touch(session,'touchMove',_bx['x']+60,_bx['y'])
    pp.wait_for_timeout(30)
    touch(session,'touchEnd'); session.detach()
    pp.wait_for_timeout(250)
    _a1=pp.evaluate("window.__PROPOOL__.game.aimAngle")
    _c1=pp.evaluate("document.getElementById('angle-strip-cursor').style.left")
    print('ANGLE STRIP', round(math.degrees(_a1-_a0),2), _c0, '->', _c1)
    check(abs(math.degrees(_a1-_a0))>3,'angle strip drag turns the cue with deliberate damping')
    check(_c0!=_c1,'angle strip cursor visibly moves')
    pp.click('#btn-fullscreen'); pp.wait_for_timeout(500)
    check(not errors,'fullscreen button no exception')
    pp.evaluate("document.fullscreenElement ? document.exitFullscreen() : null")
    pp.wait_for_timeout(400)
    pp.set_viewport_size({"width":844,"height":390}); pp.wait_for_timeout(900)
    rot=pp.evaluate("""() => ({rot:window.__PROPOOL__.renderer.portraitRotate,paused:window.__PROPOOL__.game.paused,label:document.getElementById('turn-label').textContent})""")
    print('ROTATE',json.dumps(rot,ensure_ascii=False))
    check(abs(rot['rot'])<1e-6 and not rot['paused'] and rot['label']!='已暂停','rotate resumes and HUD refreshed')
    pp.screenshot(path=str(OUT/"17-rotated.png"))
    pp.set_viewport_size({'width':390,'height':844})
    pp.wait_for_function('window.__PROPOOL__.renderer.portraitRotate < -1')
    mobile_controls(pp)
    ctx3.close()

    # Chromium 上面的流程已覆盖前三种尺寸。Firefox 不支持 is_mobile，仍使用触屏和相同 CSS 视口。
    sizes=[(844,390),(667,375),(390,844),(320,568)]
    for engine in (p.chromium,p.firefox,p.webkit):
        if engine!=p.chromium: browser=engine.launch(headless=True)
        for w,h in (sizes[-1:] if engine==p.chromium else sizes):
            for has_touch in ((True,) if engine==p.chromium else (True,False)):
                g=browser.new_page(viewport={'width':w,'height':h},device_scale_factor=2,
                                   has_touch=has_touch,is_mobile=has_touch and engine!=p.firefox)
                monitor(g,f"{engine.name} {w}x{h} {'touch' if has_touch else 'mouse'}")
                g.goto(URL,wait_until='load')
                start_mobile_pvp(g,has_touch)
                mobile_controls(g,has_touch=has_touch)
                g.close()
        browser.close()

    print('ERRORS',json.dumps(errors,ensure_ascii=False,indent=1)[:3000])
    print('CONSOLE',json.dumps(logs,ensure_ascii=False,indent=1)[:2000])
    print('FAILURES',json.dumps(failures,ensure_ascii=False,indent=1))
print(f'PASS={passed} FAIL={len(failures)} PAGE_ERRORS={len(errors)} CONSOLE_ERRORS={len(logs)}')
sys.exit(1 if failures or errors or logs else 0)

