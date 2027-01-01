# -*- coding: utf-8 -*-
"""Web Multi-Language (i18n) end-to-end & layout verification."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
import re

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pool_local import LocalPool

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / "dist" / "pro-pool.html").as_uri()
SCRATCH = ROOT / "tests" / "final" / "i18n"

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


def attach_errors(page, tag):
    page.on("pageerror", lambda e: page_errors.append(f"{tag}: {e}"))
    page.on("console", lambda m: page_errors.append(f"{tag} console.{m.type}: {m.text}") if m.type == "error" else None)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    # 1) Browser auto-detection & URL override
    expected_locales = [
        ("en-US", "en", "English", "Solo vs AI"),
        ("ja-JP", "ja", "日本語", "ソロ対戦 (AI)"),
        ("ko-KR", "ko", "한국어", "AI 솔로 대결"),
        ("zh-TW", "zh-TW", "繁體中文", "單人挑戰"),
        ("es-ES", "es", "Español", "Solo vs IA"),
        ("fr-FR", "en", "English", "Solo vs AI"),
    ]
    for nav_loc, html_lang, pill_name, solo_title in expected_locales:
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale=nav_loc)
        pg = ctx.new_page()
        attach_errors(pg, f"loc-{nav_loc}")
        pg.goto(URL, wait_until="load")
        pg.wait_for_function("() => !!(window.Pool && Pool.I18n && window.__PROPOOL__ && window.__PROPOOL__.game)")
        st = pg.evaluate("""() => ({
          htmlLang: document.documentElement.lang,
          code: Pool.I18n.getLang(),
          pill: document.getElementById('lang-pill-menu-text').textContent.trim(),
          solo: document.querySelector('[data-action="solo"] strong').textContent.trim(),
          title: document.title,
          cjkInEnEs: /[\\u4e00-\\u9fff]/.test(document.body.innerText)
        })""")
        check(f"auto-detect {nav_loc} -> {html_lang}",
              st["htmlLang"] == html_lang and st["pill"] == pill_name and st["solo"] == solo_title, st)
        if html_lang in ("en", "es"):
            check(f"{nav_loc} menu has zero leaked CJK ideographs", not st["cjkInEnEs"], st)
        ctx.close()

    # URL ?lang override
    ctx_ovr = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
    pg_ovr = ctx_ovr.new_page()
    attach_errors(pg_ovr, "url-override")
    pg_ovr.goto(URL + "?lang=ja", wait_until="load")
    pg_ovr.wait_for_function("() => document.documentElement.lang === 'ja'")
    check("?lang=ja overrides en-US locale", pg_ovr.evaluate("() => Pool.I18n.getLang()") == "ja")
    pg_ovr.goto(URL + "#lang=es", wait_until="load")
    pg_ovr.wait_for_function("() => document.documentElement.lang === 'es'")
    check("#lang=es overrides en-US locale", pg_ovr.evaluate("() => Pool.I18n.getLang()") == "es")
    ctx_ovr.close()

    # 2) Interactive Menu -> Switch -> Persist -> Levels -> Shop (Cues & Emotes) -> Help -> Live In-Game Switch
    ctx_d = browser.new_context(viewport={"width": 1280, "height": 800}, locale="zh-CN")
    pg = ctx_d.new_page()
    attach_errors(pg, "desktop-switch")
    pg.goto(URL, wait_until="load")
    pg.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")

    # Open language modal from menu and choose English
    pg.click("#btn-lang-menu")
    pg.wait_for_timeout(150)
    check("lang modal visible from menu", pg.evaluate("() => document.getElementById('screen-lang').classList.contains('active')"))
    pg.click('[data-lang-code="en"]')
    pg.wait_for_timeout(150)
    check("switched to en via UI",
          pg.evaluate("() => document.documentElement.lang === 'en' && document.getElementById('lang-pill-menu-text').textContent.trim() === 'English'"))

    # Persist across reload
    pg.reload(wait_until="load")
    pg.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
    pg.wait_for_timeout(750)
    check("language persists across reload", pg.evaluate("() => document.documentElement.lang === 'en' && Pool.I18n.getLang() === 'en'"))

    # Save English menu screenshot for visual verification
    SCRATCH.mkdir(parents=True, exist_ok=True)
    pg.screenshot(path=str(SCRATCH / "web_i18n_en_menu.png"))

    pg.click("#btn-lang-menu")
    pg.wait_for_timeout(200)
    pg.screenshot(path=str(SCRATCH / "web_i18n_lang_modal.png"))
    pg.click('[data-action="close-lang"]')
    pg.wait_for_timeout(120)

    # Verify Shop (cues + emotes tabs), Levels, Help contain zero CJK characters in English
    pg.click('[data-action="shop"]')
    pg.wait_for_timeout(150)
    shop_cues_txt = pg.evaluate("() => document.getElementById('screen-shop').innerText")
    check("shop cues in en has no CJK", not re.search(r"[\u4e00-\u9fff]", shop_cues_txt), shop_cues_txt[:200])
    pg.click('[data-shop-tab="emotes"]')
    pg.wait_for_timeout(120)
    shop_em_txt = pg.evaluate("() => document.getElementById('screen-shop').innerText")
    check("shop emotes in en has no CJK", not re.search(r"[\u4e00-\u9fff]", shop_em_txt), shop_em_txt[:200])

    pg.click('#screen-shop [data-action="back"]')
    pg.wait_for_timeout(120)
    pg.click('[data-action="levels"]')
    pg.wait_for_timeout(120)
    lv_txt = pg.evaluate("() => document.getElementById('screen-levels').innerText")
    check("levels screen in en has no CJK", not re.search(r"[\u4e00-\u9fff]", lv_txt), lv_txt[:200])

    pg.click('#screen-levels [data-action="back"]')
    pg.wait_for_timeout(120)
    pg.click('[data-action="help"]')
    pg.wait_for_timeout(120)
    help_txt = pg.evaluate("() => document.getElementById('screen-help').innerText")
    check("help screen in en has no CJK", not re.search(r"[\u4e00-\u9fff]", help_txt), help_txt[:200])
    pg.click('#screen-help [data-action="back"]')
    pg.wait_for_timeout(120)

    # Credits & Privacy pages: reachable from menu, zero CJK in English, external links intact, Esc/Back return
    pg.click('.menu-sub-actions [data-action="credits"]')
    pg.wait_for_timeout(120)
    credits_txt = pg.evaluate("() => document.getElementById('screen-credits').innerText")
    credits_links = pg.evaluate("() => [...document.querySelectorAll('#screen-credits a')].map(a => a.getAttribute('href'))")
    check("credits screen in en opens with no CJK and source links",
          not re.search(r"[\u4e00-\u9fff]", credits_txt) and len(credits_links) == 5
          and all('directory.audio' in h for h in credits_links[:4])
          and 'github.com/XingS117/pro-pool' in credits_links[4],
          (credits_txt[:160], credits_links))
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(120)
    check("Esc closes credits back to menu",
          pg.evaluate("() => document.getElementById('screen-menu').classList.contains('active') && !document.getElementById('screen-credits').classList.contains('active')"))
    pg.click('.menu-sub-actions [data-action="privacy"]')
    pg.wait_for_timeout(120)
    priv_txt = pg.evaluate("() => document.getElementById('screen-privacy').innerText")
    priv_links = pg.evaluate("() => [...document.querySelectorAll('#screen-privacy a')].map(a => a.getAttribute('href'))")
    check("privacy screen in en opens with no CJK and full policy links",
          not re.search(r"[\u4e00-\u9fff]", priv_txt)
          and 'https://www.xingshuwen.com/games/pool/privacy.html' in priv_links
          and 'https://www.xingshuwen.com/games/pool/privacy-en.html' in priv_links
          and 'mailto:pool-support@xingshuwen.com' in priv_links,
          (priv_txt[:160], priv_links))
    pg.click('#screen-privacy [data-action="back"]')
    pg.wait_for_timeout(120)
    pg.click('.menu-sub-actions [data-action="privacy"]')
    pg.wait_for_timeout(120)
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(120)
    check("Esc closes privacy back to menu",
          pg.evaluate("() => document.getElementById('screen-menu').classList.contains('active') && !document.getElementById('screen-privacy').classList.contains('active')"))

    # Start Solo AI match in English, inspect HUD + Spin panel
    pg.click('[data-action="solo"]')
    pg.wait_for_timeout(120)
    pg.click('#btn-start-solo')
    pg.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
    pg.click('#btn-spin')
    pg.wait_for_timeout(150)
    hud_en = pg.evaluate("""() => ({
      turn: document.getElementById('turn-label').textContent,
      p0: document.getElementById('player-name-0').textContent,
      p1: document.getElementById('player-name-1').textContent,
      cue: document.getElementById('cue-name').textContent,
      hint: document.getElementById('hint-text').textContent,
      presets: [...document.querySelectorAll('#spin-presets [data-spin-x]')].map(b => b.textContent.trim()),
      spinDesc: document.getElementById('spin-desc').textContent
    })""")
    check("in-game HUD + Spin in en contains no CJK",
          not re.search(r"[\u4e00-\u9fff]", str(hud_en)), hud_en)
    pg.screenshot(path=str(SCRATCH / "web_i18n_en_play.png"))
    pg.click('#spin-close')
    pg.wait_for_timeout(100)

    # Pause & switch mid-match to Spanish via Pause button
    pg.click('#btn-pause')
    pg.wait_for_timeout(150)
    pg.click('#btn-lang-pause')
    pg.wait_for_timeout(150)
    check("pause stays behind lang modal",
          pg.evaluate("() => document.getElementById('screen-pause').classList.contains('active') && document.getElementById('screen-lang').classList.contains('active')"))
    pg.click('[data-lang-code="es"]')
    pg.wait_for_timeout(150)
    check("pause updated to es",
          pg.evaluate("() => document.documentElement.lang === 'es' && document.getElementById('lang-pill-pause-text').textContent.trim() === 'ES'"))
    pg.click('#screen-pause [data-action="resume"]')
    pg.wait_for_timeout(150)
    hud_es = pg.evaluate("""() => ({
      turn: document.getElementById('turn-label').textContent,
      p0: document.getElementById('player-name-0').textContent,
      p1: document.getElementById('player-name-1').textContent,
      presets: [...document.querySelectorAll('#spin-presets [data-spin-x]')].map(b => b.textContent.trim()),
      hint: document.getElementById('hint-text').textContent
    })""")
    check("in-game HUD switched live to es without CJK",
          hud_es["p0"] == "Tú" and not re.search(r"[\u4e00-\u9fff]", str(hud_es)), hud_es)
    ctx_d.close()

    # 3) Mobile responsive checks across languages (difficulty single-screen, pause fit, portrait SHOOT button)
    for loc_code, expect_lang in [("en-US", "en"), ("ja-JP", "ja"), ("ko-KR", "ko"), ("es-ES", "es")]:
        cm = browser.new_context(viewport={"width": 390, "height": 680}, device_scale_factor=2, is_mobile=True, has_touch=True, locale=loc_code)
        pm = cm.new_page()
        attach_errors(pm, f"mob-{loc_code}")
        pm.goto(URL, wait_until="load")
        pm.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
        pm.click('[data-action="solo"]')
        pm.wait_for_timeout(260)
        dinfo = pm.evaluate("""() => {
          const modal = document.querySelector('#screen-difficulty .modal');
          const mr = modal.getBoundingClientRect();
          const sr = document.getElementById('btn-start-solo').getBoundingClientRect();
          return {
            vpH: window.innerHeight,
            modalBot: mr.bottom,
            startBot: sr.bottom,
            overflow: modal.scrollHeight > modal.clientHeight + 1
          };
        }""")
        check(f"mobile 390x680 {expect_lang} difficulty modal fits single screen",
              (not dinfo["overflow"]) and dinfo["modalBot"] <= dinfo["vpH"] and dinfo["startBot"] <= dinfo["modalBot"],
              dinfo)
        pm.click('[data-action="close"]')
        pm.wait_for_timeout(120)
        pm.click('[data-action="pvp"]')
        pm.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
        pm.wait_for_timeout(150)
        pm.click('#btn-pause')
        pm.wait_for_timeout(180)
        pinfo = pm.evaluate("""() => {
          const modal = document.querySelector('#screen-pause .modal');
          const mr = modal.getBoundingClientRect();
          const qb = document.querySelector('#screen-pause [data-action="quit"]').getBoundingClientRect();
          return {
            vpH: window.innerHeight,
            modalBot: mr.bottom,
            quitBot: qb.bottom,
            overflow: modal.scrollHeight > modal.clientHeight + 1
          };
        }""")
        check(f"mobile 390x680 {expect_lang} pause modal fits cleanly",
              (not pinfo["overflow"]) and pinfo["modalBot"] <= pinfo["vpH"] and pinfo["quitBot"] <= pinfo["modalBot"],
              pinfo)
        cm.close()

    # Portrait 390x844 in English: verify SHOOT button doesn't break mid-word and table kitchen hint renders cleanly
    cm_p = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="en-US")
    pm_p = cm_p.new_page()
    attach_errors(pm_p, "portrait-en")
    pm_p.goto(URL, wait_until="load")
    pm_p.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
    pm_p.click('[data-action="pvp"]')
    pm_p.wait_for_function("() => window.__PROPOOL__.game.phase === 'aim'")
    pm_p.wait_for_timeout(180)
    shoot_info = pm_p.evaluate("""() => {
      const st = document.querySelector('.touch-shoot-copy strong');
      const cs = getComputedStyle(st);
      const r = st.getBoundingClientRect();
      return { text: st.textContent, h: r.height, lh: parseFloat(cs.lineHeight), w: r.width };
    }""")
    check("mobile portrait en SHOOT text is single-line",
          shoot_info["text"] == "SHOOT" and shoot_info["h"] <= shoot_info["lh"] * 1.45,
          shoot_info)
    pm_p.screenshot(path=str(SCRATCH / "web_i18n_en_mobile_portrait.png"))
    cm_p.close()

    # 4) Cross-language Online Match: Host in English, Guest in Japanese
    pool_srv = LocalPool()
    try:
        ctx_h = browser.new_context(viewport={"width": 1000, "height": 700}, locale="en-US")
        ctx_g = browser.new_context(viewport={"width": 1000, "height": 700}, locale="ja-JP")
        h = ctx_h.new_page()
        g = ctx_g.new_page()
        h.add_init_script(f"window.__POOL_WS_URL__ = 'ws://127.0.0.1:{pool_srv.port}';")
        g.add_init_script(f"window.__POOL_WS_URL__ = 'ws://127.0.0.1:{pool_srv.port}';")
        attach_errors(h, "online-host-en")
        attach_errors(g, "online-guest-ja")
        h.goto(pool_srv.url, wait_until="load")
        g.goto(pool_srv.url, wait_until="load")
        h.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
        g.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
        h.click('[data-action="online"]')
        h.wait_for_selector('#screen-online.active')
        h.click('#online-create')
        code = h.wait_for_function("() => { const r=document.getElementById('online-room'); const el=document.getElementById('online-room-code'); return (r && !r.hidden && el && /^\\d{4}$/.test(el.textContent.trim())) ? el.textContent.trim() : false; }").json_value()
        g.click('[data-action="online"]')
        g.wait_for_selector('#screen-online.active')
        g.fill('#online-code', code)
        g.click('#online-join-btn')
        h.wait_for_function("() => window.__PROPOOL__.game.mode === 'online' && window.__PROPOOL__.game.phase === 'aim'")
        g.wait_for_function("() => window.__PROPOOL__.game.mode === 'online' && window.__PROPOOL__.game.phase === 'aim'")
        online_info = {
            "h_turn": h.evaluate("() => document.getElementById('turn-label').textContent"),
            "g_turn": g.evaluate("() => document.getElementById('turn-label').textContent"),
            "h_p0": h.evaluate("() => document.getElementById('player-name-0').textContent"),
            "g_p0": g.evaluate("() => document.getElementById('player-name-0').textContent"),
        }
        check("cross-language online starts localized per client",
              online_info["h_turn"] == "Your Turn" and online_info["g_turn"] in ("相手のターン", "相手エイム中")
              and online_info["h_p0"] == "Me" and online_info["g_p0"] == "自分",
              online_info)

        # Host pauses; Guest should see pause mask in Japanese with localized countdown
        h.click('#btn-pause')
        g.wait_for_function("() => !document.getElementById('pause-mask').hidden")
        g_pause_txt = g.evaluate("() => document.getElementById('pause-mask').innerText")
        check("online pause mask localized in ja", "相手が一時停止中" in g_pause_txt and not re.search(r"距自动断开", g_pause_txt), g_pause_txt)

        ctx_h.close()
        ctx_g.close()

        # 4b) Language switch over http(s) writes ?lang= into the URL, so reload/share keeps it
        ctx_u = browser.new_context(viewport={"width": 1280, "height": 800}, locale="en-US")
        pu = ctx_u.new_page()
        attach_errors(pu, "url-sync")
        pu.goto(pool_srv.url + "?lang=ja", wait_until="load")
        pu.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
        pu.click("#btn-lang-menu")
        pu.wait_for_timeout(150)
        pu.click('[data-lang-code="en"]')
        pu.wait_for_function("() => location.search === '?lang=en'")
        pu.reload(wait_until="load")
        pu.wait_for_function("() => !!(window.__PROPOOL__ && window.__PROPOOL__.game)")
        url_state = pu.evaluate("() => ({lang: Pool.I18n.getLang(), search: location.search, html: document.documentElement.lang})")
        check("language switch syncs ?lang= and survives reload",
              url_state["lang"] == "en" and url_state["search"] == "?lang=en" and url_state["html"] == "en", url_state)
        # Entering via #lang= and switching replaces the hash with ?lang= (stale hash dropped)
        pu.goto(pool_srv.url + "#lang=es", wait_until="load")
        pu.wait_for_function("() => document.documentElement.lang === 'es'")
        pu.click("#btn-lang-menu")
        pu.wait_for_timeout(150)
        pu.click('[data-lang-code="ko"]')
        pu.wait_for_function("() => location.search === '?lang=ko'")
        hash_state = pu.evaluate("() => ({lang: Pool.I18n.getLang(), search: location.search, hash: location.hash})")
        check("switching from #lang= entry writes ?lang= and clears hash",
              hash_state["lang"] == "ko" and hash_state["search"] == "?lang=ko" and hash_state["hash"] == "", hash_state)
        ctx_u.close()
    finally:
        pool_srv.close()

    # 5) Check I18n pack completeness at runtime
    ctx_k = browser.new_context(viewport={"width": 1280, "height": 800})
    pk = ctx_k.new_page()
    attach_errors(pk, "pack-audit")
    pk.goto(URL, wait_until="load")
    pk.wait_for_function("() => !!(window.Pool && Pool.I18n)")
    audit = pk.evaluate("""() => {
      const codes = Pool.I18n.LANGUAGES.map(l => l.code);
      const base = Pool.I18n.PACKS['zh-CN'];
      const diffs = [];
      for (const c of codes) {
        const p = Pool.I18n.PACKS[c];
        for (const sec of ['ui', 'cues', 'emotes', 'levels', 'reasons', 'errors']) {
          for (const k of Object.keys(base[sec])) {
            if (!p[sec] || p[sec][k] == null) diffs.push(c + '.' + sec + '.' + k);
          }
        }
        for (const sk of Object.keys(base.spin.points)) {
          if (!p.spin || !p.spin.points || !p.spin.points[sk]) diffs.push(c + '.spin.' + sk);
        }
      }
      return diffs;
    }""")
    check("all 6 language packs have 100% key parity", len(audit) == 0, audit)
    ctx_k.close()

    browser.close()

check("zero page errors across i18n test run", len(page_errors) == 0, page_errors)
print(f"SUMMARY PASS={passed} FAIL={len(failures)}")
if failures:
    sys.exit(1)
