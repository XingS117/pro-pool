/* 一杆入袋 · 在线对战信令服务器
   只做：房间生命周期 / 消息转发 / 回合合法性校验。不跑物理、不存数据库。
   房间号：4 位纯数字（0000~9999），内存 Map，进程重启即丢。 */
import { WebSocketServer } from 'ws';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { randomInt, randomUUID } from 'node:crypto';

const PORT = Number(process.env.POOL_WS_PORT || 8787);
const HOST = process.env.POOL_WS_HOST || '127.0.0.1';
const WX_APPID = process.env.WX_APPID || 'wxc7a231a0939ab1ea';
const WX_APPSECRET = process.env.WX_APPSECRET || '';
const WX_API_BASE = (process.env.WX_API_BASE || 'https://api.weixin.qq.com').replace(/\/+$/, '');
const WX_SEC_ENABLED = !!(WX_APPID && WX_APPSECRET);
const WAIT_TTL = 30 * 60 * 1000;      // 等待中房间 30 分钟
const TURN_TIMEOUT_MS = Number(process.env.POOL_WS_TURN_MS || 45000); // 每杆限时（默认45秒）
const REMATCH_TIMEOUT_MS = Number(process.env.POOL_WS_REMATCH_TIMEOUT_MS || 180000); // 再来一局等待超时
const PAUSE_TIMEOUT_MS = Number(process.env.POOL_WS_PAUSE_TIMEOUT_MS || 180000); // 暂停超时（默认3分钟）
const NO_BUSY = process.env.POOL_WS_NO_BUSY === "1"; // 测试环境可关闭串行锁
const DISCONNECT_TTL = Number(process.env.POOL_WS_DISCONNECT_TTL || 60) * 1000; // 掉线重连窗口（默认 60 秒）
const REMATCH_TTL = REMATCH_TIMEOUT_MS;
const EMPTY_TTL = 30 * 1000;          // 空房间 30 秒
const CHAT_COOLDOWN_MS = 1200;        // 自由文字 / A档气泡冷却
const THROW_COOLDOWN_MS = 2400;       // B档交互飞掷冷却
const CHAT_MAX_CHARS = 40;            // 单条文本最长字符数
const AIM_SYNC_MIN_INTERVAL_MS = 35;  // 瞄准状态同步最小间隔（每连接），防止刷消息
// 球杆外观 id 白名单：与 js/config.js 的 CUE 定义保持一致；未知/非法值一律清洗为 null（客户端再回退缓存或本机球杆）
const CUE_IDS = Object.freeze(new Set(['oak', 'maple', 'carbon', 'rosewood', 'gold', 'rod', 'pistol', 'wand', 'golf', 'dragon']));
const TABLE_W = 2.54;                 // 与 js/config.js 的球台尺寸一致，仅用于夹取摆球预览坐标
const TABLE_H = 1.27;
const EMOTES_META = Object.freeze({
  like:     { kind: 'bubble' },
  sad:      { kind: 'bubble' },
  tsundere: { kind: 'bubble' },
  taunt:    { kind: 'bubble' },
  flower:   { kind: 'throw' },
  egg:      { kind: 'throw' },
  tomato:   { kind: 'throw' },
  crown:    { kind: 'throw' }
});

function sanitizeChatText(raw) {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return Array.from(cleaned).slice(0, CHAT_MAX_CHARS).join('');
}
function sanitizeCueId(raw) {
  return (typeof raw === 'string' && CUE_IDS.has(raw)) ? raw : null;
}

const LOCAL_BLOCK_RE = /(?:加[vV微]|vx[:：\s]*[a-zA-Z0-9_-]{4,}|微信群|博彩|赌博|赌场|时时彩|外挂|透视挂|卖淫|嫖娼|傻逼|操你妈|妈逼|草泥马|去死吧)/i;

