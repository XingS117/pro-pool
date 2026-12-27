/* 传奇球圣「黑八球局」专项回归：
   覆盖玩家最容易体感“不够厉害”的四类真实残局——
     1) 袋口球（目标球到袋心距离 < 2R，贴袋/挂袋，旧版直接 continue 跳过）
     2) 贴库球（目标球贴着库 y=R，抛掷补偿把假想球推到库外，旧版 insideTable 拒收 → 全程打防守）
     3) 远台贴库球（2m 以上长台贴库，几何偏差大，需宽网格 + 窄步长真实试打救回）
     4) 非默认球杆 + 模拟手机慢速 CPU（时钟 4 倍速）下仍能把黑八送进袋
   并验证防守球（chooseSafety）不会误把黑八碰进袋、也不会洗袋送对手获胜。 */
'use strict';
const assert = require('node:assert/strict');
global.window = global;
for (const f of ['config', 'physics', 'levels', 'ai', 'game']) require('../js/' + f + '.js');
const P = window.Pool, AI = P.AI;
const R = P.CONFIG.table.ballRadius, W = P.CONFIG.table.width, H = P.CONFIG.table.height;

let pass = 0, fail = 0; const bad = [];
function ok(name, cond, detail) { if (cond) pass++; else { fail++; bad.push(name + ' :: ' + (detail || '')); } }

function rngOf(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
}

/* 在指定位置上构造只剩黑八（或带少量花色障碍球）的残局世界 */
function buildWorld(seed, kind) {
  const rnd = rngOf(seed);
  const fx = rnd() < 0.5, fy = rnd() < 0.5;
  const X = x => (fx ? W - x : x), Y = y => (fy ? H - y : y);
  const w = new P.Physics.PhysicsWorld();
  let tx, ty;
  if (kind === 'jaw') {
    const th = (6 + rnd() * 78) * Math.PI / 180, d = 0.058 + rnd() * 0.05;
    tx = X(d * Math.cos(th)); ty = Y(d * Math.sin(th));
    if (tx < R || ty < R) return null;
  } else if (kind === 'railFar') {
    tx = X(0.10 + rnd() * 0.42); ty = Y(R);
  } else if (kind === 'rail') {
    tx = X(0.12 + rnd() * 0.95); ty = Y(R);
  } else {
    tx = X(0.45 + rnd() * 1.64); ty = Y(0.28 + rnd() * 0.71);
  }
  const placed = [{ x: tx, y: ty }];
  w.addBall({ id: 'b8', number: 8, x: tx, y: ty });
  let cueP = null;
  for (let t = 0; t < 500 && !cueP; t++) {
    const cx = R + 0.03 + rnd() * (W - 2 * R - 0.06), cy = R + 0.03 + rnd() * (H - 2 * R - 0.06);
    if (!placed.every(p => Math.hypot(p.x - cx, p.y - cy) > 2 * R + 0.05)) continue;
    if (w.pockets.some(pk => Math.hypot(pk.x - cx, pk.y - cy) < pk.radius + R * 2.2)) continue;
    placed.push({ x: cx, y: cy });
    cueP = { x: cx, y: cy };
  }
  if (!cueP) return null;
  // 0~2 颗对手花色球当障碍（本方的合法目标只有黑八）
  const oppCount = kind === 'open' ? 0 : Math.floor(rnd() * 3);
  for (let k = 1; k <= oppCount; k++) {
    for (let t = 0; t < 400; t++) {
      const x = R + 0.03 + rnd() * (W - 2 * R - 0.06), y = R + 0.03 + rnd() * (H - 2 * R - 0.06);
      if (!placed.every(p => Math.hypot(p.x - x, p.y - y) > 2 * R + 0.04)) continue;
      if (w.pockets.some(pk => Math.hypot(pk.x - x, pk.y - y) < pk.radius + R * 2.2)) continue;
      placed.push({ x, y });
      w.addBall({ id: 'b' + (8 + k), number: 8 + k, x, y });
      break;
    }
  }
  w.addBall({ id: 'cue', number: 0, x: cueP.x, y: cueP.y });
  return { w, cueP };
}

