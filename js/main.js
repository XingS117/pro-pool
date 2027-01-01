/* 一杆入袋 — 入口 / UI 装配 / 输入 / 循环（Lead 维护） */
(function () {
  var Pool = (window.Pool = window.Pool || {});
  var C = Pool.CONFIG;
  var U = Pool.UTIL;
  var SAVE_KEY = 'propool_save_v1';

  var $ = function (id) { return document.getElementById(id); };

  var game = null;
  var renderer = null;
  var audio = null;
  var save = null;
  var toastTimer = null;
  var flashTimer = null;
  var resultTimer = null;
  var pendingNextLevel = null;
  var pendingLevelId = null;
  var selectedDifficulty = 'normal';
  var lastRenderError = false;
  var lastPower = -1;
  var lastSpin = { x: 0, y: 0 };
  var lastAngleText = '';
  var spinDragging = false;
  var aimLocked = false;
  var touchAiming = false;
  var touchCharging = false;
  var canvasPointer = null, chargeOwner = null;
  var shootButton = null;
  var isTouchDevice = false;
  var orientationPaused = false;
  var portraitOverride = false;
  var portraitHintShown = false;
  var initialized = false;
  var shopTab = 'cues';
  var chatOpen = false;
  var chatInputFocused = false;
  var pendingResizeAfterChat = false;
  var chatPendingUnlockId = null;
  var chatHistory = [];
  var chatUnread = false;
  var chatBubbleTimers = [null, null];
  var chatLastSendAt = 0;
  var chatLastThrowAt = 0;
  var lastTurnPlayer = null;
  var langReturnScreen = 'menu';

  function tr(key, params, fallback) {
    return (Pool.I18n && Pool.I18n.t) ? Pool.I18n.t(key, params, fallback) : (fallback || key);
  }
  function trReason(raw) {
    return (Pool.I18n && Pool.I18n.reason) ? Pool.I18n.reason(raw) : (raw || '');
  }
  function trServerError(code, fallback) {
    return (Pool.I18n && Pool.I18n.serverError) ? Pool.I18n.serverError(code, fallback) : (fallback || '');
  }
  function trCue(cue) {
    if (!cue) return null;
    if (Pool.I18n && Pool.I18n.cue) return Pool.I18n.cue(cue);
    return { name: cue.name, role: cue.role || '均衡型', desc: cue.desc || '', en: cue.en || '', tier: '', shapeName: '' };
  }
  function trEmote(em) {
    if (!em) return null;
    if (Pool.I18n && Pool.I18n.emote) return Pool.I18n.emote(em);
    return { name: em.name, caption: em.caption, desc: em.desc, tier: em.tier || '', en: em.en || '' };
  }
  function trLevel(lv) {
    if (!lv) return null;
    if (Pool.I18n && Pool.I18n.level) return Pool.I18n.level(lv);
    return {
      name: lv.name,
      subtitle: lv.subtitle || '',
      tip: lv.tip || '',
      goalLabel: (lv.goal && lv.goal.label) || '',
      rulesSummary: (lv.rules && lv.rules.summary) || '',
      rulesNote: (lv.rules && lv.rules.note) || ''
    };
  }
  function isCJKLang() {
    return (Pool.I18n && Pool.I18n.isCJK) ? Pool.I18n.isCJK() : true;
  }
  function syncSpinPresetTexts() {
    var btns = document.querySelectorAll('#spin-presets [data-spin-x]');
    for (var i = 0; i < btns.length; i++) {
      var px = parseFloat(btns[i].getAttribute('data-spin-x')) || 0;
      var py = parseFloat(btns[i].getAttribute('data-spin-y')) || 0;
      var pt = (Pool.I18n && Pool.I18n.spinPoint) ? Pool.I18n.spinPoint(px, py) : spinPointAt(px, py);
      if (pt) {
        btns[i].textContent = pt.name;
        btns[i].setAttribute('title', pt.desc);
      }
    }
  }
  function renderLangOptions() {
    var grid = $('lang-grid');
    if (!grid || !Pool.I18n || !Pool.I18n.LANGUAGES) return;
    var active = Pool.I18n.getLang();
    var list = Pool.I18n.LANGUAGES;
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var isSel = item.code === active;
      html += '<button type="button" class="lang-option' + (isSel ? ' is-active' : '') + '" data-lang-code="' + item.code + '">' +
        '<span class="lang-option-top"><strong>' + item.name + '</strong><span class="lang-option-badge">' + item.short + '</span></span>' +
        '<span class="lang-option-sub">' + item.sub + '</span>' +
        '</button>';
    }
    grid.innerHTML = html;
  }
  function syncLangButtons() {
    if (!Pool.I18n) return;
    var meta = Pool.I18n.getLangMeta();
    var mTxt = $('lang-pill-menu-text');
    if (mTxt && meta) mTxt.textContent = meta.name;
    var pTxt = $('lang-pill-pause-text');
    if (pTxt && meta) pTxt.textContent = meta.short;
  }
  function syncDynamicLanguageUI() {
    if (Pool.I18n && Pool.I18n.applyDOM) Pool.I18n.applyDOM();
    syncLangButtons();
    renderLangOptions();
    syncSpinPresetTexts();
    syncFullscreenButton();
    applyRender3DUI();
    syncChatMuteUI();
    renderChatEmotes();
    renderChatHistory();
    var spinHintEl = $('spin-hint');
    if (spinHintEl) {
      spinHintEl.textContent = tr(isTouchDevice ? 'spin.hintTouch' : 'spin.hintDesk', null, spinHintEl.textContent);
    }
    if (game) {
      if (game.cue) syncCueStyle(game.cue);
      setSpinUI(game.spinX || 0, game.spinY || 0);
      if (game.phase === 'menu') refreshMenu();
      else {
        if (game.mode === 'ai' && game.players && game.players[1]) {
          game.players[0].name = tr('common.you', null, '你');
          game.players[0].short = tr('common.you', null, '你');
          var tierName = tr('diff.' + (game.difficulty || 'normal') + '.name', null, '');
          game.players[1].name = tr('common.aiName', { tier: tierName }, game.players[1].name);
          game.players[1].short = tr('common.aiShort', null, 'AI');
        } else if (game.mode === 'pvp' && game.players && game.players.length >= 2) {
          game.players[0].name = tr('common.p1', null, '玩家 1');
          game.players[0].short = tr('common.p1Short', null, 'P1');
          game.players[1].name = tr('common.p2', null, '玩家 2');
          game.players[1].short = tr('common.p2Short', null, 'P2');
        } else if (game.mode === 'online' && game.players && game.players.length >= 2) {
          game.players[0].name = tr('common.you', null, '你');
          game.players[0].short = tr('common.you', null, '你');
          game.players[1].name = tr('common.opp', null, '对手');
          game.players[1].short = tr('common.opp', null, '对手');
        } else if (game.mode === 'level' && game.players && game.players[0]) {
          game.players[0].name = tr('common.you', null, '你');
          game.players[0].short = tr('common.you', null, '你');
        }
        refreshHud();
        updateHint(game.getState());
        updateLiveUI();
        if (renderer && renderer.draw) {
          try { renderer.draw(game.getRenderState()); } catch (e) {}
        }
      }
      if (currentScreen('levels')) refreshLevels();
      if (currentScreen('shop')) refreshShop();
      if (currentScreen('online')) refreshOnlineUI();
      if (currentScreen('result')) {
        if (game.matchResult) renderMatchResultModal(game.matchResult);
        else if (game.levelResult) renderLevelResultModal(game.levelResult);
      }
    }
    updatePauseCountdownUI();
  }
  function applyLanguage(code, silent) {
    if (!Pool.I18n) return;
    var next = Pool.I18n.setLang(code);
    if (!silent) {
      withSave(function () {
        if (!save.settings) save.settings = {};
        save.settings.lang = next;
        persistSave(save);
      });
      // 手动切换语言后同步地址栏 ?lang=，刷新/分享时保持一致（?lang= 原本优先于本地存档）
      try {
        if (window.history && history.replaceState && /^https?:$/.test(location.protocol)) {
          var q = new URLSearchParams(location.search);
          q.set('lang', next);
          var hash = location.hash || '';
          if (/lang=/i.test(hash)) hash = '';
          history.replaceState(null, '', location.pathname + '?' + q.toString() + hash);
        }
      } catch (e) {}
    }
    syncDynamicLanguageUI();
    if (!silent) showToast({ text: tr('lang.switched'), type: 'good' });
  }

  /* ---------------------------------- 存档 ---------------------------------- */
  function defaultSave() {
    return {
      version: 1, coins: 0, stars: {}, cleared: {},
      ownedCues: ['oak'], equipped: 'oak',
      unlockedEmotes: ['like', 'sad'],
      settings: { guide: true, sound: true, chatMuted: false, render3d: true, tilt3d: 0, camMotion3d: true, lang: null },
      record: { wins: 0, losses: 0, matches: 0 },
      createdAt: Date.now()
    };
  }
  function loadSave(existingOnly) {
    var base = defaultSave();
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.createdAt) base.createdAt = parsed.createdAt;
          if (Array.isArray(parsed.onlineResults)) base.onlineResults = parsed.onlineResults.slice(-16);
          if (typeof parsed.coins === 'number') base.coins = parsed.coins;
          if (parsed.stars && typeof parsed.stars === 'object') base.stars = parsed.stars;
          if (parsed.cleared && typeof parsed.cleared === 'object') base.cleared = parsed.cleared;
          if (Array.isArray(parsed.ownedCues)) {
            base.ownedCues = parsed.ownedCues.filter(function (id) { return !!findCue(id); });
            if (base.ownedCues.indexOf('oak') < 0) base.ownedCues.unshift('oak');
          }
          if (parsed.equipped && base.ownedCues.indexOf(parsed.equipped) >= 0) base.equipped = parsed.equipped;
          if (Array.isArray(parsed.unlockedEmotes)) {
            base.unlockedEmotes = parsed.unlockedEmotes.filter(function (id) { return !!findEmote(id); });
          }
          if (base.unlockedEmotes.indexOf('like') < 0) base.unlockedEmotes.unshift('like');
          if (base.unlockedEmotes.indexOf('sad') < 0) base.unlockedEmotes.push('sad');
          if (parsed.settings) {
            base.settings.guide = parsed.settings.guide !== false;
            base.settings.sound = parsed.settings.sound !== false;
            base.settings.chatMuted = parsed.settings.chatMuted === true;
            base.settings.render3d = parsed.settings.render3d !== false;
            base.settings.tilt3d = parsed.settings.tilt3d ? 10 : 0;
            base.settings.camMotion3d = parsed.settings.camMotion3d !== false;
            base.settings.lang = (Pool.I18n && Pool.I18n.normalize) ? Pool.I18n.normalize(parsed.settings.lang) : (parsed.settings.lang || null);
          }
          if (parsed.record) {
            base.record.wins = parsed.record.wins || 0;
            base.record.losses = parsed.record.losses || 0;
            base.record.matches = parsed.record.matches || 0;
          }
          return base;
        }
      }
    } catch (e) { /* 首次运行 / 隐私模式 */ }
    return existingOnly ? null : base;
  }
  // 保留 save 对象身份。结算、购买和偏好变更都在锁内读取最新存档后计算，
  // 不能在写入时才合并旧余额；两个标签同时首通也只能有一次首通奖励。
  function syncSave() {
    var latest = loadSave(true);
    if (!latest) return;
    Object.assign(save, latest);
    if (audio && audio.enabled !== save.settings.sound) {
      audio.setEnabled(save.settings.sound); applySoundUI();
    }
    if (game && (!game.level || game.level.allowGuide !== false)) {
      game.guideEnabled = save.settings.guide;
      updateGuideButton(game.guideEnabled);
    }
    if (game && game.phase === 'menu') game.cue = findCue(save.equipped);
  }
  function withSave(fn) {
    var entered = false;
    function update() { entered = true; syncSave(); return fn(); }
    // 不支持 Web Locks 或浏览器禁止获取锁时仍允许离线游玩。业务回调不可重试。
    function fallback(err) { if (entered) throw err; return update(); }
    try {
      if (!navigator.locks) return update();
      return navigator.locks.request(SAVE_KEY, update).catch(fallback);
    } catch (err) { return fallback(err); }
  }
  function persistSave(s) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); }
    catch (e) { showToast({ text: tr('toast.saveError', null, '无法保存进度，请检查浏览器存储空间或隐私设置'), type: 'foul' }); }
  }
  function findCue(id) {
    for (var i = 0; i < C.cues.length; i++) if (C.cues[i].id === id) return C.cues[i];
    return null;
  }
  function findEmote(id) {
    var list = C.emotes || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* ---------------------------------- 初始化 ---------------------------------- */
  function init() {
    if (initialized) return;
    initialized = true;
    save = loadSave();
    if (Pool.I18n) {
      Pool.I18n.init(save.settings && save.settings.lang);
      if (Pool.I18n.applyDOM) Pool.I18n.applyDOM();
      syncLangButtons();
      renderLangOptions();
      syncSpinPresetTexts();
    }
    audio = new Pool.Audio();
    audio.enabled = save.settings.sound !== false;
    isTouchDevice = detectTouchDevice();
    var spinHint = $('spin-hint');
    if (spinHint) spinHint.textContent = tr(isTouchDevice ? 'spin.hintTouch' : 'spin.hintDesk', null, spinHint.textContent);
    document.body.classList.toggle('touch-device', isTouchDevice);

    var canvas = $('game-canvas');
    var glCanvas = $('gl-canvas');
    try {
      if (!Pool.Renderer) throw new Error('Renderer missing');
      renderer = new Pool.Renderer(canvas);
      var urlRender = '';
      try {
        var qs = String(window.location && window.location.search || '');
        if (/[?&]render=2d(?:&|$)/.test(qs)) urlRender = '2d';
        else if (/[?&]render=3d(?:&|$)/.test(qs)) urlRender = '3d';
      } catch (qe) {}
      var want3d = urlRender === '2d' ? false : (urlRender === '3d' ? true : (save.settings.render3d !== false));
      renderer._onAfterResize = function () {
        syncBodyState();
        applyRendererInsets();
      };
      renderer.on3dPerfAdjust = function () {
        applyRender3DUI();
        showToast({ text: tr('toast.perfLite', null, '检测到帧率偏低，已自动切换 3D 流畅画质'), type: 'info' });
      };
      renderer.on3dAutoFallback = function (reason) {
        if (reason === 'low_fps' && save && save.settings) {
          withSave(function () {
            save.settings.render3d = false;
            persistSave(save);
          });
        }
        if (renderer && renderer.resize) renderer.resize(true);
        applyRendererInsets();
        applyRender3DUI();
        var msg = reason === 'context_lost'
          ? tr('toast.perfContextLost', null, 'WebGL 图形上下文中断，已自动切回经典 2D')
          : tr('toast.perfLowFps', null, '当前设备 3D 性能吃紧，已自动切回经典 2D 以保证流畅');
        showToast({ text: msg, type: 'info' });
      };
      renderer.on3dContextRestored = function () {
        var r3d = renderer && renderer._external3d;
        if (r3d && save && save.settings && save.settings.render3d !== false) {
          r3d.setActive(true);
          r3d.setTilt((save.settings && save.settings.tilt3d) || 0, true);
          r3d.setCamMotion(save.settings.camMotion3d !== false);
        }
        if (renderer && renderer.resize) renderer.resize(true);
        applyRendererInsets();
        applyRender3DUI();
      };
      if (want3d && Pool.Renderer3D && glCanvas && !renderer.compat) {
        var boot3d = function () {
          if (!renderer || renderer._external3d || renderer.compat) return;
          if (save.settings && save.settings.render3d === false) return;
          var r3d = createRenderer3DInstance(glCanvas);
          if (r3d && !r3d.failed) {
            r3d.setTilt((save.settings && save.settings.tilt3d) || 0, true);
            r3d.setCamMotion(save.settings.camMotion3d !== false);
            r3d.setActive(true);
            if (/[?&]perfWatch=1(?:&|$)/.test(String(window.location && window.location.search || ''))) {
              r3d.enablePerfWatch(true);
            }
            if (renderer.resize) renderer.resize(true);
            applyRendererInsets();
            applyRender3DUI();
          } else {
            applyRender3DUI();
          }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(boot3d);
        else setTimeout(boot3d, 0);
      }
      if (renderer.resize) renderer.resize(true);
      applyRendererInsets();
    } catch (e) {
      console.error('Renderer init failed', e);
      renderer = null;
      showBootError(tr('boot.renderFail', { msg: e.message }, '画面初始化失败\n' + e.message + '\n请刷新页面，或换用 Chrome / Edge / 华为浏览器。'));
      return;
    }

    try {
      game = new Pool.Game({
        renderer: renderer,
        audio: audio,
        save: save,
        persist: persistSave,
        withSave: withSave,
        onLocalShot: onOnlineShot,
        onStateSettled: function (s) { onOnlineSettled(s); },
        onCuePlaced: function (p) {
          if (game.mode !== 'online' || !online.active) return;
          p.snapshot = game.exportState();
          if (!Pool.Net.cuePlaced(stamp(p))) recoverConnection();
        },
        onGameOver: onOnlineSettled,
        onPauseChange: function (p) { if (online.active && Pool.Net) Pool.Net.pauseState(p); },
        // 超时由服务器权威判定并广播 turn_timeout；本地只标记避免重复换手
      });
    } catch (e) {
      console.error('Game init failed', e);
      showBootError(tr('boot.gameFail', { msg: e.message }, '游戏初始化失败\n' + e.message + '\n请刷新页面重试。'));
      return;
    }

    bindGameEvents();
    bindUI();
    if (Pool.I18n) syncDynamicLanguageUI();
    window.addEventListener('storage', function (e) {
      if (e.key !== SAVE_KEY || !e.newValue) return;
      syncSave();
      game.emit('save', save);
      if (game.phase === 'menu') refreshMenu();
      else refreshHud();
    });
    // 调试/自动化钩子（不影响正常游玩）
    window.__PROPOOL__ = {
      game: game,
      renderer: renderer,
      audio: audio,
      save: save,
      getPerf: function () {
        return (renderer && renderer._external3d && renderer._external3d.getPerfStats)
          ? renderer._external3d.getPerfStats() : null;
      }
    };
    var heroBg = $('menu-hero-bg');
    if (heroBg && Pool.ASSETS && Pool.ASSETS.heroBg) {
      heroBg.style.backgroundImage = 'url("' + Pool.ASSETS.heroBg + '")';
    }
    var dlHeroBg = $('dl-hero-bg');
    if (dlHeroBg && Pool.ASSETS && Pool.ASSETS.heroBg) {
      dlHeroBg.style.backgroundImage = 'url("' + Pool.ASSETS.heroBg + '")';
    }
    var dlStageArt = $('dl-stage-art');
    if (dlStageArt && Pool.ASSETS && Pool.ASSETS.heroBg) {
      dlStageArt.style.backgroundImage = 'url("' + Pool.ASSETS.heroBg + '")';
    }
    var dlAppIcon = $('dl-app-icon-img');
    if (dlAppIcon && Pool.ASSETS && Pool.ASSETS.appIcon) {
      dlAppIcon.src = Pool.ASSETS.appIcon;
    }
    refreshMenu();
    applySoundUI();
    applyRender3DUI();
    syncCueStyle(game.cue);
    syncBodyState();
    showScreen('menu');

    requestAnimationFrame(loop);
    observeHudInsets();
    window.addEventListener('resize', function () {
      if (chatInputFocused) { pendingResizeAfterChat = true; return; }
      syncBodyState();
      applyRendererInsets();
      if (renderer && renderer.resize) renderer.resize();
      repositionChatBubbles();
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () {
        syncBodyState();
        applyRendererInsets();
        if (renderer && renderer.resize) renderer.resize();
      }, 180);
    });
    document.addEventListener('visibilitychange', function () {
      var r3d = renderer && renderer._external3d;
      if (r3d) r3d._lastActiveTs = 0;
      if (document.hidden && game && game.phase !== 'menu' && game.phase !== 'over' && !game.paused && !game._onlinePaused) {
        openPause();
      }
    });
    initBackExitGuard();
  }

  var backGuardArmed = false;
  var allowingPageExit = false;
  var exitConfirmPausedLocal = false;
  function armBackGuard() {
    if (backGuardArmed || allowingPageExit) return;
    try {
      if (window.history && history.pushState) {
        history.pushState({ poolGuard: true }, '');
        backGuardArmed = true;
      }
    } catch (e) {}
  }
  function closeExitConfirm(resumeIfLocal) {
    closeScreen('exit-confirm');
    if (resumeIfLocal && exitConfirmPausedLocal && game && game.paused && game.mode !== 'online') {
      game.resume();
    }
    exitConfirmPausedLocal = false;
  }
  function initBackExitGuard() {
    window.addEventListener('popstate', function () {
      if (allowingPageExit) {
        // 没有上一份文档时 back() 只会移除保护条目。
        allowingPageExit = backGuardArmed = false;
        showMenu();
        return;
      }
      backGuardArmed = false;
      if (game && game.phase !== 'menu' && game.phase !== 'over') {
        armBackGuard();
        if (!currentScreen('exit-confirm')) {
          if (game.mode !== 'online' && !game.paused) {
            game.pause();
            exitConfirmPausedLocal = true;
          }
          showScreen('exit-confirm', true);
        }
        return;
      }
      var activeScr = document.querySelector('#screens .screen.active');
      if (activeScr && activeScr.id !== 'screen-menu') {
        showMenu();
      }
    });
    window.addEventListener('beforeunload', function (e) {
      if (!allowingPageExit && game && game.phase !== 'menu' && game.phase !== 'over') {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    var stay = $('btn-exit-stay'), stayX = $('btn-exit-stay-x'), toMenu = $('btn-exit-menu'), leavePage = $('btn-exit-leave');
    if (stay) stay.addEventListener('click', function () {
      if (audio) audio.ui();
      closeExitConfirm(true);
      armBackGuard();
    });
    if (stayX) stayX.addEventListener('click', function () {
      if (audio) audio.ui();
      closeExitConfirm(true);
      armBackGuard();
    });
    if (toMenu) toMenu.addEventListener('click', function () {
      if (audio) audio.ui();
      closeExitConfirm(false);
      showMenu();
    });
    if (leavePage) leavePage.addEventListener('click', function () {
      closeExitConfirm(false);
      if (!window.history || history.length <= (backGuardArmed ? 2 : 1)) {
        if (Pool.Net) Pool.Net.leave();
        showMenu();
        return;
      }
      allowingPageExit = true;
      if (window.Pool && Pool.Net) { try { Pool.Net.leave(); } catch (e) {} }
      try {
        if (backGuardArmed && window.history && history.length > 2) history.go(-2);
        else history.back();
      } catch (e) { allowingPageExit = false; showMenu(); }
    });
  }

  function detectTouchDevice() {
    try {
      return window.matchMedia('(pointer: coarse)').matches ||
        (navigator.maxTouchPoints > 0 && window.innerWidth < 1200);
    } catch (e) { return false; }
  }

  function syncBodyState() {
    if (!document.body) return;
    var hud = $('hud');
    var inGame = !!game && game.mode !== 'menu' && game.phase !== 'over' &&
      !!hud && !hud.classList.contains('hidden');
    // 不再用前置遮罩挡住手机：竖屏直接可玩，横屏自动使用紧凑 HUD。
    // 很多微信/手机浏览器不允许锁定方向，旧逻辑会把玩家永久卡在“请横屏”。
    var portrait = !!(isTouchDevice && inGame && window.innerHeight > window.innerWidth);
    if (window.innerWidth > window.innerHeight) portraitOverride = false;
    document.body.classList.toggle('touch-device', isTouchDevice);
    document.body.classList.toggle('ingame', !!inGame);
    document.body.classList.toggle('touch-ingame', !!(isTouchDevice && inGame));
    document.body.classList.toggle('portrait-play', portrait);
    // 双人本地对战：给 body 一个类，CSS 不必依赖 :has()（旧内核不支持会整段失效）
    document.body.classList.toggle('mode-pvp', !!(game && game.mode === 'pvp' && inGame));
    var isOnlineNow = !!(game && game.mode === 'online' && inGame);
    document.body.classList.toggle('mode-online', isOnlineNow);
    if (!isOnlineNow && chatOpen) closeChatPanel();
    document.body.classList.remove('orientation-blocked');
    if (portrait && !portraitHintShown) {
      portraitHintShown = true;
      var ph = $('hint-text');
      if (ph) ph.textContent = tr('hint.portrait', null, '竖向球台 · 右侧力度条下拉蓄力 · 松手出杆');
    }
    if (orientationPaused) {
      orientationPaused = false;
      if (game && game.paused) game.resume();
      var pauseScreen = $('screen-pause');
      if (pauseScreen) pauseScreen.classList.remove('active');
      refreshHud();
    }
  }

  /* 单一真相源：HUD 实际占用的屏幕四边由 DOM 实测，
   * CSS 改控件高度不再需要同步 JS 里的固定 px 数值。
   * 左右侧栏也参与计算 —— 球台会为控件带让位（竖屏时自然偏左）。 */
  function measureInsets() {
    var W = window.innerWidth || 960, H = window.innerHeight || 540;
    var empty = { top: 0, bottom: 0, left: 0, right: 0 };
    if (!document.body.classList.contains('ingame')) return empty;
    function box(sel) {
      var e = document.querySelector(sel);
      if (!e || getComputedStyle(e).display === 'none') return null;
      var b = e.getBoundingClientRect();
      return (b.height > 0 && b.width > 0) ? b : null;
    }
    var top = 0, bottom = 0, b;
    var topEls = ['.hud-top', '.hud-level'];
    for (var i = 0; i < topEls.length; i++) {
      b = box(topEls[i]);
      if (b) top = Math.max(top, Math.ceil(b.bottom));
    }
    b = box('.hud-bottom');
    if (b) bottom = Math.max(0, Math.ceil(H - b.top));
    // 关键：球台与 HUD 之间不允许再"允许重叠"。留 3px 呼吸即可，
    // 台呢必须完整可见 —— 上一版给了 44px 容差，工具键和力度条直接压到台面上。
    var gap = 3;
    top = Math.max(0, top + gap);
    bottom = Math.max(0, bottom + gap);
    var left = 0, right = 0;
    // 右侧控件带：竖屏 / 横屏 / 桌面一律整条让出来，控件绝不压在球台上
    b = box('.hud-side-right');
    if (b) right = Math.max(0, Math.ceil(W - b.left) + gap);
    top = Math.min(top, Math.round(H * 0.26));
    bottom = Math.min(bottom, Math.round(H * 0.26));
    right = Math.min(right, Math.round(W * 0.22));
    return { top: top, bottom: bottom, left: left, right: right };
  }

  var hudInsetsRO = null, insetsPending = false;
  function scheduleInsets() {
    if (insetsPending) return;
    insetsPending = true;
    requestAnimationFrame(function () {
      insetsPending = false;
      applyRendererInsets();
    });
  }

  /* 把球台在屏幕上的实际外框写进 CSS 变量：
     顶栏 / 底栏都以球台宽度为准（用户要求「底栏不能比球台两端更宽」，
     同时「顶栏要拉宽到跟球台一样，才放得下 7 颗球」）。
     另外把右侧控件带的上下边界也写出去，手机端 4 个功能键就贴在它上方/下方。 */
  function syncTableBox() {
    try {
      var root = document.documentElement.style;
      if (!renderer || !renderer.scale || !renderer.worldToScreen || !game.world) return;
      var W = game.world.width, H = game.world.height;
      var xs = [], ys = [], i, s;
      var pts = [[0, 0], [W, 0], [0, H], [W, H]];
      for (i = 0; i < 4; i++) {
        s = renderer.worldToScreen(pts[i][0], pts[i][1]);
        xs.push(s.x); ys.push(s.y);
      }
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      var m = (renderer.FRAME || 0) * renderer.scale;
      var tableL = minX - m;
      var tableW = maxX - minX + 2 * m;
      root.setProperty('--table-l', tableL.toFixed(1) + 'px');
      root.setProperty('--table-w', tableW.toFixed(1) + 'px');
      root.setProperty('--table-cx', (tableL + tableW * 0.5).toFixed(1) + 'px');
      var band = $('hud-side-right');
      if (band) {
        var br = band.getBoundingClientRect();
        var spinEl = $('btn-spin');
        var pwrEl = $('power-block');
        var sr = spinEl ? spinEl.getBoundingClientRect() : null;
        var pr = pwrEl ? pwrEl.getBoundingClientRect() : null;
        var bandTop = (sr && sr.height > 0) ? sr.top : br.top;
        var bandBottom = (pr && pr.height > 0) ? pr.bottom : br.bottom;
        root.setProperty('--band-top', bandTop.toFixed(1) + 'px');
        root.setProperty('--band-bottom', bandBottom.toFixed(1) + 'px');
      }
      var hudTop = document.querySelector('.hud-top');
      if (hudTop) {
        var hr = hudTop.getBoundingClientRect();
        if (hr.bottom > 0) root.setProperty('--hud-top-bottom', hr.bottom.toFixed(1) + 'px');
      }
    } catch (e) { /* ignore */ }
  }

  function applyRendererInsets() {
    if (!renderer || !renderer.setInsets) return;
    var ins = measureInsets();
    renderer.setInsets(ins);
    // 右侧控件带垂直方向跟着「台呢中心」走：台呢中心 = 视口中心 + (上边距 - 下边距)/2
    var shift = Math.round((ins.top - ins.bottom) / 2);
    try {
      document.documentElement.style.setProperty('--band-shift', shift + 'px');
    } catch (e) { /* ignore */ }
    // 立即同步首帧 --table-l / --table-w / --table-cx，避免首条开球提示偏移；
    // 下一帧再复测一次（等待控件带依赖 --band-shift 排版落地）。
    syncTableBox();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(syncTableBox);
  }

  function observeHudInsets() {
    if (hudInsetsRO || typeof ResizeObserver === 'undefined') return;
    hudInsetsRO = new ResizeObserver(scheduleInsets);
    var sels = '.hud-top,.hud-level,.hud-bottom,.hud-side-right';
    var els = document.querySelectorAll(sels);
    for (var i = 0; i < els.length; i++) hudInsetsRO.observe(els[i]);
  }

  /* 启动失败不再黑屏：DOM 层先可见，把异常显示成可读文字 */
  function showBootError(msg) {
    var el = $('boot-error');
    if (el) { el.textContent = msg; el.classList.add('show'); }
    showFatal(msg);
  }

  /* 声明式事件 → 命令分发：DOM 只写 data-action，控制器不持有 DOM 引用 */
  var commandMap = {};
command('online', function () {
  var openOnlineScreen = function (errMsg) {
    var inp = document.getElementById('online-code'); if (inp) inp.value = '';
    showScreen('online'); refreshOnlineUI();
    if (errMsg) setOnlineStatus(errMsg, 'err');
  };
  if (online.active && game && game.mode === 'online' && game.phase !== 'over') {
    hideAllScreens();
    return;
  }
  var finder = window.Pool && Pool.Net && Pool.Net.findRejoinSession;
  if (!finder) { openOnlineScreen(); return; }
  finder().then(function (sess) {
    if (!sess || !sess.code || !sess.seatCode) { openOnlineScreen(); return; }
    showToast({ text: tr('online.reconnectingToast', { code: sess.code }, '检测到未结束的对局，正在重连房间 ' + sess.code + '…'), type: 'info' });
    Pool.Net.rejoin(sess.code, sess.seatCode).then(function (res) {
      if (res && res.type === 'room_joined') {
        online.mySeat = typeof res.seat === 'number' ? res.seat : (typeof sess.seat === 'number' ? sess.seat : -1);
        online.active = true; online.roomClosed = false; online.waiting = false;
        return;
      }
      if (Pool.Net.clearSavedSession) Pool.Net.clearSavedSession(sess.seatCode);
      openOnlineScreen(res && res.code === 'NO_ROOM'
        ? tr('online.rejoinEnded', null, '原对局已结束，可创建或加入新房间')
        : tr('online.rejoinExpired', null, '原房间已失效，可创建或加入新房间'));
    }).catch(function () {
      if (Pool.Net.clearSavedSession) Pool.Net.clearSavedSession(sess.seatCode);
      openOnlineScreen(tr('online.rejoinFailed', null, '重连失败，可创建或加入新房间'));
    });
  });
});
  function command(name, fn) { commandMap[name] = fn; }
  function runCommand(name, el) {
    var fn = commandMap[name];
    if (typeof fn === 'function') fn(el);
  }

  function showFatal(msg) {
    var menu = $('screen-menu');
    if (menu) {
      var p = document.createElement('p');
      p.style.cssText = 'color:#e39a8c;font-size:12px;margin-top:18px;max-width:480px;line-height:1.8';
      p.textContent = msg;
      menu.querySelector('.menu-main').appendChild(p);
    }
  }

  /* 固定步长累加器。
   * 旧版把 dt 直接 clamp 到 50ms：一旦真机掉到 10fps，物理时间每帧只推进 50ms，
   * 球滚成慢动作、一杆要 7 秒才结算完（用户录屏里力度条停在 56% 长达 7 秒就是这个）。
   * 现在：真实经过多少时间就补多少个 1/60 的物理步（单帧最多 6 步防螺旋），
   * 渲染仍然每帧只做一次。低帧率下球速正常、结算时长正常，只是画面帧数少。 */
  var FIXED_STEP = 1 / 60;
  var MAX_STEPS = 6;
  var stepAcc = 0;
  function loop(now) {
    var real = loop._last ? (now - loop._last) / 1000 : FIXED_STEP;
    loop._last = now;
    if (real > 0.25) real = 0.25;       // 切后台回来不要一次补上百帧
    if (real < 0) real = 0;
    if (game) {
      // 在线对战进行中（aim/shooting）不能被隐藏的菜单页挡住物理更新；
      // 只有真正的暂停/结束屏才暂停。
      var inOnlinePlay = game.mode === 'online' && (game.phase === 'aim' || game.phase === 'shooting');
      var pausedLike = game.paused || game.phase === 'menu' || game.phase === 'over' ||
        (activeOverlay() && !inOnlinePlay);
      if (pausedLike) {
        stepAcc = 0;
      } else {
        stepAcc = Math.min(stepAcc + real, FIXED_STEP * MAX_STEPS);
        var steps = 0;
        while (stepAcc >= FIXED_STEP && steps < MAX_STEPS) {
          try { game.update(FIXED_STEP); } catch (e) { console.error('update error', e); }
          stepAcc -= FIXED_STEP;
          steps++;
        }
      }
      if (renderer) {
        try {
          renderer.render(game.getRenderState(), Math.min(real, FIXED_STEP));
          lastRenderError = false;
        } catch (e) {
          if (!lastRenderError) { console.error('render error', e); lastRenderError = true; }
        }
      }
      updateLiveUI();
    }
    requestAnimationFrame(loop);
  }

  /* ---------------------------------- 事件绑定 ---------------------------------- */
  function bindGameEvents() {
    game.on('hud', function () { refreshHud(); });
    game.on('toast', function (t) {
      if (game && game.mode === 'online' && online.active && t) {
        var hasTarget = (typeof t.targetSeat === 'number');
        if (t.toastKey === 'game.foulBreakToast' || t.toastKey === 'game.foulNormalToast') {
          var freeSeat = hasTarget ? t.targetSeat : (1 - game.activePlayer);
          var freeWho = tr(freeSeat === online.mySeat ? 'common.you' : 'common.opp', null, freeSeat === online.mySeat ? '你' : '对手');
          var reasonText = t.reasonKey ? tr(t.reasonKey, t.reasonParams) : '';
          var fTxt = t.toastKey === 'game.foulBreakToast'
            ? tr('game.foulBreakToast', { reason: reasonText, who: freeWho, suffix: t.oppIsAI ? tr('game.foulBreakSuffixAI') : tr('game.foulBreakSuffixHuman') })
            : tr('game.foulNormalToast', { reason: reasonText, who: freeWho });
          showToast({ text: fTxt, type: t.type });
          return;
        }
        if (t.toastKey === 'game.turnSwitchToast') {
          var turnSeat = hasTarget ? t.targetSeat : game.activePlayer;
          var turnWho = tr(turnSeat === online.mySeat ? 'common.you' : 'common.opp', null, turnSeat === online.mySeat ? '你' : '对手');
          var missTxt = tr(t.missKey || 'game.missNone');
          showToast({ text: tr('game.turnSwitchToast', { miss: missTxt, who: turnWho }), type: t.type });
          return;
        }
        if (typeof t.text === 'string' && (!Pool.I18n || Pool.I18n.getLang() === 'zh-CN')) {
          var txt = t.text;
          var fw = ((hasTarget ? t.targetSeat : (1 - game.activePlayer)) === online.mySeat) ? '你' : '对手';
          var tw = ((hasTarget ? t.targetSeat : game.activePlayer) === online.mySeat) ? '你' : '对手';
          if (txt.indexOf('轮到 ') >= 0) txt = txt.replace(/轮到 (?:你|对手)/, '轮到 ' + tw);
          if (txt.indexOf('自由球') >= 0) txt = txt.replace(/(?:你|对手)自由球/, fw + '自由球');
          showToast({ text: txt, type: t.type });
          return;
        }
      }
      showToast(t);
    });
    game.on('turn', onTurn);
    game.on('spin', function (d) { setSpinUI(d.x, d.y); });
    game.on('guide', function (on) { updateGuideButton(on); });
    game.on('charge', function () { updatePowerUI(game.getState()); });
    game.on('matchOver', showMatchResult);
    game.on('levelOver', showLevelResult);
    game.on('save', function () { refreshMenuCoins(); if (currentScreen('shop')) refreshShop(); if (currentScreen('levels')) refreshLevels(); });
    game.on('cue', function (s) { applyCue(s.cue); refreshHud(); });
    game.on('started', function (s) { syncCueStyle(s.cue); });
    game.on('ballinhand', function () {
      updateHint(game.getState());
      if (game.isHumanTurn()) {
        showToast({ text: tr('toast.ballInHand', null, '自由球 · 按住球桌拖动母球摆放，松手放下'), type: 'info' });
      }
    });
    game.on('ai', function (d) { updateHint(game.getState()); });
    game.on('pause', function (on) {
      if (!on) {
        var pause = $('screen-pause');
        if (pause) pause.classList.remove('active');
      }
    });

    bindAnalytics();
  }

  /* ---------------------------------- 行为埋点 ---------------------------------- */
  /* 第一方埋点：GET /games/pool/e.gif?e=<事件>，由 nginx 写独立日志。
     不引入任何第三方 SDK，不采集身份信息，sessionStorage 只存一个随机串用于去重。
     官方域名走同源相对路径；itch.io 分发版（iframe 内）跨域上报到官方站点并带 src=itch。
     其他自托管 / 本地副本不发送。任何异常都必须静默吞掉——埋点绝不能影响游戏本身。 */
  function bindAnalytics() {
    var sid = '';
    try {
      sid = sessionStorage.getItem('kq-sid') || '';
      if (!sid) {
        sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        sessionStorage.setItem('kq-sid', sid);
      }
    } catch (e) {
      sid = 'na';
    }

    function send(ev, extra) {
      try {
        // file:// 本地预览时相对路径会解析成 file:///C:/games/... 并报
        // ERR_FILE_NOT_FOUND；线上 HTTPS 才是埋点的目标环境，直接跳过本地。
        if (location.protocol === 'file:') return;
        // 开源友好：只在本项目官方部署域名与 itch.io 分发版发送。
        // 其他人 clone / 本地 / 自托管运行时不会向作者服务器发任何数据。
        var h = location.hostname;
        var official = h === 'xingshuwen.com' || h === 'www.xingshuwen.com';
        var itch = !official && /(^|\.)itch\.(zone|io)$/i.test(h);
        if (!official && !itch) return;
        // itch 的 iframe 在 itch.zone 域下，相对路径会指向 itch 自身；
        // 用协议相对地址跨域上报（也避免在源码里写死协议前缀触发单文件静态校验）。
        var endpoint = official ? '/games/pool/e.gif' : '//www.xingshuwen.com/games/pool/e.gif';
        var q = '?e=' + encodeURIComponent(ev) + '&sid=' + sid + '&v=1&t=' + Date.now();
        if (extra) q += '&' + extra;
        if (itch) q += '&src=itch';
        var img = new Image();
        img.src = endpoint + q;
      } catch (e) { /* 静默 */ }
    }
    // 供在线房间、聊天、表情等模块复用；仍只在官方域名与 itch.io 分发版发送。
    try { (window.Pool = window.Pool || {}).track = send; } catch (e) {}

    // 每局只报一次「开球」：收到 started 后，第一次出杆即为开球
    var awaitingBreak = false;

    game.on('started', function () {
      send('start', 'm=' + (game.mode || 'unknown'));
      awaitingBreak = true;
    });

    game.on('shot', function () {
      // 每次出杆后，下次瞄准的角度尺从视觉中线重新开始。
      lastAngleCursorX = -1;
      var angleStrip = $('angle-strip'), angleCursor = $('angle-strip-cursor');
      if (angleStrip && angleCursor) angleCursor.style.left = Math.round((angleStrip.clientWidth || 0) * 0.5) + 'px';
      if (!awaitingBreak) return;
      awaitingBreak = false;
      send('break', 'm=' + (game.mode || 'unknown'));
    });

    game.on('levelOver', function (r) {
      awaitingBreak = false;
      var ok = !!(r && r.success);
      send(ok ? 'clear' : 'fail', 'm=level&lv=' + encodeURIComponent((r && r.levelId) || ''));
    });

    game.on('matchOver', function (r) {
      awaitingBreak = false;
      if (game.mode !== 'ai') return; // 双人模式不计胜负
      send(r && r.winner === 0 ? 'win' : 'lose', 'm=ai&d=' + encodeURIComponent(game.difficulty || ''));
    });

    send('open');
  }

  function registerCommands() {
    command('shop', function () { refreshShop(); showScreen('shop'); });
    command('help', function () { showScreen('help'); });
    command('levels', function () { refreshLevels(); showScreen('levels'); });
    command('menu', function () { showMenu(); });
    command('rematch', function () {
      if (game && game.mode === 'online') {
        if (!online.active || online.roomClosed || !Pool.Net) {
          showOpponentLeftConfirm(tr('online.oppLeftMsg', null, '对方已离开当前房间，无法继续再来一局。'));
          return;
        }
        online.rematchRequested = true;
        Pool.Net.rematch();
        showToast({ text: tr('online.rematchSentToast', null, '已请求再来一局 · 等待对方同意开始'), type: 'info' });
        var box = $('result-actions');
        if (box) box.innerHTML = '<div class="rematch-wait">' + tr('online.rematchWaitingShort', null, '等待对方同意开始…') + '</div>' + resultButton(tr('online.backMenu', null, '返回主菜单'), 'menu', false);
        return;
      }
      startMatch(game.mode === 'level' ? 'ai' : game.mode, game.difficulty);
    });
    command('restart', function () { restartGame(); });
    command('quit', function () { showMenu(); });
    command('resume', function () { resumeGame(); });
    command('fullscreen', toggleFullscreen);
    command('back', function () { showMenu(); });
    command('open-lang', function () {
      langReturnScreen = currentScreen('pause') ? 'pause' : 'menu';
      renderLangOptions();
      showScreen('lang', true);
    });
    command('close-lang', function () { closeScreen('lang'); });
  }

  function bindUI() {
    registerCommands();
    // 手机端手指按压与划过按钮实时交互动效
    var _activeTouchBtn = null;
    var TOUCH_BTN_SEL = '.menu-btn, .menu-sub-actions button, .btn-primary, .btn-ghost, .back-btn, .online-back, .icon-btn, .difficulty-card, .level-card:not(.locked), .angle-step, #btn-touch-shoot, .spin-presets button, .online-primary, .showcase-edit, #online-join-btn, .pause-resume-btn, .lang-pill, .lang-option';
    function setTouchHover(el) {
      if (_activeTouchBtn === el) return;
      if (_activeTouchBtn) _activeTouchBtn.classList.remove('is-touch-active');
      _activeTouchBtn = el || null;
      if (_activeTouchBtn) _activeTouchBtn.classList.add('is-touch-active');
    }
    document.addEventListener('touchstart', function (e) {
      var t = e.target && e.target.closest ? e.target.closest(TOUCH_BTN_SEL) : null;
      if (t) setTouchHover(t);
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!e.touches || !e.touches[0]) return;
      var el = document.elementFromPoint(e.touches[0].clientX, e.touches[0].clientY);
      var t = el && el.closest ? el.closest(TOUCH_BTN_SEL) : null;
      setTouchHover(t);
    }, { passive: true });
    document.addEventListener('touchend', function () { setTouchHover(null); }, { passive: true });
    document.addEventListener('touchcancel', function () { setTouchHover(null); }, { passive: true });
    // 手机端浏览器（尤其 iOS Safari/X5）需要 touchend/click 解锁且切后台可能中断，持续监听直到处于 running
    function ensureAudioUnlocked() {
      if (audio && save.settings.sound !== false && (!audio.ctx || audio.ctx.state !== 'running')) audio.unlock();
    }
    ['pointerdown', 'touchend', 'click', 'keydown'].forEach(function (evName) {
      document.addEventListener(evName, ensureAudioUnlocked, { passive: true });
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) ensureAudioUnlocked();
    });

    document.addEventListener('click', function (e) {
      var actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        e.preventDefault();
        handleAction(actionEl.getAttribute('data-action'), actionEl);
        return;
      }
      var langOpt = e.target.closest('[data-lang-code]');
      if (langOpt) {
        e.preventDefault();
        var langCode = langOpt.getAttribute('data-lang-code');
        applyLanguage(langCode, false);
        closeScreen('lang');
        if (audio) audio.ui();
        return;
      }
      if (e.target && e.target.id === 'screen-lang') {
        closeScreen('lang');
        if (audio) audio.ui();
        return;
      }
      var diff = e.target.closest('.difficulty-card');
      if (diff) {
        var cards = document.querySelectorAll('.difficulty-card');
        for (var i = 0; i < cards.length; i++) cards[i].classList.remove('selected');
        diff.classList.add('selected');
        selectedDifficulty = diff.getAttribute('data-difficulty') || 'normal';
        if (audio) audio.ui();
        return;
      }
      var shopBtn = e.target.closest('[data-cue-action]');
      if (shopBtn) {
        var cueAct = shopBtn.getAttribute('data-cue-action');
        var cueId = shopBtn.getAttribute('data-cue-id');
        if (cueAct === 'buy') openShopConfirm('cue', cueId);
        else withSave(function () { handleCueAction(cueId, cueAct); });
        return;
      }
      var shopTabBtn = e.target.closest('[data-shop-tab]');
      if (shopTabBtn) {
        shopTab = shopTabBtn.getAttribute('data-shop-tab') === 'emotes' ? 'emotes' : 'cues';
        refreshShop();
        if (audio) audio.ui();
        return;
      }
      var emoteBuyBtn = e.target.closest('[data-emote-shop-buy]');
      if (emoteBuyBtn && game && game.buyEmote) {
        openShopConfirm('emote', emoteBuyBtn.getAttribute('data-emote-shop-buy'));
        return;
      }
      if (chatOpen) {
        var inChatPanel = e.target.closest('#chat-panel, #btn-chat, #avatar-0');
        if (!inChatPanel) closeChatPanel();
      }
      var levelCard = e.target.closest('[data-level-id]');
      if (levelCard && !levelCard.classList.contains('locked')) {
        startLevelById(levelCard.getAttribute('data-level-id'));
      }
    });

    $('btn-start-solo').addEventListener('click', function () { startMatch('ai', selectedDifficulty); });
    $('btn-guide').addEventListener('click', function () {
      withSave(function () { game.toggleGuide(); });
      if (audio) audio.ui();
    });
    $('btn-sound').addEventListener('click', toggleSound);
    $('btn-pause').addEventListener('click', function () { openPause(); });
    $('btn-spin').addEventListener('click', function () { toggleSpinPanel(); });
    bindChatUI();
    initOnline();
    bindShopConfirm();
    $('spin-close').addEventListener('click', function () { closeSpinPanel(); });

    var canvas = $('game-canvas');
    canvas.addEventListener('pointerdown', onCanvasDown);
    canvas.addEventListener('pointermove', onCanvasMove);
    canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      // 右键切换：已打开则总是允许关闭，否则需可操作状态才打开
      var widget = $('spin-widget');
      if (widget && widget.classList.contains('open')) { closeSpinPanel(); return; }
      if (!canHumanAct()) return;
      openSpinPanel();
    });
    document.addEventListener('pointerup', onCanvasUp);
    document.addEventListener('pointercancel', onCanvasUp);
    window.addEventListener('blur', function () {
      canvasPointer = chargeOwner = null;
      touchAiming = false;
      if (game) {
        if (game.cueDragging) game.endCueDrag();
        if (game.charging) game.cancelCharge();
        game.setFineAim(false);
      }
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    bindSpinWidget();
    bindAngleControls();
    bindPowerTrack();
    bindAngleStrip();
    bindSpinPresets();
    bindTouchShoot();
    bindOrientationControls();
    $('spin-ball').addEventListener('dblclick', function (e) {
      e.preventDefault();
      game.resetSpin();
      setSpinUI(0, 0);
      if (audio) audio.ui();
    });
  }

  function bindSpinWidget() {
    var ball = $('spin-ball');
    function updateFromEvent(e) {
      var r = ball.getBoundingClientRect();
      var cx = r.left + r.width / 2;
      var cy = r.top + r.height / 2;
      var nx = (e.clientX - cx) / (r.width * 0.44);
      var ny = (e.clientY - cy) / (r.height * 0.44);
      var len = Math.sqrt(nx * nx + ny * ny);
      if (len > 1) { nx /= len; ny /= len; }
      game.setSpin(nx, -ny);
    }
    ball.addEventListener('pointerdown', function (e) {
      if (!canHumanAct()) return;
      e.preventDefault(); e.stopPropagation();
      spinDragging = true;
      ball.setPointerCapture(e.pointerId);
      updateFromEvent(e);
      if (audio) audio.unlock();
    });
    ball.addEventListener('pointermove', function (e) {
      if (!spinDragging) return;
      e.preventDefault(); e.stopPropagation();
      updateFromEvent(e);
    });
    ball.addEventListener('pointerup', function () { spinDragging = false; });
    ball.addEventListener('pointercancel', function () { spinDragging = false; });
    ball.addEventListener('click', function (e) { e.stopPropagation(); });
  }

  /* ------------------------------ 触屏 / 精准控制 ------------------------------ */
  function bindAngleControls() {
    var btns = document.querySelectorAll('[data-angle-step]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!game || !game.canShoot()) return;
        var deg = parseFloat(this.getAttribute('data-angle-step'));
        if (!isFinite(deg)) return;
        game.fineTune(deg * Math.PI / 180);
        updateAngleUI(game.getState());
        if (audio) audio.ui();
      });
    }
  }

  function normalizeAngleDeg(rad) {
    var d = (rad || 0) * 180 / Math.PI;
    d = ((d + 180) % 360 + 360) % 360 - 180;
    return d;
  }

  var lastAngleCursorX = -1;

  function updateAngleUI(s) {
    var el = $('angle-readout');
    if (!game) return;
    var deg = normalizeAngleDeg(game.aimAngle);
    // 角度尺保持中性中心，不把上一杆的世界角度误显示成刻度偏移。
    if (el) { el.textContent = ''; el.setAttribute('aria-label', tr('hud.angleReadoutAria', null, '当前瞄准角度')); }
    // 游标固定中线；拖拽仍然改变 aimAngle，视觉刻度不跟着世界角度漂移。
    var strip = $('angle-strip');
    if (strip) {
      var w = strip.clientWidth || 0;
      var cursor = $('angle-strip-cursor');
      if (w > 12 && cursor) {
        var ratio = U.clamp(deg / 180, -1, 1);
        var cxp = Math.round((ratio * 0.5 + 0.5) * (w - 14) + 7);
        if (cxp !== lastAngleCursorX) {
          lastAngleCursorX = cxp;
          cursor.style.left = cxp + 'px';
        }
      }
    }
  }

  /* 潘晓婷教学中的 11 个击球点：中心 1 + 竖线 4（高/中高/中低/低）
     + 横线 2（左塞/右塞）+ 四角 4（高低杆 × 左右塞）。
     每个点都有独立名称与实战效果，预设按钮与说明共用这一张表。 */
  var SPIN_POINTS = [
    { name: '中杆', x: 0, y: 0,
      desc: '中杆 · 定杆：出杆无自转，先滑动后自然滚动；短距离撞击后基本停在原地，分离角接近 90°。' },
    { name: '中高杆', x: 0, y: 0.35,
      desc: '中高杆 · 轻微前冲：微弱前旋，走位柔和不飘，容错率最高，是实战使用率最高的衔接杆法。' },
    { name: '高杆', x: 0, y: 0.7,
      desc: '高杆 · 跟进：强烈前旋，撞击后沿原方向持续跟进，分离角小于 90°，适合向前衔接下一杆。' },
    { name: '中低杆', x: 0, y: -0.35,
      desc: '中低杆 · 轻微回缩：微弱后旋，母球碰球后轻轻减速或小幅回缩，是高低杆之间的柔和过渡。' },
    { name: '低杆', x: 0, y: -0.7,
      desc: '低杆（后斯登）· 回缩：强烈后旋，撞击后反向回缩，分离角大于 90°，可避开前方障碍球。' },
    { name: '左塞', x: -0.7, y: 0,
      desc: '左塞：水平侧旋，直线段几乎不偏，吃库后向左改变反弹角，用于贴库球与多库走位。' },
    { name: '右塞', x: 0.7, y: 0,
      desc: '右塞：水平侧旋，直线段几乎不偏，吃库后向右改变反弹角，用于贴库球与多库走位。' },
    { name: '高杆左塞', x: -0.5, y: 0.5,
      desc: '高杆左塞：先向前跟进，吃库后侧旋向左释放，走出大角度折线，可绕开障碍球。' },
    { name: '高杆右塞', x: 0.5, y: 0.5,
      desc: '高杆右塞（偷塞）：先跟进，吃库后向右折出；夹角加塞可打出偷塞效果，实现跨台走位。' },
    { name: '低杆左塞', x: -0.5, y: -0.5,
      desc: '低杆左塞：先向后回缩，吃库后叠加左塞偏移，适合精准多库救位。' },
    { name: '低杆右塞', x: 0.5, y: -0.5,
      desc: '低杆右塞：先回缩，吃库后叠加右塞偏移，走出非常规线路。' }
  ];
  function spinPointAt(x, y) {
    for (var i = 0; i < SPIN_POINTS.length; i++) {
      var p = SPIN_POINTS[i];
      if (Math.abs(x - p.x) < 0.08 && Math.abs(y - p.y) < 0.08) return p;
    }
    return null;
  }
  function spinDescription(x, y) {
    var hit = spinPointAt(x, y);
    if (Pool.I18n && Pool.I18n.spinDesc) return Pool.I18n.spinDesc(x, y);
    if (hit) return hit.desc;
    // 拖拽到非预设点时按区间给通用说明
    var side = x > 0.25 ? '右塞' : x < -0.25 ? '左塞' : '';
    var strong = Math.abs(y) > 0.55;
    var vert = y > 0.25 ? (strong ? '高杆' : '中高杆') : y < -0.25 ? (strong ? '低杆' : '中低杆') : '';
    if (vert && side) return vert + side + '：复合击球点，' + (y > 0 ? '先跟进' : '先回缩') + '，吃库后向' + (x > 0 ? '右' : '左') + '偏转。';
    if (vert) return vert + '：' + (y > 0 ? '母球撞击后向前跟进。' : '母球撞击后向后回缩。');
    if (side) return side + '：母球碰库后改变反弹角，可用来修正走位。';
    return '中杆：母球平稳向前滚动，撞击后沿分离角自然走位。';
  }

  function updateSpinDescription(x, y) {
    var desc = $('spin-desc');
    if (desc) desc.textContent = spinDescription(x, y);
    var presets = document.querySelectorAll('[data-spin-x]');
    for (var i = 0; i < presets.length; i++) {
      var px = parseFloat(presets[i].getAttribute('data-spin-x')) || 0;
      var py = parseFloat(presets[i].getAttribute('data-spin-y')) || 0;
      presets[i].classList.toggle('active', Math.abs(x - px) < 0.08 && Math.abs(y - py) < 0.08);
    }
  }

  function bindSpinPresets() {
    var presets = document.querySelectorAll('[data-spin-x]');
    for (var i = 0; i < presets.length; i++) {
      presets[i].addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!canHumanAct()) return;
        var sx = parseFloat(this.getAttribute('data-spin-x')) || 0;
        var sy = parseFloat(this.getAttribute('data-spin-y')) || 0;
        game.setSpin(sx, sy);
        setSpinUI(game.spinX, game.spinY);
        if (audio) audio.ui();
      });
    }
  }

  /* 力度条：按住即自动蓄力，向下拖拽则「拉到哪就是多少力度」，松手出杆。
   * 与画布左键 / Space / 触屏出杆按钮共用同一套 beginCharge/releaseShot。 */