function requestJson(urlStr, method = 'GET', bodyObj = null, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const reqFn = u.protocol === 'https:' ? httpsRequest : httpRequest;
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const req = reqFn(u, {
      method,
      timeout: timeoutMs,
      headers: payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('WX_HTTP_TIMEOUT')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const wxTokenCache = { token: '', expiresAt: 0, inflight: null };

async function getWxStableToken(forceRefresh = false) {
  if (!WX_SEC_ENABLED) return '';
  if (!forceRefresh && wxTokenCache.token && Date.now() < wxTokenCache.expiresAt) return wxTokenCache.token;
  if (!forceRefresh && wxTokenCache.inflight) return wxTokenCache.inflight;
  const p = (async () => {
    const data = await requestJson(`${WX_API_BASE}/cgi-bin/stable_token`, 'POST', {
      grant_type: 'client_credential',
      appid: WX_APPID,
      secret: WX_APPSECRET,
      force_refresh: !!forceRefresh
    });
    if (!data || !data.access_token) {
      throw new Error('WX_TOKEN_ERR_' + (data && data.errcode ? data.errcode : 'UNKNOWN'));
    }
    const ttlSec = Math.max(60, Number(data.expires_in || 7200) - 300);
    wxTokenCache.token = String(data.access_token);
    wxTokenCache.expiresAt = Date.now() + ttlSec * 1000;
    return wxTokenCache.token;
  })().finally(() => {
    if (wxTokenCache.inflight === p) wxTokenCache.inflight = null;
  });
  wxTokenCache.inflight = p;
  return p;
}

async function exchangeWxCode(code) {
  const c = String(code || '').trim();
  if (!c || c.length > 128) return { ok: false, errcode: 'BAD_CODE' };
  if (!WX_SEC_ENABLED) return { ok: true, skipped: true, openid: '' };
  const url = `${WX_API_BASE}/sns/jscode2session?appid=${encodeURIComponent(WX_APPID)}` +
    `&secret=${encodeURIComponent(WX_APPSECRET)}&js_code=${encodeURIComponent(c)}&grant_type=authorization_code`;
  const data = await requestJson(url, 'GET');
  if (data && data.openid) return { ok: true, openid: String(data.openid) };
  return { ok: false, errcode: data && data.errcode ? data.errcode : 'NO_OPENID' };
}

async function checkWxMsgSec(content, openid) {
  if (!WX_SEC_ENABLED) return { pass: true, skipped: true };
  if (!openid) return { pass: false, authRequired: true };
  let token = await getWxStableToken(false);
  let data = await requestJson(
    `${WX_API_BASE}/wxa/game/content_spam/msg_sec_check?access_token=${encodeURIComponent(token)}`,
    'POST',
    { openid, scene: 5, version: 2, content }
  );
  if (data && (data.errcode === 40001 || data.errcode === 40014 || data.errcode === 42001)) {
    token = await getWxStableToken(true);
    data = await requestJson(
      `${WX_API_BASE}/wxa/game/content_spam/msg_sec_check?access_token=${encodeURIComponent(token)}`,
      'POST',
      { openid, scene: 5, version: 2, content }
    );
  }
  if (!data || (data.errcode !== undefined && data.errcode !== 0)) {
    return { pass: false, errcode: data ? data.errcode : 'EMPTY' };
  }
  const suggest = data.result && data.result.suggest;
  return { pass: suggest === 'pass', suggest };
}

const rooms = new Map();
const bySocket = new WeakMap();       // ws -> { roomCode, seat }

function code4() {
  return String(randomInt(0, 10000)).padStart(4, '0');
}
function seatCode8() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 8; i++) s += chars[randomInt(0, chars.length)];
  return s;
}
function send(ws, obj) {
  if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (e) {} }
}
function err(ws, code, message) { send(ws, { type: 'error', code, message }); }
function newRoom(code) {
  return { code, seats: [null, null], started: false, turn: 0, version: 0, lastWinner: 0,
    lastShot: null, snapshot: null, result: null, matchId: null, createdAt: Date.now(), emptySince: null, rematchUntil: null, finished: false,
    pausedAt: null, pausedBy: -1, rematchBy: -1, rematchAt: null,
    shooting: false, shootingAt: 0,
    turnStartedAt: Date.now(), turnElapsed: 0, _lastWarnSec: -1 };
}
function getRoom(code) { return rooms.get(code) || null; }
function bothHere(room) { return room.seats.every(s => s && s.connected); }
function resetTurnClock(room) {
  room.shooting = false; room.shootingAt = 0; room.lastShot = null;
  room.turnStartedAt = 0; room.turnElapsed = 0; room._lastWarnSec = -1;
  resumeTurnClock(room);
}
function pauseTurnClock(room) {
  if (!room.turnStartedAt) return;
  room.turnElapsed = (room.turnElapsed || 0) + (Date.now() - room.turnStartedAt);
  room.turnStartedAt = 0;
}
function resumeTurnClock(room) {
  if (!room.turnStartedAt && !room.pausedAt && !room.finished && !room.shooting && bothHere(room)) {
    room.turnStartedAt = Date.now();
  }
}
function turnElapsedMs(room) {
  return room.turnElapsed + (room.turnStartedAt ? Date.now() - room.turnStartedAt : 0);
}
function turnState(room) {
  return { seat: room.turn, version: room.version, matchId: room.matchId,
    elapsed: turnElapsedMs(room), turnMs: TURN_TIMEOUT_MS };
}
function recovery(room) {
  return { type: 'resume', ...turnState(room), turn: room.turn, snapshot: room.snapshot,
    lastShot: room.shooting ? room.lastShot : null, result: room.result,
    waiting: !bothHere(room), pausedBy: room.pausedBy,
    pauseLeft: room.pausedAt ? Math.max(0, PAUSE_TIMEOUT_MS - (Date.now() - room.pausedAt)) : 0 };
}
function beginMatch(room, first, rematch = false) {
  room.started = true; room.finished = false; room.matchId = randomUUID();
  room.turn = first; room.version = 0; room.result = room.snapshot = null;
  room.rematchBy = room.pausedBy = -1;
  room.rematchAt = room.pausedAt = room.rematchUntil = null;
  resetTurnClock(room);
  broadcast(room, { type: 'start', ...turnState(room), code: room.code, firstPlayer: first, rematch });
}
function finishMatch(room, winner, reason, type = 'game_result') {
  if (room.finished) return;
  room.finished = true; room.lastWinner = winner;
  room.pausedAt = null; room.pausedBy = -1;
  room.rematchUntil = Date.now() + REMATCH_TTL;
  resetTurnClock(room);
  room.result = { winner, reason, matchId: room.matchId, version: room.version };
  broadcast(room, { type, ...room.result, winnerSeat: winner, snapshot: room.snapshot });
}
function expireTurn(room) {
  if (!room.started || room.finished || room.pausedAt || room.shooting || !bothHere(room) ||
      turnElapsedMs(room) < TURN_TIMEOUT_MS) return;
  room.turn = 1 - room.turn;
  if (room.protocol === 2) room.version++;
  if (room.snapshot) Object.assign(room.snapshot, { activePlayer: room.turn, freeBallSeat: -1,
    ballInHand: false, ballReAdjust: false, kitchenOnly: false, breakFoulChoice: false, breakEightChoice: false });
  resetTurnClock(room);
  broadcast(room, { type: 'turn_timeout', ...turnState(room), snapshot: room.snapshot });
}
function destroyRoom(code) { rooms.delete(code); }
function broadcast(room, obj) {
  for (const s of room.seats) if (s && s.connected) send(s.ws, obj);
}
function roomTick() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const online = room.seats.some(s => s && s.connected);
    if (!online) {
      if (!room.emptySince) room.emptySince = now;
      if (now - room.emptySince > EMPTY_TTL) destroyRoom(code);
      continue;
    }
    room.emptySince = null;
    const off = room.seats.find(s => s && !s.connected);
    if (off) {
      if (!off.disconnectedAt) off.disconnectedAt = now;
      if (now - off.disconnectedAt > DISCONNECT_TTL) {
        broadcast(room, { type: 'opponent_left', reason: 'timeout' });
        destroyRoom(code);
      }
      continue;
    }
    // 结算端失去响应时回到上一静止检查点，作废迟到的杆号，不能只解锁计时。
    if (room.shooting && !room.pausedAt && now - room.shootingAt > 25000) {
      room.version++;
      resetTurnClock(room);
      broadcast(room, recovery(room));
    }
    expireTurn(room);
    // 生产局最后 10 秒每秒下发权威倒计时校准，防止客户端切后台或时钟漂移漏掉警告
    if (TURN_TIMEOUT_MS >= 5000 && room.started && !room.finished && !room.pausedAt && !room.shooting && bothHere(room)) {
      const leftSec = Math.ceil(Math.max(0, TURN_TIMEOUT_MS - turnElapsedMs(room)) / 1000);
      if (leftSec > 0 && leftSec <= 10 && leftSec !== room._lastWarnSec) {
        room._lastWarnSec = leftSec;
        broadcast(room, { type: 'turn_tick', ...turnState(room) });
      }
    }
    // 暂停超过 3 分钟：判非暂停方胜（暂停方弃权）
    if (room.pausedAt && room.pausedBy >= 0 && now - room.pausedAt > PAUSE_TIMEOUT_MS && !room.finished) {
      const winner = 1 - room.pausedBy;
      finishMatch(room, winner, '暂停超时，判暂停方弃权', 'pause_timeout');
    }
    if (room.rematchBy >= 0 && room.rematchAt && now - room.rematchAt > REMATCH_TIMEOUT_MS) {
      broadcast(room, { type: 'room_closed', reason: '对方未同意再来一局，房间已断开' });
      destroyRoom(code);
      continue;
    }
    if (room.finished && room.rematchBy < 0 && room.rematchUntil && now > room.rematchUntil) {
      broadcast(room, { type: 'room_closed', reason: '再来一局等待超时' });
      destroyRoom(code);
    }
    if (!room.started && now - room.createdAt > WAIT_TTL) {
      broadcast(room, { type: 'room_closed', reason: '房间等待超时，请重新建房' });
      destroyRoom(code);
    }
  }
}
setInterval(roomTick, Number(process.env.POOL_WS_TICK_MS || 1000));

