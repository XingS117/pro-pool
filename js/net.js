/* 一杆入袋 · 在线对战网络层（经典 script，挂 window.Pool.Net）
   只做连接/房间/消息编解码/重连，不含 UI 与游戏逻辑。
   地址：同源 wss://<host>/pool-ws/（file:// 下可用 ws://127.0.0.1:8787） */
(function () {
  'use strict';
  var Pool = (window.Pool = window.Pool || {});
  function tr(key, params, fallback) {
    return (Pool.I18n && Pool.I18n.t) ? Pool.I18n.t(key, params, fallback) : (fallback || key);
  }
  var listeners = {};
  var ws = null, roomCode = '', seat = -1, seatCode = '';
  var connected = false, manualClose = false, autoRetry = null;
  var STORAGE_KEY = 'pool_online_session';
  var SESSION_TTL_MS = 5 * 60 * 1000;
  var tabCh = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      tabCh = new BroadcastChannel('pool_online_tab');
      tabCh.onmessage = function (ev) {
        if (ev && ev.data && ev.data.type === 'who_alive' && roomCode && seatCode && connected) {
          try { tabCh.postMessage({ type: 'alive', seatCode: seatCode }); } catch (e) {}
        }
      };
    }
  } catch (e) {}
  function readList(maxAgeMs) {
    try {
      if (typeof localStorage === 'undefined') return [];
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) arr = arr && arr.code ? [arr] : [];
      var now = Date.now(), ttl = typeof maxAgeMs === 'number' ? maxAgeMs : SESSION_TTL_MS;
      return arr.filter(function (x) { return x && x.code && x.seatCode && (!x.ts || now - x.ts <= ttl); });
    } catch (e) { return []; }
  }
  function writeList(arr) {
    try {
      if (typeof localStorage === 'undefined') return;
      if (!arr || !arr.length) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(arr.slice(-4)));
    } catch (e) {}
  }
  function saveSession() {
    if (!roomCode || !seatCode) return;
    var arr = readList().filter(function (x) { return x.seatCode !== seatCode && !(x.code === roomCode && x.seat === seat); });
    arr.push({ code: roomCode, seatCode: seatCode, seat: seat, ts: Date.now() });
    writeList(arr);
  }
  function loadSession(maxAgeMs) {
    var arr = readList(maxAgeMs);
    return arr.length ? arr[arr.length - 1] : null;
  }
  function clearSession(targetSeatCode) {
    if (targetSeatCode) {
      var arr = readList().filter(function (x) { return x.seatCode !== targetSeatCode; });
      writeList(arr);
      return;
    }
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }
  function findRejoinSession(maxAgeMs) {
    var arr = readList(maxAgeMs);
    if (!arr.length) return Promise.resolve(null);
    if (!tabCh) return Promise.resolve(arr[arr.length - 1]);
    return new Promise(function (resolve) {
      var busy = {};
      var prev = tabCh.onmessage;
      var collect = function (ev) {
        if (prev) prev(ev);
        if (ev && ev.data && ev.data.type === 'alive' && ev.data.seatCode) busy[ev.data.seatCode] = true;
      };
      tabCh.onmessage = collect;
      try { tabCh.postMessage({ type: 'who_alive' }); } catch (e) {}
      setTimeout(function () {
        tabCh.onmessage = prev;
        for (var i = arr.length - 1; i >= 0; i--) {
          if (!busy[arr[i].seatCode]) return resolve(arr[i]);
        }
        resolve(null);
      }, 150);
    });
  }
  function emit(ev, data) { (listeners[ev] || []).slice().forEach(function (fn) { fn(data); }); }
  function endpoint() {
    if (window.__POOL_WS_URL__) return window.__POOL_WS_URL__;
    var loc = window.location;
    if (loc.protocol === 'file:') return 'ws://127.0.0.1:8787';
    var proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + loc.host + '/pool-ws/';
  }
  function send(o) {
    if (!ws || ws.readyState !== 1) return false;
    try { ws.send(JSON.stringify(o)); return true; } catch (e) { return false; }
  }
  function connect() {
    return new Promise(function (resolve, reject) {
      if (ws && ws.readyState === 1) return resolve();
      manualClose = false;
      try { ws = new WebSocket(endpoint()); } catch (e) { return reject(e); }
      var socket = ws;
      ws.onopen = function () { if (socket !== ws) return; connected = true; emit('connection', { connected: true }); resolve(); };
      ws.onclose = function () {
        if (socket !== ws) return;
        connected = false; emit('connection', { connected: false });
        // 非主动关闭且曾在房间中：自动用座位码重连（切页面/网络波动场景）
        if (!manualClose && roomCode && seatCode && !autoRetry) {
          emit('auto_reconnecting', { code: roomCode });
          autoRetry = setTimeout(function () {
            autoRetry = null;
            if (!manualClose && roomCode && seatCode) { Pool.Net.rejoin(roomCode, seatCode).catch(function () {}); }
          }, 800);
        }
      };
      ws.onerror = function (e) { if (socket !== ws) return; emit('error', { code: 'WS_ERROR', message: tr('net.connFail', null, '连接失败') }); reject(e); };
      ws.onmessage = function (ev) {
        if (socket !== ws) return;
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.type === 'room_created') { roomCode = m.code; seat = m.seat; seatCode = m.seatCode; }
        if (m.type === 'room_joined') { roomCode = m.code; seat = m.seat; seatCode = m.seatCode; }
        // 长局也要能刷新恢复：从最近一次确认回合起计算本地重连窗口。
        if (m.type === 'start' || m.type === 'turn_sync' || m.type === 'turn_timeout' ||
            (m.type === 'resume' && m.resumed !== false && !m.result)) saveSession();
        // 仅分发事件。回合、暂停和界面由 main 统一消费，避免先覆盖旧座位。
        if (m.type === 'session_replaced') manualClose = true;
        emit(m.type, m); emit('message', m);
      };
    });
  }
  function wait(type, ms) {
    return new Promise(function (resolve) {
      function finish(m) {
        clearTimeout(timer);
        unsub(type, finish);
        unsub('error', finish);
        resolve(m);
      }
      var timer = setTimeout(function () { finish({ type: '__timeout__', _timeout: true }); }, ms || 5000);
      sub(type, finish);
      sub('error', finish);
    });
  }
  function requestRoom(payload, reply) {
    return connect().then(function () {
      payload.protocol = 2;
      var response = wait(reply, 6000);
      if (!send(payload)) emit('error', { code: 'WS_ERROR', type: 'error', message: tr('net.connLost', null, '连接已中断') });
      return response;
    });
  }
  function sub(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return function () { unsub(ev, fn); }; }
  function unsub(ev, fn) { var a = listeners[ev]; if (!a) return; var i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
  Pool.Net = {
    connect: connect,
    createRoom: function () { return requestRoom({ type: 'create_room' }, 'room_created'); },
    joinRoom: function (code) { return requestRoom({ type: 'join_room', code: String(code) }, 'room_joined'); },
    rejoin: function (code, sc) { return requestRoom({ type: 'rejoin', code: String(code), seatCode: sc }, 'room_joined'); },
    sendShot: function (p) { return send(Object.assign({}, p, { type: 'shot' })); },
    sendAim: function (p) { return send(Object.assign({}, p, { type: 'aim_sync' })); },
    settle: function (p) { return send(Object.assign({}, p, { type: 'settle' })); },
    cuePlaced: function (p) { return send(Object.assign({}, p, { type: 'cue_placed' })); },
    gameResult: function (r) { return send(Object.assign({}, r, { type: 'game_result' })); },
    pauseState: function (paused) { return send({ type: 'pause_state', paused: paused }); },
    forceResume: function () { return send({ type: 'force_resume' }); },
    rematch: function () { return send({ type: 'rematch' }); },
    rematchCancel: function () { return send({ type: 'rematch_cancel' }); },
    sendChat: function (text) { return send({ type: 'chat', text: String(text || '') }); },
    sendReport: function (reason) { return send({ type: 'report', reason: String(reason || tr('net.reportDefault', null, '不当内容')) }); },
    sendEmote: function (id) { return send({ type: 'emote', id: String(id || '') }); },
    leave: function () {
      var curWs = ws, sc = seatCode;
      send({ type: 'leave' });
      manualClose = true;
      if (autoRetry) { clearTimeout(autoRetry); autoRetry = null; }
      ws = null; connected = false; roomCode = ''; seatCode = ''; seat = -1;
      if (sc) clearSession(sc);
      if (curWs) {
        setTimeout(function () { try { curWs.close(); } catch (e) {} }, 120);
      }
    },
    suspend: function () { manualClose = true; if (autoRetry) { clearTimeout(autoRetry); autoRetry = null; } if (ws) { try { ws.close(); } catch (e) {} } ws = null; connected = false; roomCode = ''; seatCode = ''; seat = -1; },
    drop: function () { /* 模拟网络闪断：断底层连接但保留座位，触发自动重连 */ if (ws) { try { ws.close(); } catch (e) {} } },
    clearRoom: function () { var sc = seatCode; roomCode = ''; seatCode = ''; seat = -1; if (sc) clearSession(sc); },
    close: function () { var sc = seatCode; manualClose = true; if (autoRetry) { clearTimeout(autoRetry); autoRetry = null; } if (ws) { try { ws.close(); } catch (e) {} } ws = null; connected = false; roomCode = ''; seatCode = ''; if (sc) clearSession(sc); },
    getSavedSession: function (maxAgeMs) { return loadSession(maxAgeMs); },
    findRejoinSession: function (maxAgeMs) { return findRejoinSession(maxAgeMs); },
    clearSavedSession: function (sc) { clearSession(sc); },
    on: function (ev, fn) { return sub(ev, fn); },
    off: function (ev, fn) { return unsub(ev, fn); },
    get state() { return { roomCode: roomCode, seat: seat, seatCode: seatCode, connected: connected }; }
  };
})();
