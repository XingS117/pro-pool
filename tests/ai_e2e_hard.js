/* 网页整局：玩家回合用 AI 代瞄，机器人只能通过 Game.update 的真实调度出杆。 */
'use strict';
const assert = require('node:assert/strict');
global.window = global;
for (const name of ['config', 'physics', 'levels', 'ai', 'game']) require('../js/' + name + '.js');

function play(difficulty, openingPower) {
  const g = new Pool.Game({});
  let aimed = 0, results = 0, completed = 0, placements = 0, pots = 0;
  let plan = null;
  g.on('ai', e => { if (e.stage === 'aim') { aimed++; plan = e.plan; } });
  g.on('matchOver', () => { results++; });
  g.startMatch('ai', difficulty);
  g.aimAngle = 0;
  assert.ok(g.shoot(openingPower, 0, .1));
  while (g.phase !== 'over' && completed < 100) {
    if (g.phase === 'aim') {
      if (g.ballInHand) placements++;
      if (g.isHumanTurn()) {
        const player = g.players[g.activePlayer];
        plan = Pool.AI.chooseShot(g.world, {
          cueBallId: 'cue', group: player.group || 'open', targetIds: g.getTargetIds(player),
          difficulty, ballInHand: g.ballInHand, kitchenOnly: g.kitchenOnly, isBreak: g.breakShot,
          cuePower: g.cue.power, cueSpin: g.cue.spin, maxTimeMs: 250
        });
        assert.ok(plan, '玩家代瞄未生成方案');
        if (g.ballInHand) assert.ok(plan.placement && g.placeCueAt(plan.placement.x, plan.placement.y));
        g.aimAngle = g.aimTargetAngle = plan.angle;
        assert.ok(g.shoot(plan.power, plan.spinX, plan.spinY));
      } else {
        const wasInHand = g.ballInHand;
        for (let frame = 0; frame < 180 && g.phase === 'aim'; frame++) {
          g.update(1 / 60);
          if (wasInHand && g.ai.stage === 'windup') {
            const cue = g.world.getBall('cue');
            assert.ok(!g.ballInHand && g.isValidCuePos(cue.x, cue.y), 'AI 摆球位置非法');
          }
        }
      }
    }
    assert.equal(g.phase, 'shooting', `${difficulty} 第 ${completed + 1} 杆没有出杆`);
    assert.equal(g.shots, completed + 1);
    for (let frame = 0; frame < 1150 && g.phase === 'shooting'; frame++) g.update(1 / 60);
    assert.ok(g.phase !== 'shooting' && g.world.allStopped(), '本杆未停稳');
    if (plan && plan.plan === 'pot') {
      const target = g.world.getBall(plan.ballId);
      const pocket = g.world.pockets[plan.pocketIndex];
      assert.ok(target && pocket, '进攻方案缺少目标球或袋口');
      assert.ok(!target.active || Math.hypot(target.x - pocket.x, target.y - pocket.y) >= .11, '目标球停在袋口');
    }
    pots += g.shotCtx.potted.filter(b => b.id !== 'cue').length;
    completed++;
    plan = null;
  }
  assert.equal(g.phase, 'over', `${difficulty} 未在 100 杆内完成对局`);
  assert.ok(completed > 1 && pots > 0 && aimed > 0);
  assert.equal(aimed, g.shotsByPlayer[1], '机器人必须经由 AI 瞄准并且每个方案只执行一杆');
  assert.equal(completed, g.shotsByPlayer[0] + g.shotsByPlayer[1]);
  assert.ok(g.matchResult && [0, 1].includes(g.matchResult.winner));
  assert.equal(results, 1);
  assert.equal(g.save.record.matches, 1);
  if (openingPower === .6) assert.ok(placements > 0, '未覆盖开球违例后的线后摆球');
  return { difficulty, shots: completed, aiShots: aimed, pots, placements, winner: g.matchResult.winner };
}

console.log(JSON.stringify([play('hard', .6), play('legend', .75)]));
