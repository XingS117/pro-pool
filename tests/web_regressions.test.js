/* 网页 Game 层回归，固定参数来自 b17e994 审查中复现的真实球局。 */
'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['config', 'physics', 'levels', 'ai', 'game']) {
  require(path.resolve(__dirname, '../js', name + '.js'));
}
const Pool = global.Pool;
let count = 0, failures = 0;
function check(name, run) {
  count++;
  try { run(); console.log('PASS', name); }
  catch (e) { failures++; console.error('FAIL', name, '::', e.message); }
}
function match(seat = 0, cue = 'oak', mode = 'online') {
  const g = new Pool.Game({});
  g.save.ownedCues = ['oak', 'dragon'];
  g.save.equipped = cue;
  g.startMatch(mode, 'normal');
  g.onlineSeat = seat;
  return g;
}
function tick(g, frames) { for (let i = 0; i < frames; i++) g.update(1/60); }
function settle(g) {
  for (let i = 0; i < 1150 && g.phase === 'shooting'; i++) g.update(1/60);
  assert.notEqual(g.phase, 'shooting', '未能在 1150 帧内结算');
}
function shot(g, angle, power, sy = 0) {
  g.aimAngle = angle;
  assert.ok(g.shoot(power, 0, sy), '示例没有成功出杆');
}
function pair(otherCue, angle, power, sy) {
  const a = match(), b = match(1, otherCue);
  let packet;
  a.onLocalShot = p => { packet = JSON.parse(JSON.stringify({...p, snapshot: a.exportState()})); };
  shot(a, angle, power, sy);
  assert.ok(b.applyRemoteShot(packet), '远端没有开始回放');
  return {a, b, packet};
}
function levelShot(x, y, angle, power) {
  const g = new Pool.Game({});
  g.startLevel('l1');
  assert.ok(g.placeCueAt(x, y), '复现用的初始母球位置不再合法');
  shot(g, angle, power); settle(g);
  return g;
}
check('双方木杆：60% 开球在校正快照之前球位一致', () => {
  const {a, b} = pair('oak', 0, .6, .1);
  settle(a); settle(b);
  const err = Math.max(...a.world.balls.map(x => {
    const y = b.world.getBall(x.id);
    return Math.hypot(x.x-y.x, x.y-y.y);
  }));
  assert.ok(err <= 1e-6, `最大位置差 ${err} m`);
});
check('橡木→神龙：回放不二次乘以接收方球杆系数', () => {
  const {a, b} = pair('dragon', 0, .6, .1);
  const params = g => [g.shotCtx.power, g.shotCtx.spinX, g.shotCtx.spinY];
  assert.deepEqual(params(b), params(a));
});
check('未结束的联机杆：回放端不弹胜负页、不改金币', () => {
  const {a, b} = pair('dragon', -.038, .92/1.26, -.35/1.24);
  let emitted = 0, pending;
  const before = b.save.coins;
  b.on('matchOver', () => { emitted++; });
  a.onStateSettled = s => { pending = s.snapshot; };
  // 让回放端先算完，等双方或快或慢都不应抢先结算。turn_sync 直接应用静止快照。
  settle(b);
  assert.deepEqual([b.phase, emitted, b.save.coins-before], ['aim', 0, 0]);
  settle(a);
  assert.equal(a.phase, 'aim');
  assert.ok(pending && b.applyState(pending));
  assert.deepEqual(b.exportState().balls, a.exportState().balls);
  assert.deepEqual([b.phase, emitted, b.save.coins-before], ['aim', 0, 0]);
});
check('滚球期间恢复后，不会永远停留在“瞄准但球还在动”', () => {
  const {a, b, packet} = pair('oak', 0, 1, .1);
  tick(b, 10); tick(a, 52);
  assert.ok(a.applyState(packet.snapshot));
  assert.equal(a.applyState(b.exportState()), false, '不能将运动中快照作为检查点');
  assert.ok(a.canShoot() && a.world.allStopped());
  assert.ok(a.applyRemoteShot(packet, true));
  settle(a);
  assert.equal(a.shots, 1);
  assert.equal(b.phase, 'shooting');
  assert.ok(b.applyState(a.exportState()), 'turn_sync 应能立即校正回放较慢的一端');
  tick(b, 1200);
  assert.ok(b.phase === 'aim' && b.world.allStopped());
  assert.deepEqual(b.exportState().balls, a.exportState().balls);
});
check('线上自由球：正常拖放结束时向对手提交最终落点', () => {
  const {a, b} = pair('oak', 0, .06, 0);
  settle(a); settle(b); b.applyState(a.exportState());
  const sent = [];
  b.onCuePlaced = p => sent.push(p);
  assert.ok(b.ballInHand && b.beginCueDrag(.36, .31) && b.dragCueTo(.38, .36) && b.endCueDrag());
  assert.ok(sent.some(p => p.cueX === .38 && p.cueY === .36), `收到 ${sent.length} 次摆球回调`);
});
check('三球和四球碰库分界（按当前实现的四球规则）', () => {
  for (const n of [3,4]) {
    const g = match(0,'oak','pvp');
    // 只在本例人为构造规则输入，用不同的目标球 ID 检查分界。
    shot(g, 0, .5); g.world.stopAll(); g.shotCtx.firstHitId = 'b1';
    for (let i=1; i<=n; i++) g.shotCtx.railBalls['b'+i] = true;
    g.endShot();
    assert.deepEqual([g.phase,g.activePlayer,g.ballInHand,g.kitchenOnly,g.breakFoulChoice], ['aim',1,n<4,n<4,n<4]);
  }
});
check('开球合法进黑八：复位，继续或重开，不判负', () => {
  const g = match(0,'oak','pvp'); shot(g, 13*.001, 1); settle(g);
  assert.ok(g.shotCtx.potted.some(b=>b.id==='b8') && !g.shotCtx.cuePotted);
  assert.ok(g.phase==='aim' && g.world.getBall('b8').active && g.breakEightChoice && !g.matchResult);
});
check('开球黑八与白球同落：黑八复位，对手可重开或选线后自由球', () => {
  const g = match(0,'oak','pvp'); shot(g, -.038, .92, -.35); settle(g);
  assert.ok(g.shotCtx.firstHitId==='b1' && g.shotCtx.cuePotted && g.shotCtx.potted.some(b=>b.id==='b8'));
  assert.ok(g.phase==='aim' && !g.matchResult && g.activePlayer===1 && g.world.getBall('b8').active && g.kitchenOnly && g.breakFoulChoice, `phase=${g.phase}, winner=${g.matchResult?.winner}, 黑八在台=${g.world.getBall('b8').active}`);
});
check('L1：9 号干扰球和母球同落必须失败', () => {
  const g = levelShot(.9902048448738503,.7343974915710981,2.8760299027292024,1);
  assert.ok(g.shotCtx.cuePotted && g.shotCtx.potted.some(b=>b.id==='b9'));
  assert.ok(g.levelResult?.success===false, `phase=${g.phase}, ballInHand=${g.ballInHand}, result=${JSON.stringify(g.levelResult)}`);
});
check('L1：最后目标与母球同落后，不能靠下一杆打空通关', () => {
  const g = levelShot(1.3719018452486247,.7691002171013672,-1.8281457195377822,.92);
  assert.ok(g.shotCtx.cuePotted && g.shotCtx.potted.some(b=>b.id==='b1'));
  assert.ok(g.world.getBall('b1').active && g.activeObjectCount()===1, '清台犯规后必须复位目标球');
  assert.ok(!g.levelResult && g.placeCueAt(.35,.52));
  shot(g, 0, .06); settle(g);
  assert.equal(g.shotCtx.firstHitId, null);
  assert.equal(g.levelResult, null);
  assert.equal(g.save.coins, 0);
});
check('关卡进度分母只算目标球', () => {
  const wrong = [];
  for (const l of Pool.LEVELS) {
    const g = new Pool.Game({}); g.startLevel(l.id);
    if (g.getState().levelProgress.total !== l.targets.length) wrong.push(l.id);
  }
  assert.ok(!wrong.length, `错误关卡：${wrong.join(', ')}`);
});
check('四档 AI 在开球违例接手时都能在线后合法摆球（单一场景）', () => {
  for (const d of ['easy','normal','hard','legend']) {
    const g = new Pool.Game({}); g.startMatch('ai',d); shot(g,.02,.73,.1); settle(g);
    assert.ok(g.activePlayer===1 && g.ballInHand && g.kitchenOnly);
    g.updateAI(.61); const c=g.world.getBall('cue');
    assert.ok(g.ai.plan && g.isValidCuePos(c.x,c.y) && c.x<=Pool.CONFIG.table.width*.25, d);
  }
});
console.log(`审查补充检查：${count-failures} 通过，${failures} 失败，共 ${count} 项`);
process.exitCode = failures ? 1 : 0;