function bindPowerTrack() {
    var track = $("power-track");
    if (!track) return;
    var hit = $("power-block") || track;
    var dragId = null, startY = 0, lastY = 0, startPower = 0, travel = 120;
    function powerFromY(y) { return U.clamp01(startPower + (y - startY) / travel); }
    function applyPower(p) { game.setChargeManual(U.clamp01(p)); updatePowerUI(game.getState()); }
    hit.addEventListener("pointerdown", function (e) {
      if (!canHumanAct() || game.charging) return;
      e.preventDefault(); e.stopPropagation();
      if (audio) audio.unlock();
      dragId = e.pointerId;
      startY = e.clientY; lastY = e.clientY;
      startPower = game.power || 0;
      var tr = track.getBoundingClientRect();
      travel = Math.max(80, (tr.height || 160) * 0.82);
      try { hit.setPointerCapture(e.pointerId); } catch (err) {}
      if (game.beginCharge()) {
        chargeOwner = 'track';
        applyPower(Math.max(startPower, 0.015));
      } else dragId = null;
    });
    hit.addEventListener("pointermove", function (e) {
      if (dragId === null || e.pointerId !== dragId || chargeOwner !== 'track') return;
      e.preventDefault(); e.stopPropagation();
      lastY = e.clientY;
      applyPower(powerFromY(lastY));
    });
    function finish(e) {
      if (dragId === null || (e && e.pointerId !== dragId)) return;
      if (e) { e.preventDefault(); e.stopPropagation(); if (typeof e.clientY === "number") lastY = e.clientY; }
      if (chargeOwner !== 'track') { dragId = null; return; }
      chargeOwner = null;
      // 松开前再按最后一次位置计算一次，避免快速滑动时 pointermove 丢失
      if (game.charging) applyPower(powerFromY(lastY));
      dragId = null;
      if (game.charging) {
        if ((game.power || 0) < 0.02 && typeof game.cancelCharge === "function") {
          game.cancelCharge();
        } else {
          game.releaseShot(); aimLocked = false;
        }
        updatePowerUI(game.getState());
      }
    }
    hit.addEventListener("pointerup", finish);
    hit.addEventListener("pointercancel", function (e) {
      if (e.pointerId !== dragId || chargeOwner !== 'track') return;
      chargeOwner = dragId = null;
      if (game.charging && typeof game.cancelCharge === "function") game.cancelCharge();
      updatePowerUI(game.getState());
    });
}

  /* 底部角度刻度尺：左右拖拽做角度精调（每像素 0.02°）。
   * 球台外的角度调整只允许走这里，不经过画布。 */
  function bindAngleStrip() {
    var strip = $('angle-strip');
    if (!strip) return;
    var dragId = null, lastX = 0, sens = 0.12;
    strip.addEventListener('pointerdown', function (e) {
      if (!canHumanAct() || game.charging) return;
      e.preventDefault(); e.stopPropagation();
      if (audio) audio.unlock();
      dragId = e.pointerId;
      lastX = e.clientX;
      // 手指比鼠标粗，灵敏度放大到 0.42°/px；鼠标 0.12°/px 保留精细微调
      // 参考实机：角度条要有钝感，手指每像素 0.12°，鼠标 0.06°。
      sens = (e.pointerType === 'touch' || e.pointerType === 'pen') ? 0.07 : 0.05;
      strip.classList.add('is-dragging');
      try { strip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    window.addEventListener('pointermove', function (e) {
      if (dragId === null || e.pointerId !== dragId) return;
      e.preventDefault(); e.stopPropagation();
      var dx = e.clientX - lastX;
      lastX = e.clientX;
      if (!dx) return;
      game.fineTune(dx * sens * Math.PI / 180);
      updateAngleUI(game.getState());
    });
    function finish(e) {
      if (dragId === null || (e && e.pointerId !== dragId)) return;
      if (e) { e.preventDefault(); e.stopPropagation(); }
      dragId = null;
      strip.classList.remove('is-dragging');
      updateAngleUI(game.getState());
    }
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }

  function bindTouchShoot() {
    shootButton = $('btn-touch-shoot') || $('btn-shot');
    if (!shootButton) return;
    var btn = shootButton;
    function start(e) {
      if (!canHumanAct()) return;
      e.preventDefault();
      if (audio) audio.unlock();
      if (!game.beginCharge()) return;
      touchCharging = true;
      chargeOwner = e.pointerId;
      btn.classList.add('is-charging');
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      updatePowerUI(game.getState());
    }
    function end(e) {
      if (!touchCharging || e.pointerId !== chargeOwner) return;
      chargeOwner = null;
      if (e) e.preventDefault();
      touchCharging = false;
      btn.classList.remove('is-charging');
      if (game && game.charging) {
        game.releaseShot();
        try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { /* ignore */ }
      }
      updatePowerUI(game.getState());
      updateTouchShootState(game.getState());
    }
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', function (e) {
      if (!touchCharging || e.pointerId !== chargeOwner) return;
      chargeOwner = null;
      if (e) e.preventDefault();
      touchCharging = false;
      btn.classList.remove('is-charging');
      if (game && game.charging) game.cancelCharge();
      updatePowerUI(game.getState());
    });
    btn.addEventListener('click', function (e) { e.preventDefault(); });
  }

  function updateTouchShootState(s) {
    if (!shootButton || !s) return;
    if (!s.charging) chargeOwner = null;
    if (!s.charging && touchCharging) {
      touchCharging = false;
      shootButton.classList.remove('is-charging');
    }
    var ready = s.phase === 'aim' && !s.paused && game.isHumanTurn() && !s.ballInHand && !s.cueDragging;
    shootButton.classList.toggle('is-ready', !!ready);
    shootButton.classList.toggle('is-disabled', !ready && !s.charging);
    shootButton.setAttribute('aria-disabled', ready ? 'false' : 'true');
  }

  function bindOrientationControls() {
    var enter = $('btn-orientation');
    if (enter) {
      enter.addEventListener('click', function (e) {
        e.preventDefault();
        if (audio) audio.unlock();
        attemptLandscape();
      });
    }
    var fsBtn = $('btn-fullscreen');
    if (fsBtn) {
      fsBtn.addEventListener('click', function (e) {
        e.preventDefault();
        if (audio) audio.unlock();
        toggleFullscreen();
      });
    }
    // 全屏状态变化时同步按钮按下态，玩家一眼能看出现在是不是全屏
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
    syncFullscreenButton();
    var back = $('btn-orientation-back');
    if (back) {
      back.addEventListener('click', function (e) {
        e.preventDefault();
        showMenu();
      });
    }
    var skip = $('btn-orientation-skip');
    if (skip) {
      skip.addEventListener('click', function (e) {
        e.preventDefault();
        enterPortraitPlay();
      });
    }
  }

  /* 全屏按钮的按下态（X5 只认 webkitfullscreenchange） */
  function syncFullscreenButton() {
    var btn = $('btn-fullscreen');
    if (!btn) return;
    var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? tr('hud.fsExitTitle', null, '退出全屏 (F)') : tr('hud.fsTitle', null, '全屏 (F)');
    document.body.classList.toggle('is-fullscreen', on);
  }

  function enterPortraitPlay() {
    portraitOverride = true;
    document.body.classList.remove('orientation-blocked');
    document.body.classList.add('portrait-play');
    orientationPaused = false;
    if (game && game.paused) game.resume();
    var pauseScreen = $('screen-pause');
    if (pauseScreen) pauseScreen.classList.remove('active');
    applyRendererInsets();
    if (renderer && renderer.resize) renderer.resize();
    refreshHud();
    showToast({ text: tr('toast.portraitEntered', null, '已竖屏进入；横屏视野更好，建议横屏'), type: 'info' });
  }

  function attemptLandscape() {
    var root = document.documentElement;
    var p = null;
    try { p = root.requestFullscreen ? root.requestFullscreen() : (root.webkitRequestFullscreen ? root.webkitRequestFullscreen() : null); } catch (e) { p = null; }
    var lock = function () {
      try {
        if (screen.orientation && screen.orientation.lock) {
          var q = screen.orientation.lock('landscape');
          if (q && q.catch) q.catch(function () {});
        }
      } catch (e) { /* iOS 等不支持 */ }
      setTimeout(function () {
        syncBodyState();
        applyRendererInsets();
        if (renderer && renderer.resize) renderer.resize();
      }, 420);
    };
    if (p && p.then) p.then(lock).catch(lock); else lock();
    setTimeout(function () {
      if (window.innerHeight > window.innerWidth) {
        // 手机浏览器/微信不一定允许锁定方向；不要让玩家卡死在引导页
        enterPortraitPlay();
      }
    }, 900);
  }

  function isTouchEvent(e) {
    return !!e && (e.pointerType === 'touch' || e.pointerType === 'pen');
  }

  function onTouchCanvasDown(e) {
    if (!canHumanAct()) return;
    if (!pointInTable(e)) return;
    var s = game.getState();
    var p = screenToWorld(e);
    if (!p) return;
    if (audio) audio.unlock();
    // 自由球：按住母球就“抓起来”，拖动跟手；点空白处则直接把球放到那里
    if (s.ballInHand || s.ballReAdjust) {
      if (s.ballInHand || cueScreenDist(e) < cueGrabRadius()) {
        if (game.beginCueDrag(p.x, p.y)) {
          canvasPointer = e.pointerId;
          e.preventDefault();
          return;
        }
      }
      if (s.ballInHand) {
        if (!game.placeCueAt(p.x, p.y) && audio) audio.ui();
        return;
      }
    }
    var cue = game.world.getBall('cue');
    if (cue && cue.active !== false && renderer && renderer.worldToScreen) {
      try {
        var cp = renderer.worldToScreen(cue.x, cue.y);
        var canvas = $('game-canvas');
        var r = canvas.getBoundingClientRect();
        var dx = cp.x - (e.clientX - r.left);
        var dy = cp.y - (e.clientY - r.top);
        if (Math.sqrt(dx * dx + dy * dy) < 22) {
          openSpinPanel();
          return;
        }
      } catch (err) { /* ignore */ }
    }
    // 触屏没有 L 键。选好杆法后再次触碰球台即开始一次新的拖动瞄准。
    aimLocked = false;
    canvasPointer = e.pointerId;
    touchAiming = true;
    try { $('game-canvas').setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    game.aimAt(p.x, p.y);
    e.preventDefault();
  }

  /* ---------------------------------- 画布输入 ---------------------------------- */
  function activeOverlay() {
    return !!document.querySelector('#screens .screen.active');
  }

  function currentScreen(name) {
    var el = $('screen-' + name);
    return !!(el && el.classList.contains('active'));
  }

  function canHumanAct() {
    if (!game || !game.world) return false;
    var s = game.getState();
    return s.phase === 'aim' && !s.paused && game.isHumanTurn() && s.mode && !activeOverlay();
  }

  /* 母球在屏幕上的像素距离 —— 用于判断“这一下是不是想抓球” */
  function cueScreenDist(e) {
    if (!renderer || !renderer.worldToScreen || !game || !game.world) return Infinity;
    var cue = game.world.getBall('cue');
    if (!cue) return Infinity;
    try {
      var cp = renderer.worldToScreen(cue.x, cue.y);
      var r = $('game-canvas').getBoundingClientRect();
      var dx = cp.x - (e.clientX - r.left);
      var dy = cp.y - (e.clientY - r.top);
      return Math.sqrt(dx * dx + dy * dy);
    } catch (err) { return Infinity; }
  }

  /* 抓球半径：球半径的 2.2 倍，且不小于 24px，保证手指点得中 */
  function cueGrabRadius() {
    var r = 26;
    if (renderer && renderer.scale && renderer.ballRadius) {
      r = Math.max(24, renderer.scale * renderer.ballRadius * 2.2);
    }
    return r;
  }

  function screenToWorld(e) {
    if (!renderer || !renderer.screenToWorld) return null;
    var canvas = $('game-canvas');
    var r = canvas.getBoundingClientRect();
    try {
      return renderer.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    } catch (err) {
      return null;
    }
  }

  /* 只有台呢范围内才能调整球杆角度；球台外一律交给底部角度条。
   * screenToWorld 返回的是世界坐标（竖屏旋转已逆变换），因此竖屏同样成立。 */
  function pointInTable(e) {
    var p = screenToWorld(e);
    if (!p) return false;
    var W = C.table.width, H = C.table.height, m = 0.015;
    return p.x >= -m && p.x <= W + m && p.y >= -m && p.y <= H + m;
  }

  function onCanvasDown(e) {
    if (e.button !== 0) return;
    if (chatOpen) { closeChatPanel(); return; }
    if (!canHumanAct() || game.charging || canvasPointer !== null) return;
    if (isTouchEvent(e)) { onTouchCanvasDown(e); return; }
    if (!pointInTable(e)) return;
    var s = game.getState();
    var p = screenToWorld(e);
    if (!p) return;
    if (audio) audio.unlock();

    // 自由球：按住母球就“抓起来”，拖动跟手；点空白处则直接把球放到那里
    if (s.ballInHand || s.ballReAdjust) {
      if (s.ballInHand || cueScreenDist(e) < cueGrabRadius()) {
        if (game.beginCueDrag(p.x, p.y)) {
          canvasPointer = e.pointerId;
          e.preventDefault();
          try { $('game-canvas').setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
          return;
        }
      }
      if (s.ballInHand) {
        var placed = game.placeCueAt(p.x, p.y);
        if (!placed && audio) audio.ui();
        return;
      }
    }

    var cue = game.world.getBall('cue');
    if (cue && cue.active !== false && renderer && renderer.worldToScreen) {
      try {
        var cp = renderer.worldToScreen(cue.x, cue.y);
        var dx = cp.x - (e.clientX - $('game-canvas').getBoundingClientRect().left);
        var dy = cp.y - (e.clientY - $('game-canvas').getBoundingClientRect().top);
        if (Math.sqrt(dx * dx + dy * dy) < 24) {
          openSpinPanel();
          return;
        }
      } catch (err) { /* ignore */ }
    }

    if (game.beginCharge()) {
      chargeOwner = 'canvas'; canvasPointer = e.pointerId;
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
      updatePowerUI(game.getState());
    }
  }

  function onCanvasMove(e) {
    if (chatOpen || chatInputFocused || (canvasPointer !== null && canvasPointer !== e.pointerId)) return;
    if (game && game.cueDragging) {
      var dragP = screenToWorld(e);
      if (dragP) game.dragCueTo(dragP.x, dragP.y);
      e.preventDefault();
      return;
    }
    if (aimLocked) return;
    if (!game || !game.world || game.phase === 'menu' || game.phase === 'over' || game.paused) return;
    if (activeOverlay()) return;
    if (!game.isHumanTurn()) return;
    if (isTouchEvent(e)) {
      if (!touchAiming || game.ballInHand) return;
      if (!pointInTable(e)) return;
      var tp = screenToWorld(e);
      if (!tp) return;
      game.aimAt(tp.x, tp.y);
      e.preventDefault();
      return;
    }
    if (game.charging) return;
    var canvas = $('game-canvas');
    var inTable = pointInTable(e);
    if (!isTouchDevice && canvas) {
      canvas.style.cursor = (inTable && game.phase === 'aim' && !activeOverlay() && !game.paused) ? 'crosshair' : 'default';
    }
    if (!inTable) return;
    var p = screenToWorld(e);
    if (!p) return;
    game.aimAt(p.x, p.y);
  }

  function onCanvasUp(e) {
    if (!game || canvasPointer !== e.pointerId) return;
    canvasPointer = null; touchAiming = false;
    if (game.cueDragging) { game.endCueDrag(); return; }
    if (chargeOwner !== 'canvas' || !game.charging) return;
    chargeOwner = null;
    if (e.type === 'pointercancel') game.cancelCharge();
    else game.releaseShot();
    aimLocked = false;
    updatePowerUI(game.getState());
  }

  /* ---------------------------------- 键盘 ---------------------------------- */
  function onKeyDown(e) {
    if (e.key === 'Shift' && game) game.setFineAim(true);
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
      if (e.key === 'Escape' && chatOpen && e.target.id === 'chat-input') {
        e.preventDefault();
        e.target.blur();
        closeChatPanel();
      }
      return;
    }
    var key = e.key;

    if (key === 'Escape') {
      e.preventDefault();
      if (chatOpen) { closeChatPanel(); return; }
      if (currentScreen('lang')) { closeScreen('lang'); return; }
      if (currentScreen('shop-confirm')) { closeShopConfirm(); return; }
      if (currentScreen('result')) return;
      if (currentScreen('pause')) { resumeGame(); return; }
      if (currentScreen('difficulty')) { closeScreen('difficulty'); return; }
      if (currentScreen('levels') || currentScreen('shop') || currentScreen('help') || currentScreen('download') || currentScreen('credits') || currentScreen('privacy')) { showMenu(); return; }
      if (game && game.phase !== 'menu' && game.phase !== 'over') openPause();
      return;
    }

    if (key === 'f' || key === 'F') { toggleFullscreen(); return; }
    if (key === 'm' || key === 'M') { toggleSound(); return; }

    if (!game || activeOverlay() || game.phase === 'menu' || game.phase === 'over') return;

    if ((key === 'c' || key === 'C') && game.mode === 'online' && online.active) {
      e.preventDefault();
      toggleChatPanel();
      return;
    }
    if (key === 'g' || key === 'G') { withSave(function () { game.toggleGuide(); }); return; }
    if (key === 's' || key === 'S') { toggleSpinPanel(); return; }
    if (key === 'l' || key === 'L') { toggleAimLock(); return; }

    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (!game.canShoot()) return;
      e.preventDefault();
      var step = C.settings.keyboardAngleStep * (e.shiftKey ? 0.22 : 1);
      game.fineTune(key === 'ArrowLeft' ? -step : step);
      return;
    }

    if (e.code === 'Space') {
      if (activeOverlay()) return;
      e.preventDefault();
      if (!e.repeat && game.beginCharge()) { chargeOwner = 'keyboard'; updatePowerUI(game.getState()); }
    }
  }

  function onKeyUp(e) {
    if (e.key === 'Shift' && game) game.setFineAim(false);
    if (e.code === 'Space' && game && game.charging && chargeOwner === 'keyboard') {
      chargeOwner = null;
      e.preventDefault();
      game.releaseShot();
      aimLocked = false;
      updatePowerUI(game.getState());
    }
  }


  /* ================================ 在线对战 ================================ */
  var online = { active: false, version: 0, mySeat: -1, waiting: false, opponentConnected: true, reconnectTimer: null, reconnectLeft: 0, forfeited: false, pauseTimer: null, pauseLeft: 0, rematchTimer: null, rematchLeft: 0, roomClosed: false, rematchRequested: false };
  function showOpponentLeftConfirm(msg) {
    stopRematchCountdown();
    online.rematchRequested = false;
    online.roomClosed = true;
    online.active = false;
    var rk = $('result-kicker'), rt = $('result-title'), rs = $('result-sub'), ra = $('result-actions');
    var rstars = $('result-stars'), rstats = $('result-stats'), rreward = $('result-reward');
    if (rk) rk.textContent = 'ROOM CLOSED';
    if (rt) rt.textContent = tr('online.oppLeftTitle', null, '对方已退出房间');
    if (rs) rs.textContent = trReason(msg) || tr('online.oppLeftMsg', null, '对方已离开当前房间，无法继续再来一局。');
    if (rstars) rstars.innerHTML = '';
    if (rstats) { rstats.innerHTML = ''; rstats.classList.add('hidden'); }
    if (rreward) rreward.classList.add('hidden');
    if (ra) ra.innerHTML = resultButton(tr('online.oppLeftConfirm', null, '确定，返回主菜单'), 'menu', true);
    showScreen('result');
    showToast({ text: tr('online.oppLeftTitle', null, '对方已退出房间'), type: 'info' });
  }

  function setOnlineStatus(text, cls) {
    var el = $('online-status'); if (!el) return;
    el.textContent = text; el.className = 'online-status' + (cls ? ' ' + cls : '');
  }
  function refreshOnlineUI() {
    if (!Pool.Net) { setOnlineStatus(tr('online.status.missing', null, '网络模块未加载'), 'err'); return; }
    var st = Pool.Net.state;
    var room = $('online-room');
    if (room && st.roomCode) { room.hidden = false; var rc = $('online-room-code'); if (rc) rc.textContent = st.roomCode; }
    else if (room) room.hidden = true;
    if (online.active) setOnlineStatus(tr('online.status.inRoom', { code: st.roomCode }, '已连接 · 房间 ' + st.roomCode), 'ok');
    else setOnlineStatus(st.connected ? tr('online.status.connected', null, '已连接服务器') : tr('online.status.disconnected', null, '未连接'), st.connected ? 'ok' : '');
  }
  function initOnline() {
    if (!Pool.Net) return;
    var btn = $('online-create');
    if (btn) btn.addEventListener('click', function () {
      setOnlineStatus(tr('online.status.creating', null, '正在创建房间…'));
      Pool.Net.createRoom().then(function (r) {
        if (r._timeout) return setOnlineStatus(tr('online.status.createTimeout', null, '创建超时，请检查服务器'), 'err');
        if (r.type === 'error') return setOnlineStatus(trServerError(r.code, r.message), 'err');
        online.active = true; online.roomClosed = false; online.mySeat = r.seat; online.version = 0; online.waiting = true;
        if (window.Pool && Pool.track) Pool.track('room_create');
        refreshOnlineUI(); if (audio) audio.star();
      }).catch(function () { setOnlineStatus(tr('online.status.connectFailServer', null, '连接失败，请确认服务器已启动'), 'err'); });
    });
    function doJoinRoom() {
      var inp = $('online-code'); var code = inp ? inp.value.replace(/[^0-9]/g, '') : '';
      if (code.length !== 4) return setOnlineStatus(tr('online.status.badCode', null, '请输入 4 位数字房间号'), 'err');
      if (Pool.Net.state && Pool.Net.state.roomCode === code) {
        return setOnlineStatus(tr('online.status.selfJoin', null, '不能加入自己创建的房间'), 'err');
      }
      setOnlineStatus(tr('online.status.joining', null, '正在加入房间…'));
      Pool.Net.joinRoom(code).then(function (r) {
        if (r.code === 'NO_ROOM') return setOnlineStatus(tr('online.status.noRoom', null, '房间不存在或已失效'), 'err');
        if (r.code === 'ROOM_FULL') return setOnlineStatus(tr('online.status.roomFull', null, '房间已满'), 'err');
        if (r.code === 'SELF_JOIN') return setOnlineStatus(tr('online.status.selfJoin', null, '不能加入自己创建的房间'), 'err');
        if (r._timeout) return setOnlineStatus(tr('online.status.joinTimeout', null, '加入超时'), 'err');
        if (r.type === 'error') return setOnlineStatus(trServerError(r.code, r.message), 'err');
        online.active = true; online.roomClosed = false; online.mySeat = r.seat; online.version = 0; online.waiting = true;
        if (window.Pool && Pool.track) Pool.track('room_join');
        if (inp) inp.value = '';   // 用过的房间号立即清空，避免下次残留
        refreshOnlineUI();
      }).catch(function () { setOnlineStatus(tr('online.status.connectFail', null, '连接失败'), 'err'); });
    }
    var join = $('online-join-btn');
    if (join) join.addEventListener('click', doJoinRoom);
    var codeInput = $('online-code');
    if (codeInput) codeInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        doJoinRoom();
      }
    });
    var btnRebreak = $('btn-break-rebreak');
    if (btnRebreak) btnRebreak.addEventListener('click', function () {
      if (game && game.rebreakFromFoul) game.rebreakFromFoul();
    });
    var btnKitchen = $('btn-break-kitchen');
    if (btnKitchen) btnKitchen.addEventListener('click', function () {
      if (!game) return;
      if (game.breakEightChoice) {
        game.breakEightChoice = false;
        refreshHud();
        showToast({ text: tr('toast.breakContinue', null, '继续击打'), type: 'good' });
        return;
      }
      game.breakFoulChoice = false;
      refreshHud();
      showToast({ text: tr('toast.kitchenHint', null, '请在开球线后摆放母球'), type: 'info' });
    });
    var prb = document.getElementById("pause-resume-btn");
    if (prb) prb.addEventListener("click", function () {
      if (audio) audio.ui();
      if (Pool.Net) Pool.Net.forceResume();
      // 等服务器解除暂停，避免对方掉线或消息丢失时本机单独走钟。
    });
    var copy = $('online-copy');
    if (copy) copy.addEventListener('click', function () {
      var code = Pool.Net.state.roomCode; if (!code) return;
      var fallbackCopy = function () { showToast({ text: tr('online.copyFallbackToast', { code: code }, '房间号：' + code), type: 'info' }); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { showToast({ text: tr('online.copiedToast', { code: code }, '房间号已复制：' + code), type: 'good' }); }).catch(fallbackCopy);
      } else { fallbackCopy(); }
    });
    function syncTurnClock(elapsedMs) {
      if (!game) return;
      var ms = Math.max(0, Number(elapsedMs) || 0);
      game.turnTime = ms / 1000;
      var dl = Date.now() + Math.max(0, (online.turnMs || 45000) - ms);
      online.deadlineAt = dl;
      game.deadlineAt = dl;
    }
    Pool.Net.on('start', function (m) {
      if (!m.rematch && m.code && Pool.Net.state.roomCode && m.code !== Pool.Net.state.roomCode) return; // 迟到房间 start；rematch 例外
      if (m.resumed) return;
      if (!m.matchId) {
        showMenu();
        showToast({ text: tr('online.versionMismatch', null, '联机服务版本不匹配，请稍后再试'), type: 'foul' });
        return;
      }
      online.mySeat = Pool.Net.state.seat;
      online.matchId = m.matchId; online.turnMs = m.turnMs;
      online.sending = false; online.beforeShot = online.pending = null; online.opponentConnected = true;
      if (resultTimer) { clearTimeout(resultTimer); resultTimer = null; }
      online.active = true; online.roomClosed = false; online.rematchRequested = false; online.version = 0; online.waiting = false;
      stopRematchCountdown();
      stopPauseCountdown();
      var pmStart = document.getElementById('pause-mask'); if (pmStart) pmStart.hidden = true;
      clearReconnectWait();
      resetMatchChatState();
      startMatch('online');
      // 关键：把本机座位告诉 Game，isHumanTurn 才能正确锁回合。
      // 双方物理确定性保证 resolveMatchShot 后 activePlayer 自然同步，不手动改回合。
      if (game) {
        game.onlineMatchId = m.matchId;
        game._onlinePaused = false;
        game.paused = false;
        game.onlineSeat = online.mySeat;
        game.activePlayer = m.firstPlayer;   // 仅开局先手由服务器统一指定
        lastTurnPlayer = m.firstPlayer;
        syncTurnClock(m.elapsed);
      }
      showToast({
        text: m.rematch
          ? tr('online.rematchToast', null, '再来一局！')
          : (m.firstPlayer === online.mySeat ? tr('online.firstYou', null, '你先手，开球！') : tr('online.firstOpp', null, '对手先手，请等待')),
        type: 'good'
      });
      refreshHud();
    });
    Pool.Net.on('shot_accepted', function (m) {
      if (!currentMatch(m) || !online.sending || m.version !== online.version + 1) return;
      online.version = m.version;
      online.sending = false;
      if (online.pending) onOnlineSettled(online.pending);
    });
    Pool.Net.on('opponent_shot', function (m) {
      if (!currentMatch(m) || m.version < online.version) return;
      online.version = m.version + 1;
      online.beforeShot = m.snapshot;
      if (!game.applyRemoteShot(m)) { recoverConnection(); return; }
      game._awaitingSync = true;
      refreshHud();
    });
    Pool.Net.on('opponent_aim', function (m) {
      if (!currentMatch(m) || m.version < online.version) return;
      if (!game || !game.applyRemoteAim) return;
      var beforeCue = game.getDisplayCue ? game.getDisplayCue() : null;
      if (game.applyRemoteAim(m)) {
        var afterCue = game.getDisplayCue ? game.getDisplayCue() : null;
        // 对手球杆首次同步/变化时刷新 HUD 球杆卡；普通瞄准包不重复刷新整个 HUD。
        if (afterCue !== beforeCue) refreshHud();
      }
    });
    Pool.Net.on('auto_reconnecting', function () {
      if (!online.active || game.mode !== 'online' || game.phase === 'over') return;
      game._onlinePaused = true;
      game.cancelCharge();
      showToast({ text: tr('online.connLostRejoin', null, '连接中断，正在恢复对局…'), type: 'info' });
    });
    Pool.Net.on('session_replaced', function () {
      Pool.Net.suspend();
      showMenu();
      showToast({ text: tr('online.sessionReplaced', null, '这局已在其他页面恢复'), type: 'info' });
    });
    Pool.Net.on('opponent_disconnected', function () {
      if (!online.active) return;
      if (!game || game.phase === 'over') return;
      online.opponentConnected = false;
      startReconnectWait();
    });
    Pool.Net.on('opponent_left', function (m) {
      if (!online.active) return;
      online.roomClosed = true;
      if (Pool.Net.clearSavedSession && Pool.Net.state && Pool.Net.state.seatCode) Pool.Net.clearSavedSession(Pool.Net.state.seatCode);
      if (game && game.mode === 'online' && game.phase !== 'over') {
        clearReconnectWait();
        // 对方离开/超时：判对方弃权，本机胜，走 pvp 积分
        confirmResult({ winner: online.mySeat, reason: m && m.reason === 'timeout' ? '对手重连超时，判负' : '对手退出房间，判负' });
      } else if (game && game.mode === 'online' && game.phase === 'over' && online.rematchRequested) {
        showOpponentLeftConfirm(tr('online.oppLeftMsg', null, '对方已离开当前房间，无法继续再来一局。'));
      }
      online.active = false;
    });
    Pool.Net.on("cue_placed", function (p) { onCuePlacedRemote(p); });
    Pool.Net.on('turn_tick', function (t) {
      if (!currentMatch(t) || t.version < online.version) return;
      syncTurnClock(t.elapsed);
      if (game && typeof t.seat === 'number' && game.activePlayer !== t.seat && !online.sending && game.phase === 'aim') {
        game.activePlayer = lastTurnPlayer = t.seat;
      }
    });
    Pool.Net.on('turn_timeout', function (t) {
      if (!currentMatch(t) || t.version < online.version) return;
      var prev = lastTurnPlayer;
      if (t.snapshot || online.beforeShot) game.applyState(t.snapshot || online.beforeShot);
      online.sending = false; online.pending = online.beforeShot = null;
      online.version = t.version;
      game._awaitingSync = false;
      game.activePlayer = lastTurnPlayer = t.seat;
      syncTurnClock(t.elapsed); game._turnTimedOut = false;
      game.ballInHand = game.ballReAdjust = game.cueDragging = false;
      game.freeBallSeat = -1; game.cuePreview = null;
      game.breakFoulChoice = game.breakEightChoice = game.kitchenOnly = false;
      game.cancelCharge(); game.resetSpin(); setAimLock(false, true);
      if (prev !== t.seat && audio && audio.turnSwitch) audio.turnSwitch();
      showToast({ text: tr('game.turnTimeout', null, '本杆超时 · 自动换手'), type: 'foul' });
      refreshHud();
    });
    Pool.Net.on('force_resume', function () {
      if (online.active) showToast({ text: tr('online.forceResumedToast', null, '对方恢复了游戏'), type: 'info' });
    });
    function applyPause(p) {
      if (!online.active || game.mode !== 'online' || game.phase === 'over') return;
      var mask = $('pause-mask');
      if (game.paused) {
        game.paused = false;
        game.emit('pause', false);
      }
      if (p.paused) {
        game.cancelCharge();
        if (chatOpen) closeChatPanel();
        if (p.by === online.mySeat) {
          game.paused = true;
          showScreen('pause', true);
        } else {
          if (mask) mask.hidden = false;
          game._onlinePaused = true;
          startPauseCountdown(p.pauseLeft);
        }
      } else {
        stopPauseCountdown();
        if (mask) mask.hidden = true;
        game._onlinePaused = !!online.reconnectTimer;
      }
      refreshHud();
    }
    Pool.Net.on('pause_state', applyPause);
    Pool.Net.on("rematch_pending", function (p) {
      if (!online.active) return;
      if (!game || game.mode !== "online") return;
      if (p.by === online.mySeat) {
        showToast({ text: tr('online.rematchSentToast', null, '已请求再来一局 · 等待对方同意开始'), type: "info" });
        var box = $("result-actions");
        if (box) {
          box.innerHTML = '<div class="rematch-wait">' +
            tr('online.rematchWaitingHtml', null, '等待对方同意开始…<br><span id="rematch-countdown">对方未同意，等待 <b>03:00</b> 后自动断开</span>') +
            '</div>' + resultButton(tr('online.backMenu', null, '返回主菜单'), "menu", false);
          startRematchCountdown();
        }
      } else {
        showToast({ text: tr('online.rematchOppAsk', null, '对方想再来一局'), type: "info" });
        var box2 = $("result-actions");
        if (box2) box2.innerHTML = resultButton(tr('online.rematchAgree', null, '同意再来一局'), "rematch", true) + resultButton(tr('online.backMenu', null, '返回主菜单'), "menu", false);
      }
    });
    Pool.Net.on("rematch_cancelled", function () {
      if (!online.active) return;
      showToast({ text: tr('online.rematchCancelled', null, '对方取消了再来一局'), type: "info" });
    });
    function currentMatch(m) {
      return online.active && game.mode === 'online' && game.phase !== 'over' && m.matchId === online.matchId;
    }
    function confirmResult(r) {
      if (!online.active || game.mode !== 'online' || game.phase === 'over') return;
      if (r.matchId && r.matchId !== online.matchId) return;
      clearReconnectWait(); stopPauseCountdown();
      $('pause-mask').hidden = true;
      online.sending = false; online.pending = online.beforeShot = null;
      if (r.snapshot) game.applyState(r.snapshot);
      game.paused = game._onlinePaused = false;
      game.finishMatch(r.winner, r.reason, true);
      if (Pool.Net.state.seatCode) Pool.Net.clearSavedSession(Pool.Net.state.seatCode);
      refreshHud();
    }
    Pool.Net.on('room_closed', function (m) {
      if (!online.active) return;
      online.roomClosed = true;
      if (online.waiting && game.mode !== 'online') {
        online.active = online.waiting = false;
        clearRoomUI();
        setOnlineStatus(trReason(m.reason) || tr('online.roomClosedRecreate', null, '房间已关闭，请重新建房'), 'err');
      } else if (game.phase !== 'over') {
        showMenu();
        showToast({ text: trReason(m.reason) || tr('online.roomClosedNoScore', null, '房间已关闭，本局不计胜负'), type: 'info' });
      } else {
        showOpponentLeftConfirm(m.reason);
        Pool.Net.close();
      }
    });
    Pool.Net.on('pause_timeout', confirmResult);
    Pool.Net.on('game_result', confirmResult);
    Pool.Net.on('turn_sync', function (t) {
      if (!currentMatch(t) || t.version < online.version) return;
      // 一条确认同时提交球位、归属和新时钟；回放慢的页面也不得覆盖下一杆。
      if (t.snapshot) {
        var shooter = online.beforeShot && online.beforeShot.activePlayer;
        if (online.beforeShot && !online.beforeShot.players[shooter].group && t.snapshot.players[shooter].group) {
          showGroupToast({ seat: shooter, group: t.snapshot.players[shooter].group });
        }
        game.applyState(t.snapshot);
        online.beforeShot = online.pending = null;
        online.sending = false;
        setAimLock(false, true);
      }
      online.version = t.version;
      syncTurnClock(t.elapsed); game._turnTimedOut = false;
      game.activePlayer = t.seat;
      if (lastTurnPlayer !== null && lastTurnPlayer !== t.seat && audio && audio.turnSwitch) audio.turnSwitch();
      lastTurnPlayer = t.seat;
      refreshHud();
    });
    function restore(m) {
      if (!m) return;
      online.mySeat = Pool.Net.state.seat;
      if (m.resumed === false) {
        online.active = true; online.waiting = true;
        showScreen('online'); refreshOnlineUI();
        return;
      }
      if (!m.matchId || online.mySeat < 0) return;
      if (game.phase === 'over' && online.matchId === m.matchId && m.result) {
        Pool.Net.clearSavedSession(Pool.Net.state.seatCode);
        return;
      }
      online.active = true; online.waiting = false; online.roomClosed = false;
      online.matchId = m.matchId; online.turnMs = m.turnMs; online.version = m.version;
      online.sending = false; online.pending = null;
      clearReconnectWait(); stopPauseCountdown(); $('pause-mask').hidden = true;
      if (game.mode !== 'online' || game.onlineMatchId !== m.matchId || (!m.snapshot && !online.beforeShot)) {
        startMatch('online');
      } else {
        hideAllScreens();
        $('hud').classList.remove('hidden');
        $('hud').setAttribute('aria-hidden', 'false');
        syncBodyState(); applyRendererInsets();
      }
      game.onlineSeat = online.mySeat; game.onlineMatchId = m.matchId;
      game.paused = game._onlinePaused = false;
      if (m.result) { confirmResult(Object.assign({ snapshot: m.snapshot }, m.result)); return; }
      if (m.lastShot) {
        if (!game.applyRemoteShot(m.lastShot, m.turn === online.mySeat)) { recoverConnection(); return; }
        game._awaitingSync = true;
      } else if (m.snapshot || online.beforeShot) {
        game.applyState(m.snapshot || online.beforeShot);
      }
      online.beforeShot = null;
      lastTurnPlayer = game.activePlayer = m.turn;
      syncTurnClock(m.elapsed);
      if (m.pausedBy >= 0) applyPause({ paused: true, by: m.pausedBy, pauseLeft: m.pauseLeft });
      online.opponentConnected = !m.waiting;
      if (m.waiting) startReconnectWait();
      refreshHud();
    }
    Pool.Net.on('resume', restore);
    Pool.Net.on('opponent_reconnected', function (m) {
      if (!currentMatch(m)) return;
      clearReconnectWait(); online.opponentConnected = true;
      syncTurnClock(m.elapsed);
      showToast({ text: tr('online.oppReconnected', null, '对手已重连，对局继续'), type: 'good' });
      refreshHud();
    });
    Pool.Net.on('chat', onRemoteChat);
    Pool.Net.on('error', function (m) {
      var msg = trServerError(m.code, m.message);
      if (m.code === 'CHAT_TOO_FAST' || m.code === 'EMOTE_TOO_FAST' || m.code === 'EMPTY_CHAT' || m.code === 'BAD_EMOTE') {
        if (msg) showToast({ text: msg, type: 'info' });
        return;
      }
      setOnlineStatus((m.code || 'ERR') + ': ' + (msg || ''), 'err');
      if (m.recovery && online.active) {
        restore(m.recovery);
        showToast({ text: msg + tr('online.syncedSuffix', null, ' · 已同步球局'), type: 'info' });
        return;
      }
      if (m.code === 'NO_ROOM' || m.code === 'BAD_SEAT' || m.code === 'VERSION_MISMATCH') {
        if (Pool.Net.clearSavedSession && Pool.Net.state && Pool.Net.state.seatCode) Pool.Net.clearSavedSession(Pool.Net.state.seatCode);
        if (Pool.Net.close) Pool.Net.close();
        clearRoomUI();
        if (game && game.mode === 'online' && game.phase !== 'over') {
          showMenu();
          showToast({ text: tr('online.roomInvalidNoScore', null, '房间已失效，本局不计胜负'), type: 'info' });
        }
      }
    });
  }
  function startPauseCountdown(left) {
    stopPauseCountdown();
    online.pauseLeft = Math.ceil((left == null ? 180000 : left) / 1000);
    updatePauseCountdownUI();
    online.pauseTimer = setInterval(function () {
      online.pauseLeft--;
      updatePauseCountdownUI();
      if (online.pauseLeft <= 0) stopPauseCountdown();
    }, 1000);
  }
  function stopPauseCountdown() {
    if (online.pauseTimer) { clearInterval(online.pauseTimer); online.pauseTimer = null; }
  }
  function updatePauseCountdownUI() {
    var el = document.getElementById("pause-countdown"); if (!el) return;
    var s = Math.max(0, online.pauseLeft);
    var mm = String(Math.floor(s / 60)).padStart(2, "0");
    var ss = String(s % 60).padStart(2, "0");
    el.innerHTML = tr('pauseMask.countdownHtml', { time: mm + ":" + ss }, '距自动断开还有 <b>' + mm + ':' + ss + '</b>');
  }
  function startRematchCountdown() {
    if (online.rematchTimer) clearInterval(online.rematchTimer);
    online.rematchLeft = 180;
    updateRematchCountdownUI();
    online.rematchTimer = setInterval(function () {
      online.rematchLeft--;
      updateRematchCountdownUI();
      if (online.rematchLeft <= 0) clearInterval(online.rematchTimer);
    }, 1000);
  }
  function stopRematchCountdown() {
    if (online.rematchTimer) { clearInterval(online.rematchTimer); online.rematchTimer = null; }
  }
  function updateRematchCountdownUI() {
    var el = document.getElementById("rematch-countdown"); if (!el) return;
    var b = el.querySelector("b"); if (!b) return;
    var s = Math.max(0, online.rematchLeft);
    b.textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }
  function clearRoomUI() {
    var room = document.getElementById("online-room"); if (room) room.hidden = true;
    var codeEl = document.getElementById("online-room-code"); if (codeEl) codeEl.textContent = "";
    var inp = document.getElementById("online-code"); if (inp) inp.value = "";
    if (Pool.Net && Pool.Net.clearRoom) Pool.Net.clearRoom();
  }
  function startReconnectWait() {
    clearReconnectWait();
    if (chatOpen) closeChatPanel();
    online.reconnectLeft = 60; online.forfeited = false;
    if (game) { game._onlinePaused = true; game.cancelCharge(); }
    var mask = $('reconnect-mask'); if (mask) mask.hidden = false;
    var cnt = $('reconnect-count'); if (cnt) cnt.textContent = String(online.reconnectLeft);
    if (audio) audio.ui();
    online.reconnectTimer = setInterval(function () {
      online.reconnectLeft--;
      if (cnt) cnt.textContent = String(Math.max(0, online.reconnectLeft));
      if (online.reconnectLeft <= 0) {
        // 本地计时仅展示，弃权以服务器通知为准。
        clearInterval(online.reconnectTimer);
      }
    }, 1000);
  }
  function clearReconnectWait() {
    if (online.reconnectTimer) { clearInterval(online.reconnectTimer); online.reconnectTimer = null; }
    if (game) game._onlinePaused = !!online.pauseTimer;
    var mask = $('reconnect-mask'); if (mask) mask.hidden = true;
  }
  function onCuePlacedRemote(p) {
    if (!game || game.mode !== "online" || game.phase !== "aim") return;
    if (!online.active || p.matchId !== online.matchId || p.version !== online.version || !p.snapshot) return;
    game.applyState(p.snapshot);
    showToast({ text: tr('online.oppPlacedCue', null, '对手已摆放母球'), type: "info" });
  }
  function showGroupToast(g) {
    var mine = (g.seat === online.mySeat);
    var gname = tr(g.group === "solid" ? 'hud.groupSolidShort' : 'hud.groupStripeShort', null, g.group === "solid" ? "全色球（1-7）" : "花色球（9-15）");
    var who = tr(mine ? 'common.you' : 'common.opp', null, mine ? '你' : '对手');
    showToast({ text: tr('online.groupAssigned', { who: who, group: gname }, who + '打' + gname + ' · 球组已确定'), type: "good" });
  }
  function stamp(p) {
    p.matchId = online.matchId; p.version = online.version;
    return p;
  }
  function recoverConnection() {
    game._onlinePaused = true;
    Pool.Net.drop();
  }
  function onOnlineShot(p) {
    if (!online.active || !Pool.Net || online.sending) return false;
    if (!Pool.Net.sendShot(stamp(p))) { recoverConnection(); return false; }
    online.sending = true; online.beforeShot = p.snapshot;
    online.deadlineAt = game.deadlineAt = 0;
    game._awaitingSync = true;
    return true;
  }
  function onOnlineSettled(s) {
    if (game.mode !== 'online' || !online.active || !Pool.Net) return;
    game._awaitingSync = true;
    if (online.sending) { online.pending = s; return; }
    online.pending = null;
    var ok = s.winner != null ? Pool.Net.gameResult(stamp(s)) : Pool.Net.settle(stamp(s));
    if (!ok) recoverConnection();
  }

  /* ---------------------------------- 操作分发 ---------------------------------- */
  /* 下载安装包：打开站内下载页（#screen-download）；下载按钮是 <a href> 指向 GitHub Releases 资源，
     桌面端由 Electron 的 setWindowOpenHandler / will-navigate 转交系统浏览器打开 */
  function scrollToPlatforms() {
    var el = $('dl-platforms') || document.getElementById('dl-platforms');
    if (!el) return;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    catch (e) { el.scrollIntoView(); }
  }
  function handleAction(action, el) {
    if (audio) audio.ui();
    // 声明式优先：新增交互只需 command('name', fn) + DOM 上 data-action
    if (typeof commandMap[action] === 'function') {
      commandMap[action](el);
      return;
    }
    switch (action) {
      case 'solo':
        showScreen('difficulty', true);
        break;
      case 'pvp':
        startMatch('pvp');
        break;
      case 'levels':
        refreshLevels();
        showScreen('levels');
        break;
      case 'shop':
        refreshShop();
        showScreen('shop');
        break;
      case 'help':
        showScreen('help');
        break;
      case 'fullscreen':
        toggleFullscreen();
        break;
      case 'download':
        showScreen('download');
        break;
      case 'credits':
        showScreen('credits');
        break;
      case 'privacy':
        showScreen('privacy');
        break;
      case 'dl-platforms':
        scrollToPlatforms();
        break;
      case 'close':
        closeScreen('difficulty');
        break;
      case 'back':
        showMenu();
        break;
      case 'resume':
        resumeGame();
        break;
      case 'restart':
        restartGame();
        break;
      case 'quit':
        showMenu();
        break;
      case 'toggle-render3d':
        toggleRender3D();
        break;
      case 'set-render3d-on':
        setRender3D(true);
        break;
      case 'set-render3d-off':
        setRender3D(false);
        break;
      case 'toggle-tilt3d':
        toggleTilt3D();
        break;
      case 'set-tilt3d-0':
        setTilt3D(0);
        break;
      case 'set-tilt3d-10':
        setTilt3D(10);
        break;
      case 'set-cammotion-on':
        setCamMotion3D(true);
        break;
      case 'set-cammotion-off':
        setCamMotion3D(false);
        break;
      case 'rematch':
        if (game && game.mode === 'online') { showToast({ text: tr('online.roomDisconnMenu', null, '房间已断开，请返回主菜单重新建房'), type: 'foul' }); showMenu(); break; }
        startMatch(game.mode === 'level' ? 'ai' : game.mode, game.difficulty);
        break;
      case 'next-level':
        if (pendingNextLevel) startLevelById(pendingNextLevel);
        break;
      case 'retry-level':
        if (pendingLevelId) startLevelById(pendingLevelId);
        break;
      case 'menu':
        showMenu();
        break;
      default:
        break;
    }
  }

  var pendingShopPurchase = null;
  function closeShopConfirm() {
    pendingShopPurchase = null;
    closeScreen('shop-confirm');
  }
  function openShopConfirm(kind, id) {
    if (!game) return;
    var item = kind === 'cue' ? game.findCue(id) : game.findEmote(id);
    if (!item) return;
    var check = kind === 'cue' ? game.canBuyCue(id) : game.canBuyEmote(id);
    if (!check.ok) {
      withSave(function () {
        if (kind === 'cue') game.buyCue(id);
        else game.buyEmote(id);
      });
      return;
    }
    pendingShopPurchase = { kind: kind, id: id };
    var coinsNow = (save && save.coins) || 0;
    var price = item.price || 0;
    var leftCoins = Math.max(0, coinsNow - price);
    var isCue = kind === 'cue';
    var kickerEl = $('shop-confirm-kicker'), titleEl = $('shop-confirm-title');
    if (kickerEl) kickerEl.textContent = isCue ? 'BUY CUE' : 'UNLOCK EMOTE';
    if (titleEl) titleEl.textContent = tr(isCue ? 'shop.confirmBuyCue' : 'shop.confirmBuyEmote', null, isCue ? '确认购买球杆' : '确认购买表情');
    /* 预览卡片：复用商店球杆插图/属性条与表情视觉，给确认弹窗一个视觉锚点 */
    var previewEl = $('shop-confirm-preview');
    if (previewEl) {
      if (isCue) {
        var cMeta = trCue(item);
        previewEl.innerHTML =
          '<div class="shop-cue-visual">' + cueArt(item) + '</div>' +
          '<div class="shop-confirm-name">' + cMeta.name + '</div>' +
          '<div class="shop-confirm-sub">' + cMeta.en + ' · ' + cMeta.role + '</div>' +
          '<div class="shop-stats shop-confirm-stats">' +
            shopStat(tr('menu.statPower', null, '力量'), item.power) +
            shopStat(tr('menu.statSpin', null, '旋转'), item.spin) +
            shopStat(tr('menu.statAim', null, '辅助线'), item.aim) +
          '</div>';
      } else {
        var eMeta = trEmote(item);
        var kindLabel = tr(item.kind === 'throw' ? 'shop.emoteKindThrow' : 'shop.emoteKindBubble', null, item.kind === 'throw' ? '抛物线飞掷互动' : '头像下方动效');
        previewEl.innerHTML =
          '<div class="shop-emote-visual shop-confirm-emote"><span class="shop-emote-ico">' + item.icon + '</span><span class="shop-emote-caption">' + eMeta.caption + '</span></div>' +
          '<div class="shop-confirm-name">' + eMeta.name + '</div>' +
          '<div class="shop-confirm-sub">' + eMeta.en + ' · ' + kindLabel + '</div>' +
          '<p class="shop-confirm-desc">' + eMeta.desc + '</p>';
      }
    }
    var costEl = $('shop-confirm-cost'), noteEl = $('shop-confirm-note');
    var nowEl = $('shop-confirm-now'), leftEl = $('shop-confirm-left');
    if (costEl) costEl.textContent = String(price);
    if (noteEl) {
      noteEl.textContent = isCue
        ? (item.starsRequired
          ? tr('shop.confirmNoteCueStars', { n: item.starsRequired }, '购买后自动装备 · 已满足 ' + item.starsRequired + ' 星门槛')
          : tr('shop.confirmNoteCue', null, '购买后自动装备'))
        : tr('shop.confirmNoteEmote', null, '购买后永久解锁');
    }
    if (nowEl) nowEl.textContent = String(coinsNow);
    if (leftEl) leftEl.textContent = String(leftCoins);
    if (audio) audio.ui();
    showScreen('shop-confirm', true);
  }
  function bindShopConfirm() {
    var modal = $('screen-shop-confirm'), okBtn = $('btn-shop-confirm-ok'),
      cancelBtn = $('btn-shop-confirm-cancel'), xBtn = $('btn-shop-confirm-x');
    if (cancelBtn) cancelBtn.addEventListener('click', function () { if (audio) audio.ui(); closeShopConfirm(); });
    if (xBtn) xBtn.addEventListener('click', function () { if (audio) audio.ui(); closeShopConfirm(); });
    if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) closeShopConfirm(); });
    if (okBtn) okBtn.addEventListener('click', function () {
      var p = pendingShopPurchase;
      closeShopConfirm();
      if (!p || !game) return;
      withSave(function () {
        if (p.kind === 'cue') game.buyCue(p.id);
        else game.buyEmote(p.id);
        refreshShop(); refreshMenu(); refreshHud(); renderChatEmotes();
      });
    });
  }

  function handleCueAction(id, action) {
    if (!game) return;
    if (action === 'equip') {
      game.equipCue(id);
    } else if (action === 'buy') {
      game.buyCue(id);
    }
    refreshShop();
    refreshMenu();
    refreshHud();
  }

  function toggleSound() { withSave(changeSound); }
  function changeSound() {
    if (!audio) return;
    var next = !audio.enabled || save.settings.sound === false;
    audio.setEnabled(next);
    save.settings.sound = next;
    persistSave(save);
    applySoundUI();
    if (next) audio.ui();
    showToast({ text: tr(next ? 'toast.soundOn' : 'toast.soundOff', null, next ? '声音已开启' : '声音已关闭'), type: 'info' });
  }

  function applySoundUI() {
    var btn = $('btn-sound');
    if (!btn) return;
    var on = save.settings.sound !== false;
    btn.classList.toggle('off', !on);
    var waves = $('sound-waves');
    if (waves) waves.style.opacity = on ? '1' : '0.18';
    var slash = document.getElementById('sound-slash');
    if (!slash) {
      slash = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      slash.setAttribute('d', 'M4 4 20 20');
      slash.setAttribute('stroke', 'currentColor');
      slash.setAttribute('stroke-width', '1.3');
      slash.id = 'sound-slash';
      btn.querySelector('svg').appendChild(slash);
    }
    slash.style.display = on ? 'none' : '';
  }

  function createRenderer3DInstance(glCanvas) {
    if (!renderer || !Pool.Renderer3D || !glCanvas || renderer.compat) return null;
    if (renderer._external3d) return renderer._external3d;
    var r3d = new Pool.Renderer3D(glCanvas, renderer);
    renderer._external3d = r3d;
    if (!r3d.failed) {
      r3d.setTilt((save && save.settings && save.settings.tilt3d) || 0, true);
      r3d.setCamMotion(!(save && save.settings && save.settings.camMotion3d === false));
    }
    return r3d;
  }

  function applyRender3DUI() {
    var r3d = renderer && renderer._external3d;
    var active3d = !!(r3d && r3d.active);
    var failed = !!(r3d && r3d.failed);
    if (document.body) document.body.classList.toggle('render-3d', active3d);

    var bOn = $('btn-render-3d');
    var bOff = $('btn-render-2d');
    if (bOn) {
      bOn.classList.toggle('is-active', active3d);
      bOn.setAttribute('aria-pressed', active3d ? 'true' : 'false');
      bOn.disabled = failed;
      bOn.title = tr(failed ? 'pause.btn3dDisabledTitle' : 'pause.btn3dTitle', null, failed ? '当前环境不支持或已丧失 WebGL 上下文' : '切换为 3D 立体画面');
    }
    if (bOff) {
      bOff.classList.toggle('is-active', !active3d);
      bOff.setAttribute('aria-pressed', !active3d ? 'true' : 'false');
    }

    var tiltRow = $('pause-tilt-row');
    if (tiltRow) tiltRow.hidden = !active3d;
    var tiltOn = !!(r3d && r3d.tiltDeg > 0);
    var t0 = $('btn-tilt-0');
    var t10 = $('btn-tilt-10');
    if (t0) {
      t0.classList.toggle('is-active', !tiltOn);
      t0.setAttribute('aria-pressed', !tiltOn ? 'true' : 'false');
    }
    if (t10) {
      t10.classList.toggle('is-active', tiltOn);
      t10.setAttribute('aria-pressed', tiltOn ? 'true' : 'false');
    }

    var motionRow = $('pause-motion-row');
    if (motionRow) motionRow.hidden = !active3d;
    var motionOn = r3d ? (r3d._camMotionEnabled !== false) : !(save && save.settings && save.settings.camMotion3d === false);
    var mOn = $('btn-motion-on');
    var mOff = $('btn-motion-off');
    if (mOn) {
      mOn.classList.toggle('is-active', motionOn);
      mOn.setAttribute('aria-pressed', motionOn ? 'true' : 'false');
    }
    if (mOff) {
      mOff.classList.toggle('is-active', !motionOn);
      mOff.setAttribute('aria-pressed', !motionOn ? 'true' : 'false');
    }

    var noteEl = $('pause-perf-note');
    if (noteEl) {
      var perf = (r3d && r3d.getPerfStats) ? r3d.getPerfStats() : null;
      var noteTxt = '';
      if (!active3d && perf && perf.fallbackReason === 'low_fps') {
        noteTxt = tr('pause.perf.lowFpsFallback', null, '检测到当前设备 3D 帧率偏低，已自动切回经典 2D 以保证流畅。');
      } else if (!active3d && perf && perf.fallbackReason === 'context_lost') {
        noteTxt = tr('pause.perf.contextLost', null, '图形上下文异常，已安全切换至经典 2D 画面。');
      } else if (!active3d && perf && perf.fallbackReason === 'webgl_unsupported') {
        noteTxt = tr('pause.perf.webglUnsupported', null, '当前浏览器暂不支持 WebGL，已启用经典 2D 渲染。');
      } else if (active3d && perf && perf.tier === 'lite' && perf.autoAdjusted) {
        noteTxt = tr('pause.perf.lite', null, '已自动开启 3D 流畅画质档位，降低功耗与掉帧。');
      }
      noteEl.textContent = noteTxt;
      noteEl.hidden = !noteTxt;
    }
  }
  function setRender3D(wantOn) {
    var r3d = renderer && renderer._external3d;
    if (wantOn && !r3d && Pool.Renderer3D && $('gl-canvas') && renderer && !renderer.compat) {
      r3d = createRenderer3DInstance($('gl-canvas'));
    }
    if (wantOn && (!r3d || r3d.failed)) {
      applyRender3DUI();
      showToast({ text: tr('toast.noWebgl', null, '当前环境不支持 WebGL，保持经典 2D 渲染'), type: 'info' });
      return;
    }
    var next = !!wantOn;
    if (r3d && r3d.active === next) {
      applyRender3DUI();
      showToast({ text: tr(next ? 'toast.already3d' : 'toast.already2d', null, next ? '当前已是 3D 立体画面' : '当前已是经典 2D 画面'), type: 'info' });
      return;
    }
    if (r3d) {
      if (next && r3d._perf) r3d._perf.fallbackReason = null;
      r3d.setActive(next);
      if (next) {
        r3d.setTilt((save && save.settings && save.settings.tilt3d) || 0, true);
        r3d.setCamMotion(!(save && save.settings && save.settings.camMotion3d === false));
      }
    }
    withSave(function () {
      save.settings.render3d = next;
      persistSave(save);
    });
    if (renderer && renderer.resize) renderer.resize(true);
    applyRendererInsets();
    applyRender3DUI();
    showToast({ text: tr(next ? 'toast.switched3d' : 'toast.switched2d', null, next ? '已切换为 3D 立体画面' : '已切换为经典 2D 画面'), type: 'info' });
  }
  function toggleRender3D() {
    var r3d = renderer && renderer._external3d;
    setRender3D(!(r3d && r3d.active));
  }
  function setTilt3D(deg) {
    var r3d = renderer && renderer._external3d;
    if (!r3d || !r3d.active) return;
    var nextDeg = Number(deg) > 0 ? 10 : 0;
    if (r3d.tiltDeg === nextDeg) {
      applyRender3DUI();
      return;
    }
    r3d.setTilt(nextDeg);
    withSave(function () {
      save.settings.tilt3d = nextDeg;
      persistSave(save);
    });
    if (renderer && renderer.resize) renderer.resize(true);
    applyRendererInsets();
    applyRender3DUI();
    showToast({ text: tr(nextDeg > 0 ? 'toast.tiltOn' : 'toast.tiltOff', null, nextDeg > 0 ? '球台已启用 10° 3D 立体倾角' : '球台已切回标准俯视'), type: 'info' });
  }
  function setCamMotion3D(wantOn) {
    var next = !!wantOn;
    var r3d = renderer && renderer._external3d;
    if (r3d && r3d.setCamMotion) r3d.setCamMotion(next);
    withSave(function () {
      save.settings.camMotion3d = next;
      persistSave(save);
    });
    applyRender3DUI();
    showToast({ text: tr(next ? 'toast.camMotionOn' : 'toast.camMotionOff', null, next ? '已开启柔和运镜（瞄准时自动锁定）' : '已切换为稳固固定视角'), type: 'info' });
  }
  function toggleTilt3D() {
    var r3d = renderer && renderer._external3d;
    if (!r3d || !r3d.active) return;
    setTilt3D(r3d.tiltDeg > 0 ? 0 : 10);
  }

  /* 全屏：桌面 F 键 / 手机右上角按钮共用。X5 与旧内核只有 webkit 前缀，两种都试。 */
  function toggleFullscreen() {
    var el = document.documentElement;
    var on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    try {
      if (!on) {
        var p = el.requestFullscreen ? el.requestFullscreen()
          : (el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null);
        if (p && p.catch) p.catch(function () {});
      } else {
        var q = document.exitFullscreen ? document.exitFullscreen()
          : (document.webkitExitFullscreen ? document.webkitExitFullscreen() : null);
        if (q && q.catch) q.catch(function () {});
      }
    } catch (err) { /* 微信内可能直接抛错，交给下面的兜底 */ }
    // 全屏切换会改变可视区域：重算 HUD 实测边距并重建画布
    setTimeout(afterFullscreenChange, 220);
    setTimeout(afterFullscreenChange, 620);
  }

  function afterFullscreenChange() {
    syncFullscreenButton();
    syncBodyState();
    applyRendererInsets();
    if (renderer && renderer.resize) renderer.resize();
  }

  /* ---------------------------------- 对局启动 / 退出 ---------------------------------- */
  function startMatch(mode, difficulty) {
    aimLocked = false;
    resetMatchChatState();
    hideAllScreens();
    $('hud').classList.remove('hidden');
    $('hud').setAttribute('aria-hidden', 'false');
    game.startMatch(mode, difficulty || 'normal');
    armBackGuard();
    lastTurnPlayer = game.activePlayer;
    syncBodyState();
    applyRendererInsets();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        applyRendererInsets();
        if (renderer && renderer.resize) renderer.resize(true);
      });
    }
    syncCueStyle(game.cue);
    refreshHud();
    setSpinUI(0, 0);
    updateGuideButton(game.guideEnabled);
    updateHint(game.getState());
  }

  function startLevelById(id) {
    hideAllScreens();
    $('hud').classList.remove('hidden');
    $('hud').setAttribute('aria-hidden', 'false');
    var ok = game.startLevel(id);
    if (!ok) {
      $('hud').classList.add('hidden');
      showScreen('levels');
      return;
    }
    armBackGuard();
    syncBodyState();
    applyRendererInsets();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        applyRendererInsets();
        if (renderer && renderer.resize) renderer.resize(true);
      });
    }
    syncCueStyle(game.cue);
    refreshHud();
    setSpinUI(0, 0);
    updateGuideButton(game.guideEnabled);
    updateHint(game.getState());
  }

  function restartGame() {
    if (game && game.mode === 'online') {
      showToast({ text: tr('online.restartBlocked', null, '联机对战不支持中途重开，可继续对局或退出房间'), type: 'info' });
      return;
    }
    hideAllScreens();
    $('hud').classList.remove('hidden');
    game.restart();
    syncBodyState();
    applyRendererInsets();
    refreshHud();
    setSpinUI(0, 0);
    updateGuideButton(game.guideEnabled);
  }

  function resumeGame() {
    if (!game) return;
    game.resume();
    closeScreen('pause');
    $('hud').classList.remove('hidden');
    $('hud').setAttribute('aria-hidden', 'false');
    syncBodyState();
    applyRendererInsets();
  }

  function openPause() {
    if (!game || game.phase === 'menu' || game.phase === 'over' || game.paused) return;
    if (game.pause()) {
      applyRender3DUI();
      showScreen('pause', true);
      if (audio) audio.ui();
    }
  }

  function showMenu() {
    if (window.Pool && Pool.Net) {
      try {
        if (online.active && game && game.mode === 'online' && game.phase !== 'over' && Pool.Net.suspend) {
          Pool.Net.suspend();
        } else {
          Pool.Net.leave();
        }
      } catch (e) {}
    }
    online.active = false; clearRoomUI();
    var pm = document.getElementById('pause-mask'); if (pm) pm.hidden = true;
    resetMatchChatState();
    stopPauseCountdown(); stopRematchCountdown(); clearReconnectWait();
    online.beforeShot = online.pending = null; online.sending = false;
    if (resultTimer) { clearTimeout(resultTimer); resultTimer = null; }
    orientationPaused = false;
    if (game) game.quitToMenu();
    $('hud').classList.add('hidden');
    $('hud').setAttribute('aria-hidden', 'true');
    syncBodyState();
    applyRendererInsets();
    hideAllScreens();
    showScreen('menu');
    refreshMenu();
    if (audio) audio.ui();
  }

  /* ---------------------------------- 屏幕 ---------------------------------- */
  function showScreen(name, overlay) {
    if (!overlay) hideAllScreens();
    var el = $('screen-' + name);
    if (el) el.classList.add('active');
    if ((name === 'download' || name === 'credits' || name === 'privacy') && el) el.scrollTop = 0;
    if (name === 'menu') refreshMenu();
    if (name === 'levels') refreshLevels();
    if (name === 'shop') refreshShop();
  }

  function closeScreen(name) {
    var el = $('screen-' + name);
    if (el) el.classList.remove('active');
    if (name === 'difficulty') refreshMenu();
    if (name === 'pause' && game) game.resume();
  }

  function hideAllScreens() {
    var screens = document.querySelectorAll('#screens .screen');
    for (var i = 0; i < screens.length; i++) screens[i].classList.remove('active');
  }

  /* ---------------------------------- HUD ---------------------------------- */
  function refreshHud() {
    if (!game || !game.mode) return;
    var s = game.getState();
    var scoreboard = document.querySelector('.scoreboard');
    var card1 = $('player-card-1');
    var vs = document.querySelector('.score-vs');
    var isLevel = s.mode === 'level';

    card1.classList.toggle('hidden', isLevel);
    vs.classList.toggle('hidden', isLevel);
    $('hud-level').classList.toggle('hidden', !isLevel);

    if (isLevel && s.level) {
      var lv = s.level;
      var lvMeta = trLevel(lv);
      $('hud-level-name').textContent = lvMeta.name;
      var prog = s.levelProgress || null;
      var left = prog ? prog.shotsLeft : Math.max(0, s.maxShots - s.shots);
      var remain = prog ? prog.remaining : s.remaining;
      // 手机端只留关键信息，详细目标数交给顶栏的进球洞
      var total = prog ? prog.total : (lv.targets || lv.balls || []).length;
      $('hud-level-shots').textContent = isTouchDevice
        ? tr('hud.levelShotsTouch', { left: left }, '剩余 ' + left + ' 杆')
        : tr('hud.levelShotsDesk', { left: left, rem: remain, total: total, par: lv.par }, '剩余 ' + left + ' 杆 · 目标球 ' + remain + '/' + total + ' · 标准 ' + lv.par + ' 杆');
      var goalEl = $('hud-level-goal');
      if (goalEl) goalEl.textContent = lvMeta.goalLabel || tr('hud.levelGoalFallback', { total: total }, '清光 ' + total + ' 颗目标球');
      var rulesEl = $('hud-level-rules');
      if (rulesEl) rulesEl.textContent = (lvMeta.rulesSummary || lvMeta.rulesNote) ? (lvMeta.rulesSummary || lvMeta.rulesNote) : '';
      var sideRules = $('side-rules');
      if (sideRules) {
        var note = lvMeta.rulesNote || '';
        sideRules.textContent = (lvMeta.rulesSummary || '') + (note ? '\n' + note : '');
      }
    } else {
      var goalEl2 = $('hud-level-goal'); if (goalEl2) goalEl2.textContent = '';
      var rulesEl2 = $('hud-level-rules'); if (rulesEl2) rulesEl2.textContent = '';
      var sideRules2 = $('side-rules'); if (sideRules2) sideRules2.textContent = '';
    }
    var coinEl = $('hud-coins-value');
    if (coinEl) coinEl.textContent = (game && game.save) ? (game.save.coins || 0) : 0;

    var isOnlineMode = s.mode === 'online' && typeof online.mySeat === 'number';
    for (var i = 0; i < 2; i++) {
      var p = s.players[i];
      // 在线：本机(我)固定显示在左(card-0)，对手显示在右(card-1)
      var cardIdx = isOnlineMode ? (i === online.mySeat ? 0 : 1) : i;
      var card = $('player-card-' + cardIdx);
      if (!p) { card.classList.add('hidden'); continue; }
      card.classList.remove('hidden');
      var isTurn = i === s.activePlayer && s.phase !== 'over';
      card.classList.toggle('is-active', isTurn);
      // 双人对战最需要“现在轮到谁”：非当前回合整张卡压暗，当前回合加亮边
      card.classList.toggle('is-idle', !isTurn);
      card.classList.toggle('is-ai', !!p.isAI);
      $('player-name-' + cardIdx).textContent = isOnlineMode
        ? tr(i === online.mySeat ? 'common.me' : 'common.opp', null, i === online.mySeat ? '我' : '对手')
        : p.name;
      var avEl = $('avatar-' + cardIdx);
      var avLabel = isOnlineMode
        ? tr(i === online.mySeat ? 'common.me' : 'common.opp', null, i === online.mySeat ? '我' : '对手')
        : (p.short || (p.isAI ? tr('common.aiShort', null, 'AI') : tr('common.you', null, '你')));
      var avSrc = Pool.ASSETS && Pool.ASSETS.avatars && (p.isAI ? Pool.ASSETS.avatars.ai : ((isOnlineMode ? i === online.mySeat : i === 0) ? Pool.ASSETS.avatars.player : Pool.ASSETS.avatars.opp));
      var chatBadgeHtml = (isOnlineMode && cardIdx === 0)
        ? '<span class="avatar-chat-badge' + (chatUnread ? ' has-unread' : '') + '" id="avatar-chat-badge" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5A3.5 3.5 0 0 1 7.5 2h9A3.5 3.5 0 0 1 20 5.5v7A3.5 3.5 0 0 1 16.5 16h-5.3L6.5 20.5V16H6.2A2.2 2.2 0 0 1 4 13.8Z" fill="#ffffff" stroke="#0d140f" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8.6" cy="9" r="1.25" fill="#18221b"/><circle cx="12" cy="9" r="1.25" fill="#18221b"/><circle cx="15.4" cy="9" r="1.25" fill="#18221b"/></svg></span>'
        : '';
      if (avEl && avSrc) {
        avEl.innerHTML = '<img class="avatar-img" src="' + avSrc + '" alt="' + avLabel + '"><span class="avatar-tag">' + avLabel + '</span>' + chatBadgeHtml;
      } else if (avEl) {
        avEl.innerHTML = '';
        avEl.textContent = avLabel;
        if (chatBadgeHtml) avEl.insertAdjacentHTML('beforeend', chatBadgeHtml);
      }
      var groupText = '';
      var stripNums = [];
      if (isLevel) {
        var lv2 = s.level;
        var tlist = (lv2 && lv2.targets) ? lv2.targets : (lv2 && lv2.balls ? lv2.balls.map(function (b) { return b.number; }) : []);
        groupText = tr('hud.groupLevel', { rem: s.remaining, total: tlist.length }, '目标 ' + s.remaining + '/' + tlist.length);
        for (var k = 0; k < tlist.length; k++) stripNums.push(tlist[k]);
      } else if (p.group) {
        var eightLeft = game.countGroup(p.group) === 0;
        groupText = eightLeft
          ? tr('hud.groupEight', null, '目标 · 黑八')
          : tr(p.group === 'solid' ? 'hud.groupSolid' : 'hud.groupStripe', null, p.group === 'solid' ? '全色球 · 1-7' : '花色球 · 9-15');
        if (eightLeft) stripNums = [8];
        else {
          var start = p.group === 'solid' ? 1 : 9;
          for (var n = start; n < start + 7; n++) stripNums.push(n);
        }
      } else {
        groupText = tr('hud.groupPendingShort', null, '待定');
        stripNums = [0, 0, 0, 0, 0, 0, 0];
      }
      $('player-group-' + cardIdx).textContent = groupText;
      if (stripNums.length > 1 && stripNums[0] > 0) {
        stripNums.sort(function (a, b) { return cardIdx === 0 ? (b - a) : (a - b); });
      }
      $('balls-' + cardIdx).innerHTML = stripNums.map(function (num) { return ballChipHTML(num, false); }).join('');
    }

    var openBar = $('open-potted-bar');
    if (openBar) {
      var isOpenMatch = !isLevel && s.players.length >= 2 && !s.players[0].group && !s.players[1].group;
      var pottedNums = [];
      var solidRem = 0, stripeRem = 0;
      if (isOpenMatch && game.world && game.world.balls) {
        for (var bi = 0; bi < game.world.balls.length; bi++) {
          var b = game.world.balls[bi];
          if (!b || !b.number) continue;
          if (!b.active) pottedNums.push(b.number);
          else if (b.number >= 1 && b.number <= 7) solidRem++;
          else if (b.number >= 9 && b.number <= 15) stripeRem++;
        }
      }
      if (isOpenMatch && pottedNums.length > 0) {
        pottedNums.sort(function (a, b) { return a - b; });
        openBar.hidden = false;
        openBar.innerHTML = '<span class="open-potted-label">' + tr('hud.openPottedLabel', null, '已进') + '</span>' +
          '<span class="open-potted-balls">' + pottedNums.map(function (num) { return ballChipHTML(num, true); }).join('') + '</span>' +
          '<span class="open-potted-counts">' + tr('hud.openPottedCounts', { solid: solidRem, stripe: stripeRem }, '全色余' + solidRem + ' · 花色余' + stripeRem) + '</span>';
      } else {
        openBar.hidden = true;
        openBar.innerHTML = '';
      }
    }

    var activeP = s.players[s.activePlayer];
    var turnText = '—';
    if (s.phase === 'over') turnText = tr('hud.turnOver', null, '对局结束');
    else if (s.paused) turnText = tr('hud.turnPaused', null, '已暂停');
    else if (isLevel) turnText = s.aiThinking ? tr('hud.turnAiThinking', null, '机器人思考中') : tr('hud.turnLevel', null, '关卡挑战');
    else if (activeP) {
      if (s.mode === 'pvp') turnText = tr('hud.turnPvp', { name: isTouchDevice ? (activeP.short || tr('common.p1Short', null, 'P1')) : activeP.name }, (isTouchDevice ? (activeP.short || 'P1') : activeP.name) + ' 回合');
      else if (activeP.isAI) turnText = tr(s.aiThinking ? 'hud.turnAiWait' : 'hud.turnAi', null, s.aiThinking ? '思考中…' : 'AI 回合');
      else if (isOnlineMode) turnText = (activeP && activeP.isAI) ? '—' : ((s.activePlayer === online.mySeat)
        ? tr(s.phase === 'shooting' ? 'hud.turnYouShoot' : 'hud.turnYour', null, s.phase === 'shooting' ? '你击球中' : '你的回合')
        : tr(s.phase === 'shooting' ? 'hud.turnOppShoot' : 'hud.turnOpp', null, s.phase === 'shooting' ? '对手击球中' : '对手回合'));
      else turnText = tr(s.phase === 'shooting' ? 'hud.turnShooting' : 'hud.turnYour', null, s.phase === 'shooting' ? '击球中…' : '你的回合');
    }
    $('turn-label').textContent = turnText;

    var cue = s.activeCue || s.cue || game.cue;
    if (cue) {
      var cMeta = trCue(cue);
      $('cue-name').textContent = cMeta.name;
      $('cue-stats').textContent = tr('hud.cueStats', { role: cMeta.role, power: Math.round(cue.power * 100), spin: Math.round(cue.spin * 100) },
        cMeta.role + ' · 力量 ' + Math.round(cue.power * 100) + ' · 旋转 ' + Math.round(cue.spin * 100));
      if (cue.id !== lastThumbCueId) updateCueThumb(cue);
      if (cue.id !== lastCueThemeId) applyCueThemeVars(cue);
    }

    updateGuideButton(s.guide);
    updateHint(s);
    updateSpinAvailability(s);
    var bfBar = $('break-foul-bar');
    if (bfBar) {
      var showFoulBf = !!(s.breakFoulChoice && game && game.isHumanTurn() && s.phase === 'aim' && !s.paused && !game._onlinePaused);
      var showEightBf = !!(s.breakEightChoice && game && game.isHumanTurn() && s.phase === 'aim' && !s.paused && !game._onlinePaused);
      bfBar.hidden = !(showFoulBf || showEightBf);
      if (!bfBar.hidden) {
        var bfMsg = bfBar.querySelector('.break-foul-msg');
        var bfRebreak = $('btn-break-rebreak');
        var bfAlt = $('btn-break-kitchen');
        if (showEightBf) {
          if (bfMsg) bfMsg.textContent = tr('hud.breakEightMsg', null, '开球进黑8（已重置）：');
          if (bfRebreak) bfRebreak.textContent = tr('hud.rebreakBtn', null, '重新开球');
          if (bfAlt) bfAlt.textContent = tr('hud.continueShotBtn', null, '继续击打');
        } else {
          if (bfMsg) bfMsg.textContent = tr('hud.breakFoulMsg', null, '开球违例：');
          if (bfRebreak) bfRebreak.textContent = tr('hud.rebreakBtn', null, '重新开球');
          if (bfAlt) bfAlt.textContent = tr('hud.kitchenFreeBtn', null, '线后自由球');
        }
      }
    }
  }

  /* 顶栏球位：号码 0 = 空位（还没定花色的黑洞）。
     打进的球保留位置、只变成黑洞，这样「进一个少一个」一眼看得出来。 */
  function ballChipHTML(num, forceActive) {
    if (!num) return '<span class="ball-chip hole"></span>';
    var ball = game.world ? game.world.getBall('b' + num) : null;
    var active = forceActive ? true : (ball ? ball.active : true);
    var seven = num === 8;
    var stripe = num > 8;
    var color = seven ? '#191919' : (Pool.BALL_COLORS[num] || '#ccc');
    return '<span class="ball-chip ' + (stripe ? 'stripe ' : '') + (seven ? 'is-eight ' : '') + (active ? '' : 'done') +
      '" style="--c:' + color + '"><span>' + num + '</span></span>';
  }

  function updateGuideButton(on) {
    var btn = $('btn-guide');
    if (!btn) return;
    btn.classList.toggle('off', !on);
    var blocked = game && game.mode === 'level' && game.level && game.level.allowGuide === false;
    btn.style.opacity = blocked ? '0.32' : '';
  }

  function updateSpinAvailability(s) {
    var disabled = s.mode === 'level' && s.level && s.level.allowSpin === false;
    var orb = $('btn-spin');
    if (orb) orb.classList.toggle('is-disabled', !!disabled);
    if (disabled) closeSpinPanel();
  }

  function updateHint(s) {
    var hint = $('hint-text');
    if (!hint || !s) return;
    var text;
    if (s.phase === 'over') text = tr('hint.over', null, '本局结束');
    else if (s.paused) text = tr('hint.paused', null, '球局已暂停');
    else if (s.phase === 'shooting') text = tr('hint.shooting', null, '球在滚动 · 等待停稳');
    else if (s.cueDragging) text = tr('hint.dragging', null, '抓着母球拖动 · 松手放下');
    else if (s.mode === 'online' && online.active && s.activePlayer !== online.mySeat) {
      var ra = game && game.remoteAim;
      if (game && (game.freeBallSeat === (1 - online.mySeat) || (ra && (ra.ballInHand || ra.dragging)))) text = tr('hint.oppBallInHand', null, '对手获得自由球 · 正在摆球…');
      else if (ra && (ra.charging || ra.power > 0.03)) text = tr('hint.oppCharging', { pct: Math.round((ra.power || 0) * 100) }, '对手蓄力出杆中… (' + Math.round((ra.power || 0) * 100) + '%)');
      else if (ra && ra.active && Date.now() - ra.updatedAt < 2500) text = tr('hint.oppAiming', null, '对手正在瞄准球路…');
      else text = tr('hint.oppTurn', null, '对手回合 · 等待对手出杆');
    }
    else if (s.mode === 'level' && s.ballInHand) text = tr(isTouchDevice ? 'hint.levelBihTouch' : 'hint.levelBihDesk');
    else if (s.ballReAdjust && !s.isAI) text = tr(isTouchDevice ? 'hint.reAdjustTouch' : 'hint.reAdjustDesk');
    else if (s.ballInHand && !s.isAI) text = tr(isTouchDevice ? 'hint.bihTouch' : 'hint.bihDesk');
    else if (s.ballInHand && s.isAI) text = tr('hint.aiBih', null, '机器人获得自由球 · 正在选择摆球位置');
    else if (s.aiThinking) text = tr('hint.aiThink', null, '机器人正在计算角度与走位…');
    else if (s.isAI) text = tr('hint.aiAim', null, '机器人正在瞄准…');
    else if (s.charging) text = tr(isTouchDevice ? 'hud.powerHintChargingTouch' : 'hud.powerHintChargingDesk');
    else if (s.mode === 'level') {
      var act = tr(isTouchDevice ? 'hint.levelActionTouch' : 'hint.levelActionDesk');
      text = tr('hint.levelAim', { shots: Math.max(0, s.maxShots - s.shots), action: act });
    }
    else text = tr(isTouchDevice ? 'hint.defaultTouch' : 'hint.defaultDesk');
    if (hint.textContent !== text) hint.textContent = text;
  }

  function updateTurnTimer(s) {
    var el = $("turn-timer"); if (!el) return;
    if (game.mode !== "online" || s.phase !== "aim" || s.isAI || game.paused || game._onlinePaused || game._awaitingSync) {
      el.hidden = true; return;
    }
    var left;
    var dl = game.deadlineAt || online.deadlineAt;
    if (dl) left = Math.max(0, (dl - Date.now()) / 1000);
    else left = Math.max(0, 45 - (game.turnTime || 0));
    if (left > 10) { el.hidden = true; return; }
    el.hidden = false;
    var n = Math.ceil(left);
    var num = $("turn-timer-num");
    if (num && num.textContent !== String(n)) {
      num.textContent = String(n);
      if (audio && audio.tick) audio.tick();   // 读秒提示音
    }
    el.classList.toggle("urgent", left <= 5);
  }

  var lastAimSyncAt = 0, lastAimSent = null;
  /* 在线对战：把本机（当前出杆方）的瞄准 / 蓄力 / 摆球状态实时同步给对手。
     只在轮到本机且处于静止 aim 阶段时发送；85ms 节流，蓄力 / 拖球 / 摆球等状态标志变化时立即发送；数值不变不重发。 */
  function maybeSyncOnlineAim(s) {
    if (!game || game.mode !== 'online' || !online.active || !Pool.Net || !Pool.Net.sendAim) return;
    if (s.phase !== 'aim' || s.paused || game._onlinePaused || game._awaitingSync || !game.isHumanTurn()) {
      lastAimSent = null;
      return;
    }
    // 摆球预览：自由球悬停用 game.cuePreview（getState 里没有这个字段），拖动中直接取真实母球
    var cp = (game.cuePreview && typeof game.cuePreview.x === 'number')
      ? game.cuePreview
      : (s.cueDragging && game.world && game.world.getBall ? game.world.getBall('cue') : null);
    var cx = cp && typeof cp.x === 'number' ? Math.round(cp.x * 1000) / 1000 : null;
    var cy = cp && typeof cp.y === 'number' ? Math.round(cp.y * 1000) / 1000 : null;
    // Shift 微调可让角度跨过 ±π：先规范到 (-π, π]，与出杆时发给服务器的规范角保持一致
    var rawAng = s.aimAngle || 0;
    if (!isFinite(rawAng)) rawAng = 0;
    if (rawAng > Math.PI || rawAng < -Math.PI) rawAng = Math.atan2(Math.sin(rawAng), Math.cos(rawAng));
    var ang = Math.round(rawAng * 10000) / 10000;
    var pwr = Math.round((s.power || 0) * 100) / 100;
    var sx = Math.round((s.spinX || 0) * 100) / 100;
    var sy = Math.round((s.spinY || 0) * 100) / 100;
    var cueId = (s.cue && s.cue.id) || (game.cue && game.cue.id) || null;
    var chg = !!s.charging, bih = !!s.ballInHand, drg = !!s.cueDragging;
    var same = lastAimSent &&
      lastAimSent.ang === ang && lastAimSent.pwr === pwr &&
      lastAimSent.sx === sx && lastAimSent.sy === sy &&
      lastAimSent.cueId === cueId &&
      lastAimSent.chg === chg && lastAimSent.bih === bih &&
      lastAimSent.drg === drg && lastAimSent.cx === cx && lastAimSent.cy === cy;
    if (same) return;
    var urgent = !lastAimSent || lastAimSent.chg !== chg || lastAimSent.drg !== drg || lastAimSent.bih !== bih ||
      lastAimSent.cueId !== cueId;
    var now = Date.now();
    if (!urgent && now - lastAimSyncAt < 85) return;
    lastAimSyncAt = now;
    lastAimSent = { ang: ang, pwr: pwr, sx: sx, sy: sy, cueId: cueId, chg: chg, bih: bih, drg: drg, cx: cx, cy: cy };
    Pool.Net.sendAim(stamp({
      angle: ang,
      power: s.power || 0,
      spinX: s.spinX || 0,
      spinY: s.spinY || 0,
      charging: chg,
      ballInHand: bih,
      dragging: drg,
      cueX: cx,
      cueY: cy,
      cueId: cueId
    }));
  }

  function updateLiveUI() {
    if (!game) return;
    var s = game.getState();
    maybeSyncOnlineAim(s);
    updatePowerUI(s);
    updateAngleUI(s);
    updateTurnTimer(s);
    updateTouchShootState(s);
    // 在线对战 · 对手回合：提示与回合标签跟着对手实时状态走（瞄准 / 蓄力 / 摆球）
    if (s.mode === 'online' && online.active && s.phase === 'aim' && s.activePlayer !== online.mySeat) {
      updateHint(s);
      var tl = $('turn-label');
      if (tl) {
        var ra = game.remoteAim;
        var oppText;
        if (game.freeBallSeat === (1 - online.mySeat) || (ra && (ra.ballInHand || ra.dragging))) oppText = tr('hud.turnOppBall', null, '对手摆球中');
        else if (ra && (ra.charging || ra.power > 0.03)) oppText = tr('hud.turnOppCharge', null, '对手蓄力中');
        else if (ra && ra.active && Date.now() - ra.updatedAt < 2500) oppText = tr('hud.turnOppAim', null, '对手瞄准中');
        else oppText = tr('hud.turnOpp', null, '对手回合');
        if (tl.textContent !== oppText) tl.textContent = oppText;
      }
    }
    // 击球点指示（同步节流：仅变化时写 DOM）
    if (Math.abs(s.spinX - lastSpin.x) > 0.001 || Math.abs(s.spinY - lastSpin.y) > 0.001) {
      setSpinUI(s.spinX, s.spinY);
    }
    // 回合文字/提示在状态变化时刷新即可，这里只处理蓄力提示
    if (s.charging) {
      var ph = $('power-hint');
      var chargeText = tr(isTouchDevice ? 'hud.powerHintChargingTouch' : 'hud.powerHintChargingDesk', null, isTouchDevice ? '蓄力中 · 松手击球' : '蓄力中 · 松开左键出杆');
      if (ph && ph.textContent !== chargeText) {
        ph.textContent = chargeText;
        ph.classList.add('charging');
      }
    } else {
      var ph2 = $('power-hint');
      if (ph2) {
        // 手机侧栏只有 56px 宽，提示必须极短，否则换行会撑高控件带
        var baseHint = tr(isTouchDevice ? 'hud.powerHintTouch' : 'hud.powerHintDesk', null, isTouchDevice ? '从上往下拖 · 松手出杆' : '按住左键蓄力 · 松开击球');
        if (ph2.textContent !== baseHint) ph2.textContent = baseHint;
        if (ph2.classList.contains('charging')) ph2.classList.remove('charging');
      }
    }
  }

  function updatePowerUI(s) {
    var p = U.clamp01(s.power || 0);
    var track = $('power-track');
    var val = $('power-value');
    var num = $('power-number');
    // 单一真相源：只写 CSS 变量，横/竖力度条由 CSS 决定用 scaleX 还是 scaleY。
    if (track) {
      track.style.setProperty('--power', p.toFixed(4));
      track.classList.toggle('charging', !!s.charging);
    }
    if (num) num.textContent = Math.round(p * 200);
    if (val) val.textContent = Math.round(p * 100) + '%';
    if (shootButton) {
      shootButton.style.setProperty('--charge', p.toFixed(3));
      shootButton.classList.toggle('is-full', p >= 0.995);
    }
    lastPower = p;
  }

  function setSpinUI(x, y) {
    lastSpin.x = x; lastSpin.y = y;
    var orb = $('btn-spin');
    if (orb) {
      orb.style.setProperty('--spin-x', x.toFixed(3));
      orb.style.setProperty('--spin-y', (-y).toFixed(3));
    }
    var dot = $('spin-dot');
    if (dot) dot.style.transform = 'translate(' + (x * 43) + 'px,' + (-y * 43) + 'px)';
    var axis = (Pool.I18n && Pool.I18n.spinAxis) ? Pool.I18n.spinAxis(x, y) : null;
    var lx = axis ? axis.xLabel : '中杆', ly = axis ? axis.yLabel : '无旋转';
    if (!axis) {
      if (x > 0.16) lx = '右塞';
      else if (x < -0.16) lx = '左塞';
      // 细化到中高杆 / 中低杆，避免 11 个击球点里的两档被笼统显示成「高杆/低杆」
      if (y > 0.45) ly = '高杆';
      else if (y > 0.16) ly = '中高杆';
      else if (y < -0.45) ly = '低杆';
      else if (y < -0.16) ly = '中低杆';
    }
    var lxEl = $('spin-label-x');
    var lyEl = $('spin-label-y');
    if (lxEl) lxEl.textContent = lx;
    if (lyEl) lyEl.textContent = ly;
    updateSpinDescription(x, y);
  }

  function setAimLock(on, quiet) {
    aimLocked = !!on;
    var hint = $('hint-text');
    if (hint) {
      if (isTouchDevice) hint.textContent = aimLocked ? $('spin-hint').textContent : tr('hint.aimUnlockedTouch', null, '拖动球桌瞄准 · 按住蓄力，松手出杆');
      else if (aimLocked) hint.textContent = tr('hint.aimLockedDesk', null, '瞄准已锁定 · 按 L 解锁 · 按 Space 蓄力出杆');
      else hint.textContent = tr('hint.aimUnlockedDesk', null, '移动鼠标瞄准 · 按住左键蓄力 · 松开击球');
    }
    if (!quiet) showToast({ text: tr(aimLocked ? 'toast.aimLockOn' : 'toast.aimLockOff', null, aimLocked ? '瞄准已锁定，调整击球点不会改变方向' : '瞄准已解锁'), type: 'info' });
  }

  function toggleAimLock() {
    setAimLock(!aimLocked);
    if (audio) audio.ui();
  }

  function toggleSpinPanel() {
    var widget = $('spin-widget');
    if (!widget) return;
    if (game && game.mode === 'level' && game.level && game.level.allowSpin === false) {
      showToast({ text: tr('toast.levelNoSpin', null, '本关不提供旋转控制'), type: 'foul' });
      return;
    }
    widget.classList.toggle('open');
    if (widget.classList.contains('open')) setAimLock(true, true);
    if (audio) audio.ui();
  }
  function openSpinPanel() {
    if (game && game.mode === 'level' && game.level && game.level.allowSpin === false) {
      showToast({ text: tr('toast.levelNoSpinInfo', null, '本关为固定杆法练习，不提供旋转控制'), type: 'info' });
      return;
    }
    $('spin-widget').classList.add('open');
    setAimLock(true, true);
    if (audio) audio.ui();
  }
  function closeSpinPanel() { $('spin-widget').classList.remove('open'); }

  /* ---------------------------------- 菜单 / 商店 / 关卡 ---------------------------------- */
  var lastThumbCueId = null, lastCueThemeId = null;
  /* 球杆主题色变量供 HUD 力度条球杆皮肤等 CSS 视觉使用：对手回合跟随当前展示的球杆。 */
  function applyCueThemeVars(cue) {
    if (!cue || !cue.colors) return;
    var root = document.documentElement;
    root.style.setProperty('--cue-butt', cue.colors.butt);
    root.style.setProperty('--cue-shaft', cue.colors.shaft);
    root.style.setProperty('--cue-accent', cue.colors.accent);
    root.style.setProperty('--cue-wrap', cue.colors.wrap || '#24150f');
    lastCueThemeId = cue.id;
  }
  function updateCueThumb(cue) {
    if (!cue) return;
    var thumb = $('cue-thumb');
    if (!thumb) return;
    lastThumbCueId = cue.id;
    var imgSrc = Pool.ASSETS && Pool.ASSETS.cues && Pool.ASSETS.cues[cue.id];
    if (imgSrc) {
      thumb.className = 'cue-thumb has-img cue-thumb-' + cue.id;
      thumb.innerHTML = '<img class="cue-thumb-img" src="' + imgSrc + '" alt="' + (cue.name || '') + '">';
    } else {
      thumb.className = 'cue-thumb';
      thumb.innerHTML = '<span class="cue-thumb-shaft"></span><span class="cue-thumb-butt"></span><span class="cue-thumb-ring"></span>';
    }
  }

  function syncCueStyle(cue) {
    if (!cue) return;
    if (renderer && renderer.setCue) renderer.setCue(cue.id);
    applyCueThemeVars(cue);
    updateCueThumb(cue);
    var sc = $('showcase-cue');
    if (sc && Pool.ASSETS && Pool.ASSETS.cues && Pool.ASSETS.cues[cue.id]) {
      sc.innerHTML = cueArt(cue);
    }
  }

  function applyCue(cue) {
    if (!cue) return;
    syncCueStyle(cue);
    refreshMenuCue(cue);
  }

  function refreshMenu() {
    if (!game) return;
    refreshMenuCoins();
    var cue = game.cue || C.cues[0];
    syncCueStyle(cue);
    refreshMenuCue(cue);
    var stars = game.totalStars();
    var cleared = 0;
    for (var k in save.cleared) if (save.cleared[k]) cleared++;
    var totalLevels = (Pool.LEVELS || []).length;
    var rec = save.record || { wins: 0, losses: 0 };
    $('menu-record-text').textContent = tr('menu.recordText', {
      cleared: cleared,
      total: totalLevels,
      wins: rec.wins || 0,
      losses: rec.losses || 0
    }, '通关 ' + cleared + '/' + totalLevels + ' · ' + (rec.wins || 0) + ' 胜 ' + (rec.losses || 0) + ' 负');
    var lit = U.clamp(Math.ceil(stars / 6), 0, 5);
    var starHTML = '';
    for (var i = 0; i < 5; i++) {
      starHTML += '<svg class="' + (i < lit ? 'on' : '') + '" viewBox="0 0 24 24"><path d="m12 3.4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.4Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    }
    $('menu-record-stars').innerHTML = starHTML;
  }

  function refreshMenuCoins() {
    if (!game) return;
    var s = game.getState();
    $('menu-coins').textContent = s.coins || 0;
    $('menu-stars').textContent = s.totalStars || 0;
    $('levels-coins').textContent = s.coins || 0;
    $('shop-coins').textContent = s.coins || 0;
  }

  function refreshMenuCue(cue) {
    if (!cue) return;
    var cMeta = trCue(cue);
    $('menu-cue-name').textContent = cMeta.name;
    $('showcase-name').textContent = cMeta.name;
    $('showcase-en').textContent = cMeta.en;
    $('showcase-tier').textContent = cMeta.en.split(' ')[0] || 'CUE';
    $('showcase-power').textContent = Math.round(cue.power * 100);
    $('showcase-spin').textContent = Math.round(cue.spin * 100);
    $('showcase-aim').textContent = Math.round(cue.aim * 100);
    var bars = document.querySelectorAll('.showcase-stats i em');
    var vals = [cue.power, cue.spin, cue.aim];
    for (var i = 0; i < bars.length; i++) {
      bars[i].style.width = U.clamp(62 + (vals[i] - 0.98) * 300, 58, 100) + '%';
    }
    document.documentElement.style.setProperty('--cue-butt', cue.colors.butt);
    document.documentElement.style.setProperty('--cue-shaft', cue.colors.shaft);
    document.documentElement.style.setProperty('--cue-accent', cue.colors.accent);
    document.documentElement.style.setProperty('--cue-wrap', cue.colors.wrap || '#24150f');
  }

  function refreshLevels() {
    if (!game) return;
    var grid = $('level-grid');
    if (!grid) return;
    var levels = Pool.LEVELS || [];
    var clearedLabel = tr('levels.cleared', null, '已通关');
    var unlockPrevLabel = tr('levels.unlockPrev', null, '通过上一关解锁');
    var html = '';
    for (var i = 0; i < levels.length; i++) {
      var lv = levels[i];
      var lvMeta = trLevel(lv);
      var unlocked = i === 0 || (save.cleared && save.cleared[levels[i - 1].id]);
      var stars = (save.stars && save.stars[lv.id]) || 0;
      var mini = '';
      for (var b = 0; b < lv.balls.length; b++) {
        var num = lv.balls[b].number;
        mini += '<i style="--c:' + (Pool.BALL_COLORS[num] || '#ccc') + '"></i>';
      }
      var starHTML = '';
      for (var st = 0; st < 3; st++) {
        starHTML += '<svg class="' + (st < stars ? 'on' : '') + '" viewBox="0 0 24 24"><path d="m12 3.4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.4Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      }
      var diff = '';
      for (var d = 0; d < 5; d++) diff += '<i class="' + (d < lv.difficulty ? 'on' : '') + '"></i>';
      var lvIdx = tr('levels.index', { num: String(i + 1).padStart(2, '0') }, 'LEVEL ' + String(i + 1).padStart(2, '0'));
      html += '<article class="level-card ' + (unlocked ? '' : 'locked') + ' ' + (stars > 0 ? 'best' : '') + '" data-level-id="' + lv.id + '" data-cleared-label="' + clearedLabel + '">' +
        '<div class="level-card-top"><span class="level-index">' + lvIdx + '</span><span class="level-diff">' + diff + '</span></div>' +
        '<h3>' + lvMeta.name + '</h3><span class="level-sub">' + (lvMeta.subtitle || '') + '</span>' +
        '<div class="level-balls-mini">' + mini + '</div>' +
        '<div class="level-card-foot"><span class="level-stars">' + starHTML + '</span>' +
        '<span class="level-reward"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M12 7.5v9M9.8 9.5h3.5a1.8 1.8 0 0 1 0 3.5h-2.6a1.8 1.8 0 0 0 0 3.5h3.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>' + (lv.rewardCoins || 0) + '</span></div>' +
        (unlocked ? '' : '<div class="level-lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>' + unlockPrevLabel + '</div>') +
        '</article>';
    }
    grid.innerHTML = html;
    refreshMenuCoins();
  }

  /* 商店球杆插图：按 cues[].visual 生成自有造型语言。
   * 只借用「圆柱渐变 / 金属接环 / 握把纹理 / 几何装饰」这些通用表现手法，
   * 不复制任何第三方游戏的具体杆身配色、纹样、名称或角色形象。 */
  function cueArt(cue) {
    var imgSrc = Pool.ASSETS && Pool.ASSETS.cues && Pool.ASSETS.cues[cue.id];
    var fancy = (cue.id === 'gold' || cue.id === 'rod' || cue.id === 'pistol' || cue.id === 'wand' || cue.id === 'golf' || cue.id === 'dragon' || cue.id === 'rosewood');
    var legend = (cue.id === 'gold' || cue.id === 'rod' || cue.id === 'pistol' || cue.id === 'wand' || cue.id === 'golf' || cue.id === 'dragon');
    if (imgSrc) {
      var fx = '';
      if (fancy) fx += '<span class="cue-shimmer" style="--cue-mask:url(\'' + imgSrc + '\')" aria-hidden="true"></span>';
      if (legend) fx += '<span class="cue-wings" aria-hidden="true"></span>';
      if (fancy) {
        var seed = 0, idStr = String(cue.id || 'x');
        for (var k = 0; k < idStr.length; k++) seed = (seed * 31 + idStr.charCodeAt(k)) % 9973;
        var spHtml = '';
        for (var si = 0; si < 5; si++) {
          var h1 = ((seed + si * 193) * 37) % 1000 / 1000;
          var h2 = ((seed + si * 317) * 53) % 1000 / 1000;
          var h3 = ((seed + si * 439) * 71) % 1000 / 1000;
          var left = (10 + (si * 17) + h1 * 12).toFixed(1);
          var top  = (18 + h2 * 64).toFixed(1);
          var dur  = (4.8 + h3 * 4.4).toFixed(2);
          var del  = (-(h1 * 7.5)).toFixed(2);
          var sz   = (5 + Math.round(h2 * 4));
          spHtml += '<i style="left:' + left + '%;top:' + top + '%;width:' + sz + 'px;height:' + sz + 'px;animation-duration:' + dur + 's;animation-delay:' + del + 's"></i>';
        }
        fx += '<span class="cue-sparkles" aria-hidden="true">' + spHtml + '</span>';
      }
      return '<div class="cue-art-stage cue-tier-' + cue.id + (legend ? ' is-legend' : (fancy ? ' is-fancy' : '')) + '">' +
        '<img class="shop-cue-img" src="' + imgSrc + '" alt="' + (cue.name || '') + '">' + fx + '</div>';
    }
    return '<svg class="shop-cue-art" viewBox="0 0 420 64" aria-hidden="true"></svg>';
  }

  function refreshShop() {
    if (!game) return;
    var grid = $('shop-grid');
    if (!grid) return;
    var tabBtns = document.querySelectorAll('#shop-tabs [data-shop-tab]');
    for (var tb = 0; tb < tabBtns.length; tb++) {
      var isCur = tabBtns[tb].getAttribute('data-shop-tab') === shopTab;
      tabBtns[tb].classList.toggle('active', isCur);
      tabBtns[tb].setAttribute('aria-selected', isCur ? 'true' : 'false');
    }
    var kicker = $('shop-kicker'), title = $('shop-title'), lead = $('shop-lead');
    if (shopTab === 'emotes') {
      if (kicker) kicker.textContent = tr('shop.kickerEmotes', null, '表情动效');
      if (title) title.textContent = tr('shop.titleEmotes', null, '互动表情');
      if (lead) lead.textContent = tr('shop.leadEmotes', null, '在线对战时可在头像下方展示动效气泡或向对手投掷互动道具；购买后永久解锁。');
      var emotes = C.emotes || [];
      var coinsNow = save.coins || 0;
      var eHtml = '';
      for (var ei = 0; ei < emotes.length; ei++) {
        var em = emotes[ei];
        var eMeta = trEmote(em);
        var ownedEm = game.isEmoteUnlocked(em.id);
        var canBuyEm = coinsNow >= em.price;
        var kindLabel = tr(em.kind === 'throw' ? 'shop.emoteKindThrow' : 'shop.emoteKindBubble', null, em.kind === 'throw' ? '抛物线飞掷互动' : '头像下方动效');
        var bText = ownedEm ? tr('shop.unlockedBtn', null, '已解锁') : (canBuyEm ? tr('shop.buyUnlockBtn', null, '购买解锁') : tr('shop.noCoinsBtn', null, '金币不足'));
        var bCls = ownedEm ? 'equipped' : (canBuyEm ? '' : 'locked');
        eHtml += '<article class="shop-card ' + (ownedEm ? 'equipped' : '') + '">' +
          '<div class="shop-card-top"><span class="shop-tier">' + eMeta.tier + '</span>' +
          (ownedEm ? '<span class="shop-owned">' + tr('shop.owned', null, '已拥有') + '</span>' : '') + '</div>' +
          '<div class="shop-emote-visual"><span class="shop-emote-ico">' + em.icon + '</span><span class="shop-emote-caption">' + eMeta.caption + '</span></div>' +
          '<h3>' + eMeta.name + '</h3><div class="shop-en">' + eMeta.en + ' · ' + kindLabel + '</div>' +
          '<p class="shop-desc">' + eMeta.desc + '</p>' +
          '<div class="shop-foot">' +
          (ownedEm ? '<span class="shop-price">' + (em.price ? tr('shop.coinsUnit', { n: em.price }, em.price + ' 金币') : tr('shop.defaultUnlocked', null, '默认解锁')) + '</span>' :
            '<span class="shop-price"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M12 7.5v9M9.8 9.5h3.5a1.8 1.8 0 0 1 0 3.5h-2.6a1.8 1.8 0 0 0 0 3.5h3.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>' + em.price + '</span>') +
          '<button class="shop-buy ' + bCls + '"' + (ownedEm || !canBuyEm ? ' disabled' : ' data-emote-shop-buy="' + em.id + '"') + '>' + bText + '</button>' +
          '</div></article>';
      }
      grid.innerHTML = eHtml;
      refreshMenuCoins();
      return;
    }
    if (kicker) kicker.textContent = tr('shop.kickerCues', null, '球杆收藏');
    if (title) title.textContent = tr('shop.titleCues', null, '球杆商店');
    if (lead) lead.textContent = tr('shop.leadCues', null, '通关获得金币；星星达到门槛后，方可购买对应球杆。部分球杆为关卡首通奖励，也可用金币提前购买。');
    var stars = game.totalStars();
    var coins = save.coins || 0;
    var html = '';
    for (var i = 0; i < C.cues.length; i++) {
      var cue = C.cues[i];
      var cMeta = trCue(cue);
      var owned = game.isCueOwned(cue.id);
      var equipped = save.equipped === cue.id;
      var starOk = stars >= (cue.starsRequired || 0);
      var coinOk = coins >= cue.price;
      var btnText = '', btnClass = '', btnAction = 'buy';
      if (equipped) { btnText = tr('shop.equippedBtn', null, '已装备'); btnClass = 'equipped'; btnAction = 'none'; }
      else if (owned) { btnText = tr('shop.equipBtn', null, '装备'); btnAction = 'equip'; }
      else if (!starOk) { btnText = tr('shop.lockedBtn', null, '未解锁'); btnClass = 'locked'; btnAction = 'none'; }
      else if (!coinOk) { btnText = tr('shop.noCoinsBtn', null, '金币不足'); btnClass = 'locked'; btnAction = 'none'; }
      else { btnText = tr('shop.buyBtn', null, '购买'); btnAction = 'buy'; }
      var styleVars = '--cue-butt:' + cue.colors.butt + ';--cue-shaft:' + cue.colors.shaft + ';--cue-accent:' + cue.colors.accent + ';--cue-wrap:' + (cue.colors.wrap || '#24150f');
      var rewardTag = '';
      if (C.levelRewardCues) {
        for (var rk in C.levelRewardCues) {
          if (C.levelRewardCues[rk] !== cue.id) continue;
          var rewardLv = null;
          for (var rl = 0; rl < (Pool.LEVELS || []).length; rl++) if (Pool.LEVELS[rl].id === rk) rewardLv = Pool.LEVELS[rl];
          var rewardName = rewardLv ? trLevel(rewardLv).name : rk;
          rewardTag = '<span class="shop-reward-tag">' + tr('shop.rewardTag', { name: rewardName }, '首通「' + rewardName + '」免费获得') + '</span>';
          break;
        }
      }
      var stats = '<div class="shop-stats">' +
        shopStat(tr('menu.statPower', null, '力量'), cue.power) +
        shopStat(tr('menu.statSpin', null, '旋转'), cue.spin) +
        shopStat(tr('menu.statAim', null, '辅助线'), cue.aim) + '</div>';
      var shapeTag = cMeta.shapeName ? '<span class="shop-shape-tag">' + tr('shop.shapeTag', { shape: cMeta.shapeName }, '异形 · ' + cMeta.shapeName) + '</span>' : '';
      html += '<article class="shop-card ' + (equipped ? 'equipped' : '') + '" data-shape="' + (cue.shape || 'classic') + '" style="' + styleVars + '">' +
        '<div class="shop-card-top"><span class="shop-tier">' + cMeta.tier + '</span>' +
        (owned ? '<span class="shop-owned">' + tr(equipped ? 'shop.equippedTag' : 'shop.owned', null, equipped ? '当前装备' : '已拥有') + '</span>' : '') + '</div>' +
        '<div class="shop-cue-visual">' + cueArt(cue) + '</div>' +
        '<h3>' + cMeta.name + '</h3><div class="shop-en">' + cMeta.en + ' · ' + cMeta.role + '</div>' + shapeTag +
        '<p class="shop-desc">' + cMeta.desc + '</p>' + rewardTag + stats +
        '<div class="shop-foot">' +
        (owned ? '<span class="shop-price">' + (cue.starsRequired ? tr('shop.starsUnlock', { n: cue.starsRequired }, cue.starsRequired + ' 星解锁') : tr('shop.starterCue', null, '初始球杆')) + '</span>' :
          (starOk ? '<span class="shop-price"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M12 7.5v9M9.8 9.5h3.5a1.8 1.8 0 0 1 0 3.5h-2.6a1.8 1.8 0 0 0 0 3.5h3.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>' + cue.price + '</span>' :
            '<span class="shop-requirement">' + tr('shop.needStars', { n: cue.starsRequired || 0 }, '需 ' + (cue.starsRequired || 0) + ' 星解锁') + '</span>')) +
        '<button class="shop-buy ' + btnClass + '" data-cue-action="' + btnAction + '" data-cue-id="' + cue.id + '"' + (btnAction === 'none' ? ' disabled' : '') + '>' + btnText + '</button>' +
        '</div></article>';
    }
    grid.innerHTML = html;
    refreshMenuCoins();
  }

  function shopStat(label, val) {
    return '<div class="shop-stat"><span>' + label + '</span><b>' + Math.round(val * 100) + '</b><i><em style="width:' + U.clamp(62 + (val - 0.98) * 300, 58, 100) + '%"></em></i></div>';
  }

  /* ---------------------------------- Toast / 回合 / 结果 ---------------------------------- */
  /* 手机上提示条只有 336px 宽，长文案会变成 4~5 行压住球台；
   * 这里按「·」分段截短，只保留前半句（完整文案仍在 hint/关卡说明里）。 */
  function shortToastText(text) {
    var t = String(text || '');
    var limit = isCJKLang() ? 30 : 54;
    if (!isTouchDevice || t.length <= limit) return t;
    var parts = t.split(' · ');
    var out = parts[0];
    for (var i = 1; i < parts.length; i++) {
      if ((out + ' · ' + parts[i]).length > limit) break;
      out += ' · ' + parts[i];
    }
    if (out.length < t.length && out.indexOf('。') < 0) out += '…';
    return out;
  }

  function showToast(data) {
    if (!data) return;
    var toast = $('toast');
    if (!toast) return;
    toast.textContent = shortToastText(data.text || '');
    toast.className = 'toast show' + (data.type ? ' ' + data.type : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('show');
    }, 2400);
  }

  function onTurn(data) {
    if (!data) return;
    setAimLock(false, true);
    // 换人提示音：仅在真正发生回合切换（非开球、非连击、非远端投机结算）时播放
    var switchedActually = game.mode !== 'online' && !data.isRemote && !!data.switched && (data.prevPlayer == null || data.player !== data.prevPlayer) && (lastTurnPlayer !== null && data.player !== lastTurnPlayer);
    if (game.mode !== 'online' && !data.isRemote) lastTurnPlayer = data.player;
    if (audio && switchedActually && audio.turnSwitch) audio.turnSwitch();
    // 回合状态只用顶部对抗条表达，不再用中央大横幅盖住台面
    var flash = $('turn-flash');
    if (flash) { flash.classList.remove('show'); flash.textContent = ''; }
    var tl = $('turn-label');
    if (tl) {
      if (game && game.mode === 'online' && online.active) {
        var myTurn = (data.player === online.mySeat);
        tl.textContent = data.foul
          ? tr(myTurn ? 'hud.turnFoulYourFree' : 'hud.turnFoulOppFree', null, myTurn ? '犯规 · 你的自由球' : '犯规 · 对手自由球')
          : tr(myTurn ? 'hud.turnYour' : 'hud.turnOpp', null, myTurn ? '你的回合' : '对手回合');
      } else {
        tl.textContent = data.foul ? tr('hud.turnFoulFree', null, '犯规 · 自由球') :
          (data.level ? tr('hud.turnLevelContinue', null, '继续挑战') :
            (data.break ? tr('hud.turnBreak', null, '开球') :
              (data.isAI ? tr('hud.turnAiLong', null, '机器人回合') : (data.name || tr('hud.turnYour', null, '你的回合')))));
      }
    }
  }

  function resultButton(label, action, primary) {
    return '<button class="' + (primary ? 'btn-primary' : 'btn-ghost') + '" data-action="' + action + '">' + label + '</button>';
  }

  function renderMatchResultModal(res) {
    $('hud').classList.add('hidden');
    hideAllScreens();
    syncBodyState();
    var isAI = game.mode === 'ai';
    var isOnline = game.mode === 'online';
    var humanWon = isOnline ? (res.winner === online.mySeat) : (res.winner === 0);
    var lose = (isAI || isOnline) && !humanWon;
    var modal = document.querySelector('#screen-result .modal');
    modal.classList.toggle('result-lose', lose);
    $('result-kicker').textContent = tr(lose ? 'result.kickerLose' : 'result.kickerWin', null, lose ? 'MATCH COMPLETE · DEFEAT' : 'MATCH COMPLETE');
    if (isOnline) $('result-title').textContent = tr(humanWon ? 'result.onlineWinTitle' : 'result.onlineLoseTitle', null, humanWon ? '你获胜了' : '你输了');
    else if (!isAI) $('result-title').textContent = tr('result.pvpWinTitle', { name: res.winnerName }, res.winnerName + ' 获胜');
    else $('result-title').textContent = tr(humanWon ? 'result.aiWinTitle' : 'result.aiLoseTitle', null, humanWon ? '你赢下了这局' : '惜败一局');
    var tail = isOnline
      ? tr(humanWon ? 'result.onlineWinTail' : 'result.onlineLoseTail')
      : (isAI ? tr(humanWon ? 'result.aiWinTail' : 'result.aiLoseTail') : tr('result.pvpTail'));
    $('result-sub').textContent = (trReason(res.reason) || '') + tail;
    $('result-stars').innerHTML = '';
    var totalShots = (res.shots || []).reduce(function (a, b) { return a + b; }, 0);
    var totalFouls = (res.fouls || []).reduce(function (a, b) { return a + b; }, 0);
    var statsEl = $('result-stats');
    statsEl.classList.remove('hidden');
    statsEl.innerHTML =
      '<div class="result-stat"><span>' + tr('result.statShots', null, '总杆数') + '</span><b>' + totalShots + '</b></div>' +
      '<div class="result-stat"><span>' + tr('result.statFouls', null, '犯规') + '</span><b>' + totalFouls + '</b></div>' +
      '<div class="result-stat"><span>' + tr('result.statTime', null, '用时') + '</span><b>' + U.formatTime(game.time) + '</b></div>';
    var reward = $('result-reward');
    var coins = (typeof res.coins === 'number') ? res.coins : 0;
    if (coins !== 0) {
      reward.classList.remove('hidden');
      reward.querySelector('span').textContent = tr(coins > 0 ? 'result.coinsGain' : 'result.coinsLoss', null, coins > 0 ? '金币奖励' : '金币扣除');
      $('result-coins').textContent = (coins > 0 ? '+' : '') + coins;
      reward.classList.toggle('result-cost', coins < 0);
    } else {
      reward.classList.add('hidden');
    }
    var backLabel = tr('result.backMenu', null, '返回主菜单');
    var rematchLabel = tr('result.rematch', null, '再来一局');
    $('result-actions').innerHTML = (isOnline && (online.roomClosed || !online.active))
      ? resultButton(backLabel, 'menu', true)
      : (resultButton(rematchLabel, 'rematch', true) + resultButton(backLabel, 'menu', false));
    showScreen('result', true);
    refreshMenuCoins();
  }

  function showMatchResult(res) {
    if (!res) return;
    if (chatOpen) closeChatPanel();
    if (resultTimer) clearTimeout(resultTimer);
    resultTimer = setTimeout(function () {
      if (game.matchResult !== res || game.phase !== 'over') return;
      renderMatchResultModal(res);
    }, 480);
  }

  function renderLevelResultModal(res) {
    $('hud').classList.add('hidden');
    hideAllScreens();
    syncBodyState();
    var modal = document.querySelector('#screen-result .modal');
    modal.classList.toggle('result-lose', !res.success);
    $('result-kicker').textContent = tr(res.success ? 'result.levelWinKicker' : 'result.levelLoseKicker', null, res.success ? 'LEVEL CLEARED' : 'CHALLENGE FAILED');
    $('result-title').textContent = tr(res.success ? 'result.levelWinTitle' : 'result.levelLoseTitle', null, res.success ? '关卡通过' : '挑战失败');
    $('result-sub').textContent = res.success
      ? tr('result.levelWinSub', { shots: res.shots, par: res.par }, '用 ' + res.shots + ' 杆清台 · 标准 ' + res.par + ' 杆')
      : tr('result.levelLoseSub', {
          reason: trReason(res.reason) || tr('result.levelTimeoutReason', null, '杆数用尽'),
          rem: (game.activeObjectCount ? game.activeObjectCount() : 0)
        });
    var starHTML = '';
    for (var s = 0; s < 3; s++) {
      starHTML += '<span class="rstar ' + (s < res.stars ? 'on' : '') + '"><svg viewBox="0 0 24 24"><path d="m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.6l6.5-.9L12 2.8Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></span>';
    }
    $('result-stars').innerHTML = starHTML;
    $('result-stats').innerHTML =
      '<div class="result-stat"><span>' + tr('result.statUsedShots', null, '使用杆数') + '</span><b>' + res.shots + '</b></div>' +
      '<div class="result-stat"><span>' + tr('result.statPar', null, '标准杆') + '</span><b>' + res.par + '</b></div>' +
      '<div class="result-stat"><span>' + tr('result.statMaxShots', null, '杆数上限') + '</span><b>' + res.maxShots + '</b></div>';

    var reward = $('result-reward');
    var lcoins = (typeof res.coins === 'number') ? res.coins : 0;
    if (lcoins !== 0) {
      reward.classList.remove('hidden');
      reward.querySelector('span').textContent = lcoins > 0
        ? tr(res.firstClear ? 'result.levelFirstCoins' : 'result.levelRepeatCoins')
        : tr('result.levelFailCoins');
      $('result-coins').textContent = (lcoins > 0 ? '+' : '') + lcoins;
      reward.classList.toggle('result-cost', lcoins < 0);
    } else {
      reward.classList.add('hidden');
    }

    var actions = '';
    var nextLabel = tr('result.nextLevel', null, '下一关');
    var retryLabel = tr('result.retry', null, '再来一次');
    var menuLabel = tr('result.menuShort', null, '主菜单');
    if (res.success) {
      if (pendingNextLevel) actions += resultButton(nextLabel + ' <span class="arrow-badge is-dark"><svg class="ico-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>', 'next-level', true);
      actions += resultButton(retryLabel, 'retry-level', !pendingNextLevel);
    } else {
      actions += resultButton(retryLabel, 'retry-level', true);
    }
    actions += resultButton(menuLabel, 'menu', false);
    $('result-actions').innerHTML = actions;

    var unlock = document.querySelector('.new-cue-unlock');
    if (unlock) unlock.remove();
    if (res.cueReward) {
      var cueNote = document.createElement('div');
      cueNote.className = 'new-cue-unlock';
      cueNote.textContent = tr('result.cueRewardNote', { name: trCue(res.cueReward).name });
      $('result-actions').parentNode.insertBefore(cueNote, $('result-actions'));
    } else if (res.cueRewardCoins > 0) {
      var coinNote = document.createElement('div');
      coinNote.className = 'new-cue-unlock';
      coinNote.textContent = tr('result.cueCompNote', { coins: res.cueRewardCoins });
      $('result-actions').parentNode.insertBefore(coinNote, $('result-actions'));
    }
    if (res.success) {
      var starsNow = game.totalStars();
      for (var c = 0; c < C.cues.length; c++) {
        var cue = C.cues[c];
        if (cue.starsRequired > 0 && starsNow >= cue.starsRequired && !game.isCueOwned(cue.id)) {
          var note = document.createElement('div');
          note.className = 'new-cue-unlock';
          note.textContent = tr('result.cueUnlockNote', { name: trCue(cue).name, stars: cue.starsRequired });
          $('result-actions').parentNode.insertBefore(note, $('result-actions'));
          break;
        }
      }
    }

    showScreen('result', true);
    refreshMenuCoins();
  }

  function showLevelResult(res) {
    if (!res) return;
    if (resultTimer) clearTimeout(resultTimer);
    var levels = Pool.LEVELS || [];
    var idx = -1;
    for (var i = 0; i < levels.length; i++) if (levels[i].id === res.levelId) idx = i;
    pendingLevelId = res.levelId;
    pendingNextLevel = (idx >= 0 && idx + 1 < levels.length) ? levels[idx + 1].id : null;
    resultTimer = setTimeout(function () {
      if (game.levelResult !== res || game.phase !== 'over') return;
      renderLevelResultModal(res);
      if (res.success) {
        var starEls = document.querySelectorAll('#result-stars .rstar');
        for (var i2 = 0; i2 < starEls.length; i2++) {
          (function (ii) {
            setTimeout(function () {
              starEls[ii].classList.add('show');
              if (audio && ii < res.stars) audio.star(ii);
            }, 260 + ii * 160);
          })(i2);
        }
      }
    }, 520);
  }

  /* ================================ 在线互动聊天与动效表情 ================================ */
  function bindChatUI() {
    var btn = $('btn-chat');
    if (btn) btn.addEventListener('click', function (e) { e.stopPropagation(); toggleChatPanel(); });

    var av0 = $('avatar-0');
    if (av0) av0.addEventListener('click', function (e) {
      if (!game || game.mode !== 'online' || !online.active) return;
      e.stopPropagation();
      toggleChatPanel();
    });

    var closeBtn = $('chat-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', function (e) { e.stopPropagation(); closeChatPanel(); });

    var muteBtn = $('chat-mute-btn');
    if (muteBtn) muteBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      withSave(function () {
        save.settings.chatMuted = !save.settings.chatMuted;
        persistSave(save);
        syncChatMuteUI();
        showToast({ text: tr(save.settings.chatMuted ? 'chat.mutedToast' : 'chat.unmutedToast', null, save.settings.chatMuted ? '已屏蔽对方消息与动效' : '已开启对方互动显示'), type: 'info' });
      });
    });

    var unlockCancel = $('chat-unlock-cancel');
    if (unlockCancel) unlockCancel.addEventListener('click', function (e) {
      e.stopPropagation();
      hideChatUnlockBar();
    });

    var unlockConfirm = $('chat-unlock-confirm');
    if (unlockConfirm) unlockConfirm.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!chatPendingUnlockId || !game || !game.buyEmote) return;
      var targetId = chatPendingUnlockId;
      withSave(function () {
        if (game.buyEmote(targetId)) {
          hideChatUnlockBar(); renderChatEmotes(); refreshMenu(); refreshHud();
          if (currentScreen('shop')) refreshShop();
        }
      });
    });

    var grid = $('chat-emote-grid');
    if (grid) grid.addEventListener('click', function (e) {
      var cell = e.target.closest('[data-emote-id]');
      if (!cell || !game) return;
      e.stopPropagation();
      var id = cell.getAttribute('data-emote-id');
      var em = findEmote(id);
      if (!em) return;
      if (!game.isEmoteUnlocked(id)) {
        showChatUnlockBar(em);
        return;
      }
      sendOnlineEmote(em);
    });

    var form = $('chat-form');
    var input = $('chat-input');
    if (input) {
      input.addEventListener('focus', function () { chatInputFocused = true; });
      input.addEventListener('blur', function () {
        chatInputFocused = false;
        if (pendingResizeAfterChat) {
          pendingResizeAfterChat = false;
          setTimeout(function () {
            syncBodyState();
            applyRendererInsets();
            if (renderer && renderer.resize) renderer.resize();
            repositionChatBubbles();
          }, 120);
        }
      });
    }
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!input) return;
      var clean = String(input.value || '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      var trimmed = Array.from(clean).slice(0, 40).join('');
      var now = Date.now();
      if (now - chatLastSendAt < 1200) {
        showToast({ text: tr('chat.tooFast', null, '发言太快，请稍候'), type: 'info' });
        return;
      }
      if (!online.active || !Pool.Net || !Pool.Net.sendChat) return;
      if (Pool.Net.sendChat(trimmed)) {
        chatLastSendAt = now;
        if (window.Pool && Pool.track) Pool.track('chat');
        input.value = '';
        closeChatPanel();
      }
    });

    syncChatMuteUI();
    renderChatEmotes();
    renderChatHistory();
  }

  function syncChatMuteUI() {
    var muted = !!(save && save.settings && save.settings.chatMuted);
    var btn = $('chat-mute-btn');
    if (btn) {
      btn.classList.toggle('is-muted', muted);
      btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      btn.textContent = tr(muted ? 'chat.muteOn' : 'chat.muteOff', null, muted ? '已屏蔽对方' : '屏蔽对方: 关');
    }
  }

  function updateChatUnreadUI() {
    var pcDot = $('chat-unread-pc');
    if (pcDot) pcDot.hidden = !chatUnread;
    var badge = $('avatar-chat-badge');
    if (badge) badge.classList.toggle('has-unread', !!chatUnread);
  }

  function openChatPanel() {
    if (!game || game.mode !== 'online' || !online.active) return;
    var panel = $('chat-panel');
    if (!panel) return;
    chatOpen = true;
    chatUnread = false;
    updateChatUnreadUI();
    hideChatUnlockBar();
    renderChatEmotes();
    renderChatHistory();
    syncChatMuteUI();
    var coinsEl = $('chat-coins');
    if (coinsEl) coinsEl.textContent = String((save && save.coins) || 0);
    panel.hidden = false;
    var btn = $('btn-chat');
    if (btn) { btn.classList.add('is-open'); btn.setAttribute('aria-expanded', 'true'); }
    if (audio) audio.ui();
  }

  function closeChatPanel() {
    chatOpen = false;
    hideChatUnlockBar();
    var panel = $('chat-panel');
    if (panel) panel.hidden = true;
    var btn = $('btn-chat');
    if (btn) { btn.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); }
    var input = $('chat-input');
    if (input && document.activeElement === input) input.blur();
  }

  function toggleChatPanel() {
    if (chatOpen) closeChatPanel();
    else openChatPanel();
  }

  function renderChatEmotes() {
    var grid = $('chat-emote-grid');
    if (!grid) return;
    var coinsEl = $('chat-coins');
    if (coinsEl && save) coinsEl.textContent = String(save.coins || 0);
    var emotes = C.emotes || [];
    var kindThrowLabel = tr('chat.kindThrow', null, '飞');
    var html = '';
    for (var i = 0; i < emotes.length; i++) {
      var em = emotes[i];
      var eMeta = trEmote(em);
      var unlocked = game ? game.isEmoteUnlocked(em.id) : (em.price === 0);
      html += '<button type="button" class="chat-emote-btn' + (unlocked ? '' : ' is-locked') + '" data-emote-id="' + em.id + '" title="' + eMeta.name + ' (' + eMeta.caption + ')">' +
        (em.kind === 'throw' ? '<span class="chat-emote-kind">' + kindThrowLabel + '</span>' : '') +
        (unlocked ? '' : '<span class="chat-emote-lock" aria-hidden="true">🔒</span>') +
        '<span class="chat-emote-ico">' + em.icon + '</span>' +
        '<span class="chat-emote-name">' + (unlocked ? eMeta.name : ('💰' + em.price)) + '</span>' +
        '</button>';
    }
    grid.innerHTML = html;
  }

  function showChatUnlockBar(em) {
    var bar = $('chat-unlock-bar'), txt = $('chat-unlock-text'), btn = $('chat-unlock-confirm');
    if (!bar || !txt || !btn) return;
    chatPendingUnlockId = em.id;
    var coins = (save && save.coins) || 0;
    var enough = coins >= em.price;
    var eMeta = trEmote(em);
    txt.textContent = enough
      ? tr('chat.unlockEnough', { name: eMeta.name, price: em.price }, '「' + em.name + '」需 ' + em.price + ' 金币')
      : tr('chat.unlockShort', { name: eMeta.name, diff: em.price - coins }, '「' + em.name + '」差 ' + (em.price - coins) + ' 金币');
    btn.disabled = !enough;
    bar.hidden = false;
  }

  function hideChatUnlockBar() {
    chatPendingUnlockId = null;
    var bar = $('chat-unlock-bar');
    if (bar) bar.hidden = true;
  }

  function sendOnlineEmote(em) {
    if (!online.active || !Pool.Net || !Pool.Net.sendEmote) return;
    var now = Date.now();
    if (em.kind === 'throw') {
      if (now - chatLastThrowAt < 2400) {
        showToast({ text: tr('chat.throwCooldown', null, '互动道具冷却中，请稍候'), type: 'info' });
        return;
      }
      chatLastThrowAt = now;
    } else {
      if (now - chatLastSendAt < 1200) {
        showToast({ text: tr('chat.tooFast', null, '发送太快，请稍候'), type: 'info' });
        return;
      }
      chatLastSendAt = now;
    }
    if (window.Pool && Pool.track) Pool.track('emote', 'm=online');
    Pool.Net.sendEmote(em.id);
    closeChatPanel();
  }

  function renderChatHistory() {
    var box = $('chat-history');
    if (!box) return;
    box.innerHTML = '';
    if (!chatHistory.length) {
      var empty = document.createElement('div');
      empty.className = 'chat-history-empty';
      empty.textContent = tr('chat.emptyHistory', null, '暂无互动记录，发个表情或短句打招呼吧');
      box.appendChild(empty);
      return;
    }
    var list = chatHistory.slice(-8);
    var whoMe = tr('chat.whoMe', null, '我:');
    var whoOpp = tr('chat.whoOpp', null, '对手:');
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var row = document.createElement('div');
      row.className = 'chat-hist-item' + (item.isSelf ? '' : ' is-opp');
      var who = document.createElement('span');
      who.className = 'chat-hist-who';
      who.textContent = item.isSelf ? whoMe : whoOpp;
      var body = document.createElement('span');
      if (item.emoteId) {
        var em = findEmote(item.emoteId);
        var eMeta = em ? trEmote(em) : null;
        body.textContent = (item.icon || (em ? em.icon : '')) + ' ' + (eMeta ? eMeta.caption : item.text);
      } else {
        body.textContent = item.text;
      }
      row.appendChild(who);
      row.appendChild(body);
      box.appendChild(row);
    }
    box.scrollTop = box.scrollHeight;
  }

  function positionBubbleUnderAvatar(cardIdx, el) {
    var av = $('avatar-' + cardIdx);
    if (!av || !el) return;
    var r = av.getBoundingClientRect();
    if (!r || (!r.width && !r.height)) return;
    var cx = r.left + r.width / 2;
    var minX = 88, maxX = Math.max(minX, window.innerWidth - 88);
    if (cx < minX) cx = minX;
    if (cx > maxX) cx = maxX;
    el.style.left = Math.round(cx) + 'px';
    el.style.top = Math.round(r.bottom + 8) + 'px';
  }

  function repositionChatBubbles() {
    for (var i = 0; i < 2; i++) {
      var b = $('chat-bubble-' + i);
      if (b && !b.hidden) positionBubbleUnderAvatar(i, b);
    }
  }

  function showAvatarBubble(cardIdx, icon, text, emoteId, durationMs) {
    var el = $('chat-bubble-' + cardIdx);
    if (!el) return;
    if (chatBubbleTimers[cardIdx]) {
      clearTimeout(chatBubbleTimers[cardIdx]);
      chatBubbleTimers[cardIdx] = null;
    }
    el.className = 'chat-bubble' + (emoteId ? (' emote-' + emoteId) : '');
    el.innerHTML = '';
    if (icon) {
      var ico = document.createElement('span');
      ico.className = 'chat-bubble-ico';
      ico.textContent = icon;
      el.appendChild(ico);
    }
    var txt = document.createElement('span');
    txt.className = 'chat-bubble-txt';
    txt.textContent = String(text || '');
    el.appendChild(txt);
    el.hidden = false;
    positionBubbleUnderAvatar(cardIdx, el);
    var hold = durationMs || 3200;
    chatBubbleTimers[cardIdx] = setTimeout(function () {
      el.classList.add('is-fading');
      chatBubbleTimers[cardIdx] = setTimeout(function () {
        el.hidden = true;
        el.classList.remove('is-fading');
        chatBubbleTimers[cardIdx] = null;
      }, 360);
    }, hold);
  }

  function playThrowFx(fromIdx, toIdx, em) {
    var layer = $('chat-fx-layer');
    var fromAv = $('avatar-' + fromIdx);
    var toAv = $('avatar-' + toIdx);
    if (!layer || !fromAv || !toAv) return;
    var r1 = fromAv.getBoundingClientRect();
    var r2 = toAv.getBoundingClientRect();
    if (!r1.width || !r2.width) return;

    var x1 = r1.left + r1.width / 2, y1 = r1.top + r1.height / 2;
    var x2 = r2.left + r2.width / 2, y2 = r2.top + r2.height / 2;
    var proj = document.createElement('span');
    proj.className = 'chat-throw-proj';
    proj.textContent = em.icon;
    proj.style.left = x1 + 'px';
    proj.style.top = y1 + 'px';
    layer.appendChild(proj);

    var start = performance.now();
    var dur = 420;
    var arcLift = Math.min(28, Math.max(12, Math.abs(x2 - x1) * 0.14));

    function step(now) {
      var t = Math.min(1, (now - start) / dur);
      var ease = 1 - Math.pow(1 - t, 2);
      var x = x1 + (x2 - x1) * ease;
      var y = y1 + (y2 - y1) * ease - Math.sin(t * Math.PI) * arcLift;
      var rot = (em.id === 'tomato' || em.id === 'egg') ? (t * 540) : (Math.sin(t * Math.PI) * 18);
      var sc = 0.9 + Math.sin(t * Math.PI) * 0.35;
      proj.style.left = x.toFixed(1) + 'px';
      proj.style.top = y.toFixed(1) + 'px';
      proj.style.transform = 'translate(-50%, -50%) scale(' + sc.toFixed(2) + ') rotate(' + rot.toFixed(1) + 'deg)';
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        if (proj.parentNode) proj.parentNode.removeChild(proj);
        triggerThrowImpact(toIdx, em, x2, y2);
      }
    }
    requestAnimationFrame(step);
  }

  function triggerThrowImpact(toIdx, em, x, y) {
    var layer = $('chat-fx-layer');
    var toAv = $('avatar-' + toIdx);
    if (!layer) return;
    if (audio && audio.emoteHit) audio.emoteHit(em.id);

    if (toAv && (em.id === 'egg' || em.id === 'tomato')) {
      toAv.classList.remove('is-hit-shake');
      void toAv.offsetWidth;
      toAv.classList.add('is-hit-shake');
      setTimeout(function () { toAv.classList.remove('is-hit-shake'); }, 520);
    } else if (toAv && em.id === 'crown') {
      toAv.classList.remove('is-crown-glow');
      void toAv.offsetWidth;
      toAv.classList.add('is-crown-glow');
      setTimeout(function () { toAv.classList.remove('is-crown-glow'); }, 1500);
    }

    var burst = document.createElement('div');
    burst.className = 'chat-impact-burst is-' + em.id;
    burst.style.left = x + 'px';
    burst.style.top = y + 'px';

    if (em.id === 'crown') {
      var beam = document.createElement('span');
      beam.className = 'chat-crown-beam';
      burst.appendChild(beam);
    }

    var ring = document.createElement('span');
    ring.className = 'chat-impact-ring ' + em.id;
    burst.appendChild(ring);

    var splat = document.createElement('span');
    splat.className = 'chat-impact-splat ' + em.id;
    burst.appendChild(splat);

    var core = document.createElement('span');
    core.className = 'chat-impact-core ' + em.id;
    if (em.id === 'egg') {
      core.innerHTML =
        '<svg class="egg-splat-svg" viewBox="0 0 100 100" aria-hidden="true">' +
          '<path d="M50 18 C58 24,68 18,74 26 C80 34,88 38,84 48 C82 56,90 64,80 72 C72 78,68 88,60 84 C54 80,52 94,46 92 C40 90,42 78,34 78 C24 78,16 68,22 58 C26 50,16 42,24 34 C32 26,40 28,50 18 Z" fill="#8b8838" fill-opacity="0.82"/>' +
          '<path d="M50 26 C58 30,66 28,70 38 C76 46,74 56,68 64 C62 72,56 76,48 72 C40 76,32 68,30 58 C28 48,32 38,40 34 C44 32,46 28,50 26 Z" fill="#b9b358" fill-opacity="0.92"/>' +
          '<ellipse cx="48" cy="48" rx="11" ry="9" transform="rotate(-12 48 48)" fill="#cfc96e" fill-opacity="0.88"/>' +
          '<path d="M41 42 C44 38, 50 38, 54 41" fill="none" stroke="#f3efc2" stroke-width="2.2" stroke-linecap="round" opacity="0.85"/>' +
          '<circle cx="57" cy="45" r="2" fill="#f3efc2" opacity="0.8"/>' +
          '<path d="M26 42 L34 37 L33 46 L28 48 Z M66 36 L75 39 L72 47 L65 44 Z M44 74 L51 71 L53 80 L43 79 Z M60 64 L68 66 L64 73 Z" fill="#f0ead8" stroke="#7d7560" stroke-width="1.2" stroke-linejoin="round"/>' +
        '</svg>';
    } else {
      core.textContent = (em.id === 'tomato' ? '💥' : em.icon);
    }
    burst.appendChild(core);

    var particles = {
      flower: ['🌸', '🌺', '🌷', '🌸', '💮', '🌺', '✨', '🌸', '🌷', '✨'],
      egg:    ['💨', '💨', '💨'],
      tomato: ['🍅', '💧', '💥', '🔴', '💧', '✨', '🔴', '💥'],
      crown:  ['✨', '🌟', '🎉', '⭐', '👑', '✨', '🎊', '🌟', '⭐', '✨', '🎉', '✨']
    }[em.id] || ['✨', '✨', '✨'];

    if (em.id === 'egg') {
      for (var si = 0; si < 3; si++) {
        var stink = document.createElement('span');
        stink.className = 'chat-egg-stink';
        stink.style.setProperty('--sx', ((si - 1) * 10) + 'px');
        stink.style.animationDelay = (si * 0.12) + 's';
        stink.innerHTML =
          '<svg viewBox="0 0 24 44" aria-hidden="true">' +
            '<path d="M12 42 C4 34, 20 26, 11 18 C3 11, 18 5, 11 1" fill="none" stroke="#9ea64a" stroke-width="2.4" stroke-linecap="round"/>' +
          '</svg>';
        burst.appendChild(stink);
      }
      for (var di = 0; di < 6; di++) {
        var streak = document.createElement('span');
        streak.className = 'chat-splat-streak egg';
        var da = (Math.PI * 2 * di) / 6 + ((di % 2) ? 0.22 : -0.15);
        var dd = 11 + (di % 3) * 4;
        streak.style.setProperty('--dx', Math.round(Math.cos(da) * dd) + 'px');
        streak.style.setProperty('--dy', Math.round(Math.sin(da) * dd) + 'px');
        streak.style.setProperty('--ang', Math.round((da * 180) / Math.PI) + 'deg');
        burst.appendChild(streak);
      }
    } else {
      for (var i = 0; i < particles.length; i++) {
        var p = document.createElement('span');
        p.className = 'chat-impact-p is-' + em.id;
        var ang = (Math.PI * 2 * i) / particles.length + (i % 2 ? 0.18 : -0.12);
        var dist = (em.id === 'crown' ? 32 : 24) + (i % 3) * 11;
        p.style.setProperty('--px', Math.round(Math.cos(ang) * dist) + 'px');
        p.style.setProperty('--py', Math.round(Math.sin(ang) * dist - (em.id === 'flower' ? -4 : 0)) + 'px');
        p.style.setProperty('--pr', ((i % 2 ? 1 : -1) * (45 + (i % 3) * 35)) + 'deg');
        p.textContent = particles[i];
        burst.appendChild(p);
      }
    }

    if (em.id === 'tomato') {
      for (var ti = 0; ti < 8; ti++) {
        var drop = document.createElement('span');
        drop.className = 'chat-splat-drop ' + em.id;
        var ta = (Math.PI * 2 * ti) / 8 + 0.25;
        var td = 18 + (ti % 2) * 12;
        drop.style.setProperty('--dx', Math.round(Math.cos(ta) * td) + 'px');
        drop.style.setProperty('--dy', Math.round(Math.sin(ta) * td) + 'px');
        burst.appendChild(drop);
      }
    }

    layer.appendChild(burst);
    setTimeout(function () {
      if (burst.parentNode) burst.parentNode.removeChild(burst);
    }, 1650);
  }

  function onRemoteChat(m) {
    if (!m || !online.active || !game || game.mode !== 'online') return;
    var isSelf = (m.seat === online.mySeat);
    var cardIdx = isSelf ? 0 : 1;
    if (!isSelf && save && save.settings && save.settings.chatMuted) return;

    if (m.kind === 'text') {
      var txt = String(m.text || '').trim();
      if (!txt) return;
      chatHistory.push({ isSelf: isSelf, text: txt });
      if (chatHistory.length > 12) chatHistory.shift();
      if (chatOpen) renderChatHistory();
      else if (!isSelf) { chatUnread = true; updateChatUnreadUI(); }
      if (audio && audio.chatPop) audio.chatPop(isSelf);
      showAvatarBubble(cardIdx, '', txt, '', 3500);
      return;
    }

    if (m.kind === 'emote') {
      var em = findEmote(m.id);
      if (!em) return;
      var eMeta = trEmote(em);
      chatHistory.push({ isSelf: isSelf, emoteId: m.id, icon: em.icon, text: em.icon + ' ' + eMeta.caption });
      if (chatHistory.length > 12) chatHistory.shift();
      if (chatOpen) renderChatHistory();
      else if (!isSelf) { chatUnread = true; updateChatUnreadUI(); }
      showAvatarBubble(cardIdx, em.icon, eMeta.caption, em.id, em.kind === 'throw' ? 2400 : 3000);
      if (em.kind === 'throw') {
        playThrowFx(cardIdx, 1 - cardIdx, em);
      } else if (audio && audio.chatPop) {
        audio.chatPop(isSelf);
      }
    }
  }

  function resetMatchChatState() {
    chatHistory = [];
    chatUnread = false;
    chatPendingUnlockId = null;
    closeChatPanel();
    updateChatUnreadUI();
    for (var i = 0; i < 2; i++) {
      if (chatBubbleTimers[i]) { clearTimeout(chatBubbleTimers[i]); chatBubbleTimers[i] = null; }
      var b = $('chat-bubble-' + i);
      if (b) { b.hidden = true; b.classList.remove('is-fading'); }
    }
    var layer = $('chat-fx-layer');
    if (layer) {
      var extras = layer.querySelectorAll('.chat-throw-proj, .chat-impact-burst');
      for (var k = 0; k < extras.length; k++) extras[k].remove();
    }
    renderChatHistory();
  }

  document.addEventListener('DOMContentLoaded', init);
  if (document.readyState !== 'loading') init();
})();
