/* 在线对战「对手实时状态」aim_sync 服务器转发测试（协议 v2）。
   覆盖：只转发给对手座位 / 非回合方丢弃 / 对局或版本不匹配丢弃 / 暂停与滚球期丢弃 /
   35ms 限流 / 数值夹取与角度规范化 / 结算换手后由新出杆方接管 / 对手掉线时不转发、重连后恢复。 */
import { startLocalWS } from './local_ws.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('../server/node_modules/ws');
const { proc, url } = await startLocalWS();
let pass = 0, fail = 0; const bad = [];
function ok(n, c, d) { if (c) pass++; else { fail++; bad.push(n + ' :: ' + (d || '')); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function open() {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    const inbox = []; const waiters = [];
    ws.on('message', raw => {
      const m = JSON.parse(raw.toString());
      const w = waiters.find(x => x.pred(m));
      if (w) { waiters.splice(waiters.indexOf(w), 1); clearTimeout(w.t); w.res(m); } else inbox.push(m);
    });
    ws.on('open', () => res({
      ws, send: o => ws.send(JSON.stringify(o)),
      next: (pred, ms = 4000) => new Promise((resolve) => {
        const i = inbox.findIndex(pred); if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
        const w = { pred, res: resolve, t: setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) waiters.splice(k, 1); resolve({ type: '__timeout__', _timeout: true }); }, ms) };
        waiters.push(w);
      }),
      drain: (pred) => { const out = []; for (let i = inbox.length - 1; i >= 0; i--) if (pred(inbox[i])) out.push(inbox.splice(i, 1)[0]); return out; }
    }));
    ws.on('error', rej);
  });
}
const still = (activePlayer) => ({ activePlayer, moving: false, balls: [], players: [{ group: null }, { group: null }] });
let A, A2, B, C;
try {
  // 0) 房间未开始（只有建房者）时 aim_sync 被静默丢弃，不影响后续消息
  C = await open();
  C.send({ type: 'create_room', protocol: 2 });
  const cRoom = await C.next(m => m.type === 'room_created');
  C.send({ type: 'aim_sync', matchId: 'none', version: 0, angle: 1, power: 0.5 });
  C.send({ type: 'chat', text: 'still-alive' });
  const cChat = await C.next(m => m.type === 'chat', 800);
  ok('未开局房间的 aim_sync 被静默丢弃且连接仍可用', cChat.text === 'still-alive' && C.drain(m => m.type === 'error').length === 0, JSON.stringify(cChat));
  C.ws.close(); C = null;

  // 协议 v2 房间：A=座位 0 先手，B=座位 1
  A = await open(); B = await open();
  A.send({ type: 'create_room', protocol: 2 });
  const cr = await A.next(m => m.type === 'room_created');
  B.send({ type: 'join_room', protocol: 2, code: cr.code });
  await B.next(m => m.type === 'room_joined');
  const sa = await A.next(m => m.type === 'start');
  await B.next(m => m.type === 'start');
  const matchId = sa.matchId;
  ok('v2 房间开局带 matchId 且先手为座位 0', !!matchId && sa.seat === 0 && sa.version === 0, JSON.stringify(sa));

  // 1) 回合方 aim_sync → 只转发给对手，字段完整
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.5, power: 0.42, spinX: 0.25, spinY: -0.5, charging: false, ballInHand: false, dragging: false, cueX: 0.7, cueY: 0.635, cueId: 'maple' });
  const got = await B.next(m => m.type === 'opponent_aim');
  ok('回合方 aim_sync 转发给对手', !got._timeout && got.seat === 0 && got.matchId === matchId && got.version === 0 && typeof got.ts === 'number', JSON.stringify(got));
  ok('转发字段完整且数值原样保留', got.angle === 0.5 && got.power === 0.42 && got.spinX === 0.25 && got.spinY === -0.5 && got.charging === false && got.ballInHand === false && got.dragging === false && got.cueX === 0.7 && got.cueY === 0.635 && got.cueId === 'maple', JSON.stringify(got));
  await sleep(60);
  ok('发送方不会收到自己的瞄准状态', A.drain(m => m.type === 'opponent_aim').length === 0);

  // 2) 非回合方 aim_sync → 静默丢弃
  B.send({ type: 'aim_sync', matchId, version: 0, angle: 1.0, power: 0.5, spinX: 0, spinY: 0, charging: false });
  ok('非回合方 aim_sync 被丢弃', (await A.next(m => m.type === 'opponent_aim', 220))._timeout === true);
  ok('丢弃时不回错误消息（纯广播，不打断客户端）', A.drain(m => m.type === 'error').length === 0 && B.drain(m => m.type === 'error').length === 0);

  // 3) matchId / version 不匹配 → 丢弃
  await sleep(60);
  A.send({ type: 'aim_sync', matchId: 'other-match', version: 0, angle: 0.2, power: 0.2 });
  A.send({ type: 'aim_sync', matchId, version: 7, angle: 0.2, power: 0.2 });
  ok('对局 ID 或版本不匹配的 aim_sync 被丢弃', (await B.next(m => m.type === 'opponent_aim', 220))._timeout === true);

  // 4) 35ms 限流：同一连接连续 3 条只转发第一条；窗口过后恢复
  await sleep(70);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.11, power: 0.1 });
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.22, power: 0.2 });
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.33, power: 0.3 });
  const first = await B.next(m => m.type === 'opponent_aim');
  await sleep(120);
  const burst = B.drain(m => m.type === 'opponent_aim');
  ok('35ms 内连续上报只转发第一条', !first._timeout && first.angle === 0.11 && burst.length === 0, JSON.stringify({ first, burst }));
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.44, power: 0.4 });
  const after = await B.next(m => m.type === 'opponent_aim', 500);
  ok('限流窗口过后恢复转发', !after._timeout && after.angle === 0.44, JSON.stringify(after));

  // 4b) 状态标志（蓄力开始 / 取消）变化的消息即使距上一条 < 35ms 也必须放行：
  //     客户端在标志变化时会立即补发一条，被限流丢掉后会因去重不再重发，等待方将卡在「对手蓄力中」。
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.45, power: 0.2, charging: false });
  const flagBase = await B.next(m => m.type === 'opponent_aim');
  await sleep(10);  // 正常客户端每帧最多发一条：相邻两条之间至少隔一帧（这里用 10ms 模拟）
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.45, power: 0.2, charging: true });
  await sleep(10);  // 下一帧立即取消蓄力：距上一条不足 35ms（但超过 4ms 硬下限）
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.45, power: 0, charging: false });
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.46, power: 0.1, charging: false });
  await sleep(150);
  const flagBurst = B.drain(m => m.type === 'opponent_aim').reverse();   // drain 按新→旧返回，这里恢复到达顺序
  ok('状态标志变化（开始/取消蓄力）紧跟上一帧也会转发，同标志的数值更新仍限流',
    !flagBase._timeout && flagBase.charging === false && flagBurst.length === 2 &&
    flagBurst[0].charging === true && flagBurst[1].charging === false && flagBurst[1].power === 0,
    JSON.stringify({ flagBase, flagBurst }));

  // 5) 数值夹取、角度规范化、非数值回落
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 4, power: 1.7, spinX: 5, spinY: -9, charging: 1, ballInHand: 1, dragging: 0, cueX: 99, cueY: -5 });
  const clamp1 = await B.next(m => m.type === 'opponent_aim');
  const norm4 = Math.atan2(Math.sin(4), Math.cos(4));
  ok('越过 ±π 的角度规范到 (-π, π]', !clamp1._timeout && Math.abs(clamp1.angle - norm4) < 1e-9 && Math.abs(clamp1.angle) <= Math.PI, JSON.stringify(clamp1));
  ok('力度/旋转/摆球坐标夹取到合法范围', clamp1.power === 1 && clamp1.spinX === 1 && clamp1.spinY === -1 && clamp1.cueX === 2.54 && clamp1.cueY === 0, JSON.stringify(clamp1));
  ok('布尔标志按真值转发', clamp1.charging === true && clamp1.ballInHand === true && clamp1.dragging === false, JSON.stringify(clamp1));
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 'oops', power: 'x', spinX: null, spinY: {}, charging: 0, cueX: 'a', cueY: 0.5 });
  const clamp2 = await B.next(m => m.type === 'opponent_aim');
  ok('非数值输入回落为安全默认值', !clamp2._timeout && clamp2.angle === 0 && clamp2.power === 0 && clamp2.spinX === 0 && clamp2.spinY === 0 && clamp2.cueX === null && clamp2.cueY === null, JSON.stringify(clamp2));

  // 5b) 对手球杆外观 cueId：合法 id 转发，非法/超长值清洗为 null，避免注入任意字符串
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.45, power: 0.2, cueId: 'dragon' });
  const cueOk = await B.next(m => m.type === 'opponent_aim');
  ok('合法 cueId 原样转发给对手', !cueOk._timeout && cueOk.cueId === 'dragon', JSON.stringify(cueOk));
  // 球杆变化属于关键变化：即使紧跟在上一帧之后（<35ms）也要立即转发，不能被限流吞掉
  await sleep(8);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.455, power: 0.2, cueId: 'maple' });
  const cueSwitch = await B.next(m => m.type === 'opponent_aim');
  ok('35ms 内切换球杆 cueId 仍立即转发', !cueSwitch._timeout && cueSwitch.cueId === 'maple' && cueSwitch.angle === 0.455, JSON.stringify(cueSwitch));
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.456, power: 0.2, cueId: 'fakecue' });
  const cueUnknown = await B.next(m => m.type === 'opponent_aim');
  ok('非白名单但格式合法的 cueId 也被清洗为 null', !cueUnknown._timeout && cueUnknown.cueId === null, JSON.stringify(cueUnknown));
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.46, power: 0.2, cueId: '<img src=x onerror=1>' });
  const cueBad = await B.next(m => m.type === 'opponent_aim');
  ok('非法 cueId 被清洗为 null', !cueBad._timeout && cueBad.cueId === null, JSON.stringify(cueBad));
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.47, power: 0.2, cueId: 'x'.repeat(25) });
  const cueLong = await B.next(m => m.type === 'opponent_aim');
  ok('超长 cueId 被清洗为 null', !cueLong._timeout && cueLong.cueId === null, JSON.stringify(cueLong));

  // 6) 暂停期间丢弃；恢复后继续转发
  await sleep(60);
  A.send({ type: 'pause_state', paused: true });
  const pausedOnB = await B.next(m => m.type === 'pause_state' && m.paused === true);
  ok('对手收到暂停通知', !pausedOnB._timeout, JSON.stringify(pausedOnB));
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.9, power: 0.9 });
  ok('暂停期间 aim_sync 被丢弃', (await B.next(m => m.type === 'opponent_aim', 220))._timeout === true);
  A.send({ type: 'pause_state', paused: false });
  await B.next(m => m.type === 'pause_state' && m.paused === false);
  // 恢复暂停时服务器会顺带广播一条 turn_sync，先清掉，避免后面误匹配
  A.drain(m => m.type === 'turn_sync'); B.drain(m => m.type === 'turn_sync');
  await sleep(60);
  A.send({ type: 'aim_sync', matchId, version: 0, angle: 0.61, power: 0.3 });
  const resumed = await B.next(m => m.type === 'opponent_aim', 500);
  ok('恢复对局后 aim_sync 继续转发', !resumed._timeout && resumed.angle === 0.61, JSON.stringify(resumed));

  // 7) 出杆后滚球结算期间丢弃；结算换手后由新出杆方（座位 1）接管
  await sleep(60);
  A.send({ type: 'shot', matchId, version: 0, angle: 0.3, power: 0.6, spinX: 0, spinY: 0, cueId: 'carbon', snapshot: still(0) });
  const acc = await A.next(m => m.type === 'shot_accepted', 1000);
  ok('出杆被接受并递增版本', !acc._timeout && acc.version === 1, JSON.stringify(acc));
  const oppShot = await B.next(m => m.type === 'opponent_shot');
  ok('出杆转发携带合法 cueId 与服务端座位号', oppShot.cueId === 'carbon' && oppShot.seat === 0, JSON.stringify(oppShot));
  A.send({ type: 'aim_sync', matchId, version: 1, angle: 0.7, power: 0.5 });
  ok('滚球结算期间 aim_sync 被丢弃', (await B.next(m => m.type === 'opponent_aim', 220))._timeout === true);
  A.send({ type: 'settle', matchId, version: 1, snapshot: still(1) });
  // 恢复暂停时服务器会顺带广播一条 version=0 的 turn_sync，这里按结算后的 version=1 精确匹配
  const tsA = await A.next(m => m.type === 'turn_sync' && m.version === 1, 1000);
  const tsB = await B.next(m => m.type === 'turn_sync' && m.version === 1, 1000);
  ok('结算后换手到座位 1', tsA.seat === 1 && tsB.seat === 1 && tsA.version === 1, JSON.stringify(tsA));
  A.send({ type: 'aim_sync', matchId, version: 1, angle: 0.8, power: 0.5 });
  ok('换手后原出杆方的 aim_sync 被丢弃', (await B.next(m => m.type === 'opponent_aim', 220))._timeout === true);
  B.send({ type: 'aim_sync', matchId, version: 1, angle: -0.4, power: 0.25, spinX: -0.1, spinY: 0.3, charging: true });
  const fromB = await A.next(m => m.type === 'opponent_aim', 600);
  ok('新出杆方（座位 1）aim_sync 转发给原出杆方', !fromB._timeout && fromB.seat === 1 && fromB.version === 1 && fromB.angle === -0.4 && fromB.charging === true && fromB.power === 0.25, JSON.stringify(fromB));

  // 8) 对手掉线（座位 0 离开，座位 1 仍是回合方）：不转发；重连后恢复
  await sleep(60);
  A.ws.close(); A = null;
  const disc = await B.next(m => m.type === 'opponent_disconnected', 1000);
  ok('座位 0 掉线通知座位 1', disc.seat === 0, JSON.stringify(disc));
  B.send({ type: 'aim_sync', matchId, version: 1, angle: 0.12, power: 0.12 });
  ok('对手掉线时 aim_sync 不转发且不报错', (await B.next(m => m.type === 'opponent_aim', 220))._timeout === true && B.drain(m => m.type === 'error').length === 0);
  A2 = await open();
  A2.send({ type: 'rejoin', code: cr.code, seatCode: cr.seatCode, protocol: 2 });
  const rejoined = await A2.next(m => m.type === 'room_joined', 1000);
  ok('座位 0 重连恢复', rejoined.seat === 0, JSON.stringify(rejoined));
  await B.next(m => m.type === 'opponent_reconnected', 1000);
  await sleep(60);
  B.send({ type: 'aim_sync', matchId, version: 1, angle: -0.77, power: 0.66 });
  const back = await A2.next(m => m.type === 'opponent_aim', 600);
  ok('对手重连后 aim_sync 恢复转发', !back._timeout && back.seat === 1 && back.angle === -0.77 && back.power === 0.66, JSON.stringify(back));

  // 9) 对局结束后丢弃
  await sleep(60);
  B.send({ type: 'shot', matchId, version: 1, angle: -0.77, power: 0.66, spinX: 0, spinY: 0, snapshot: still(1) });
  const acc2 = await B.next(m => m.type === 'shot_accepted', 1000);
  ok('座位 1 出杆被接受', !acc2._timeout && acc2.version === 2, JSON.stringify(acc2));
  B.send({ type: 'game_result', matchId, version: 2, winner: 1, reason: '清台', snapshot: still(1) });
  const over = await A2.next(m => m.type === 'game_result', 1000);
  ok('对局结束广播', !over._timeout && over.winner === 1, JSON.stringify(over));
  await sleep(60);
  B.send({ type: 'aim_sync', matchId, version: 2, angle: 0.5, power: 0.5 });
  ok('对局结束后 aim_sync 被丢弃', (await A2.next(m => m.type === 'opponent_aim', 220))._timeout === true);
} catch (e) {
  fail++; bad.push('EXCEPTION :: ' + String(e && e.stack || e).slice(0, 300));
}
try { A && A.ws.close(); } catch (e) {}
try { A2 && A2.ws.close(); } catch (e) {}
try { B && B.ws.close(); } catch (e) {}
try { C && C.ws.close(); } catch (e) {}
proc.kill();
await sleep(200);
console.log('=== aim_sync 服务器转发测试 ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
if (bad.length) console.log(bad.join('\n'));
process.exit(fail ? 1 : 0);
