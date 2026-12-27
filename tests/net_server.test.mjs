/* 信令服务器集成测试：4 位纯数字房间 / 建房加入 / 出杆 / 换手 / 重连 / 销毁 */
import { startLocalWS } from './local_ws.mjs';
import { createServer as createHttpServer } from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('../server/node_modules/ws');
const { proc, url } = await startLocalWS();
let pass = 0, fail = 0; const bad = [];
function ok(n,c,d){ if(c) pass++; else { fail++; bad.push(n+' :: '+(d||'')); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
function open() {
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    const inbox = []; const waiters = [];
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); const w = waiters.find(x => x.pred(m)); if (w) { waiters.splice(waiters.indexOf(w),1); clearTimeout(w.t); w.res(m); } else inbox.push(m); });
    ws.on('open', () => res({
      ws, send: o => ws.send(JSON.stringify(o)),
      next: (pred, ms=4000) => new Promise((resolve, reject) => {
        const i = inbox.findIndex(pred); if (i >= 0) return resolve(inbox.splice(i,1)[0]);
        const w = { pred, res: resolve, t: setTimeout(() => { const k = waiters.indexOf(w); if (k>=0) waiters.splice(k,1); resolve({ type: '__timeout__', _timeout: true }); }, ms) };
        waiters.push(w);
      }),
      drain: (pred) => { const out = []; for (let i = inbox.length - 1; i >= 0; i--) if (pred(inbox[i])) out.push(inbox.splice(i,1)[0]); return out; }
    }));
    ws.on('error', rej);
  });
}
let A, B;
try {
  A = await open(); B = await open();
  // 1) 建房 → 4 位纯数字
  A.send({ type: 'create_room' });
  const created = await A.next(m => m.type === 'room_created');
  ok('建房返回房间号', !!created.code, JSON.stringify(created));
  ok('房间号为 4 位纯数字', /^\d{4}$/.test(created.code), created.code);
  ok('座位码已生成', !!created.seatCode && created.seatCode.length === 8, created.seatCode);
  ok('建房者座位 0', created.seat === 0, String(created.seat));
  const code = created.code;
  // 2) 加入
  B.send({ type: 'join_room', code });
  const joined = await B.next(m => m.type === 'room_joined');
  ok('加入成功座位 1', joined.seat === 1, String(joined.seat));
  const startB = await B.next(m => m.type === 'start');
  const startA = await A.next(m => m.type === 'start');
  ok('双方收到 start', startB.firstPlayer === 0 && startA.firstPlayer === 0);
  // 3) 错误房间号
  const C = await open();
  C.send({ type: 'join_room', code: 'ABCDE' });
  const e1 = await C.next(m => m.type === 'error');
  ok('非数字房间号被拒', e1.code === 'BAD_CODE', e1.code);
  C.send({ type: 'join_room', code: '9999' });
  const e2 = await C.next(m => m.type === 'error');
  ok('不存在房间被拒', e2.code === 'NO_ROOM', e2.code);
  C.ws.close();
  // 4) 非回合方出杆被拒
  B.send({ type: 'shot', version: 0, angle: 0.1, power: 0.5, spinX: 0, spinY: 0 });
  const e3 = await B.next(m => m.type === 'error');
  ok('非回合方出杆被拒', e3.code === 'NOT_YOUR_TURN', e3.code);
  // 5) 回合方出杆 → 对方收到
  A.send({ type: 'shot', version: 0, angle: 0.35, power: 0.8, spinX: 0.2, spinY: -0.1 });
  const shot = await B.next(m => m.type === 'opponent_shot');
  ok('出杆转发给对手', shot.angle === 0.35 && shot.power === 0.8 && shot.spinX === 0.2 && shot.spinY === -0.1, JSON.stringify(shot));
  ok('出杆带版本号', shot.version === 0, String(shot.version));
  // 6) 换手（进球继续场景：客户端上报 seat=0 保持先手）
  A.send({ type: 'swap', seat: 0 }); await sleep(450);
  A.send({ type: 'shot', version: 1, angle: 0.2, power: 0.6, spinX: 0, spinY: 0 });
  const shot2 = await B.next(m => m.type === 'opponent_shot');
  ok('进球继续：同一方再出杆被转发', shot2.version === 1 && !shot2._timeout, JSON.stringify(shot2));
  // 7) 滚球期间拒绝第二杆；结算后允许下一杆，但不能重复提交旧版本。
  await sleep(400);
  A.send({ type: 'shot', version: 2, angle: 0.2, power: 0.6, spinX: 0, spinY: 0 });
  const busy = await A.next(m => m.type === 'error');
  ok('上一杆未结算时拒绝出杆', busy.code === 'BUSY', busy.code);
  A.send({ type: 'swap', seat: 0 });
  A.send({ type: 'shot', version: 2, angle: 0.2, power: 0.6, spinX: 0, spinY: 0 });
  const shot3 = await B.next(m => m.type === 'opponent_shot', 4000);
  ok('结算后允许下一版本', shot3.version === 2, JSON.stringify(shot3));
  await sleep(400);
  A.send({ type: 'shot', version: 2, angle: 0.2, power: 0.6, spinX: 0, spinY: 0 });
  const e4 = await A.next(m => m.type === 'error');
  ok('过期版本被拒', e4.code === 'BAD_VERSION', e4.code);
  // 8) 断线重连
  const seatCode = joined.seatCode;
  B.ws.close(); await sleep(300);
  const disc = await A.next(m => m.type === 'opponent_disconnected');
  ok('掉线通知对手', disc.seat === 1, JSON.stringify(disc));
  B = await open();
  B.send({ type: 'rejoin', code, seatCode });
  const rejoined = await B.next(m => m.type === 'room_joined');
  ok('重连恢复座位 1', rejoined.seat === 1, String(rejoined.seat));
  const resumed = await B.next(m => m.type === 'resume');
  ok('重连补发 lastShot', !!resumed.lastShot && resumed.lastShot.angle === 0.2, JSON.stringify(resumed));
  // 9) 对局结束 + rematch
  A.send({ type: 'game_over', winnerSeat: 0, reason: '清台' });
  const over = await B.next(m => m.type === 'game_over');
  ok('对局结束广播', over.winnerSeat === 0, JSON.stringify(over));
  A.send({ type: 'rematch' });
  const pend = await B.next(m => m.type === 'rematch_pending');
  ok('再来一局需对方同意', pend.by === 0, JSON.stringify(pend));
  B.send({ type: 'rematch' });
  const re1 = await A.next(m => m.type === 'start');
  ok('双方同意后重开沿用房间号', re1.rematch === true && re1.firstPlayer === 0, JSON.stringify(re1));
  // leave：用全新房间测试，避免前面消息干扰
  const D = await open(), E = await open();
  D.send({ type: 'create_room' });
  const dc = await D.next(m => m.type === 'room_created');
  E.send({ type: 'join_room', code: dc.code });
  await E.next(m => m.type === 'room_joined');
  await E.next(m => m.type === 'start');
  await D.next(m => m.type === 'start');
  E.send({ type: 'leave' });
  const left = await D.next(m => m.type === 'opponent_left', 4000);
  ok('离开通知对手', left.reason === 'leave', JSON.stringify(left));
  D.ws.close(); E.ws.close();
  // 10) 互动聊天 & 表情协议与限流
  const F = await open(), G = await open();
  F.send({ type: 'create_room' });
  const fc = await F.next(m => m.type === 'room_created');
  G.send({ type: 'join_room', code: fc.code });
  await G.next(m => m.type === 'room_joined');
  await G.next(m => m.type === 'start');
  await F.next(m => m.type === 'start');
  F.send({ type: 'chat', text: '  你好世界\n测试  ' });
  const chatF = await F.next(m => m.type === 'chat');
  const chatG = await G.next(m => m.type === 'chat');
  ok('自由文字广播双方', chatF.kind === 'text' && chatG.kind === 'text' && chatG.seat === 0 && chatG.text === '你好世界 测试', JSON.stringify(chatG));
  F.send({ type: 'chat', text: '连发触发限流' });
  const chatFast = await F.next(m => m.type === 'error');
  ok('自由文字限流生效', chatFast.code === 'CHAT_TOO_FAST', JSON.stringify(chatFast));
  await sleep(1250);
  F.send({ type: 'chat', text: '😀'.repeat(45) });
  const chatLong = await G.next(m => m.type === 'chat');
  ok('超长Unicode文本按码点截断至40字', Array.from(chatLong.text).length === 40, String(Array.from(chatLong.text).length));
  F.send({ type: 'emote', id: 'unknown_hack' });
  const badEm = await F.next(m => m.type === 'error');
  ok('非法表情ID被白名单拦截', badEm.code === 'BAD_EMOTE', JSON.stringify(badEm));
  F.send({ type: 'emote', id: 'egg' });
  const emG = await G.next(m => m.type === 'chat');
  ok('合法飞掷表情广播双方', emG.kind === 'emote' && emG.id === 'egg' && emG.emoteKind === 'throw', JSON.stringify(emG));
  F.send({ type: 'emote', id: 'flower' });
  const emFast = await F.next(m => m.type === 'error');
  ok('交互飞掷冷却限流生效', emFast.code === 'EMOTE_TOO_FAST', JSON.stringify(emFast));
  F.ws.close(); G.ws.close();
  // 11) 微信小游戏内容安全审核（wx_auth + gameMsgSecCheck mock 测试 + 敏感词前置兜底）
  let wxSecHits = 0;
  const mockWx = createHttpServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/sns/jscode2session') {
      const code = u.searchParams.get('js_code');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(code === 'valid-code' ? { openid: 'o_test_user_1', session_key: 'sk' } : { errcode: 40029 }));
      return;
    }
    if (u.pathname === '/cgi-bin/stable_token') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock_tok_123', expires_in: 7200 }));
      return;
    }
    if (u.pathname === '/wxa/game/content_spam/msg_sec_check') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        wxSecHits++;
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const blocked = /违禁词|badword/i.test(body.content || '') || body.scene !== 5 || body.version !== 2 || !body.openid;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ errcode: 0, errmsg: 'ok', result: { suggest: blocked ? 'risky' : 'pass' } }));
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => mockWx.listen(0, '127.0.0.1', r));
  const wxPort = mockWx.address().port;
  const wxSrv = await startLocalWS({ WX_APPID: 'wxc7a231a0939ab1ea', WX_APPSECRET: 'test-secret', WX_API_BASE: `http://127.0.0.1:${wxPort}` });
  const open2 = () => new Promise((res, rej) => {
    const ws = new WebSocket(wxSrv.url);
    const inbox = [], waiters = [];
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); const w = waiters.find(x => x.pred(m)); if (w) { waiters.splice(waiters.indexOf(w),1); clearTimeout(w.t); w.res(m); } else inbox.push(m); });
    ws.on('open', () => res({
      ws, send: o => ws.send(JSON.stringify(o)),
      next: (pred, ms=4000) => new Promise(resolve => {
        const i = inbox.findIndex(pred); if (i >= 0) return resolve(inbox.splice(i,1)[0]);
        const w = { pred, res: resolve, t: setTimeout(() => { const k = waiters.indexOf(w); if (k>=0) waiters.splice(k,1); resolve({ type: '__timeout__', _timeout: true }); }, ms) };
        waiters.push(w);
      })
    }));
    ws.on('error', rej);
  });
  let H, I;
  try {
    H = await open2(); I = await open2();
    H.send({ type: 'wx_auth', code: 'valid-code' });
    const ha = await H.next(m => m.type === 'wx_authed');
    ok('微信 wx_auth 登录成功', ha.ok === true, JSON.stringify(ha));
    H.send({ type: 'create_room', protocol: 2 });
    const hc = await H.next(m => m.type === 'room_created');
    I.send({ type: 'join_room', protocol: 2, code: hc.code });
    await I.next(m => m.type === 'room_joined');
    await H.next(m => m.type === 'start');
    await I.next(m => m.type === 'start');
    H.send({ type: 'chat', text: '加vx123456' });
    const locBlk = await H.next(m => m.type === 'error');
    ok('本地敏感词前置拦截不放行', locBlk.code === 'CHAT_BLOCKED' && wxSecHits === 0, JSON.stringify(locBlk) + ' hits=' + wxSecHits);
    await sleep(1250);
    H.send({ type: 'chat', text: '好球，这杆走位真准！' });
    const secPass = await I.next(m => m.type === 'chat' && m.seat === 0);
    await H.next(m => m.type === 'chat' && m.seat === 0);
    ok('gameMsgSecCheck 放行正常聊天', secPass.text === '好球，这杆走位真准！' && wxSecHits === 1, JSON.stringify(secPass));
    await sleep(1250);
    H.send({ type: 'chat', text: '包含违禁词测试' });
    const secBlk = await H.next(m => m.type === 'error');
    ok('gameMsgSecCheck 拦截违规内容', secBlk.code === 'CHAT_BLOCKED' && wxSecHits === 2, JSON.stringify(secBlk));
    // Web 无 openid 对手向小游戏发送聊天时借用小游戏在场玩家 openid 过审
    I.send({ type: 'chat', text: '欢迎来战' });
    const crossPass = await H.next(m => m.type === 'chat' && m.seat === 1);
    ok('Web对手发往小游戏经gameMsgSecCheck过审', crossPass.text === '欢迎来战' && wxSecHits === 3, JSON.stringify(crossPass));
  } finally {
    try { H && H.ws.close(); } catch (e) {}
    try { I && I.ws.close(); } catch (e) {}
    wxSrv.proc.kill();
    mockWx.close();
  }
  // 12) 最后10秒权威倒计时校准（turn_tick）
  const tickSrv = await startLocalWS({ POOL_WS_TURN_MS: '5400', POOL_WS_TICK_MS: '120' });
  const open3 = () => new Promise((res, rej) => {
    const ws = new WebSocket(tickSrv.url);
    const inbox = [], waiters = [];
    ws.on('message', raw => { const m = JSON.parse(raw.toString()); const w = waiters.find(x => x.pred(m)); if (w) { waiters.splice(waiters.indexOf(w),1); clearTimeout(w.t); w.res(m); } else inbox.push(m); });
    ws.on('open', () => res({
      ws, send: o => ws.send(JSON.stringify(o)),
      next: (pred, ms=4000) => new Promise(resolve => {
        const i = inbox.findIndex(pred); if (i >= 0) return resolve(inbox.splice(i,1)[0]);
        const w = { pred, res: resolve, t: setTimeout(() => { const k = waiters.indexOf(w); if (k>=0) waiters.splice(k,1); resolve({ type: '__timeout__', _timeout: true }); }, ms) };
        waiters.push(w);
      })
    }));
    ws.on('error', rej);
  });
  let T0, T1;
  try {
    T0 = await open3(); T1 = await open3();
    T0.send({ type: 'create_room', protocol: 2 });
    const tc = await T0.next(m => m.type === 'room_created');
    T1.send({ type: 'join_room', protocol: 2, code: tc.code });
    await T0.next(m => m.type === 'start');
    await T1.next(m => m.type === 'start');
    const tk1 = await T0.next(m => m.type === 'turn_tick', 2500);
    const tk2 = await T0.next(m => m.type === 'turn_tick', 2500);
    ok('最后10秒下发turn_tick', !tk1._timeout && !tk2._timeout && tk1.turnMs === 5400 && tk2.elapsed > tk1.elapsed && tk2.seat === 0, JSON.stringify([tk1, tk2]));
    const tkOpp = await T1.next(m => m.type === 'turn_tick', 2500);
    ok('对手同步收到turn_tick', !tkOpp._timeout && tkOpp.matchId === tk1.matchId, JSON.stringify(tkOpp));
  } finally {
    try { T0 && T0.ws.close(); } catch (e) {}
    try { T1 && T1.ws.close(); } catch (e) {}
    tickSrv.proc.kill();
  }
} catch (e) {
  fail++; bad.push('EXCEPTION :: ' + String(e && e.stack || e).slice(0, 300));
}
try { A && A.ws.close(); } catch (e) {}
try { B && B.ws.close(); } catch (e) {}
proc.kill();
await sleep(200);
console.log('=== 信令服务器集成测试 ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
if (bad.length) console.log(bad.join('\n'));
process.exit(fail ? 1 : 0);