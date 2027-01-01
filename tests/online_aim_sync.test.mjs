/* 在线对战「对手实时状态」Game 层测试：applyRemoteAim / 渲染态 / 平滑 / 清理 / 不干扰本机规则。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
global.window = global;
for (const name of ['config', 'physics', 'levels', 'ai', 'game']) require('../js/' + name + '.js');
const Pool = global.Pool;
let pass = 0, fail = 0; const bad = [];
function ok(n, c, d) { if (c) pass++; else { fail++; bad.push(n + ' :: ' + (d || '')); } }
function check(n, run) { try { run(); ok(n, true); } catch (e) { fail++; bad.push(n + ' :: ' + (e && e.message || e)); } }
function online(seat) {
  const g = new Pool.Game({});
  g.startMatch('online');
  g.onlineSeat = seat;
  return g;
}
function tick(g, frames) { for (let i = 0; i < frames; i++) g.update(1 / 60); }
const aimPacket = (o) => Object.assign({ angle: 0.4, power: 0.5, spinX: 0, spinY: 0, charging: false, ballInHand: false, dragging: false, cueX: null, cueY: null }, o || {});

check('等待方未收到同步前不显示任何瞄准/球杆（不会拿本机旧角度画假瞄准）', () => {
  const g = online(1);
  g.aimAngle = g.aimTargetAngle = 1.234;       // 本机残留的旧角度
  const r = g.getRenderState();
  assert.equal(g.isHumanTurn(), false);
  assert.equal(r.aim.isOpponent, true);
  assert.equal(r.aim.visible, false, '未收到 opponent_aim 前不应显示球杆/瞄准线');
  assert.equal(r.aim.showCue, false);
  assert.equal(g.remoteAim, null);
});

check('收到对手瞄准后渲染态改用对手角度/力度/旋转，且不画完整辅助线', () => {
  const g = online(1);
  g.aimAngle = g.aimTargetAngle = 1.234;
  assert.equal(g.applyRemoteAim(aimPacket({ angle: 0.4, power: 0.5, spinX: 0.2, spinY: -0.3, charging: true })), true);
  const r = g.getRenderState();
  assert.equal(r.aim.isOpponent, true);
  assert.equal(r.aim.visible, true);
  assert.equal(r.aim.showCue, true);
  assert.equal(r.aim.guide, false, '对手回合不显示本机完整辅助线（反射/幽灵球/目标球路径）');
  assert.equal(r.aim.illegal, null, '不显示本机非法击球提示');
  assert.equal(r.aim.charging, true);
  assert.equal(r.aim.angle, 0.4);
  assert.equal(r.aim.power, 0.5);
  assert.equal(r.aim.spinX, 0.2);
  assert.equal(r.aim.spinY, -0.3);
  assert.equal(g.remoteAim.targetAngle, 0.4);
  assert.equal(g.remoteAim.angle, 0.4, '首包直接对齐，不从旧角度慢慢转过去');
});

check('本机回合 / 非在线模式 / 非瞄准阶段拒绝对手瞄准数据', () => {
  const mine = online(0);                       // 座位 0 先手：轮到本机
  assert.equal(mine.applyRemoteAim(aimPacket()), false);
  assert.equal(mine.remoteAim, null);
  const pvp = new Pool.Game({});
  pvp.startMatch('pvp');
  assert.equal(pvp.applyRemoteAim(aimPacket()), false);
  assert.equal(pvp.remoteAim, null);
  const ai = new Pool.Game({});
  ai.startMatch('ai', 'normal');
  assert.equal(ai.applyRemoteAim(aimPacket()), false);
  const wait = online(1);
  assert.equal(wait.applyRemoteAim(null), false);
  assert.equal(wait.remoteAim, null);
  assert.equal(wait.applyRemoteAim(aimPacket()), true);
  assert.equal(wait.applyRemoteAim(aimPacket({ angle: 0.5 })), true);
  assert.equal(wait.applyRemoteAim(null), false);
  assert.equal(wait.remoteAim.targetAngle, 0.5, '空消息不能清掉已有状态');
});

check('对手连续瞄准：角度/力度平滑收敛，不跳变不过冲', () => {
  const g = online(1);
  assert.ok(g.applyRemoteAim(aimPacket({ angle: 0.4, power: 0.5 })));
  assert.ok(g.applyRemoteAim(aimPacket({ angle: 1.4, power: 0.9 })));
  assert.equal(g.remoteAim.angle, 0.4, '后续包只改目标值，由 update 平滑');
  assert.equal(g.remoteAim.targetAngle, 1.4);
  let prev = g.remoteAim.angle, maxStep = 0;
  for (let i = 0; i < 60; i++) {
    g.update(1 / 60);
    const step = g.remoteAim.angle - prev;
    assert.ok(step >= -1e-12, '角度应单调靠近目标');
    maxStep = Math.max(maxStep, step);
    prev = g.remoteAim.angle;
  }
  assert.ok(maxStep <= (1.4 - 0.4) * Math.min(1, 20 / 60) + 1e-9, '单帧步长不超过大角度跟随速率');
  assert.ok(Math.abs(g.remoteAim.angle - 1.4) < 0.002, '角度应已收敛，实际 ' + g.remoteAim.angle);
  assert.ok(Math.abs(g.remoteAim.power - 0.9) < 0.002, '力度应已收敛，实际 ' + g.remoteAim.power);
  tick(g, 60);
  assert.equal(g.remoteAim.angle, 1.4, '收敛后精确等于目标');
  assert.equal(g.remoteAim.power, 0.9);
});

check('对手角度跨越 ±π 时走最短弧，不绕远路', () => {
  const g = online(1);
  assert.ok(g.applyRemoteAim(aimPacket({ angle: 3.0 })));
  assert.ok(g.applyRemoteAim(aimPacket({ angle: -3.0 })));
  tick(g, 30);
  assert.equal(g.remoteAim.angle, -3.0, '0.28rad 的小差值应在半秒内到位，实际 ' + g.remoteAim.angle);
  assert.ok(Math.abs(g.remoteAim.angle) <= Math.PI + 1e-9);
});

check('非法/越界字段被夹取或回落，不污染状态', () => {
  const g = online(1);
  assert.ok(g.applyRemoteAim(aimPacket({ angle: 0.4, power: 0.5 })));
  assert.ok(g.applyRemoteAim({ angle: 'oops', power: 2, spinX: -5, spinY: 9, charging: 1, ballInHand: 0, dragging: 0, cueX: 'a', cueY: 0.5 }));
  assert.equal(g.remoteAim.targetAngle, 0.4, '非数值角度保持上一个目标角');
  assert.equal(g.remoteAim.targetPower, 1);
  assert.equal(g.remoteAim.spinX, -1);
  assert.equal(g.remoteAim.spinY, 1);
  assert.equal(g.remoteAim.charging, true);
  assert.equal(g.remoteAim.ballInHand, false);
  assert.equal(g.remoteAim.dragging, false);
  assert.equal(g.cuePreview, null, '非数值坐标不生成摆球预览');
});

check('对手自由球：同步的摆球坐标借给渲染层做半透明预览', () => {
  const g = online(1);
  const cue = g.world.getBall('cue');
  const cueBefore = { x: cue.x, y: cue.y };
  assert.ok(g.applyRemoteAim(aimPacket({ angle: 0.1, power: 0, ballInHand: true, cueX: 0.6, cueY: 0.4 })));
  assert.deepEqual(g.cuePreview, { x: 0.6, y: 0.4 });
  let r = g.getRenderState();
  assert.equal(r.aim.remoteBallInHand, true);
  assert.equal(r.aim.visible, false, '对手摆球时不画球杆/瞄准线');
  assert.deepEqual(r.aim.cuePreview, { x: 0.6, y: 0.4 });
  assert.equal(cue.x, cueBefore.x, '只读展示：不能移动本机世界里的真实母球');
  assert.equal(cue.y, cueBefore.y);
  // 拖球中的坐标同样有效
  assert.ok(g.applyRemoteAim(aimPacket({ ballInHand: false, dragging: true, cueX: 0.5, cueY: 0.3 })));
  assert.deepEqual(g.cuePreview, { x: 0.5, y: 0.3 });
  assert.equal(g.getRenderState().aim.remoteBallInHand, true);
  // 台面外坐标不接受，且清掉旧预览（不显示过期落点）
  assert.ok(g.applyRemoteAim(aimPacket({ dragging: true, cueX: 5, cueY: 0.3 })));
  assert.equal(g.cuePreview, null);
  // 对手悬停在非法位置时客户端不带坐标（cueX/cueY 为 null）→ 旧预览同样清掉
  assert.ok(g.applyRemoteAim(aimPacket({ ballInHand: true, cueX: 0.5, cueY: 0.3 })));
  assert.deepEqual(g.cuePreview, { x: 0.5, y: 0.3 });
  assert.ok(g.applyRemoteAim(aimPacket({ ballInHand: true, cueX: null, cueY: null })));
  assert.equal(g.cuePreview, null);
  assert.equal(g.getRenderState().aim.remoteBallInHand, true, '仍处于对手摆球态（等对手重新选位）');
  // 对手摆好球（ballInHand/dragging 均为 false）→ 清掉预览，恢复显示瞄准
  assert.ok(g.applyRemoteAim(aimPacket({ ballInHand: false, dragging: false, cueX: 0.62, cueY: 0.41 })));
  assert.equal(g.cuePreview, null);
  r = g.getRenderState();
  assert.equal(r.aim.remoteBallInHand, false);
  assert.equal(r.aim.visible, true);
});

check('freeBallSeat 指向对手时（哪怕还没收到同步）也进入对手摆球展示态', () => {
  const g = online(1);
  g.freeBallSeat = 0;
  const r = g.getRenderState();
  assert.equal(r.aim.remoteBallInHand, true);
  assert.equal(r.aim.visible, false);
  assert.equal(r.aim.isOpponent, true);
  // 轮到本机摆球时（freeBallSeat = 本机座位）不受影响
  const mine = online(0);
  mine.freeBallSeat = 0;
  assert.equal(mine.getRenderState().aim.remoteBallInHand, false);
});

check('applyRemoteAim 不改本机规则/物理/自身瞄准状态', () => {
  const g = online(1);
  const ballsBefore = JSON.stringify(g.exportState().balls);
  g.aimAngle = g.aimTargetAngle = 1.234;
  g.power = 0.77; g.charging = true; g.spinX = 0.5; g.spinY = -0.5;
  assert.ok(g.applyRemoteAim(aimPacket({ angle: -2.2, power: 0.9, spinX: -0.8, spinY: 0.8, charging: true })));
  assert.equal(g.aimAngle, 1.234);
  assert.equal(g.power, 0.77);
  assert.equal(g.charging, true);
  assert.equal(g.spinX, 0.5);
  assert.equal(g.spinY, -0.5);
  assert.equal(g.activePlayer, 0);
  assert.equal(g.phase, 'aim');
  assert.equal(JSON.stringify(g.exportState().balls), ballsBefore);
  tick(g, 30);
  assert.equal(JSON.stringify(g.exportState().balls), ballsBefore);
  assert.equal(g.aimAngle, 1.234);
});

check('applyState / applyRemoteShot / executeShot / startMatch / quitToMenu 都会清掉对手瞄准残留', () => {
  const g = online(1);
  g.applyRemoteAim(aimPacket({ angle: 0.9 }));
  assert.ok(g.applyState(g.exportState()));
  assert.equal(g.remoteAim, null, 'applyState 后清空');
  assert.equal(g.getRenderState().aim.visible, false);
  g.applyRemoteAim(aimPacket({ angle: 0.9 }));
  assert.ok(g.applyRemoteShot({ angle: 0.2, power: 0.5, spinX: 0, spinY: 0, snapshot: g.exportState() }));
  assert.equal(g.remoteAim, null, 'applyRemoteShot 后清空');
  assert.equal(g.phase, 'shooting');
  assert.equal(g.applyRemoteAim(aimPacket()), false, '回放滚球期间不接受对手瞄准');
  tick(g, 1200);
  assert.notEqual(g.phase, 'shooting');
  // 本机出杆也会清空（例如误留的旧状态）
  const mine = online(0);
  mine.remoteAim = { active: true, angle: 1, targetAngle: 1, power: 0, targetPower: 0, spinX: 0, spinY: 0, charging: false, ballInHand: false, dragging: false, cueX: null, cueY: null, updatedAt: Date.now() };
  mine.aimAngle = 0;
  assert.ok(mine.shoot(0.3, 0, 0));
  assert.equal(mine.remoteAim, null, 'executeShot 后清空');
  const g2 = online(1);
  g2.applyRemoteAim(aimPacket());
  g2.startMatch('online'); g2.onlineSeat = 1;
  assert.equal(g2.remoteAim, null, 'startMatch 后清空');
  g2.applyRemoteAim(aimPacket());
  g2.quitToMenu();
  assert.equal(g2.remoteAim, null, 'quitToMenu 后清空');
});

check('本机回合（出杆方）渲染态与旧版一致：完整辅助线 + 本机角度', () => {
  const g = online(0);
  g.aimAngle = g.aimTargetAngle = 0.3;
  const r = g.getRenderState();
  assert.equal(r.aim.isOpponent, false);
  assert.equal(r.aim.visible, true);
  assert.equal(r.aim.showCue, true);
  assert.equal(r.aim.guide, g.guideEnabled);
  assert.equal(r.aim.angle, 0.3);
  assert.equal(r.aim.remoteBallInHand, false);
  assert.equal(r.aim.charging, false);
  // 单机 pvp / ai 模式同样不受影响
  const pvp = new Pool.Game({}); pvp.startMatch('pvp');
  const rp = pvp.getRenderState();
  assert.equal(rp.aim.isOpponent, false);
  assert.equal(rp.aim.visible, true);
  assert.equal(rp.aim.remoteBallInHand, false);
});

check('对手球杆：对手回合按同步的 cueId 渲染对手球杆，不改变本机装备', () => {
  const g = online(1);
  g.cue = g.findCue('dragon');                 // 本机乙使用神龙
  g.aimAngle = g.aimTargetAngle = 1.234;       // 本机旧角度
  assert.equal(g.applyRemoteAim(aimPacket({ angle: 0.4, power: 0.5, cueId: 'maple', seat: 0 })), true);
  assert.equal(g.remoteAim.cueId, 'maple');
  const r = g.getRenderState();
  assert.equal(r.cue.id, 'maple', '等待方渲染的是甲使用的枫木球杆');
  assert.equal(r.aim.cueAim, g.findCue('maple').aim, '辅助线参数跟随甲的球杆');
  assert.equal(r.aim.isOpponent, true);
  assert.equal(g.getState().activeCue.id, 'maple', 'HUD 当前球杆同步为甲正在使用的球杆');
  assert.equal(g.getState().cue.id, 'dragon', '本机装备字段不被远端覆盖');
  assert.equal(g.cue.id, 'dragon', '本机实际出杆球杆不被远端覆盖');
  assert.equal(g.aimAngle, 1.234, '本机瞄准状态不被远端污染');
});

check('对手球杆：旧版缺省/非法 cueId 回退，不产生非法外观；合法值可更新', () => {
  const g = online(1);
  g.cue = g.findCue('dragon');
  assert.equal(g.applyRemoteAim(aimPacket({ cueId: 'unknown-cue', seat: 0 })), true);
  assert.equal(g.remoteAim.cueId, null, '非法 id 被忽略');
  let r = g.getRenderState();
  assert.equal(r.cue.id, 'dragon', '未知对手球杆回退为本机球杆（旧版兼容）');
  assert.equal(r.aim.cueAim, g.findCue('dragon').aim);
  assert.equal(g.applyRemoteAim(aimPacket({ cueId: 'maple', seat: 0 })), true);
  assert.equal(g.getRenderState().cue.id, 'maple');
  assert.equal(g.getState().activeCue.id, 'maple');
  // 后续包未携带 cueId（如旧版或异常包）不闪回本机球杆
  assert.equal(g.applyRemoteAim(aimPacket({ angle: 0.8, seat: 0 })), true);
  assert.equal(g.remoteAim.cueId, 'maple', '缺失字段保留上次合法球杆');
  assert.equal(g.getRenderState().cue.id, 'maple');
  // 之后非法值也不能覆盖上次合法值
  assert.equal(g.applyRemoteAim(aimPacket({ cueId: 'bad id!', seat: 0 })), true);
  assert.equal(g.remoteAim.cueId, 'maple');
});

check('对手球杆：出杆回放的球杆与回合切换后本机球杆正确切换', () => {
  const g = online(1);
  g.cue = g.findCue('dragon');
  // 即使没有先收到 aim_sync（例如极快出杆/直接重连），shot 包里的 cueId 也要生效
  assert.equal(g.applyRemoteShot({ angle: 0.2, power: 0.5, spinX: 0, spinY: 0, cueId: 'gold', snapshot: g.exportState() }), true);
  assert.equal(g.phase, 'shooting');
  assert.equal(g.activePlayer, 0);
  assert.equal(g.getRenderState().cue.id, 'gold', '对手滚球/随挥阶段仍用对手球杆');
  assert.equal(g.getState().activeCue.id, 'gold');
  // 回合切回本机：立即恢复本机球杆
  g.applyState({ ...g.exportState(), activePlayer: 1, moving: false });
  assert.equal(g.phase, 'aim');
  assert.equal(g.getRenderState().cue.id, 'dragon');
  assert.equal(g.getState().activeCue.id, 'dragon');
});

check('_onlinePaused / _awaitingSync 期间不展示对手瞄准（与遮罩一致）', () => {
  const g = online(1);
  g.applyRemoteAim(aimPacket({ angle: 0.9 }));
  g._awaitingSync = true;
  let r = g.getRenderState();
  assert.equal(r.aim.visible, false);
  assert.equal(r.aim.isOpponent, false);
  g._awaitingSync = false;
  r = g.getRenderState();
  assert.equal(r.aim.visible, true);
  g._onlinePaused = true;
  r = g.getRenderState();
  assert.equal(r.aim.visible, false);
  assert.equal(r.aim.isOpponent, false);
  g._onlinePaused = false;
  assert.equal(g.getRenderState().aim.visible, true);
});

check('出杆 strike 事件携带出手者球杆与本杆真实参数（3D 随挥不依赖残留瞄准帧）', () => {
  const g = online(1);
  g.cue = g.findCue('dragon');
  g.applyRemoteAim(aimPacket({ angle: 0.9, cueId: 'maple', seat: 0 }));
  g.activePlayer = 0; g.phase = 'shooting';
  g.shotCtx = { angle: 0.35, spinX: 0.4, spinY: -0.25, power: 0.7, potted: [], railBalls: {} };
  const seen = [];
  g.renderer = { handleEvent: (e) => seen.push(e) };
  g.handlePhysicsEvent({ type: 'strike', ball: { x: 0.5, y: 0.5, vx: 1, vy: 0 }, power: 0.7 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].cueId, 'maple', '随挥用对手球杆');
  assert.equal(seen[0].angle, 0.35, '真实出杆角度');
  assert.equal(seen[0].spinX, 0.4);
  assert.equal(seen[0].spinY, -0.25);
  assert.equal(seen[0].isOpponent, true, '对手出杆按半透明对手样式播放');
  // 本机出杆：isOpponent=false，用本机球杆
  const mine = online(0);
  mine.cue = mine.findCue('dragon');
  mine.activePlayer = 0; mine.phase = 'shooting';
  mine.shotCtx = { angle: -0.2, spinX: 0, spinY: 0, power: 0.5, potted: [], railBalls: {} };
  const mineSeen = [];
  mine.renderer = { handleEvent: (e) => mineSeen.push(e) };
  mine.handlePhysicsEvent({ type: 'strike', ball: { x: 0.5, y: 0.5, vx: 1, vy: 0 }, power: 0.5 });
  assert.equal(mineSeen[0].cueId, 'dragon');
  assert.equal(mineSeen[0].isOpponent, false);
  assert.equal(mineSeen[0].angle, -0.2);
});

console.log('=== 在线对战 对手实时状态 Game 层测试 ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
if (bad.length) console.log(bad.join('\n'));
process.exit(fail ? 1 : 0);
