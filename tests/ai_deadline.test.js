/* 只替换计时器和试打副本，不依赖 CPU 速度或 sleep。可单跑，也由 ai_tiers.test.js 加载。 */
'use strict';
const assert = require('node:assert/strict');
global.window = global;
for (const f of ['config', 'physics', 'ai']) require('../js/' + f + '.js');
const { AI, Physics } = window.Pool;
const opts = { difficulty: 'normal', group: 'solid', targetIds: ['b1'], maxTimeMs: 200 };
const wallClock = global.performance;
let time = 0;

// 一颗有明显切角的中袋球，安全球正碰角和进攻角相差约 0.038 rad。
function table() {
  const w = new Physics.PhysicsWorld();
  w.addBall({ id: 'cue', number: 0, x: 1.17, y: 0.96 });
  w.addBall({ id: 'b1', number: 1, x: 1.27, y: 0.42 });
  return w;
}

function checkFallback(mode, overrides = {}) {
  const w = table(), options = { ...opts, ...overrides };
  if (options.ballInHand) w.cueBall.active = false;
  if (mode === 'illegal-eight') w.addBall({ id: 'b8', number: 8, x: 2, y: 1 });
  const deadline = Math.min(options.maxTimeMs, 300);
  const before = JSON.stringify(w);
  const clone = w.clone.bind(w);
  let trials = 0, steps = 0;
  time = 0;
  w.clone = () => {
    trials++;
    if (mode === 'clone-error') throw Error('clone');
    const cw = clone(), target = cw.getBall('b1');
    if (mode === 'strike-error') {
      cw.events = w.events;
      cw.strike = () => { cw.events.push({ type: 'strike' }); throw Error('strike'); };
    }
    cw.step = () => {
      steps++;
      if (mode !== 'missing-hit') cw.events.push({ type: 'ball-hit', a: cw.cueBall, b: mode === 'wrong-hit' ? 'b9' : target });
      // 目标球先落袋，之后试打可能超时、报错、洗袋或始终不停。不能采用半途的进球。
      target.active = mode === 'miss';
      if (mode === 'step-error') throw Error('step');
      if (mode === 'timeout' || mode === 'late-stop' || (mode === 'final-timeout' && trials > 1)) time = deadline;
      if (mode === 'scratch') cw.cueBall.active = false;
      if (mode === 'illegal-eight') cw.getBall('b8').active = false;
    };
    cw.allStopped = mode === 'no-stop-api' ? undefined : () => {
      if (mode === 'stop-error') throw Error('allStopped');
      return mode !== 'moving' && mode !== 'timeout';
    };
    return cw;
  };
  const s = AI.chooseShot(w, options);
  assert.equal(JSON.stringify(w), before, mode + ': 改动原球局');
  assert.equal(s.plan, 'safety', mode);
  assert.equal(s.ballId, 'b1', mode);
  assert.equal(s.pocketIndex, null, mode);
  assert.ok(s.confidence <= 0.35 && s.power > 0 && s.power <= 1, mode);
  assert.equal(s.spinY, 0, mode + ': 沿用进攻杆法');
  if (options.ballInHand) {
    assert.ok(s.placement && s.placement.x <= w.width / 4 && s.placement.x > w.ballRadius, mode);
  } else assert.equal(s.placement, null, mode);
  const from = s.placement || w.cueBall, t = w.getBall('b1');
  const direct = Math.atan2(t.y - from.y, t.x - from.x);
  assert.ok(Math.abs(s.angle - direct) < 0.006, mode + ': 未从实际出杆点重新瞄准安全球');
  if (!options.maxTimeMs) assert.equal(trials, 0, mode);
  else if (mode === 'final-timeout') assert.equal(trials, 2, mode);
  else if (time >= deadline) assert.equal(trials, 1, mode + ': 到期后仍在试打');
  else assert.ok(trials > 0, mode);
  if (mode === 'moving') assert.ok(steps > 0 && steps <= trials * 600, mode);
}

try {
  global.performance = { now: () => time };
  for (const mode of ['timeout', 'late-stop', 'final-timeout', 'moving', 'no-stop-api', 'step-error',
    'stop-error', 'clone-error', 'strike-error', 'missing-hit', 'wrong-hit', 'illegal-eight', 'scratch', 'miss']) checkFallback(mode);
  checkFallback('timeout', { difficulty: 'legend', maxTimeMs: 5 });
  checkFallback('late-stop', { difficulty: 'legend', maxTimeMs: 420 });
  checkFallback('no-budget', { maxTimeMs: 0 });
  checkFallback('miss', { difficulty: 'easy' });
  checkFallback('timeout', { ballInHand: true, kitchenOnly: true });
  checkFallback('miss', { ballInHand: true, kitchenOnly: true });

  // 正常杆使用真实物理，验证最终试打包含难度误差、球杆换算和默认轻高杆。
  time = 0;
  for (const difficulty of ['easy', 'normal', 'hard', 'legend']) {
    const w = table(), clone = w.clone.bind(w);
    const cuePower = 1.24, cueSpin = 0.9;
    let last;
    w.clone = () => {
      const cw = clone(), strike = cw.strike.bind(cw);
      cw.strike = (id, params) => { last = params; strike(id, params); };
      return cw;
    };
    const s = AI.chooseShot(w, { ...opts, difficulty, cuePower, cueSpin });
    assert.equal(s.plan, 'pot', difficulty);
    const actual = { angle: s.angle, power: s.power * cuePower, spinX: s.spinX * cueSpin, spinY: s.spinY * cueSpin };
    assert.deepEqual(last, actual, difficulty + ': 试打与执行参数不同');
    assert.equal(actual.spinY, 0.10, difficulty);
    w.strike('cue', actual);
    for (let i = 0; i < 600 && !w.allStopped(); i++) w.step(1 / 60);
    assert.ok(w.allStopped() && !w.getBall('b1').active && w.cueBall.active, difficulty);
  }
} finally { global.performance = wallClock; }
console.log('AI 试打截止、异常、安全球降级与执行一致性通过');