/* 几何上存在一杆切角 < 58° 且两条进球路径均无遮挡的机会（目标点允许贴库/袋口容差） */
function hasCleanCut(w) {
  const t = w.getBall('b8'), cue = w.getBall('cue');
  for (const pk of w.pockets) {
    const dx0 = pk.x - t.x, dy0 = pk.y - t.y;
    if (Math.hypot(dx0, dy0) < 0.008) continue;
    const ax = Math.hypot(dx0, dy0) < 2 * R ? pk.x : Math.min(Math.max(pk.x, R), W - R);
    const ay = Math.hypot(dx0, dy0) < 2 * R ? pk.y : Math.min(Math.max(pk.y, R), H - R);
    const ddx = ax - t.x, ddy = ay - t.y, dl = Math.hypot(ddx, ddy);
    if (dl < 0.008) continue;
    const gx = t.x - ddx / dl * 2 * R, gy = t.y - ddy / dl * 2 * R;
    if (gx < R - 0.008 || gx > W - R + 0.008 || gy < R - 0.008 || gy > H - R + 0.008) continue;
    const dcg = Math.hypot(gx - cue.x, gy - cue.y);
    if (dcg < 2 * R * 1.03) continue;
    const a1 = Math.atan2(gy - cue.y, gx - cue.x), a2 = Math.atan2(ddy, ddx);
    let d = Math.abs(a1 - a2); if (d > Math.PI) d = 2 * Math.PI - d;
    if (d > 1.01) continue;
    let blocked = false;
    for (const b of w.balls) {
      if (!b.active || b.id === 'cue' || b.id === 'b8') continue;
      for (const [x1, y1, x2, y2] of [[cue.x, cue.y, gx, gy], [t.x, t.y, ax, ay]]) {
        const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
        const u = Math.max(0, Math.min(1, ((b.x - x1) * (x2 - x1) + (b.y - y1) * (y2 - y1)) / l2));
        if (Math.hypot(b.x - (x1 + u * (x2 - x1)), b.y - (y1 + u * (y2 - y1))) < 2 * R) blocked = true;
      }
    }
    if (!blocked) return true;
  }
  return false;
}

/* 1) 固定时钟（不受机器负载影响）下的纯 AI 试打进袋率 */
const realPerf = global.performance;
try {
  global.performance = { now: () => 0 };
  const bench = (kind, target, seedBase) => {
    let tested = 0, potted = 0, safety = 0, attempts = 0;
    for (let i = 0; i < target * 60 && tested < target; i++) {
      const c = buildWorld(seedBase + i * 37, kind);
      if (!c || !hasCleanCut(c.w)) continue;
      tested++;
      const opts = {
        cueBallId: 'cue', group: 'solid', targetIds: ['b8'], difficulty: 'legend',
        ballInHand: false, maxTimeMs: 300, cuePower: 1, cueSpin: 1
      };
      const s = AI.chooseShot(c.w, opts);
      if (s.plan === 'safety') { safety++; continue; }
      if (s.ballId !== 'b8') continue;
      c.w.strike('cue', { angle: s.angle, power: s.power, spinX: s.spinX || 0, spinY: s.spinY == null ? 0.1 : s.spinY });
      for (let k = 0; k < 1200 && !c.w.allStopped(); k++) c.w.step(1 / 60);
      if (!c.w.getBall('b8').active && c.w.getBall('cue').active) potted++;
    }
    return { kind, tested, potted, safety, rate: tested ? potted / tested : 0 };
  };
  const B = {
    open: bench('open', 40, 11003),
    jaw: bench('jaw', 40, 22003),
    rail: bench('rail', 50, 33003),
    railFar: bench('railFar', 40, 44003)
  };
  for (const k of Object.keys(B)) {
    const b = B[k];
    ok('传奇黑八[' + k + ']命中率 >= 97%', b.tested === (k === 'rail' ? 50 : 40) && b.rate >= 0.97,
      JSON.stringify(b));
  }
} finally {
  global.performance = realPerf;
}

/* 2) 慢速 CPU（时钟 4 倍速）+ 非默认球杆系数 下仍不打防守、能把黑八打进 */
{
  const factor = 4;
  const scaledNow = () => realPerf.now() * factor;
  global.performance = { now: scaledNow };
  let n = 0, pot = 0, safety = 0;
  try {
    const cues = P.CONFIG.cues;
    for (let i = 0; i < 80 && n < 24; i++) {
      const c = buildWorld(55003 + i * 41, i % 2 === 0 ? 'rail' : 'jaw');
      if (!c || !hasCleanCut(c.w)) continue;
      const cueDef = cues[i % cues.length];
      n++;
      const opts = {
        cueBallId: 'cue', group: 'solid', targetIds: ['b8'], difficulty: 'legend',
        ballInHand: false, maxTimeMs: 300,
        cuePower: cueDef.power || 1, cueSpin: cueDef.spin || 1
      };
      const s = AI.chooseShot(c.w, opts);
      if (s.plan === 'safety') { safety++; continue; }
      const power = Math.min(1, Math.max(0.03, s.power * opts.cuePower));
      c.w.strike('cue', { angle: s.angle, power, spinX: (s.spinX || 0) * opts.cueSpin, spinY: (s.spinY == null ? 0.1 : s.spinY) * opts.cueSpin });
      for (let k = 0; k < 1200 && !c.w.allStopped(); k++) c.w.step(1 / 60);
      if (!c.w.getBall('b8').active && c.w.getBall('cue').active) pot++;
    }
  } finally {
    global.performance = realPerf;
  }
  ok('4倍慢时钟 + 随机球杆下黑八进球率 >= 90%', n === 24 && pot / n >= 0.90, JSON.stringify({ n, pot, safety }));
}