function validShot(m, room) {
  const n = v => typeof v === 'number' && isFinite(v);
  return n(m.angle) && m.angle >= -Math.PI && m.angle <= Math.PI &&
    n(m.power) && m.power > 0 && m.power <= 1 &&
    n(m.spinX) && m.spinX >= -1 && m.spinX <= 1 &&
    n(m.spinY) && m.spinY >= -1 && m.spinY <= 1;
}

const server = createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); }
  else { res.writeHead(404); res.end(''); }
});
const wss = new WebSocketServer({ server, maxPayload: 32768 });

wss.on('connection', (ws) => {
  let lastShotAt = 0;
  let lastChatAt = 0;
  let lastThrowAt = 0;
  let chatChecking = false;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return err(ws, 'BAD_JSON', '消息格式错误'); }
    if (!m || typeof m !== 'object') return err(ws, 'BAD_JSON', '消息格式错误');
    const ctx = bySocket.get(ws);
    const room = ctx ? getRoom(ctx.roomCode) : null;
    // v2 的每次提交都绑定房间内唯一一局及已确认的杆号。
    if (room && room.seats[ctx.seat]?.ws !== ws) return;
    function rejectAction(code, message) {
      send(ws, { type: 'error', code, message, action: m.type,
        recovery: room?.started ? recovery(room) : null });
    }
    const action = ['shot', 'settle', 'cue_placed', 'game_result'].includes(m.type);
    if (action && !room) return err(ws, 'NO_ROOM', '房间已失效');
    if (action && room.protocol === 2) {
      expireTurn(room);
    // 生产局最后 10 秒每秒下发权威倒计时校准，防止客户端切后台或时钟漂移漏掉警告
    if (TURN_TIMEOUT_MS >= 5000 && room.started && !room.finished && !room.pausedAt && !room.shooting && bothHere(room)) {
      const leftSec = Math.ceil(Math.max(0, TURN_TIMEOUT_MS - turnElapsedMs(room)) / 1000);
      if (leftSec > 0 && leftSec <= 10 && leftSec !== room._lastWarnSec) {
        room._lastWarnSec = leftSec;
        broadcast(room, { type: 'turn_tick', ...turnState(room) });
      }
    }
      if (!room.started || room.finished) return rejectAction('NOT_PLAYING', '对局未进行');
      if (room.matchId !== m.matchId || room.version !== m.version) return rejectAction('BAD_VERSION', '局面已更新');
      if (room.turn !== ctx.seat) return rejectAction('NOT_YOUR_TURN', '还没轮到你');
      if (m.type === 'shot' || m.type === 'cue_placed' || m.rebreak) {
        if (!bothHere(room) || room.pausedAt || room.shooting) return rejectAction('BUSY', '请等待本杆恢复');
      } else if (!room.shooting) return rejectAction('BAD_VERSION', '本杆已经结算');
      if (!m.snapshot || m.snapshot.moving || m.snapshot.matchResult || !Array.isArray(m.snapshot.balls)) {
        return rejectAction('BAD_STATE', '缺少静止球局');
      }
    }
    switch (m.type) {
      case 'create_room': {
        if (ctx) { leave(ctx, room, ws); }
        let code = code4(); while (getRoom(code)) code = code4();
        const r = newRoom(code); r.protocol = m.protocol || 1; rooms.set(code, r);
        const sc = seatCode8();
        r.seats[0] = { ws, seatCode: sc, connected: true, name: '玩家1', openid: ws._wxOpenId || '', isMiniGame: !!ws._isMiniGame };
        bySocket.set(ws, { roomCode: code, seat: 0 });
        send(ws, { type: 'room_created', code, seat: 0, seatCode: sc });
        break;
      }
      case 'join_room': {
        const code = String(m.code || '').trim();
        if (!/^\d{4}$/.test(code)) return err(ws, 'BAD_CODE', '房间号须为 4 位数字');
        if (ctx && ctx.roomCode === code) return err(ws, 'SELF_JOIN', '不能加入自己创建的房间');
        if (ctx) { leave(ctx, room, ws); }
        const r = getRoom(code);
        if (!r) return err(ws, 'NO_ROOM', '房间不存在或已失效');
        if (r.protocol !== (m.protocol || 1)) return err(ws, 'VERSION_MISMATCH', '双方版本不同，请刷新游戏');
        if (r.seats[1] || r.started) return err(ws, 'ROOM_FULL', '房间已满');
        if (!r.seats[0]?.connected) return err(ws, 'NO_ROOM', '房主不在线');
        const sc = seatCode8();
        r.seats[1] = { ws, seatCode: sc, connected: true, name: '玩家2', openid: ws._wxOpenId || '', isMiniGame: !!ws._isMiniGame };
        bySocket.set(ws, { roomCode: code, seat: 1 });
        send(ws, { type: 'room_joined', code, seat: 1, seatCode: sc, opponent: '玩家1' });
        beginMatch(r, 0);
        break;
      }
      case 'rejoin': {
        const code = String(m.code || '').trim();
        const r = getRoom(code);
        if (!r) return err(ws, 'NO_ROOM', '房间已失效，请重新建房');
        const idx = r.seats.findIndex(s => s && s.seatCode === String(m.seatCode || ''));
        if (idx < 0) return err(ws, 'BAD_SEAT', '座位码不匹配');
        const seat = r.seats[idx];
        if (r.protocol !== (m.protocol || 1)) return err(ws, 'VERSION_MISMATCH', '对局版本已更新');
        if (seat.connected && seat.ws !== ws) {
          // 已经在新页恢复的座位不得被旧页的自动重试抢回。
          send(seat.ws, { type: 'session_replaced' });
          bySocket.delete(seat.ws);
          seat.ws.close();
        }
        seat.ws = ws; seat.connected = true; seat.disconnectedAt = null; r.emptySince = null;
        if (ws._wxOpenId) seat.openid = ws._wxOpenId;
        if (ws._isMiniGame) seat.isMiniGame = true;
        bySocket.set(ws, { roomCode: code, seat: idx });
        if (r.shooting) r.shootingAt = Date.now();
        resumeTurnClock(r);
        send(ws, { type: 'room_joined', code, seat: idx, seatCode: seat.seatCode, opponent: '对手' });
        send(ws, r.started ? recovery(r) : { type: 'resume', resumed: false });
        for (const other of r.seats) {
          if (other && other !== seat && other.connected) {
            send(other.ws, { type: 'opponent_reconnected', ...turnState(r), rejoined: idx });
          }
        }
        break;
      }
      case 'shot': {
        if (!ctx || !room || !room.started || room.finished) return err(ws, 'NOT_PLAYING', '对局未进行');
        if (ctx.seat !== room.turn) return err(ws, 'NOT_YOUR_TURN', '还没轮到你');
        if (m.version !== room.version) return err(ws, 'BAD_VERSION', '版本过期，请等待同步');
        if (!validShot(m, room)) return rejectAction('BAD_SHOT', '出杆参数越界');
        if (!NO_BUSY && room.shooting) return rejectAction('BUSY', '上一杆结算中，请稍候');
        const now = Date.now();
        if (now - lastShotAt < 300) return rejectAction('TOO_FAST', '出杆过快');
        lastShotAt = now;
        // 从确认出杆到本杆结算冻结倒计时，避免滚球期间误触发超时换手。
        room.shooting = true; room.shootingAt = now;
        pauseTurnClock(room);
        const shot = { type: 'opponent_shot', matchId: room.matchId, version: room.version, seat: ctx.seat,
          angle: m.angle, power: m.power, spinX: m.spinX, spinY: m.spinY,
          cueX: m.cueX ?? null, cueY: m.cueY ?? null,
          cueId: sanitizeCueId(m.cueId), snapshot: m.snapshot || null };
        if (m.snapshot) room.snapshot = m.snapshot;
        room.lastShot = shot;
        room.version++;
        send(ws, { type: 'shot_accepted', ...turnState(room) });
        for (const s of room.seats) if (s && s.connected && s.ws !== ws) send(s.ws, shot);
        break;
      }
      case 'turn_timeout': {
        // 客户端只显示倒计时，不再上报超时；权威换手由 roomTick 执行。
        // 保留此分支仅为兼容旧客户端，且不再改变 turn，避免与 tick 双重切换。
        break;
      }
      case 'pause_state': {
        if (!room || room.finished || !room.started) return;
        if (m.paused) {
          if (room.pausedAt || !bothHere(room)) {
            if (room.pausedBy !== ctx.seat) send(ws, { type: 'pause_state', paused: !!room.pausedAt, by: room.pausedBy });
            return;
          }
          room.pausedAt = Date.now(); room.pausedBy = ctx.seat;
          pauseTurnClock(room);
          send(room.seats[1-ctx.seat].ws, { type: 'pause_state', paused: true, by: ctx.seat, pauseLeft: PAUSE_TIMEOUT_MS });
        } else if (room.pausedBy === ctx.seat) endPause(room);
        break;
      }
      case 'force_resume': {
        if (!room || room.pausedBy < 0 || ctx.seat === room.pausedBy) return;
        send(room.seats[room.pausedBy].ws, { type: 'force_resume' });
        endPause(room);
        break;
      }
      case 'settle': {
        if (!room || room.protocol !== 2) return;
        if (m.rebreak && !(room.snapshot?.breakEightChoice || room.snapshot?.breakFoulChoice)) {
          return rejectAction('BAD_STATE', '当前不可重新开球');
        }
        if (m.snapshot.activePlayer !== 0 && m.snapshot.activePlayer !== 1) return rejectAction('BAD_STATE', '缺少下一回合');
        if (m.rebreak) room.version++;
        room.turn = m.snapshot.activePlayer;
        room.snapshot = m.snapshot;
        resetTurnClock(room);
        broadcast(room, { type: 'turn_sync', ...turnState(room), snapshot: room.snapshot });
        break;
      }
      case 'game_result': {
        if (!room || !room.started || (m.winner !== 0 && m.winner !== 1)) return;
        if (m.snapshot) room.snapshot = m.snapshot;
        finishMatch(room, m.winner, m.reason);
        break;
      }
      case 'state_sync': {
        if (!room || room.protocol === 2 || !m.snapshot || room.shooting) return;
        room.snapshot = m.snapshot;
        send(room.seats[1-ctx.seat]?.ws, { type: 'state_sync', snapshot: m.snapshot });
        break;
      }
      case 'cue_placed': {
        if (!room || room.turn !== ctx.seat) return;
        if (room.protocol === 2) room.snapshot = m.snapshot;
        send(room.seats[1-ctx.seat]?.ws, { type: 'cue_placed', ...turnState(room), cueX: m.cueX, cueY: m.cueY, snapshot: m.snapshot });
        break;
      }
      case 'group_assigned': {
        if (!ctx || !room) return;
        broadcast(room, { type: 'group_assigned', seat: m.seat, group: m.group, name: m.name || '' });
        break;
      }
      case 'swap': {
        if (!room || !room.started || room.protocol === 2) return;
        if (typeof m.seat === 'number' && (m.seat === 0 || m.seat === 1)) room.turn = m.seat;
        else room.turn = 1 - ctx.seat;
        resetTurnClock(room);
        // 广播权威回合给双方，强制对齐（犯规换手两端可能不一致）
        broadcast(room, { type: 'turn_sync', seat: room.turn, elapsed: turnElapsedMs(room) });
        break;
      }
      case 'game_over': {
        if (!room || room.protocol === 2) return;
        finishMatch(room, m.winnerSeat ?? 1 - ctx.seat, m.reason || '', 'game_over');
        break;
      }
      case 'rematch': {
        if (!ctx || !room || !room.finished) return;
        const bothHere = room.seats[0] && room.seats[0].connected && room.seats[1] && room.seats[1].connected;
        if (!bothHere) {
          send(ws, { type: 'room_closed', reason: '对方已离开房间，无法再来一局' });
          destroyRoom(room.code);
          return;
        }
        // 协商：双方都点才算同意
        if (room.rematchBy < 0) {
          room.rematchBy = ctx.seat; room.rematchAt = Date.now();
          broadcast(room, { type: 'rematch_pending', by: ctx.seat });
        } else if (room.rematchBy === ctx.seat) {
          // 同一人重复点：只提醒等待
          send(ws, { type: 'rematch_pending', by: ctx.seat });
        } else {
          // 另一方同意 -> 开新局（胜方开球）
          const first = (room.lastWinner === 0 || room.lastWinner === 1) ? room.lastWinner : 0;
          beginMatch(room, first, true);
        }
        break;
      }
      case 'rematch_cancel': {
        if (!ctx || !room) return;
        room.rematchBy = -1; room.rematchAt = null;
        broadcast(room, { type: 'rematch_cancelled' });
        break;
      }
      case 'wx_auth': {
        ws._isMiniGame = true;
        if (room && room.seats[ctx.seat]) room.seats[ctx.seat].isMiniGame = true;
        const p = exchangeWxCode(m.code).then(res => {
          if (res.ok && res.openid) {
            ws._wxOpenId = res.openid;
            const c = bySocket.get(ws);
            const cur = c ? getRoom(c.roomCode) : null;
            if (cur && cur.seats[c.seat]?.ws === ws) cur.seats[c.seat].openid = res.openid;
          } else if (!res.ok) {
            console.warn('[WX_AUTH_FAIL]', JSON.stringify({ errcode: res.errcode || 'UNKNOWN' }));
          }
          send(ws, { type: 'wx_authed', ok: !!res.ok });
          return res;
        }).catch(() => {
          send(ws, { type: 'wx_authed', ok: false });
          return { ok: false };
        });
        ws._wxAuthPromise = p;
        break;
      }
      case 'chat': {
        if (!ctx || !room) return err(ws, 'NO_ROOM', '不在房间中');
        const text = sanitizeChatText(m.text);
        if (!text) return err(ws, 'EMPTY_CHAT', '消息不能为空');
        const now = Date.now();
        if (now - lastChatAt < CHAT_COOLDOWN_MS) return err(ws, 'CHAT_TOO_FAST', '发言太快，请稍候');
        if (chatChecking) return err(ws, 'CHAT_TOO_FAST', '上一条消息审核中，请稍候');
        lastChatAt = now;
        if (LOCAL_BLOCK_RE.test(text)) {
          return err(ws, 'CHAT_BLOCKED', '内容包含敏感词汇，请修改后重发');
        }
        const needWxSec = WX_SEC_ENABLED && (ws._isMiniGame || room.seats.some(s => s && s.isMiniGame));
        if (!needWxSec) {
          broadcast(room, { type: 'chat', seat: ctx.seat, kind: 'text', text, ts: now });
          break;
        }
        chatChecking = true;
        (async () => {
          try {
            if (ws._wxAuthPromise) await ws._wxAuthPromise;
            const other = room.seats[1 - ctx.seat];
            const checkOpenId = ws._wxOpenId || (other && other.openid) || '';
            const res = await checkWxMsgSec(text, checkOpenId);
            if (ws.readyState !== 1) return;
            const curCtx = bySocket.get(ws);
            const curRoom = curCtx ? getRoom(curCtx.roomCode) : null;
            if (!curCtx || !curRoom || curRoom !== room || curRoom.seats[curCtx.seat]?.ws !== ws) return;
            if (res.authRequired) return err(ws, 'CHAT_AUTH_REQUIRED', '登录态校验中，请稍候重发');
            if (!res.pass) {
              if (res.errcode) console.warn('[WX_SEC_ERR]', JSON.stringify({ errcode: res.errcode }));
              return err(ws, res.errcode ? 'CHAT_CHECK_FAILED' : 'CHAT_BLOCKED',
                res.errcode ? '安全审核服务繁忙，请稍后再试' : '内容未通过安全审核，请文明交流');
            }
            broadcast(curRoom, { type: 'chat', seat: curCtx.seat, kind: 'text', text, ts: Date.now() });
          } catch (e) {
            if (ws.readyState === 1) err(ws, 'CHAT_CHECK_FAILED', '安全审核服务繁忙，请稍后再试');
          } finally {
            chatChecking = false;
          }
        })();
        break;
      }
      case 'report': {
        if (!ctx || !room) return err(ws, 'NO_ROOM', '不在房间中');
        const now = Date.now();
        if (now - (ws._lastReportAt || 0) < 30000) return err(ws, 'REPORT_TOO_FAST', '举报太频繁，请稍候');
        ws._lastReportAt = now;
        const reason = String(m.reason || '不当内容').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 40);
        // 只记录举报事件用于运营核查，不回传被举报者任何个人信息
        console.warn('[POOL_REPORT]', JSON.stringify({ room: room.code, seat: ctx.seat, reason, ts: now }));
        send(ws, { type: 'report_ok', ts: now });
        break;
      }
      case 'aim_sync': {
        // 在线对战：当前出杆方实时上报瞄准 / 蓄力 / 摆球状态，只转发给对手座位。
        // 纯展示用途：不校验杆号推进、不落库、不改房间状态；任何不满足条件的情况静默丢弃。
        if (!ctx || !room || !room.started || room.finished || room.pausedAt || room.shooting) break;
        if (room.turn !== ctx.seat) break;
        if (room.protocol === 2 && (room.matchId !== m.matchId || room.version !== m.version)) break;
        const now = Date.now();
        // 状态标志（蓄力 / 摆球 / 拖球）变化的消息永远放行：客户端在标志变化时会立即补发一条，
        // 它可能距上一条不足 35ms；若被限流丢掉，客户端去重后不会再补发，等待方就会卡在旧状态
        // （例如对手松开取消蓄力后仍一直显示「对手蓄力中」）。纯数值更新仍按 35ms 限流。
        // 硬下限 4ms 只用于挡住「交替翻转标志」绕过限流刷屏（正常客户端每帧最多发一条）。
        const cueId = sanitizeCueId(m.cueId);
        // 球杆变化与状态标志一样属于关键变化：即使距上一条不足 35ms 也必须放行，
        // 否则轮换/同步后等待方可能一直沿用旧球杆外观。
        const flags = ((m.charging ? 1 : 0) | (m.ballInHand ? 2 : 0) | (m.dragging ? 4 : 0)) + '|' + (cueId || '');
        const gap = now - (ws._lastAimAt || 0);
        if (gap < AIM_SYNC_MIN_INTERVAL_MS && (flags === ws._lastAimFlags || gap < 4)) break;
        const other = room.seats[1 - ctx.seat];
        // 只有真正转发后才记录限流时间戳：对手掉线期间发送的消息不计入，
        // 否则重连后第一条补发的瞄准状态可能被误限流丢掉。
        if (!other || !other.connected) break;
        ws._lastAimAt = now;
        ws._lastAimFlags = flags;
        const num = (v, lo, hi, fb) => (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, v)) : fb;
        // Shift 微调可让客户端角度跨过 ±π：越界时规范到 (-π, π] 再转发，界内保持原值不引入浮点误差
        let angle = (typeof m.angle === 'number' && isFinite(m.angle)) ? m.angle : 0;
        if (angle > Math.PI || angle < -Math.PI) angle = Math.atan2(Math.sin(angle), Math.cos(angle));
        const hasCoord = typeof m.cueX === 'number' && isFinite(m.cueX) && typeof m.cueY === 'number' && isFinite(m.cueY);
        send(other.ws, {
          type: 'opponent_aim',
          matchId: room.matchId,
          version: room.version,
          seat: ctx.seat,
          angle,
          power: num(m.power, 0, 1, 0),
          spinX: num(m.spinX, -1, 1, 0),
          spinY: num(m.spinY, -1, 1, 0),
          charging: !!m.charging,
          ballInHand: !!m.ballInHand,
          dragging: !!m.dragging,
          cueX: hasCoord ? num(m.cueX, 0, TABLE_W, 0) : null,
          cueY: hasCoord ? num(m.cueY, 0, TABLE_H, 0) : null,
          cueId,
          ts: now
        });
        break;
      }
      case 'emote': {
        if (!ctx || !room) return err(ws, 'NO_ROOM', '不在房间中');
        const id = String(m.id || '').trim();
        const meta = Object.prototype.hasOwnProperty.call(EMOTES_META, id) ? EMOTES_META[id] : null;
        if (!meta) return err(ws, 'BAD_EMOTE', '无效的表情');
        const now = Date.now();
        if (meta.kind === 'throw') {
          if (now - lastThrowAt < THROW_COOLDOWN_MS) return err(ws, 'EMOTE_TOO_FAST', '互动太频繁，请稍候');
          lastThrowAt = now;
        } else {
          if (now - lastChatAt < CHAT_COOLDOWN_MS) return err(ws, 'EMOTE_TOO_FAST', '发太快了，请稍候');
          lastChatAt = now;
        }
        broadcast(room, { type: 'chat', seat: ctx.seat, kind: 'emote', id, emoteKind: meta.kind, ts: now });
        break;
      }
      case 'leave': {
        leave(ctx, room, ws); break;
      }
    }
  });
  ws.on('close', () => {
    const ctx = bySocket.get(ws); if (!ctx) return;
    const room = getRoom(ctx.roomCode); if (!room) return;
    const seat = room.seats[ctx.seat];
    if (seat && seat.ws === ws) {
      seat.connected = false; seat.disconnectedAt = Date.now();
      pauseTurnClock(room);
      if (!room.seats.some(s => s && s.connected)) {
        room.emptySince = Date.now();
      } else if (room.finished && room.rematchBy >= 0) {
        // 结算页一方正在等再来一局，另一方直接关页/掉线，立刻通知等待方并销毁房间
        broadcast(room, { type: 'opponent_left', reason: 'leave' });
        destroyRoom(room.code);
      } else {
        // 只有"该连接仍是当前座位连接"才算真正掉线；
        // rejoin 时旧连接的延迟 close 不能再广播一次掉线遮罩。
        broadcast(room, { type: 'opponent_disconnected', seat: ctx.seat });
      }
    }
  });
});
function endPause(room) {
  const by = room.pausedBy;
  room.pausedAt = null; room.pausedBy = -1;
  if (room.shooting) room.shootingAt = Date.now();
  resumeTurnClock(room);
  broadcast(room, { type: 'pause_state', paused: false, by });
  if (!room.shooting) broadcast(room, { type: 'turn_sync', ...turnState(room) });
}
function leave(ctx, room, ws) {
  bySocket.delete(ws);
  if (!ctx || !room || room.seats[ctx.seat]?.ws !== ws) return;
  room.seats[ctx.seat] = null;
  broadcast(room, { type: 'opponent_left', reason: 'leave' });
  destroyRoom(room.code);
}
server.listen(PORT, HOST, () => console.log(`pool-ws listening on ${HOST}:${server.address().port}`));
setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      try { client.ping(); } catch (e) {}
    }
  }
}, Number(process.env.POOL_WS_PING_MS || 25000));
