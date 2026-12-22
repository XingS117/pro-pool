# -*- coding: utf-8 -*-
"""长时间随机击球，检查：没有球停在袋口洞里、没有颤抖、无报错。"""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json, random
U = (Path(__file__).resolve().parents[1] / 'dist' / 'pro-pool.html').as_uri()
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=['--autoplay-policy=no-user-gesture-required'])
    c = b.new_context(viewport={"width": 1280, "height": 800})
    g = c.new_page()
    g.on('pageerror', lambda e: errs.append(str(e)))
    g.goto(U)
    for _ in range(40):
        if g.evaluate("()=>!!window.__PROPOOL__"): break
        g.wait_for_timeout(150)
    g.click('[data-action="pvp"]'); g.wait_for_timeout(700)
    random.seed(21)
    bad = []
    completed = 0
    for i in range(24):
        st = g.evaluate("()=>{const G=window.__PROPOOL__.game;return {phase:G.phase,bih:G.ballInHand};}")
        if st["phase"] == "over":
            g.wait_for_selector('#screen-result.active')
            g.click('#result-actions [data-action="rematch"]')
        shot = g.evaluate("""(a)=>{
          const G=window.__PROPOOL__.game;
          if (G.ballInHand) {
            const spot=G.findSafeSpot(.42,.7);
            if (!G.placeCueAt(spot.x,spot.y)) return false;
          }
          G.aimAngle=G.aimTargetAngle=a[0];
          return G.shoot(a[1],a[2],a[3]);
        }""", [random.uniform(-1.2, 1.2), random.uniform(0.3, 1.0), random.uniform(-0.6, 0.6), random.uniform(-0.6, 0.6)])
        assert shot, f'shot {i} refused'
        ok = False
        for _ in range(260):
            if g.evaluate("()=>window.__PROPOOL__.game.phase!=='shooting'"): ok=True; break
            g.wait_for_timeout(80)
        if not ok:
            bad.append({"shot": i, "issue": "timeout"})
            break
        info = g.evaluate("""()=>{const G=window.__PROPOOL__.game,W=G.world,R=W.ballRadius;
          const pockets=W.pockets||[];
          const inside=[]; const moving=[];
          for(const b of W.balls){ if(!b.active) continue;
            if(Math.hypot(b.vx,b.vy)>0.02) moving.push(b.id);
            for(const p of pockets){ if(Math.hypot(b.x-p.x,b.y-p.y) < p.radius){ inside.push({id:b.id,d:+Math.hypot(b.x-p.x,b.y-p.y).toFixed(3)}); } }
          }
          return {inside:inside, moving:moving};}""")
        completed += 1
        if info["moving"]:
            bad.append({"shot":i,"moving":info["moving"]})
        if info["inside"]:
            bad.append({"shot": i, "ballsInsideHole": info["inside"]})
    out = {"shots": completed, "bad": bad[:6], "errors": errs[:5]}
    print(json.dumps(out, ensure_ascii=False, indent=1))
    c.close(); b.close()

if completed != 24 or bad or errs:
    raise SystemExit(1)