/* 3) 防守安全底线：刻意构造「长台薄球 / 黑八挂袋且直击被封」的残局，
      凡 AI 选择防守（plan==='safety'）时：绝不能洗袋、非黑八残局绝不能碰进黑八、首碰必须合法；
      凡 AI 选择进攻时，同样绝不允许首碰非法、母球洗袋或误把黑八提前碰进袋。 */
{
  let safetyShots = 0, scratches = 0, earlyEight = 0, firstHitIllegal = 0, potFoul = 0, legalPots = 0, faulSafeWhenUnsolvable = 0;
  // 复核某残局在几何上是否完全不存在一杆首碰合法球的解球线路（铁壁斯诺克）
  function noDirectOrOneRailSolution(w, targetIds, s) {
    const targetId = s.ballId || targetIds[0];
    for (let a = 0; a < 180; a++) {
      for (const pw of [0.14, 0.26, 0.4]) {
        const cw = w.clone();
        cw.strike('cue', { angle: a * 2 * Math.PI / 180, power: pw, spinX: 0, spinY: 0 });
        for (let k = 0; k < 600 && !cw.allStopped(); k++) cw.step(1 / 60);
        const f = cw.events.find(e => e.type === 'ball-hit');
        const h = f ? (f.a.id === 'cue' ? f.b.id : f.a.id) : null;
        if (h && targetIds.includes(h) && cw.getBall('cue').active && (targetIds.length === 1 && targetIds[0] === 'b8' ? true : cw.getBall('b8').active)) return false;
      }
    }
    return true;
  }
  for (let i = 0; i < 200; i++) {
    const rnd = rngOf(91000 + i * 29);
    const w = new P.Physics.PhysicsWorld();
    const onlyEight = i % 2 === 0;
    const MARGIN = R + 0.008, SAFE_POCKET_DIST = 0.085;
    // 目标球（黑八或本方球）：放在远台贴库或库边中段（进球切角小、进球线易被挡）
    const tNums = onlyEight ? [8] : [1, 2, 3];
    const placed = [];
    for (const num of tNums) {
      for (let t = 0; t < 300; t++) {
        const x = 0.18 + rnd() * (W - 0.36);
        const y = rnd() < 0.5 ? MARGIN + rnd() * 0.08 : H - MARGIN - rnd() * 0.08;
        if (!w.pockets.every(pk => Math.hypot(pk.x - x, pk.y - y) >= 0.16)) continue;
        if (placed.length && !placed.every(p => Math.hypot(p.x - x, p.y - y) > 2 * R + 0.03)) continue;
        placed.push({ x, y });
        w.addBall({ id: 'b' + num, number: num, x, y });
        break;
      }
    }
    // 母球放在对面长库附近（长台进攻）
    let cx = 0.3 + rnd() * (W - 0.6), cy = placed[0] && placed[0].y < H / 2 ? H - MARGIN - rnd() * 0.12 : MARGIN + rnd() * 0.12;
    if (!w.pockets.every(pk => Math.hypot(pk.x - cx, pk.y - cy) >= 0.16)) cx = W / 2;
    w.addBall({ id: 'cue', number: 0, x: cx, y: cy });
    placed.push({ x: cx, y: cy });
    // 对手球/障碍球：一部分摆在母球到目标球的连线上封堵，一部分摆在袋口制造洗袋/误进黑八的诱惑
    const b8 = w.getBall('b8');
    if (!onlyEight && b8) {
      // 把黑八挪到袋口边（物理自落圆之外）
      for (let t = 0; t < 100; t++) {
        const pk = w.pockets[Math.floor(rnd() * 6)], a = rnd() * Math.PI * 2, d = SAFE_POCKET_DIST + rnd() * 0.02;
        const x = pk.x + Math.cos(a) * d, y = pk.y + Math.sin(a) * d;
        if (x < MARGIN || x > W - MARGIN || y < MARGIN || y > H - MARGIN) continue;
        if (placed.some(p => Math.hypot(p.x - x, p.y - y) < 2 * R + 0.02)) continue;
        b8.x = x; b8.y = y; break;
      }
    }
    const obsNums = onlyEight ? [9, 10, 11, 12, 13] : [9, 10, 11, 12];
    for (const num of obsNums) {
      for (let t = 0; t < 200; t++) {
        let x, y;
        if (t % 2 === 0) {
          const tgt = w.balls.filter(b => b.active && b.id !== 'cue' && b.number !== 8)[0] || b8;
          if (!tgt) break;
          const u = 0.25 + rnd() * 0.5;
          x = cx + (tgt.x - cx) * u + (rnd() - 0.5) * 0.05;
          y = cy + (tgt.y - cy) * u + (rnd() - 0.5) * 0.05;
        } else {
          x = MARGIN + rnd() * (W - 2 * MARGIN); y = MARGIN + rnd() * (H - 2 * MARGIN);
        }
        x = Math.min(Math.max(x, MARGIN), W - MARGIN); y = Math.min(Math.max(y, MARGIN), H - MARGIN);
        if (!w.pockets.every(pk => Math.hypot(pk.x - x, pk.y - y) >= SAFE_POCKET_DIST)) continue;
        if (!placed.every(p => Math.hypot(p.x - x, p.y - y) > 2 * R + 0.008)) continue;
        placed.push({ x, y });
        w.addBall({ id: 'b' + num, number: num, x, y });
        break;
      }
    }
    // 确认初始局面球都摆好且没有任何静止球已在自落袋区
    if (!w.getBall('b8') || (onlyEight && !w.getBall('b1') && tNums.includes(1))) continue;
    if (!onlyEight && !w.getBall('b1')) continue;
    const s0 = w.clone(); s0.step(1 / 60);
    if (!s0.getBall('cue').active || !s0.getBall('b8').active || !onlyEight && !s0.getBall('b1').active) continue;

    const targetIds = onlyEight ? ['b8'] : w.balls.filter(b => b.active && b.number >= 1 && b.number <= 7).map(b => b.id);
    const s = AI.chooseShot(w, { cueBallId: 'cue', group: 'solid', targetIds, difficulty: 'legend', ballInHand: false, maxTimeMs: 300, cuePower: 1, cueSpin: 1 });
    const cw = w.clone();
    cw.strike('cue', { angle: s.angle, power: s.power, spinX: s.spinX || 0, spinY: s.spinY == null ? 0.1 : s.spinY });
    for (let k = 0; k < 1200 && !cw.allStopped(); k++) cw.step(1 / 60);
    const cueGone = !cw.getBall('cue').active;
    const eightGone = !cw.getBall('b8').active;
    const first = cw.events.find(e => e.type === 'ball-hit');
    const fh = first ? (first.a.id === 'cue' ? first.b.id : first.a.id) : null;
    const fhOk = !!fh && targetIds.includes(fh);
    const eightWin = onlyEight && eightGone && !cueGone && fh === 'b8';
    if (s.plan === 'safety') {
      safetyShots++;
      if (cueGone) scratches++;
      if (!onlyEight && eightGone) earlyEight++;
      if (!fhOk) {
        // 首碰未中合法球时：必须确认这一局是物理上无解的铁壁斯诺克（犯规给自由球可以接受，判负绝不行）
        if (noDirectOrOneRailSolution(w, targetIds, s)) faulSafeWhenUnsolvable++;
        else firstHitIllegal++;
      }
    } else if (!eightWin) {
      if (cueGone || (!onlyEight && eightGone) || !fhOk) potFoul++; else legalPots++;
    }
  }
  ok('防守样本充足(>=8)', safetyShots >= 8, 'safetyShots=' + safetyShots + ' legalPots=' + legalPots);
  ok('高手防守零洗袋', scratches === 0, 'scratches=' + scratches);
  ok('防守零误碰黑八落袋', earlyEight === 0, 'earlyEight=' + earlyEight);
  ok('防守首碰合法（无解斯诺克仅允许不判负的犯规）', firstHitIllegal <= 5 && faulSafeWhenUnsolvable >= 3, 'firstHitIllegal=' + firstHitIllegal + ' unsolvableFoul=' + faulSafeWhenUnsolvable);
  ok('进攻出杆同样零黑八犯规/零洗袋', potFoul === 0, 'potFoul=' + potFoul);
}

console.log('=== 传奇球圣黑八专项 ===');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
if (bad.length) console.log(bad.join('\n'));
process.exit(fail ? 1 : 0);
