/* 一杆入袋 · 在线对战信令服务器
   只做：房间生命周期 / 消息转发 / 回合合法性校验。不跑物理、不存数据库。
   房间号：4 位纯数字（0000~9999），内存 Map，进程重启即丢。 */
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';

const PORT = Number(process.env.POOL_WS_PORT || 8787);
const HOST = process.env.POOL_WS_HOST || '127.0.0.1';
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
    turnStartedAt: Date.now(), turnElapsed: 0 };
}
function getRoom(code) { return rooms.get(code) || null; }
function bothHere(room) { return room.seats.every(s => s && s.connected); }
function resetTurnClock(room) {
  room.shooting = false; room.shootingAt = 0; room.lastShot = null;
  room.turnStartedAt = 0; room.turnElapsed = 0;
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
        r.seats[0] = { ws, seatCode: sc, connected: true, name: '玩家1' };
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
        r.seats[1] = { ws, seatCode: sc, connected: true, name: '玩家2' };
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
        const shot = { type: 'opponent_shot', matchId: room.matchId, version: room.version, angle: m.angle, power: m.power,
          spinX: m.spinX, spinY: m.spinY, cueX: m.cueX ?? null, cueY: m.cueY ?? null, snapshot: m.snapshot || null };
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
      case 'chat': {
        if (!ctx || !room) return err(ws, 'NO_ROOM', '不在房间中');
        const text = sanitizeChatText(m.text);
        if (!text) return err(ws, 'EMPTY_CHAT', '消息不能为空');
        const now = Date.now();
        if (now - lastChatAt < CHAT_COOLDOWN_MS) return err(ws, 'CHAT_TOO_FAST', '发言太快，请稍候');
        lastChatAt = now;
        broadcast(room, { type: 'chat', seat: ctx.seat, kind: 'text', text, ts: now });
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
