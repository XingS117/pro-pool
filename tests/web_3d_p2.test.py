# -*- coding: utf-8 -*-
"""Web 3D P2 regression: mobile single-screen difficulty modal, smooth camera motion, aim accuracy, perf tiering & auto-fallback."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / "dist" / "pro-pool.html").as_uri()

passed = 0
failures = []
page_errors = []


def check(msg, cond, detail=None):
    global passed
    if cond:
        passed += 1
        print("OK:", msg)
    else:
        failures.append(f"{msg} :: {detail}")
        print("FAIL:", msg, detail)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)

    # 1) Mobile difficulty single-screen fit & no wrapped descriptions (390x680 & 375x600)
    for w, h in [(390, 680), (375, 600)]:
        cm = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=True, has_touch=True)
        gm = cm.new_page()
        gm.on("pageerror", lambda e: page_errors.append(f"mob-{w}x{h}: {e}"))
        gm.goto(URL, wait_until="load")
        gm.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.renderer && window.__PROPOOL__.renderer._external3d)")
        gm.click('[data-action="solo"]')
        gm.wait_for_timeout(320)
        dinfo = gm.evaluate("""() => {
          const modal = document.querySelector('#screen-difficulty .modal');
          const mr = modal.getBoundingClientRect();
          const sr = document.getElementById('btn-start-solo').getBoundingClientRect();
          const texts = [...document.querySelectorAll('#screen-difficulty .difficulty-card em, #screen-difficulty .modal-sub')].map(el => ({
            t: el.textContent.trim(),
            h: el.getBoundingClientRect().height,
            lh: parseFloat(getComputedStyle(el).lineHeight)
          }));
          return {
            vpH: window.innerHeight,
            modalH: mr.height,
            modalBot: mr.bottom,
            startBot: sr.bottom,
            overflow: modal.scrollHeight > modal.clientHeight + 1,
            texts
          };
        }""")
        check(f"{w}x{h} difficulty modal fits single screen without scroll",
              (not dinfo["overflow"]) and dinfo["modalBot"] <= dinfo["vpH"] and dinfo["startBot"] <= dinfo["modalBot"],
              dinfo)
        wrapped = [x for x in dinfo["texts"] if x["h"] > x["lh"] * 1.2]
        check(f"{w}x{h} difficulty modal lines do not wrap", len(wrapped) == 0, wrapped)

        gm.click('[data-action="close"]')
        gm.wait_for_timeout(150)
        gm.click('[data-action="pvp"]')
        gm.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
        gm.wait_for_function("() => !!(window.__PROPOOL__.getPerf() && window.__PROPOOL__.getPerf().active3d)", timeout=2500)
        gm.click('#btn-pause')
        gm.wait_for_timeout(200)
        pinfo = gm.evaluate("""() => {
          const modal = document.querySelector('#screen-pause .modal');
          const mr = modal.getBoundingClientRect();
          const qb = document.querySelector('#screen-pause [data-action="quit"]').getBoundingClientRect();
          return {
            vpH: window.innerHeight,
            modalBot: mr.bottom,
            quitBot: qb.bottom,
            overflow: modal.scrollHeight > modal.clientHeight + 1,
            hasMotionRow: !document.getElementById('pause-motion-row').hidden
          };
        }""")
        check(f"{w}x{h} pause modal with 3D rows fits cleanly",
              pinfo["hasMotionRow"] and (not pinfo["overflow"]) and pinfo["modalBot"] <= pinfo["vpH"] and pinfo["quitBot"] <= pinfo["modalBot"],
              pinfo)
        cm.close()

    # 2) Desktop P2: smooth tilt, subtle rolling camera motion, 0 parallax during aim, and resource stability
    cd = b.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
    gd = cd.new_page()
    gd.on("pageerror", lambda e: page_errors.append(f"desk: {e}"))
    gd.goto(URL, wait_until="load")
    gd.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.renderer && window.__PROPOOL__.renderer._external3d)")
    gd.click('[data-action="pvp"]')
    gd.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
    gd.wait_for_timeout(250)

    # Toggle tilt via pause menu & verify smooth transition + final HUD alignment
    gd.click('#btn-pause')
    gd.wait_for_timeout(120)
    gd.click('#btn-tilt-10')
    gd.wait_for_timeout(35)
    mid_tilt = gd.evaluate("() => window.__PROPOOL__.getPerf().camMotion.curTiltDeg")
    check("tilt transition eases smoothly instead of hard snap", 0.15 <= mid_tilt <= 9.92, mid_tilt)
    gd.click('#screen-pause [data-action="resume"]')
    gd.wait_for_timeout(450)
    end_info = gd.evaluate("""() => {
      const r = window.__PROPOOL__.renderer;
      const mid = r.worldToScreen(r.table.width * 0.5, r.table.height * 0.5);
      const topR = document.querySelector('.hud-top').getBoundingClientRect();
      return {
        perf: window.__PROPOOL__.getPerf(),
        tableCx: +mid.x.toFixed(1),
        topCx: +((topR.left + topR.right) / 2).toFixed(1)
      };
    }""")
    check("tilt settles cleanly to 10 deg and keeps HUD aligned",
          abs(end_info["perf"]["camMotion"]["curTiltDeg"] - 10.0) < 0.05 and abs(end_info["tableCx"] - end_info["topCx"]) <= 2.5,
          end_info)

    # Subtle rolling camera drift on high-power break, then exact zero during aim
    gd.evaluate("() => { const G = window.__PROPOOL__.game; G.aimAngle = 0.02; G.shoot(0.92, 0.25, 0.1); }")
    samples = []
    for _ in range(10):
        gd.wait_for_timeout(65)
        samples.append(gd.evaluate("() => window.__PROPOOL__.getPerf().camMotion"))
    moved = any((abs(s["panX"]) + abs(s["panY"]) + abs(s["extraTilt"]) + abs(s["zoom"])) > 0.002 for s in samples)
    bounded = all(abs(s["panX"]) <= 0.025 and abs(s["panY"]) <= 0.018 and -0.02 <= s["zoom"] <= 0.025 and s["extraTilt"] <= 1.5 for s in samples)
    check("subtle rolling camera drift activates and stays tightly bounded", moved and bounded, samples[:4])

    gd.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'", timeout=15000)
    gd.wait_for_timeout(550)
    aim_locked = gd.evaluate("""() => {
      const G = window.__PROPOOL__.game;
      const r = window.__PROPOOL__.renderer;
      const cue = G.world.getBall('cue');
      const scr = r.worldToScreen(cue.x, cue.y);
      const back = r.screenToWorld(scr.x, scr.y);
      return {
        cam: window.__PROPOOL__.getPerf().camMotion,
        err: Math.hypot(back.x - cue.x, back.y - cue.y)
      };
    }""")
    check("camera returns to zero drift on aim and worldToScreen<->screenToWorld round-trip stays exact",
          abs(aim_locked["cam"]["panX"]) < 1e-4 and abs(aim_locked["cam"]["panY"]) < 1e-4
          and abs(aim_locked["cam"]["extraTilt"]) < 0.01 and abs(aim_locked["cam"]["zoom"]) < 1e-4
          and aim_locked["err"] < 0.0005,
          aim_locked)

    # Disable camera motion in pause menu & verify reload persistence + 0 drift on shot
    gd.click('#btn-pause')
    gd.wait_for_timeout(100)
    gd.click('#btn-motion-off')
    gd.wait_for_timeout(100)
    gd.click('#screen-pause [data-action="resume"]')
    gd.evaluate("() => { const G = window.__PROPOOL__.game; G.aimAngle = 0.25; G.shoot(0.65, 0, 0); }")
    gd.wait_for_timeout(200)
    locked_roll = gd.evaluate("() => window.__PROPOOL__.getPerf().camMotion")
    check("turning off camera motion locks pan/zoom/extraTilt at 0 during shot",
          (not locked_roll["enabled"]) and abs(locked_roll["panX"]) < 1e-6 and abs(locked_roll["panY"]) < 1e-6 and abs(locked_roll["zoom"]) < 1e-6,
          locked_roll)
    gd.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'", timeout=15000)

    # Verify GPU memory stability across multiple 2D<->3D toggles and rack resets
    mem0 = gd.evaluate("() => ({ t: window.__PROPOOL__.getPerf().gpuTextures, g: window.__PROPOOL__.getPerf().gpuGeometries, tt: window.__PROPOOL__.getPerf().trackedTextures, tg: window.__PROPOOL__.getPerf().trackedGeometries })")
    for _ in range(4):
        gd.click('#btn-pause')
        gd.wait_for_timeout(80)
        gd.click('#btn-render-2d')
        gd.wait_for_timeout(80)
        gd.click('#btn-render-3d')
        gd.wait_for_timeout(80)
        gd.click('#screen-pause [data-action="restart"]')
        gd.wait_for_timeout(120)
    mem1 = gd.evaluate("() => ({ t: window.__PROPOOL__.getPerf().gpuTextures, g: window.__PROPOOL__.getPerf().gpuGeometries, tt: window.__PROPOOL__.getPerf().trackedTextures, tg: window.__PROPOOL__.getPerf().trackedGeometries })")
    check("no GPU texture/geometry leak across 2D<->3D switches and rack restarts",
          mem1["t"] == mem0["t"] and mem1["g"] == mem0["g"] and mem1["tt"] == mem0["tt"] and mem1["tg"] == mem0["tg"],
          (mem0, mem1))

    # Reload & verify saved tilt3d=10 and camMotion3d=false persisted cleanly
    gd.reload(wait_until="load")
    gd.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.renderer && window.__PROPOOL__.renderer._external3d)")
    persisted = gd.evaluate("() => window.__PROPOOL__.getPerf().camMotion")
    check("tilt3d and camMotion3d settings persist across reload",
          persisted["tiltDeg"] == 10 and persisted["enabled"] is False,
          persisted)

    # 3) Two-stage adaptive GPU degradation + recovery + contextlost handling
    gd.click('[data-action="pvp"]')
    gd.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
    gd.wait_for_timeout(200)

    # Stage 1: slow FPS -> steps down to 'lite' tier (shadow off + dprCap 1.0)
    s1 = gd.evaluate("() => window.__PROPOOL__.renderer._external3d.simulatePerfPressure(58, 55, 0.06)")
    check("Stage 1 watchdog auto-adjusts to lite tier", s1["tier"] == "lite" and s1["autoAdjusted"] and s1["active3d"], s1)

    # Verify pause perf note is visible in lite mode
    gd.click('#btn-pause')
    gd.wait_for_timeout(100)
    note1 = gd.evaluate("() => ({ hidden: document.getElementById('pause-perf-note').hidden, txt: document.getElementById('pause-perf-note').textContent })")
    check("Pause menu displays lite perf optimization notice", (not note1["hidden"]) and ("流畅" in note1["txt"]), note1)
    gd.click('#screen-pause [data-action="resume"]')

    # Stage 2: severe sustained stall -> auto-fallback to Classic 2D
    s2 = gd.evaluate("() => window.__PROPOOL__.renderer._external3d.simulatePerfPressure(95, 65, 0.1)")
    check("Stage 2 watchdog falls back cleanly to Classic 2D on severe FPS drop",
          (not s2["active3d"]) and s2["fallbackReason"] == "low_fps" and (not gd.evaluate("() => document.body.classList.contains('render-3d')")),
          s2)

    # User can still manually re-enable 3D from Pause Menu after low_fps fallback
    gd.click('#btn-pause')
    gd.wait_for_timeout(100)
    gd.click('#btn-render-3d')
    gd.wait_for_timeout(150)
    re3d = gd.evaluate("() => window.__PROPOOL__.getPerf()")
    check("User can manually re-enable 3D after low_fps fallback", re3d["active3d"] and re3d["fallbackReason"] is None, re3d)

    # WebGL context loss event safely hands off to Classic 2D & locks 3D toggle
    gd.evaluate("""() => {
      const c = document.getElementById('gl-canvas');
      const ev = new Event('webglcontextlost', { cancelable: true });
      c.dispatchEvent(ev);
    }""")
    gd.wait_for_timeout(150)
    clost = gd.evaluate("""() => ({
      perf: window.__PROPOOL__.getPerf(),
      body3d: document.body.classList.contains('render-3d'),
      btnDisabled: document.getElementById('btn-render-3d').disabled,
      note: document.getElementById('pause-perf-note').textContent
    })""")
    check("webglcontextlost disables 3D cleanly and switches to Classic 2D",
          (not clost["perf"]["active3d"]) and clost["perf"]["failed"] and clost["perf"]["fallbackReason"] == "context_lost"
          and (not clost["body3d"]) and clost["btnDisabled"],
          clost)

    cd.close()
    b.close()

check("zero uncaught page errors", len(page_errors) == 0, page_errors)
print(f"SUMMARY PASS={passed} FAIL={len(failures)}")
sys.exit(1 if failures else 0)
