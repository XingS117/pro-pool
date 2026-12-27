/* 一杆入袋 / PRO POOL — 机器人决策 AI（ai-levels-dev）
 * 对外接口：Pool.AI.chooseShot(world, opts)
 * 约束：绝不修改传入 world；所有候选通过 world.clone() 试打验证。
 */
(function () {
  'use strict';

  var Pool = (window.Pool = window.Pool || {});

  /* ============================ 基础工具 ============================ */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hypot(x, y) { return Math.sqrt(x * x + y * y); }
  function dist(ax, ay, bx, by) { return hypot(bx - ax, by - ay); }
  function angleDiff(a, b) {
    var d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
  function now() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }
  function unit(dx, dy) {
    var l = hypot(dx, dy);
    if (l < 1e-12) return null;
    return { x: dx / l, y: dy / l };
  }
  /* 点到线段的距离 */
  function pointSegDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return hypot(px - ax, py - ay);
    var t = ((px - ax) * dx + (py - ay) * dy) / l2;
    t = clamp(t, 0, 1);
    return hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  function ignoreMap(ids) {
    var m = {};
    for (var i = 0; i < ids.length; i++) if (ids[i] != null) m[ids[i]] = 1;
    return m;
  }
  /* 可复现随机数（mulberry32）——同一局面决策可复现 */
  function makeRng(seed) {
    var a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ============================ 配置读取 ============================ */

  function defaultPockets(W, H, PR) {
    return [
      { x: 0, y: 0, radius: PR, corner: true, index: 0 },
      { x: W * 0.5, y: 0, radius: PR, corner: false, index: 1 },
      { x: W, y: 0, radius: PR, corner: true, index: 2 },
      { x: 0, y: H, radius: PR, corner: true, index: 3 },
      { x: W * 0.5, y: H, radius: PR, corner: false, index: 4 },
      { x: W, y: H, radius: PR, corner: true, index: 5 }
    ];
  }

  function tableInfo() {
    var cfg = Pool.CONFIG || {};
    var t = cfg.table || {};
    var W = t.width || 2.54;
    var H = t.height || 1.27;
    var R = t.ballRadius || 0.028575;
    var PR = t.pocketRadius || 0.052;
    var raw = cfg.pockets || defaultPockets(W, H, PR);
    var pockets = [];
    for (var i = 0; i < raw.length; i++) {
      var p = raw[i];
      pockets.push({
        x: p.x, y: p.y,
        radius: p.radius != null ? p.radius : PR,
        corner: !!p.corner,
        index: p.index != null ? p.index : i
      });
    }
    return {
      W: W, H: H, R: R, PR: PR,
      kitchenX: t.kitchenX != null ? t.kitchenX : W * 0.25,
      pockets: pockets,
      minX: R, maxX: W - R, minY: R, maxY: H - R
    };
  }

  function physCfg() {
    var p = (Pool.CONFIG && Pool.CONFIG.physics) || {};
    var ballFriction = p.ballFriction != null ? p.ballFriction : 0.06;
    return {
      maxShotSpeed: p.maxShotSpeed || 7.6,
      rollingDecel: p.rollingDecel || 0.36,
      cushionRestitution: p.cushionRestitution != null ? p.cushionRestitution : 0.76,
      ballRestitution: p.ballRestitution != null ? p.ballRestitution : 0.95,
      throwFriction: clamp(ballFriction * 2.5, 0.04, 0.5),
      stopSpeed: p.stopSpeed || 0.012
    };
  }

  /* ============================ 球与合法性 ============================ */

  function isActive(b) {
    if (!b) return false;
    if (b.active === false) return false;
    if (b.pocketed === true) return false;
    return true;
  }

  function activeBalls(world) {
    var src = (world && world.balls) || [];
    var out = [];
    for (var i = 0; i < src.length; i++) if (isActive(src[i])) out.push(src[i]);
    return out;
  }

  function findBall(world, ref) {
    if (!world || ref == null) return null;
    if (typeof ref === 'object') return ref;
    var b = null;
    if (typeof world.getBall === 'function') {
      try { b = world.getBall(ref); } catch (e) { b = null; }
    }
    if (b) return b;
    var src = world.balls || [];
    for (var i = 0; i < src.length; i++) {
      if (src[i].id === ref || src[i].number === ref) return src[i];
    }
    if ((ref === 'cue' || ref === 0) && world.cueBall) return world.cueBall;
    return null;
  }

  function findNumber(world, number) {
    var src = (world && world.balls) || [];
    for (var i = 0; i < src.length; i++) if (src[i].number === number) return src[i];
    return null;
  }

  function legalTargets(world, opts) {
    var out = [];
    var seen = {};
    var i, b;
    var ids = opts && opts.targetIds;
    if (ids && ids.length) {
      for (i = 0; i < ids.length; i++) {
        b = findBall(world, ids[i]);
        if (!b || seen[b.id]) continue;
        if (!isActive(b)) continue;
        if (b.number === 0 || b.id === 'cue') continue;
        seen[b.id] = 1;
        out.push(b);
      }
      return out;
    }
    var group = (opts && opts.group) || 'open';
    var balls = activeBalls(world);
    for (i = 0; i < balls.length; i++) {
      b = balls[i];
      if (b.number === 0 || b.id === 'cue') continue;
      if (group === 'eight') {
        if (b.number !== 8) continue;
      } else if (group === 'solid') {
        if (!(b.number >= 1 && b.number <= 7)) continue;
      } else if (group === 'stripe') {
        if (!(b.number >= 9 && b.number <= 15)) continue;
      } else {
        if (b.number === 8) continue;
      }
      if (seen[b.id]) continue;
      seen[b.id] = 1;
      out.push(b);
    }
    return out;
  }

  function insideTable(x, y, info, clearance) {
    var c = clearance || 0;
    return x >= info.R + c - 1e-9 && x <= info.W - info.R - c + 1e-9 &&
      y >= info.R + c - 1e-9 && y <= info.H - info.R - c + 1e-9;
  }

  /* 路径遮挡：忽略 ignoreIds 中的球，若任一球心到线段距离 < 阈值则视为被挡 */
  function pathBlocked(balls, ax, ay, bx, by, threshold, ignore) {
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (!isActive(b)) continue;
      if (ignore && ignore[b.id]) continue;
      if (pointSegDist(b.x, b.y, ax, ay, bx, by) < threshold) return b;
    }
    return null;
  }

  /* ============================ 难度档位 ============================ */

  var DIFFICULTY = {
    // 四档梯度：refine=角度/力度修正，verify=出口自检失败后再微调，aggressive=宽网格强制命中。
    // 球房新手只打明显球且带手感误差；职业陪练会修正+自检（中上水平）；
    // 黑八高手满窗口搜索，能瞄必进。
    easy: {
      maxCut: 0.95, consider: 7, sims: 3, angleErr: 0.0042, powerErr: 0,
      spin: false, position: 0.12, conf: 0.68, spinTries: 0,
      refine: false, verify: false, aggressive: false, budget: 40, powerScale: 1.18
    },
    normal: {
      maxCut: 1.12, consider: 10, sims: 5, angleErr: 0, powerErr: 0,
      spin: true, position: 0.40, conf: 0.93, spinTries: 2,
      refine: true, verify: true, aggressive: false, budget: 110
    },
    hard: {
      // 黑八高手：接近满级瞄准，候选/试打断崖式增加，走位权重接近实战高手
      maxCut: 1.44, consider: 24, sims: 16, angleErr: 0.00008, powerErr: 0,
      spin: true, position: 0.80, conf: 0.985, spinTries: 5,
      budget: 170, spinGain: 0.03, twoPly: 0.85,
      refine: true, verify: true, aggressive: true
    },
    legend: {
      // 传奇球圣：零误差 + 翻袋 + 被遮挡折返解球 + 深度走位清台 + 极限做球防守
      maxCut: 1.50, consider: 28, sims: 18, angleErr: 0, powerErr: 0,
      spin: true, position: 0.95, conf: 1.0, spinTries: 7,
      budget: 195, spinGain: 0.02, twoPly: 1.0,
      refine: true, verify: true, aggressive: true,
      bank: true, kick: true, smartSafety: true, sideSpin: true
    }
  };

  /* ============================ 评估模型 ============================ */

  function potQuality(cut, dcg, dtp, prof) {
    var angQ = clamp(1 - cut / prof.maxCut, 0, 1);
    var aq = Math.pow(angQ, 1.35);
    var distQ = 1 / (1 + 0.45 * dcg + 0.85 * dtp);
    return clamp(0.66 * aq + 0.34 * distQ, 0, 1);
  }

  /* 力度估算：用实测行程曲线反解初速。
     中杆（AI 默认 spinY≈0.1）是“先滑动后滚动”，实测 v² ≈ 1.40 × 行程，
     旧版按纯滚动 1.116 估算会系统性偏小（约 12%），目标球常常差一点到袋。 */
  // 实测（AI 默认杆法）：初速 v 与停球行程 d 的关系接近 v = 1.21 * d^0.41。
  // 低速段台呢会额外“抓”球，所以不能用 v² ∝ d 的纯滚动模型（短球会系统性偏小）。
  function speedForDistance(d) {
    return 1.21 * Math.pow(Math.max(d, 0.05), 0.41);
  }
  function estimatePower(dcg, dtp, cut, info) {
    var pc = physCfg();
    var vObj = speedForDistance(dtp) / 0.92;
    var cosCut = Math.max(0.32, Math.cos(cut) * 0.92);
    var vCueAtHit = vObj / cosCut;
    var v0 = Math.sqrt(vCueAtHit * vCueAtHit + speedForDistance(dcg) * speedForDistance(dcg));
    var power = (v0 * 1.06) / pc.maxShotSpeed;
    return clamp(power, 0.10, 0.98);
  }

  /* 袋口实际可打瞄准点：
   * 球心被库边约束在 [R, W-R] x [R, H-R] 内，若直接瞄角袋中心，
   * 低角度来球会先压库再进袋。把袋心收进可打矩形得到物理可达的瞄准点。 */
  function aimPointOf(p, info) {
    return {
      x: clamp(p.x, info.minX, info.maxX),
      y: clamp(p.y, info.minY, info.maxY)
    };
  }

  /* 袋口球（dtp < 2R）改用真实袋心作瞄准方向，避免内缩袋点与贴袋球重叠而被跳过 */
  function aimForTarget(t, p, info) {
    var aim = aimPointOf(p, info);
    var dtp = dist(t.x, t.y, aim.x, aim.y);
    if (dtp < info.R * 2) {
      var center = { x: p.x, y: p.y };
      var dCenter = dist(t.x, t.y, center.x, center.y);
      if (dCenter >= 0.008) return { aim: center, dtp: dCenter };
    }
    return { aim: aim, dtp: dtp };
  }

  /* 贴库球受抛掷补偿偏转几毫米时允许假想球略微贴库，交由真实物理试打校验 */
  function railGhostSlack(t, info) {
    var margin = info.R * 0.55;
    if (t.x < info.minX + margin || t.x > info.maxX - margin ||
        t.y < info.minY + margin || t.y > info.maxY - margin) {
      return -info.R * 0.25;
    }
    return 0;
  }

  /* 碰撞抛掷补偿：真实物理里目标球会沿母球的切向被“甩”偏，
   * 偏角约为 atan(tan(cut)/(1+e))（受库仑上限约束）。
   * 这里反推假想球位置，使目标球的实际出射方向指向袋口瞄准点。 */
  function throwAdjust(t, cuePos, aim, info) {
    var R = info.R;
    var pc = physCfg();
    var e = pc.ballRestitution;
    var maxDev = Math.atan(Math.max(0, pc.throwFriction || 0));
    var u = unit(aim.x - t.x, aim.y - t.y);
    if (!u) return null;
    var uAng = Math.atan2(u.y, u.x);
    var nAng = uAng;
    var gx = t.x - u.x * 2 * R;
    var gy = t.y - u.y * 2 * R;
    // 物理里 throwFriction = 0（无甩球）时，目标球严格沿球心连线出射，
    // 此时再做“抛掷补偿”反而会把假想球推偏（实测偏 0.55°，0.87m 上放大到 8mm、出球偏 9°）。
    if (maxDev > 1e-6) {
      for (var iter = 0; iter < 2; iter++) {
        var d = unit(gx - cuePos.x, gy - cuePos.y);
        if (!d) return null;
        var cutSigned = angleDiff(Math.atan2(d.y, d.x), nAng);
        var dev = Math.atan(Math.tan(cutSigned) / (1 + e));
        if (dev > maxDev) dev = maxDev;
        if (dev < -maxDev) dev = -maxDev;
        nAng = uAng - dev;
        gx = t.x - Math.cos(nAng) * 2 * R;
        gy = t.y - Math.sin(nAng) * 2 * R;
      }
    }
    var cueDir = unit(gx - cuePos.x, gy - cuePos.y);
    if (!cueDir) return null;
    return {
      ghostX: gx,
      ghostY: gy,
      angle: Math.atan2(cueDir.y, cueDir.x),
      cut: Math.abs(angleDiff(uAng, Math.atan2(cueDir.y, cueDir.x)))
    };
  }

  /* 高手式微调：几何瞄准有 0.2~0.5° 的系统偏差（甩球补偿、袋口内缩、低速度下的
     摩擦非线性），长台会放大成明显偏差。这里用真实物理引擎做小范围搜索，
     把角度校到“能进的区间中心”，再顺手校准力度。只有 hard 档启用。 */
  function refineShot(world, cueId, cand, info, prof, deadline, remaining, aggressive) {
    if (!cand || !cand.targetId) return null;
    var spin = aiSpinY(null);
    function tryShot(angle, power) {
      if (now() >= deadline - 10) return null;
      var res = simulate(world, cueId, { angle: angle, power: power, spinX: 0, spinY: spin, targetId: cand.targetId }, info, null, deadline);
      return verifiedPot(res, cand.targetId, cand.eightLegal) ? res : null;
    }
    // 常规窗口覆盖 0.2~0.5° 系统偏差；aggressive 是「高手必须打进」的宽网格，
    // 覆盖几何估算与真实物理之间可达 2~3° 的偏差（切角越大偏差越大）。
    // 大切角（>25°）时几何假想球与真实物理可差 4~5°，窗口必须覆盖到 ±0.10 rad。
    var shallowCut = Math.abs(cand.cut || 0) < 0.28;
    // 贴库球的目标球会先吃库再弹向袋口，可进区间只有几毫米宽（远台约 5mrad），网格要更密
    var narrowOffsets = cand.rail
      ? [0, 0.002, -0.002, 0.004, -0.004, 0.007, -0.007, 0.010, -0.010, 0.014, -0.014, 0.020, -0.020]
      : shallowCut
      ? [0, 0.004, -0.004, 0.010, -0.010, 0.020, -0.020]
      : (aggressive
        ? [0, 0.006, -0.006, 0.014, -0.014, 0.024, -0.024]
        : [0, 0.0012, -0.0012, 0.0024, -0.0024, 0.0036, -0.0036, 0.005, -0.005, 0.0065, -0.0065]);
    var wideOffsets = (aggressive && !shallowCut)
      ? [0.038, -0.038, 0.058, -0.058, 0.085, -0.085]
      : null;
    // 力度档从基准往上扫：先用窄角度窗口快速校准基准及高一档力度（手机端几帧内即可救回），
    // 若常规偏差全不中，再对非直球展开 ±5° 宽网格。
    var powers = aggressive
      ? [1.0, 1.28, 1.65, 2.2, 3.0]
      : [1.0, 1.2, 1.5, 1.9, 2.4];
    var hits = [];
    function sweep(offsetList, powerList) {
      for (var pi = 0; pi < powerList.length && now() < deadline - 10; pi++) {
        for (var oi = 0; oi < offsetList.length && now() < deadline - 10; oi++) {
          var pw = clamp(cand.power * powerList[pi], 0.06, 1);
          var res2 = tryShot(cand.angle + offsetList[oi], pw);
          if (res2) {
            hits.push({ off: offsetList[oi], pw: pw, res: res2 });
            if (hits.length >= 3 || now() >= deadline - 45) break;
          }
        }
        if (hits.length) break;
      }
    }
    sweep(narrowOffsets, powers);
    if (!hits.length && wideOffsets && now() < deadline - 25) {
      sweep(wideOffsets, [1.0, 1.32, 1.85, 2.65]);
    }
    if (!hits.length) return null;
    hits.sort(function (a, b) { return a.off - b.off; });
    var mid = hits[Math.floor(hits.length / 2)];
    // 职业做法：找“刚好能进”的临界力度，再加约 22% 余量——
    // 既有余量保证不会停在袋口，又不会因为用力过猛把母球打飞、丢掉下一杆。
    var lo = mid.pw;
    for (var bi = 0; bi < 4 && now() < deadline - 35; bi++) {
      var lower = clamp(lo * 0.88, 0.06, 1);
      var lowerRes = tryShot(cand.angle + mid.off, lower);
      if (!lowerRes) break;
      lo = lower;
      mid.res = lowerRes;
    }
    var margin = (prof === DIFFICULTY.legend) ? (lo < 0.20 ? 1.36 : 1.24) : 1.22;
    var minConfPw = (prof === DIFFICULTY.legend) ? (cand.dtp > 0.35 ? 0.21 : 0.15) : 0.06;
    var tryPws = [
      clamp(Math.max(lo * margin, minConfPw), 0.06, 1),
      clamp(lo * 1.22, 0.06, 1),
      clamp(lo * 1.14, 0.06, 1)
    ];
    var pickedMargin = false;
    for (var mi = 0; mi < tryPws.length; mi++) {
      if (tryPws[mi] <= lo + 0.002) continue;
      var resM = tryShot(cand.angle + mid.off, tryPws[mi]);
      if (resM) { mid.pw = tryPws[mi]; mid.res = resM; pickedMargin = true; break; }
    }
    if (!pickedMargin) { mid.pw = lo; }
    var posVal = 0;
    var rest = remaining ? remainingAfter(remaining, cand.targetId) : null;
    if (mid.res && mid.res.cueEnd && rest && rest.length) {
      posVal = positionValue(mid.res.world || world, mid.res.cueEnd, rest, info, prof, cueId);
    }
    return { angle: cand.angle + mid.off, power: mid.pw, res: mid.res, pos: posVal, hits: hits.length };
  }

  /* ============================ 候选生成 ============================ */

  function buildCandidates(world, opts, info, legal, prof, cuePos, cueId, eightLegal) {
    var R = info.R;
    var balls = activeBalls(world);
    var tol = 2 * R * 0.98;
    var out = [];
    for (var ti = 0; ti < legal.length; ti++) {
      var t = legal[ti];
      if (!isActive(t)) continue;
      for (var pi = 0; pi < info.pockets.length; pi++) {
        var p = info.pockets[pi];
        var at = aimForTarget(t, p, info);
        var aim = at.aim;
        var dtp = at.dtp;
        if (dtp < 0.008) continue;
        var adj = throwAdjust(t, cuePos, aim, info);
        if (!adj) continue;
        var gx = adj.ghostX, gy = adj.ghostY;
        var slack = railGhostSlack(t, info);
        var rail = false;
        if (!insideTable(gx, gy, info, 0) && slack < 0) {
          /* 贴库球：抛掷补偿会把假想球推到库外（实测饱和时越界 8.5mm，超过 0.25R 的容差）。
             真实物理里母球是贴着库挤着目标球出杆，目标球先吃库再弹向袋口，
             所以这里把假想球收回可打范围并重新投影到接触圆上，
             实际方向交给 refineShot 用真实物理试打校验。 */
          var cgx = clamp(gx, info.minX, info.maxX), cgy = clamp(gy, info.minY, info.maxY);
          var ux = cgx - t.x, uy = cgy - t.y, ul = hypot(ux, uy);
          if (ul < 1e-6) continue;
          gx = clamp(t.x + ux / ul * 2 * R, info.minX, info.maxX);
          gy = clamp(t.y + uy / ul * 2 * R, info.minY, info.maxY);
          var cdir = unit(gx - cuePos.x, gy - cuePos.y);
          if (!cdir) continue;
          var cAng = Math.atan2(cdir.y, cdir.x);
          adj = {
            ghostX: gx, ghostY: gy, angle: cAng,
            cut: Math.abs(angleDiff(Math.atan2(aim.y - t.y, aim.x - t.x), cAng))
          };
          rail = true;
        }
        if (!insideTable(gx, gy, info, 0)) continue;
        var dcx = gx - cuePos.x, dcy = gy - cuePos.y;
        var dcg = hypot(dcx, dcy);
        if (dcg < 2 * R * 1.02) continue;
        var cut = adj.cut;
        if (cut > prof.maxCut) continue;
        if (pathBlocked(balls, cuePos.x, cuePos.y, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
        if (pathBlocked(balls, t.x, t.y, aim.x, aim.y, tol, ignoreMap([t.id, cueId]))) continue;
        out.push({
          target: t,
          targetId: t.id,
          pocketIndex: p.index,
          pocket: p,
          aimX: aim.x, aimY: aim.y,
          ghostX: gx, ghostY: gy,
          cut: cut,
          dcg: dcg,
          dtp: dtp,
          angle: adj.angle,
          power: clamp(estimatePower(dcg, dtp, cut, info) * (prof.powerScale || 1), 0.06, 1),
          quality: potQuality(cut, dcg, dtp, prof),
          eightLegal: !!eightLegal,
          rail: rail,
          cuePos: cuePos
        });
      }
    }
    out.sort(function (a, b) {
      if (prof === DIFFICULTY.hard || prof === DIFFICULTY.legend) {
        var ea = a.target && a.target.number === 8 ? 1 : 0;
        var eb = b.target && b.target.number === 8 ? 1 : 0;
        if (ea !== eb) return ea - eb;
        if (Math.abs(a.quality - b.quality) < 0.08) {
          var da = a.cut * 0.70 + a.dcg * 0.10 + a.dtp * 0.06 + a.power * 0.05;
          var db = b.cut * 0.70 + b.dcg * 0.10 + b.dtp * 0.06 + b.power * 0.05;
          return da - db;
        }
      }
      return b.quality - a.quality;
    });
    return out;
  }

  /* 单库镜像辅助（用于翻袋与被遮挡折返解球） */
  function railSpecs(info) {
    return [
      { axis: 'x', val: info.minX },
      { axis: 'x', val: info.maxX },
      { axis: 'y', val: info.minY },
      { axis: 'y', val: info.maxY }
    ];
  }

  function mirrorAcrossRail(pt, rail) {
    return rail.axis === 'x'
      ? { x: 2 * rail.val - pt.x, y: pt.y }
      : { x: pt.x, y: 2 * rail.val - pt.y };
  }

  function railHitPoint(fromPt, toMirroredPt, rail, info) {
    var dx = toMirroredPt.x - fromPt.x;
    var dy = toMirroredPt.y - fromPt.y;
    var t;
    if (rail.axis === 'x') {
      if (Math.abs(dx) < 1e-6) return null;
      t = (rail.val - fromPt.x) / dx;
    } else {
      if (Math.abs(dy) < 1e-6) return null;
      t = (rail.val - fromPt.y) / dy;
    }
    if (t <= 0.02 || t >= 0.98) return null;
    var bx = fromPt.x + dx * t;
    var by = fromPt.y + dy * t;
    var margin = info.PR * 0.9;
    if (rail.axis === 'x') {
      if (by < info.minY + margin || by > info.maxY - margin) return null;
    } else {
      if (bx < info.minX + margin || bx > info.maxX - margin) return null;
      if (Math.abs(bx - info.W * 0.5) < margin * 0.95) return null;
    }
    return { x: bx, y: by };
  }

  /* 翻袋候选：母球 -> 目标球 -> 单库反弹 -> 袋口 */
  function buildBankCandidates(world, info, legal, prof, cuePos, cueId, eightLegal) {
    var R = info.R;
    var balls = activeBalls(world);
    var tol = 2 * R * 0.98;
    var rails = railSpecs(info);
    var out = [];
    for (var ti = 0; ti < legal.length; ti++) {
      var t = legal[ti];
      if (!isActive(t)) continue;
      for (var pi = 0; pi < info.pockets.length; pi++) {
        var p = info.pockets[pi];
        var aim = aimPointOf(p, info);
        for (var ri = 0; ri < rails.length; ri++) {
          var mAim = mirrorAcrossRail(aim, rails[ri]);
          var bounce = railHitPoint(t, mAim, rails[ri], info);
          if (!bounce) continue;
          var dtp1 = dist(t.x, t.y, bounce.x, bounce.y);
          var dtp2 = dist(bounce.x, bounce.y, aim.x, aim.y);
          if (dtp1 < R * 2.2 || dtp2 < R * 2.2) continue;
          if (pathBlocked(balls, t.x, t.y, bounce.x, bounce.y, tol, ignoreMap([t.id, cueId]))) continue;
          if (pathBlocked(balls, bounce.x, bounce.y, aim.x, aim.y, tol, ignoreMap([t.id, cueId]))) continue;
          var adj = throwAdjust(t, cuePos, bounce, info);
          if (!adj || adj.cut > Math.min(prof.maxCut, 1.25)) continue;
          var gx = adj.ghostX, gy = adj.ghostY;
          if (!insideTable(gx, gy, info, 0)) continue;
          var dcg = dist(cuePos.x, cuePos.y, gx, gy);
          if (dcg < 2 * R * 1.05) continue;
          if (pathBlocked(balls, cuePos.x, cuePos.y, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
          var q = potQuality(adj.cut, dcg, dtp1 + dtp2, prof) * 0.72;
          out.push({
            target: t, targetId: t.id, pocketIndex: p.index, pocket: p,
            aimX: aim.x, aimY: aim.y, ghostX: gx, ghostY: gy,
            cut: adj.cut, dcg: dcg, dtp: dtp1 + dtp2,
            angle: adj.angle,
            power: clamp(estimatePower(dcg, dtp1 + dtp2 * 1.18, adj.cut, info) * 1.12, 0.22, 0.96),
            quality: q, eightLegal: !!eightLegal, cuePos: cuePos, kind: 'bank'
          });
        }
      }
    }
    out.sort(function (a, b) { return b.quality - a.quality; });
    return out.slice(0, 8);
  }

  /* 折返解球候选：被遮挡时 母球 -> 单库反弹 -> 目标球 -> 袋口 */
  function buildKickCandidates(world, info, legal, prof, cuePos, cueId, eightLegal) {
    var R = info.R;
    var balls = activeBalls(world);
    var tol = 2 * R * 0.98;
    var rails = railSpecs(info);
    var out = [];
    for (var ti = 0; ti < legal.length; ti++) {
      var t = legal[ti];
      if (!isActive(t)) continue;
      for (var pi = 0; pi < info.pockets.length; pi++) {
        var p = info.pockets[pi];
        var aim = aimPointOf(p, info);
        var dtp = dist(t.x, t.y, aim.x, aim.y);
        if (dtp < R * 2) continue;
        if (pathBlocked(balls, t.x, t.y, aim.x, aim.y, tol, ignoreMap([t.id, cueId]))) continue;
        for (var ri = 0; ri < rails.length; ri++) {
          var mT = mirrorAcrossRail(t, rails[ri]);
          var b0 = railHitPoint(cuePos, mT, rails[ri], info);
          if (!b0) continue;
          var adj = throwAdjust(t, b0, aim, info);
          if (!adj || adj.cut > Math.min(prof.maxCut, 1.18)) continue;
          var gx = adj.ghostX, gy = adj.ghostY;
          if (!insideTable(gx, gy, info, 0)) continue;
          var mG = mirrorAcrossRail({ x: gx, y: gy }, rails[ri]);
          var bounce = railHitPoint(cuePos, mG, rails[ri], info);
          if (!bounce) continue;
          var d1 = dist(cuePos.x, cuePos.y, bounce.x, bounce.y);
          var d2 = dist(bounce.x, bounce.y, gx, gy);
          if (d1 < R * 2 || d2 < R * 2) continue;
          if (pathBlocked(balls, cuePos.x, cuePos.y, bounce.x, bounce.y, tol, ignoreMap([cueId]))) continue;
          if (pathBlocked(balls, bounce.x, bounce.y, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
          var q = potQuality(adj.cut, d1 + d2, dtp, prof) * 0.65;
          out.push({
            target: t, targetId: t.id, pocketIndex: p.index, pocket: p,
            aimX: aim.x, aimY: aim.y, ghostX: gx, ghostY: gy,
            cut: adj.cut, dcg: d1 + d2, dtp: dtp,
            angle: Math.atan2(bounce.y - cuePos.y, bounce.x - cuePos.x),
            power: clamp(estimatePower(d1 + d2 * 1.15, dtp, adj.cut, info) * 1.14, 0.24, 0.96),
            quality: q, eightLegal: !!eightLegal, cuePos: cuePos, kind: 'kick'
          });
        }
      }
    }
    out.sort(function (a, b) { return b.quality - a.quality; });
    return out.slice(0, 8);
  }

  /* 对手的合法目标球（用于“两拍”评估：别把好打的位置留给对手） */
  function opponentTargetIds(worldView, opts, cueId) {
    var g = opts && opts.group;
    var balls = activeBalls(worldView);
    var out = [];
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (!b || b.id === cueId || !b.number) continue;
      if (!g || g === 'open') { out.push(b.id); continue; }
      var kind = b.number === 8 ? 'eight' : (b.number < 8 ? 'solid' : 'stripe');
      if (kind !== g) out.push(b.id);
    }
    return out;
  }

  /* 从给定母球位置评估“下一杆最好打多简单”，0..1 */
  function bestNextPot(worldView, cuePos, targets, info, prof, cueId) {
    if (!targets || !targets.length) return 1;
    var R = info.R;
    var balls = activeBalls(worldView);
    var tol = 2 * R * 0.98;
    var best = 0;
    for (var i = 0; i < targets.length; i++) {
      var t = findBall(worldView, targets[i]);
      if (!t || !isActive(t) || t.id === cueId) continue;
      for (var pi = 0; pi < info.pockets.length; pi++) {
        var p = info.pockets[pi];
        var at = aimForTarget(t, p, info);
        var aim = at.aim;
        var dtp = at.dtp;
        if (dtp < 0.008) continue;
        var adj = throwAdjust(t, cuePos, aim, info);
        if (!adj) continue;
        var gx = adj.ghostX, gy = adj.ghostY;
        if (!insideTable(gx, gy, info, railGhostSlack(t, info))) continue;
        var dcx = gx - cuePos.x, dcy = gy - cuePos.y;
        var dcg = hypot(dcx, dcy);
        if (dcg < 2 * R * 1.02) continue;
        var cut = adj.cut;
        if (cut > 1.28) continue;
        if (pathBlocked(balls, cuePos.x, cuePos.y, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
        if (pathBlocked(balls, t.x, t.y, aim.x, aim.y, tol, ignoreMap([t.id, cueId]))) continue;
        var q = potQuality(cut, dcg, dtp, prof);
        if (q > best) best = q;
      }
    }
    return best;
  }

  /* 母球最终位置评分（含安全区偏好；传奇避免把母球贴死在库边正上导致下一杆架杆受限） */
  function positionValue(worldView, cueEnd, remaining, info, prof, cueId) {
    if (!cueEnd) return 0;
    var val = remaining && remaining.length ? bestNextPot(worldView, cueEnd, remaining, info, prof, cueId) : 1;
    var edge = Math.min(cueEnd.x - info.R, info.W - info.R - cueEnd.x,
      cueEnd.y - info.R, info.H - info.R - cueEnd.y);
    var cushionBonus = clamp(1 - edge / 0.22, 0, 1) * 0.06;
    return clamp(val + cushionBonus, 0, 1);
  }

  /* ============================ 试打模拟 ============================ */

  function firstHitFromEvents(events, cueId, fromIndex) {
    if (!events) return null;
    for (var i = fromIndex || 0; i < events.length; i++) {
      var ev = events[i];
      if (!ev || ev.type !== 'ball-hit') continue;
      var a = ev.a, b = ev.b;
      var aid = a && typeof a === 'object' ? a.id : a;
      var bid = b && typeof b === 'object' ? b.id : b;
      if (aid === cueId) return bid;
      if (bid === cueId) return aid;
    }
    return null;
  }

  function placeCue(clone, cueId, pos) {
    var cue = findBall(clone, cueId);
    if (!cue) return false;
    cue.x = pos.x;
    cue.y = pos.y;
    if (cue.vx != null) cue.vx = 0;
    if (cue.vy != null) cue.vy = 0;
    if (cue.spinX != null) cue.spinX = 0;
    if (cue.spinY != null) cue.spinY = 0;
    cue.active = true;
    cue.pocketed = false;
    cue.pocketIndex = null;
    return true;
  }

  /* AI 默认杆法：真实中杆是“先滑动”，球速衰减快、容易低估距离。
     模拟与实际出杆必须用同一个默认值，否则 AI 会误判自己打不进。 */
  var AI_DEFAULT_SPIN_Y = 0.10;
  function aiSpinY(v) {
    return (v === null || v === undefined || !isFinite(v)) ? AI_DEFAULT_SPIN_Y : v;
  }

  /* 只交出在预算内真正停稳的副本。目标先落袋、母球稍后洗袋时，中间态不能用于任何评分。 */
  function simulate(world, cueId, shot, info, cuePos, deadline) {
    if (now() >= deadline) return null;
    try {
      var cw = world.clone();
      if (!cw || cw === world || cw.balls === world.balls || typeof cw.allStopped !== 'function') return null;
      if (cw.events === world.events) cw.events = [];
      var start = cw.events ? cw.events.length : 0;
      if (cuePos && !placeCue(cw, cueId, cuePos)) return null;
      var cueBall = findBall(cw, cueId);
      var target = findBall(cw, shot.targetId);
      if (!isActive(cueBall) || !isActive(target) || now() >= deadline) return null;
      var eight = findNumber(cw, 8);
      var eightInPlay = isActive(eight);
      cw.strike(cueId, {
        angle: shot.angle,
        power: shot.power,
        spinX: shot.spinX || 0,
        spinY: aiSpinY(shot.spinY)
      });
      // 固定 1/60 秒，最多模拟 10 秒。到达步数上限不等于停稳。
      for (var step = 1; step <= 600; step++) {
        if (now() >= deadline) return null;
        cw.step(1 / 60);
        if (cw.allStopped() !== true) continue;
        if (now() >= deadline) return null;
        var seenContact = false, railAfter = false;
        if (cw.events) {
          for (var evi = start; evi < cw.events.length; evi++) {
            var ev = cw.events[evi];
            if (!ev) continue;
            if (!seenContact && ev.type === 'ball-hit') {
              var ea = ev.a, eb = ev.b;
              var eaid = ea && typeof ea === 'object' ? ea.id : ea;
              var ebid = eb && typeof eb === 'object' ? eb.id : eb;
              if (eaid === cueId || ebid === cueId) seenContact = true;
            } else if (seenContact) {
              if (ev.type === 'cushion') railAfter = true;
              else if (ev.type === 'pocket') {
                var epb = ev.ball;
                var epid = epb && typeof epb === 'object' ? epb.id : epb;
                if (epid !== cueId) railAfter = true;
              }
            }
          }
        }
        return {
          verified: true, completed: true, world: cw,
          potted: !isActive(target), pottedPocket: target.pocketIndex,
          cuePotted: !isActive(cueBall), eightPotted: eightInPlay && !isActive(eight),
          cueEnd: { x: cueBall.x, y: cueBall.y },
          firstHit: firstHitFromEvents(cw.events, cueId, start),
          railAfterContact: railAfter
        };
      }
    } catch (e) { return null; }
    return null;
  }

  function verifiedPot(res, targetId, eightLegal) {
    return !!(res && res.verified && res.completed && res.potted && !res.cuePotted &&
      res.firstHit === targetId && (eightLegal || !res.eightPotted));
  }

  /* 轻量解析模拟只用于安全球粗排，不作为进球凭据。 */
  function analyticRollout(world, shot, info, cueId, cuePos, deadline) {
    var R = info.R;
    var PR = info.PR;
    var pc = physCfg();
    var src = (world && world.balls) || [];
    var balls = [];
    var i, j;
    for (i = 0; i < src.length; i++) {
      var sb = src[i];
      var pos = sb.id === cueId && cuePos ? cuePos : sb;
      if (pos === sb && !isActive(sb)) continue;
      balls.push({ id: sb.id, number: sb.number, x: pos.x, y: pos.y, vx: 0, vy: 0, active: true, pocketIndex: null });
    }
    var cue = null;
    for (i = 0; i < balls.length; i++) {
      if (balls[i].id === cueId) { cue = balls[i]; break; }
    }
    if (!cue) {
      for (i = 0; i < balls.length; i++) if (balls[i].number === 0) { cue = balls[i]; break; }
    }
    if (!cue) return null;

    var speed = shot.power * pc.maxShotSpeed;
    cue.vx = Math.cos(shot.angle) * speed;
    cue.vy = Math.sin(shot.angle) * speed;
    var decel = pc.rollingDecel * 1.7;
    var e = 0.94;
    var dt = 0.008;
    var t = 0;
    var cuePotted = false;
    var spinY = shot.spinY || 0;
    var steps = 0;

    function moving() {
      for (var k = 0; k < balls.length; k++) {
        var b = balls[k];
        if (b.active && (b.vx * b.vx + b.vy * b.vy) > 4e-4) return true;
      }
      return false;
    }

    while (t < 6) {
      if (steps++ % 16 === 0 && now() >= deadline) return null;
      /* 移动 + 摩擦 */
      for (i = 0; i < balls.length; i++) {
        var b = balls[i];
        if (!b.active) continue;
        var sp = hypot(b.vx, b.vy);
        if (sp < 0.006) { b.vx = 0; b.vy = 0; continue; }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        var nsp = Math.max(0, sp - decel * dt);
        var kk = nsp / sp;
        b.vx *= kk; b.vy *= kk;
      }
      /* 球-球碰撞 */
      for (i = 0; i < balls.length; i++) {
        var a = balls[i];
        if (!a.active) continue;
        for (j = i + 1; j < balls.length; j++) {
          var c = balls[j];
          if (!c.active) continue;
          var dx = c.x - a.x, dy = c.y - a.y;
          var d2 = dx * dx + dy * dy;
          if (d2 >= 4 * R * R || d2 < 1e-12) continue;
          var d = Math.sqrt(d2);
          var nx = dx / d, ny = dy / d;
          var vn = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
          if (vn <= 0) {
            var push = (2 * R - d) * 0.5;
            a.x -= nx * push; a.y -= ny * push;
            c.x += nx * push; c.y += ny * push;
            continue;
          }
          var imp = (1 + e) * vn * 0.5;
          if (a === cue || c === cue) {
            var pre = hypot(cue.vx, cue.vy);
            if (pre > 0.01 && spinY !== 0) {
              var pdx = cue.vx / pre, pdy = cue.vy / pre;
              cue.vx += pdx * spinY * pre * 0.55;
              cue.vy += pdy * spinY * pre * 0.55;
            }
          }
          a.vx -= imp * nx; a.vy -= imp * ny;
          c.vx += imp * nx; c.vy += imp * ny;
        }
      }
      /* 库边 */
      for (i = 0; i < balls.length; i++) {
        var bb = balls[i];
        if (!bb.active) continue;
        if (bb.x < R) { bb.x = R; if (bb.vx < 0) bb.vx = -bb.vx * pc.cushionRestitution; }
        else if (bb.x > info.W - R) { bb.x = info.W - R; if (bb.vx > 0) bb.vx = -bb.vx * pc.cushionRestitution; }
        if (bb.y < R) { bb.y = R; if (bb.vy < 0) bb.vy = -bb.vy * pc.cushionRestitution; }
        else if (bb.y > info.H - R) { bb.y = info.H - R; if (bb.vy > 0) bb.vy = -bb.vy * pc.cushionRestitution; }
      }
      /* 落袋 */
      for (i = 0; i < balls.length; i++) {
        var pb = balls[i];
        if (!pb.active) continue;
        for (j = 0; j < info.pockets.length; j++) {
          var pk = info.pockets[j];
          if (dist(pb.x, pb.y, pk.x, pk.y) < PR * 0.92) {
            pb.active = false;
            pb.pocketIndex = pk.index;
            if (pb === cue) cuePotted = true;
            break;
          }
        }
      }
      t += dt;
      if (!moving()) break;
    }

    if (moving() || now() >= deadline) return null;
    return { cuePotted: cuePotted, cueEnd: { x: cue.x, y: cue.y } };
  }

  /* ============================ 自由球摆放 ============================ */

  function validCueSpot(world, x, y, info, balls, extraClearance, kitchenOnly) {
    var clear = extraClearance != null ? extraClearance : 0.008;
    if (!insideTable(x, y, info, clear)) return false;
    if (kitchenOnly && x > info.kitchenX - 0.002) return false;
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (!isActive(b)) continue;
      if (b.id === 'cue' || b.number === 0) continue;
      if (dist(x, y, b.x, b.y) < 2 * info.R + 0.006) return false;
    }
    for (var j = 0; j < info.pockets.length; j++) {
      var p = info.pockets[j];
      if (dist(x, y, p.x, p.y) < info.PR + info.R * 1.6) return false;
    }
    return true;
  }

  /* 寻找能形成简单直球的摆放点（直球被挡时退而尝试小切角摆放） */
  function findPlacements(world, opts, info, legal, prof, cueId, deadline) {
    var R = info.R;
    var balls = activeBalls(world);
    var tol = 2 * R * 0.98;
    var kitchenOnly = !!(opts && opts.kitchenOnly);
    var out = [];
    var offsets = [0.20, 0.30, 0.44, 0.62, 0.84, 1.12, 1.45];
    placements: for (var ti = 0; ti < legal.length; ti++) {
      var t = legal[ti];
      if (!isActive(t)) continue;
      for (var pi = 0; pi < info.pockets.length; pi++) {
        if (deadline != null && now() >= deadline) break placements;
        var p = info.pockets[pi];
        var at = aimForTarget(t, p, info);
        var aim = at.aim;
        var dxp = aim.x - t.x, dyp = aim.y - t.y;
        var dtp = at.dtp;
        if (dtp < 0.008) continue;
        var ux = dxp / dtp, uy = dyp / dtp;
        var gx = t.x - ux * 2 * R, gy = t.y - uy * 2 * R;
        if (!insideTable(gx, gy, info, railGhostSlack(t, info))) continue;
        if (pathBlocked(balls, t.x, t.y, aim.x, aim.y, tol, ignoreMap([t.id, cueId]))) continue;
        var tryOffsets = offsets.slice();
        if (kitchenOnly && ux > 0.15) {
          var kOff = (gx - (info.kitchenX - 0.006)) / ux;
          if (kOff > 2 * R * 1.1) tryOffsets.push(kOff);
        }
        for (var oi = 0; oi < tryOffsets.length; oi++) {
          var off = tryOffsets[oi];
          var cx = gx - ux * off, cy = gy - uy * off;
          if (!validCueSpot(world, cx, cy, info, balls, 0.008, kitchenOnly)) continue;
          if (pathBlocked(balls, cx, cy, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
          var dcg = off;
          var q = potQuality(0, dcg, dtp, prof);
          var nextPos = positionValue(world, { x: gx, y: gy }, remainingAfter(legal, t.id), info, prof, cueId);
          var score = q * 100 + nextPos * 20 - off * 3;
          out.push({
            x: cx, y: cy,
            targetId: t.id,
            pocketIndex: p.index,
            angle: Math.atan2(gy - cy, gx - cx),
            power: estimatePower(dcg, dtp, 0, info),
            quality: q,
            score: score
          });
        }
      }
    }
    if (!out.length) {
      var cutAngles = [0.24, -0.24, 0.48, -0.48, 0.72, -0.72];
      var cutOffs = [0.24, 0.42, 0.65];
      cutPlacements: for (var cti = 0; cti < legal.length; cti++) {
        var ct = legal[cti];
        if (!isActive(ct)) continue;
        for (var cpi = 0; cpi < info.pockets.length; cpi++) {
          if (deadline != null && now() >= deadline) break cutPlacements;
          var cp = info.pockets[cpi];
          var cat = aimForTarget(ct, cp, info);
          var cdtp = cat.dtp;
          if (cdtp < 0.008) continue;
          var cux = (cat.aim.x - ct.x) / cdtp, cuy = (cat.aim.y - ct.y) / cdtp;
          var cgx = ct.x - cux * 2 * R, cgy = ct.y - cuy * 2 * R;
          if (!insideTable(cgx, cgy, info, railGhostSlack(ct, info))) continue;
          if (pathBlocked(balls, ct.x, ct.y, cat.aim.x, cat.aim.y, tol, ignoreMap([ct.id, cueId]))) continue;
          var baseAng = Math.atan2(cuy, cux);
          for (var ai = 0; ai < cutAngles.length; ai++) {
            var dirAng = baseAng + cutAngles[ai];
            var dx = Math.cos(dirAng), dy = Math.sin(dirAng);
            for (var coi = 0; coi < cutOffs.length; coi++) {
              var coff = cutOffs[coi];
              var ccx = cgx - dx * coff, ccy = cgy - dy * coff;
              if (!validCueSpot(world, ccx, ccy, info, balls, 0.008, kitchenOnly)) continue;
              if (pathBlocked(balls, ccx, ccy, cgx, cgy, tol, ignoreMap([cueId, ct.id]))) continue;
              var cq = potQuality(Math.abs(cutAngles[ai]), coff, cdtp, prof);
              out.push({
                x: ccx, y: ccy,
                targetId: ct.id,
                pocketIndex: cp.index,
                angle: Math.atan2(cgy - ccy, cgx - ccx),
                power: estimatePower(coff, cdtp, Math.abs(cutAngles[ai]), info),
                quality: cq,
                score: cq * 90 - coff * 3
              });
            }
          }
        }
      }
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  function isTightRack(world, info) {
    var balls = activeBalls(world);
    var cnt = 0;
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (!isActive(b) || b.id === 'cue' || !b.number) continue;
      if (b.x > info.W * 0.62 && Math.abs(b.y - info.H * 0.5) < info.H * 0.35) cnt++;
    }
    return cnt >= 8;
  }

  /* 职业开球方案：发球区摆球并全力击打球堆顶点/二排，避免洗袋 */
  function chooseBreakShot(world, info, legal, prof, cueId, cuePower, cueSpin, deadline) {
    var balls = activeBalls(world);
    var R = info.R;
    var head = null;
    for (var i = 0; i < balls.length; i++) {
      var b = balls[i];
      if (!isActive(b) || b.id === 'cue' || !b.number) continue;
      if (!head || b.x < head.x) head = b;
    }
    if (!head) return null;
    var kx = info.kitchenX - R * 1.1;
    var tries = [
      { x: kx, y: info.H * 0.50, ty: head.y, p: 0.96, sy: -0.15 },
      { x: kx, y: info.H * 0.44, ty: head.y + R * 0.25, p: 0.95, sy: -0.15 },
      { x: kx, y: info.H * 0.56, ty: head.y - R * 0.25, p: 0.95, sy: -0.15 },
      { x: kx - 0.04, y: info.H * 0.36, ty: head.y + R * 0.55, p: 0.92, sy: -0.20 },
      { x: kx - 0.04, y: info.H * 0.64, ty: head.y - R * 0.55, p: 0.92, sy: -0.20 }
    ];
    var best = null, fallback = null, bestSc = -Infinity;
    for (var ti = 0; ti < tries.length; ti++) {
      var tr = tries[ti];
      if (!validCueSpot(world, tr.x, tr.y, info, balls, 0.008, true)) continue;
      var ang = Math.atan2(tr.ty - tr.y, head.x - tr.x);
      var rawP = clamp(tr.p, 0.78, 0.98);
      var res = null;
      if (now() < deadline - 20) {
        res = simulate(world, cueId, { angle: ang, power: rawP, spinX: 0, spinY: tr.sy, targetId: head.id }, info, { x: tr.x, y: tr.y }, deadline);
      }
      var plan = {
        angle: ang,
        power: clamp(rawP / cuePower, 0.72, 1),
        spinX: 0,
        spinY: clamp(tr.sy / cueSpin, -1, 1),
        ballId: head.id,
        pocketIndex: null,
        confidence: 0.85,
        plan: 'break',
        placement: { x: tr.x, y: tr.y }
      };
      // 开球没有试打结果时只保留几何兜底，不让未完成的试打参与排名。
      if (!res) {
        if (!fallback) fallback = plan;
        if (now() >= deadline - 20) break;
        continue;
      }
      if (res.cuePotted || res.firstHit !== head.id) continue;
      var sc = (res.potted ? 80 : 0) - (res.eightPotted ? 200 : 0);
      for (var bi = 0; bi < res.world.balls.length; bi++) {
        var rb = res.world.balls[bi];
        if (rb && rb.active && rb.number > 0 && rb.x < info.W * 0.65) sc += 6;
      }
      if (sc > bestSc) { bestSc = sc; best = plan; }
    }
    return best || fallback;
  }

  function remainingAfter(legal, pottedId) {
    var out = [];
    for (var i = 0; i < legal.length; i++) {
      if (legal[i].id !== pottedId) out.push(legal[i]);
    }
    return out;
  }

  /* 自由球兜底：网格扫描一个合法空位 */
  function fallbackSpot(world, info, kitchenOnly) {
    var balls = activeBalls(world);
    var best = null;
    var bestScore = -Infinity;
    var nx = 22, ny = 11;
    for (var ix = 1; ix < nx; ix++) {
      for (var iy = 1; iy < ny; iy++) {
        var x = info.W * ix / nx;
        var y = info.H * iy / ny;
        if (!validCueSpot(world, x, y, info, balls, 0.01, kitchenOnly)) continue;
        var dmin = Infinity;
        for (var i = 0; i < balls.length; i++) {
          if (!isActive(balls[i]) || balls[i].id === 'cue') continue;
          dmin = Math.min(dmin, dist(x, y, balls[i].x, balls[i].y));
        }
        var score = Math.min(dmin, 0.8) - 0.15 * (Math.abs(y - info.H / 2) + Math.abs(x - info.W * 0.28));
        if (score > bestScore) { bestScore = score; best = { x: x, y: y }; }
      }
    }
    return best;
  }

  /* ============================ 安全球 ============================ */

  function opponentTargets(world, opts, legal) {
    var legalIds = {};
    for (var i = 0; i < legal.length; i++) legalIds[legal[i].id] = 1;
    var out = [];
    var balls = activeBalls(world);
    for (var j = 0; j < balls.length; j++) {
      var b = balls[j];
      if (b.number === 0 || b.id === 'cue') continue;
      if (legalIds[b.id]) continue;
      out.push(b);
    }
    if (!out.length) {
      for (var k = 0; k < balls.length; k++) {
        var b2 = balls[k];
        if (b2.number === 0 || b2.id === 'cue') continue;
        if (b2.number === 8) continue;
        out.push(b2);
      }
    }
    return out;
  }

  function chooseSafety(world, opts, info, legal, cuePos, cueId, prof, deadline, cuePower, cueSpin, placement) {
    var R = info.R;
    var balls = activeBalls(world);
    var tol = 2 * R * 0.98;
    var opp = opponentTargets(world, opts, legal);
    var pool = [];
    var i;
    var powers = prof.smartSafety ? [0.15, 0.26, 0.38] : [null];
    var cuts = prof.smartSafety ? [0, -0.55, 0.55, -0.95, 0.95] : [0];
    for (i = 0; i < legal.length && now() < deadline; i++) {
      var t = legal[i];
      if (!isActive(t)) continue;
      var dx = t.x - cuePos.x, dy = t.y - cuePos.y;
      var d = hypot(dx, dy);
      if (d < 2 * R * 1.05) continue;
      var u = unit(dx, dy);
      if (!u) continue;
      var baseAng = Math.atan2(u.y, u.x);
      for (var ci = 0; ci < cuts.length; ci++) {
        var cOff = cuts[ci];
        var gx = t.x - Math.cos(baseAng + cOff * 0.45) * 2 * R;
        var gy = t.y - Math.sin(baseAng + cOff * 0.45) * 2 * R;
        if (!insideTable(gx, gy, info, 0)) continue;
        if (pathBlocked(balls, cuePos.x, cuePos.y, gx, gy, tol, ignoreMap([cueId, t.id]))) continue;
        var aimAng = Math.atan2(gy - cuePos.y, gx - cuePos.x);
        for (var pi = 0; pi < powers.length && now() < deadline; pi++) {
          var power = powers[pi] != null ? powers[pi] : clamp(0.11 + 0.11 * d, 0.13, 0.46);
          var shot = { angle: aimAng, power: power, spinX: 0, spinY: 0, targetId: t.id };
          var res = analyticRollout(world, shot, info, cueId, cuePos, deadline);
          if (res && res.cuePotted) continue;
          var cueEnd = res ? res.cueEnd : { x: gx, y: gy };
          var threat = bestNextPot(world, cueEnd, opp, info, prof, cueId);
          var edge = Math.min(cueEnd.x - R, info.W - R - cueEnd.x, cueEnd.y - R, info.H - R - cueEnd.y);
          var nearRail = clamp(1 - edge / 0.25, 0, 1);
          var score = -threat * 100 + nearRail * 16 + (1 / (1 + d)) * 12;
          pool.push({ score: score, shot: shot, cueEnd: cueEnd, targetId: t.id });
        }
      }
    }

    // 被做斯诺克或黑八轻推候选不理想时，宗师档补充一库折返轻贴合法球候选（由真实物理试打筛选）
    if (prof.kick && now() < deadline - 12) {
      var rails = railSpecs(info);
      for (i = 0; i < legal.length; i++) {
        var kt = legal[i];
        if (!isActive(kt)) continue;
        for (var ri = 0; ri < rails.length; ri++) {
          var mKt = mirrorAcrossRail(kt, rails[ri]);
          var bounce = railHitPoint(cuePos, mKt, rails[ri], info);
          if (!bounce) continue;
          if (pathBlocked(balls, cuePos.x, cuePos.y, bounce.x, bounce.y, tol, ignoreMap([cueId]))) continue;
          if (pathBlocked(balls, bounce.x, bounce.y, kt.x, kt.y, tol, ignoreMap([cueId, kt.id]))) continue;
          var kd = dist(cuePos.x, cuePos.y, bounce.x, bounce.y) + dist(bounce.x, bounce.y, kt.x, kt.y);
          var kShot = {
            angle: Math.atan2(bounce.y - cuePos.y, bounce.x - cuePos.x),
            power: clamp(0.18 + 0.14 * kd, 0.22, 0.56),
            spinX: 0, spinY: 0, targetId: kt.id
          };
          pool.push({ score: 17 - kd, shot: kShot, cueEnd: bounce, targetId: kt.id, isKick: true });
        }
      }
    }

    // 黑八防守（合法目标只有黑八，不能纯躲避否则空杆犯规）：
    // 按母球到黑八真实距离定最低碰撞吃库力度，杜绝“力度过轻未碰库/未碰到球”白送自由球。
    if (legal.length === 1 && legal[0].number === 8) {
      var et = legal[0];
      var edx = et.x - cuePos.x, edy = et.y - cuePos.y, ed = hypot(edx, edy);
      if (ed > 2 * R * 1.03) {
        var eBase = Math.atan2(edy, edx);
        var eMin = clamp(speedForDistance(ed + 0.35) / physCfg().maxShotSpeed, 0.085, 0.30);
        var fineCuts = [0, 0.03, -0.03, 0.07, -0.07, 0.13, -0.13];
        var finePowers = [eMin, clamp(eMin * 1.35, 0.11, 0.36), clamp(eMin * 1.75, 0.14, 0.44)];
        for (var fci = 0; fci < fineCuts.length; fci++) {
          for (var fpi = 0; fpi < finePowers.length; fpi++) {
            pool.push({
              score: 20 - finePowers[fpi] * 25,
              shot: { angle: eBase + fineCuts[fci], power: finePowers[fpi], spinX: 0, spinY: 0, targetId: et.id },
              cueEnd: { x: cuePos.x, y: cuePos.y },
              targetId: et.id
            });
          }
        }
      }
    }

    // 高手/宗师档：把几何评分最高的几个安全球用真实物理试打一遍，
    // 必须“首碰合法且碰球后吃库/进球”（否则是送自由球犯规），再用对手下一步真实威胁重排。
    var eightRef = findNumber(world, 8);
    var eightMustSurvive = isActive(eightRef) && !(legal && legal.length === 1 && legal[0].number === 8);
    if (prof.twoPly && pool.length > 0 && deadline && now() < deadline - 16) {
      var gentle = [], normal = [];
      for (i = 0; i < pool.length; i++) {
        if (pool[i].score >= 20 - 0.001 && pool[i].shot.power < 0.15) gentle.push(pool[i]);
        else normal.push(pool[i]);
      }
      normal.sort(function (a, b) { return b.score - a.score; });
      pool = gentle.concat(normal);
      var topN = Math.min(pool.length, prof.smartSafety ? 38 : 4);
      var kP = cuePower > 0 ? cuePower : 1, kS = cueSpin > 0 ? cueSpin : 1;
      for (i = 0; i < topN; i++) {
        if (now() > deadline - 12) break;
        var cand = pool[i];
        if (!cand.simmed) {
          cand.simmed = true;
          var sim = simulate(world, cueId, {
            angle: cand.shot.angle, power: clamp(cand.shot.power * kP, 0.03, 1),
            spinX: 0, spinY: 0, targetId: cand.targetId
          }, info, placement || null, deadline);
          if (!sim || sim.cuePotted || sim.firstHit !== cand.targetId || (eightMustSurvive && sim.eightPotted)) {
            cand.score = -Infinity;
            continue;
          }
          cand.verifiedSafe = true;
          cand.realEnd = sim.cueEnd || cand.cueEnd;
          var realThreat0 = bestNextPot(sim.world || world, cand.realEnd, opp, info, prof, cueId);
          var edge20 = Math.min(cand.realEnd.x - R, info.W - R - cand.realEnd.x, cand.realEnd.y - R, info.H - R - cand.realEnd.y);
          var noRailPen = sim.railAfterContact ? 0 : -1000;
          cand.score = noRailPen - realThreat0 * 115 + clamp(1 - edge20 / 0.25, 0, 1) * 16 + (realThreat0 < 0.05 ? 36 : 0);
        }
      }
      // 只从已验证候选里选（绝不返回未试打或已判负的候选）
      var verifiedOnly = [];
      for (i = 0; i < pool.length; i++) if (pool[i].verifiedSafe) verifiedOnly.push(pool[i]);
      pool = verifiedOnly;
      pool.sort(function (a, b) { return b.score - a.score; });
    }

    if (!pool.length || pool[0].score === -Infinity) return null;
    var winner = pool[0];
    return {
      score: winner.score,
      angle: winner.shot.angle,
      power: winner.shot.power,
      spinX: 0,
      spinY: 0,
      ballId: winner.targetId,
      targetId: winner.targetId,
      pocketIndex: null,
      confidence: 0.18,
      plan: 'safety',
      placement: null
    };
  }

  /* ============================ 决策主流程 ============================ */

  function seedFromWorld(world, opts, prof) {
    var seed = 2166136261;
    function mix(n) {
      seed ^= Math.round((n * 100000) | 0);
      seed = Math.imul(seed, 16777619) >>> 0;
    }
    var balls = (world && world.balls) || [];
    for (var i = 0; i < balls.length; i++) mix(balls[i].number + 1), mix(balls[i].x), mix(balls[i].y);
    mix(opts && opts.ballInHand ? 7 : 3);
    mix(prof && prof.sims ? prof.sims : 3);
    return seed >>> 0;
  }

  /* 纯几何轨迹预筛（零物理步进，微秒级）：
     跟踪母球最多 2 段折线（撞球一次后的短暂滑行或最多 2 次库边反弹），
     精确计算线段与圆/库边/袋口的交点顺序，判断「首碰球是不是合法目标、途中是否进袋」。
     只用于防守候选的预筛选，最终参数仍须经过 simulate 真实物理验证。 */
  function traceCueGeometry(world, info, pos, angle, cueId, targetId, maxBounces) {
    var balls = activeBalls(world), R = info.R, D = 2 * R;
    var dirX = Math.cos(angle), dirY = Math.sin(angle);
    var px = pos.x, py = pos.y;
    var minX = info.minX, maxX = info.maxX, minY = info.minY, maxY = info.minY;
    minY = info.minY; maxY = info.maxY;
    var pks = world.pockets || [];
    for (var seg = 0; seg <= (maxBounces || 2); seg++) {
      var bestT = 6, hitBall = null, hitPocket = false;
      for (var i = 0; i < balls.length; i++) {
        var b = balls[i];
        if (!isActive(b) || b.id === cueId) continue;
        var ox = b.x - px, oy = b.y - py;
        var proj = ox * dirX + oy * dirY;
        if (proj <= 1e-6) continue;
        var perp2 = ox * ox + oy * oy - proj * proj;
        // 要求至少 2.5mm 接触厚度，避免“理论相切但实际物理步进擦肩/impact 过小未触发碰撞”
        var effD = D * 0.985;
        if (perp2 >= effD * effD) continue;
        var t = proj - Math.sqrt(D * D - perp2);
        if (t > 1e-5 && t < bestT) { bestT = t; hitBall = b; }
      }
      // 检查库边交点（考虑袋口缺口）
      var tx = dirX > 1e-9 ? (maxX - px) / dirX : (dirX < -1e-9 ? (minX - px) / dirX : Infinity);
      var ty = dirY > 1e-9 ? (maxY - py) / dirY : (dirY < -1e-9 ? (minY - py) / dirY : Infinity);
      var wallT = Math.min(tx, ty);
      // 到库边这一段是否先穿过袋口圆（袋口附近母球会直接掉袋而非反弹）
      for (var k = 0; k < pks.length; k++) {
        var pk = pks[k], pr = (pk.radius || info.PR) * 0.96;
        var pox = pk.x - px, poy = pk.y - py;
        var pproj = pox * dirX + poy * dirY;
        if (pproj <= 0 || pproj > wallT + 0.01) continue;
        var pperp2 = pox * pox + poy * poy - pproj * pproj;
        if (pperp2 >= pr * pr) continue;
        var tp = pproj - Math.sqrt(pr * pr - pperp2);
        if (tp > 0 && tp < bestT) {
          // 母球刚出发就在袋口沿外滑过时若尚未碰到任何球，是否洗袋取决于速度/方向；此处仅标为袋口路径
          return { cuePocketPath: true, firstHit: hitBall ? hitBall.id : null, touchedTarget: hitBall ? hitBall.id === targetId : false };
        }
      }
      if (wallT < bestT) {
        if (seg === (maxBounces || 2)) return { firstHit: null };
        var hx = px + dirX * wallT, hy = py + dirY * wallT;
        // 库边袋口角落缺口：若反弹点太靠近袋口，视作可能落袋
        for (var k2 = 0; k2 < pks.length; k2++) {
          if (hypot(hx - pks[k2].x, hy - pks[k2].y) < info.PR * 1.08) return { cuePocketPath: true };
        }
        px = hx; py = hy;
        if (tx < ty) dirX = -dirX; else dirY = -dirY;
        px += dirX * 1e-4; py += dirY * 1e-4;
        continue;
      }
      if (!hitBall) return { firstHit: null };
      if (hitBall.id !== targetId) return { firstHit: hitBall.id, wrongFirst: true };
      return { firstHit: targetId, touchedTarget: true, hitX: px + dirX * bestT, hitY: py + dirY * bestT };
    }
    return { firstHit: null };
  }

  /* 时间耗尽时的紧急防守：只花极短真实物理试打，挑“首碰合法且不洗袋、不碰进黑八”的轻推。
     除正对薄切外还包含一库折返解球，避免目标球被障碍球挡死时直冲障碍犯规。 */
  /* 用几何预筛扫描直击 + 一库 + 两库折返角度网格，挑出首碰合法目标且路径干净的少量候选，
     再交给真实物理试打验证。短预算下也能精准命中唯一可行的解球线路。 */
  function geometricSafetyPlan(world, info, legal, pos, cueId, budgetMs, deadline) {
    var start = now(), stopAt = Math.min(deadline, start + budgetMs);
    var list = [];
    for (var ti = 0; ti < legal.length; ti++) {
      var t = legal[ti];
      if (isActive(t)) list.push(t);
    }
    if (!list.length || now() >= stopAt) return [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var base = Math.atan2(t.y - pos.y, t.x - pos.x);
      // 全局 0.6° 网格覆盖直击与一库折返，优先短路径/小偏角
      var step = 1 / 300;
      for (var a = -Math.PI; a < Math.PI && now() < stopAt; a += step) {
        var g = traceCueGeometry(world, info, pos, a, cueId, t.id, 1);
        if (!g.touchedTarget || g.cuePocketPath) continue;
        var hitDist = hypot(g.hitX - pos.x, g.hitY - pos.y);
        var dBase = Math.abs(Math.atan2(Math.sin(a - base), Math.cos(a - base)));
        out.push({ angle: a, targetId: t.id, len: hitDist, score: -dBase * 14 - hitDist * 1.2, target: t });
      }
    }
    out.sort(function (x, y) { return y.score - x.score; });
    // 去重：角度接近的只保留代表，让 20~40 次物理试打覆盖尽量多的独立解球方向
    var picked = [];
    for (var k = 0; k < out.length && picked.length < 60; k++) {
      var c = out[k], dup = false;
      for (var j = 0; j < picked.length; j++) {
        if (picked[j].targetId !== c.targetId) continue;
        var da = Math.abs(Math.atan2(Math.sin(c.angle - picked[j].angle), Math.cos(c.angle - picked[j].angle)));
        if (da < 0.05) { dup = true; break; }
      }
      if (!dup) picked.push(c);
    }
    return picked;
  }

  function emergencySafety(world, cueId, info, legal, pos, eightLegal, cuePower, cueSpin, placement, deadline) {
    var start = now();
    var budgetMs = clamp((deadline - start) - 8, 0, 95);
    var stopAt = Math.min(deadline, start + budgetMs);
    if (now() >= stopAt) return null;
    var kP = cuePower > 0 ? cuePower : 1;
    var eightRef = findNumber(world, 8);
    var eightMustSurvive = isActive(eightRef) && !(legal.length === 1 && legal[0].number === 8);
    var R = info.R;
    var geo = geometricSafetyPlan(world, info, legal, pos, cueId, Math.min(20, budgetMs * 0.3), stopAt);
    var pcSafe = physCfg();
    var bestRailSafe = null, bestLegal = null, bestSafe = null;
    // 按候选路径长度反推保证能碰球并吃库的力度（杜绝短力度未吃库或未碰球犯规）
    for (var round = 0; round < 3; round++) {
      for (var gi = 0; gi < geo.length; gi++) {
        if (now() >= stopAt) break;
        var c = geo[gi];
        var basePw = clamp(speedForDistance(c.len + 0.45) / pcSafe.maxShotSpeed, 0.16, 0.54);
        var pw = round === 0 ? basePw : (round === 1 ? basePw * 1.32 : basePw * 0.80);
        pw = clamp(pw, 0.14, 0.62);
        var res = simulate(world, cueId, {
          angle: c.angle, power: clamp(pw * kP, 0.03, 1),
          spinX: 0, spinY: 0, targetId: c.targetId
        }, info, placement, stopAt);
        if (!res || res.cuePotted || (eightMustSurvive && res.eightPotted)) continue;
        var end = res.cueEnd || pos;
        var edge = Math.min(end.x - R, info.W - R - end.x, end.y - R, info.H - R - end.y);
        var score = clamp(1 - edge / 0.3, 0, 1) * 6 - pw * 10;
        var pack = {
          score: score, angle: c.angle, power: pw, spinX: 0, spinY: 0,
          ballId: c.targetId, targetId: c.targetId, pocketIndex: null, confidence: 0.12, plan: 'safety'
        };
        if (res.firstHit === c.targetId && res.railAfterContact) {
          if (!bestRailSafe || score > bestRailSafe.score) bestRailSafe = pack;
        } else if (res.firstHit === c.targetId) {
          if (!bestLegal || score > bestLegal.score) bestLegal = pack;
        } else if (!bestSafe || score > bestSafe.score) {
          bestSafe = pack;
        }
      }
      if (now() >= stopAt) break;
      if (round === 0 && bestRailSafe) break;
    }
    return bestRailSafe || bestLegal || bestSafe;
  }

  function chooseShot(world, opts) {
    var t0 = now();
    opts = opts || {};

    var result = {
      angle: 0, power: 0.35, spinX: 0, spinY: 0,
      ballId: null, pocketIndex: null, confidence: 0,
      plan: 'safety', placement: null
    };

    if (!world || !world.balls) return result;

    var info = tableInfo();
    var difficulty = opts.difficulty || 'normal';
    var prof = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    var cueId = opts.cueBallId || 'cue';
    var cue = findBall(world, cueId);
    var legal = legalTargets(world, opts);

    if (!legal.length) return result;
    if (!cue && !opts.ballInHand) {
      result.ballId = legal[0].id;
      var fb = unit(legal[0].x - info.W * 0.5, legal[0].y - info.H * 0.5);
      result.angle = fb ? Math.atan2(fb.y, fb.x) : 0;
      return result;
    }

    var eightLegal = false;
    for (var ei = 0; ei < legal.length; ei++) if (legal[ei].number === 8) eightLegal = true;

    // 球杆系数：出杆时 power/spin 会被乘上球杆属性，模拟必须用同一套换算
    var cuePower = (opts && opts.cuePower) > 0 ? opts.cuePower : 1;
    var cueSpin = (opts && opts.cueSpin) > 0 ? opts.cueSpin : 1;
    // 运行在网页主线程：尊重调用方的短预算（含 0），任何档位都不突破 300ms 上限。
    var maxTime = typeof opts.maxTimeMs === 'number' && isFinite(opts.maxTimeMs) ? opts.maxTimeMs : 300;
    var hardDeadline = t0 + clamp(maxTime, 0, 300);
    var softBudget = prof.budget || 85;
    // 预留微调与防守保底窗口，防止手机端在初筛阶段把时间耗尽而跳过 refineShot
    var maxSoft = (prof.refine && (hardDeadline - t0) > 120) ? (hardDeadline - t0 - 80) : (hardDeadline - t0);
    var softDeadline = t0 + Math.min(maxSoft, softBudget);
    // 角度/力度微调单独设截止：否则低档位也会把整个 250ms 预算跑满，
    // 出现「陪练比高手还慢」的体感。
    var refineDeadline = prof.refine ? Math.max(softDeadline, hardDeadline - 18) : Math.min(hardDeadline, t0 + Math.round(softBudget * 1.25));

    var rng = makeRng(seedFromWorld(world, opts, prof));
    var cuePosStart = cue ? { x: cue.x, y: cue.y } : { x: info.W * 0.25, y: info.H / 2 };

    // 进攻只从这个出口返回：先加难度误差，再按 Game.shoot 的球杆换算试打，不在验证后改参数。
    function confirmedPot(cand, spinX, spinY, placement) {
      if (now() >= hardDeadline) return null;
      var plan = finishShot({
        angle: cand.angle, power: clamp(cand.power / cuePower, 0.03, 1),
        spinX: clamp((spinX || 0) / cueSpin, -1, 1),
        spinY: clamp(aiSpinY(spinY) / cueSpin, -1, 1),
        ballId: cand.targetId, pocketIndex: cand.pocketIndex,
        confidence: placement ? clamp(cand.quality * prof.conf, 0.05, 0.97)
          : clamp(prof.conf * (1 - 0.25 * cand.cut / Math.PI), 0.03, 0.98),
        plan: 'pot', placement: placement || null
      }, prof, rng);
      var res = simulate(world, cueId, {
        angle: plan.angle, power: clamp(plan.power * cuePower, 0.03, 1),
        spinX: clamp(plan.spinX * cueSpin, -1, 1), spinY: clamp(plan.spinY * cueSpin, -1, 1),
        targetId: plan.ballId
      }, info, placement, hardDeadline);
      return verifiedPot(res, plan.ballId, eightLegal) ? plan : null;
    }

    // 防守候选必须经真实物理试打验证（不洗袋、首碰合法球、非黑八残局不碰进黑八）；
    // 即使时间已经耗尽（如手机高负载导致 chooseSafety 未跑完），也用最后一点余量快速校验几杆轻推，
    // 绝不在袋口球旁盲推 power=0.3 把黑八或母球撞进袋。
    function safetyShot(pos) {
      var safe = now() < hardDeadline - 14
        ? chooseSafety(world, opts, info, legal, pos, cueId, prof, hardDeadline, cuePower, cueSpin, opts.ballInHand ? pos : null)
        : null;
      if (safe) {
        safe.placement = opts.ballInHand ? pos : null;
        safe.power = clamp(safe.power / cuePower, 0.03, 1);
        safe.spinY = 0;
        // 已按真实球杆系数试打验证过的防守杆：不再叠加随机误差，保证执行与试打一致
        return safe;
      }
      var verifiedSafe = emergencySafety(world, cueId, info, legal, pos, eightLegal, cuePower, cueSpin, opts.ballInHand ? pos : null, hardDeadline);
      if (verifiedSafe) {
        verifiedSafe.placement = opts.ballInHand ? pos : null;
        verifiedSafe.power = clamp(verifiedSafe.power / cuePower, 0.03, 1);
        verifiedSafe.spinY = 0;
        return verifiedSafe;
      }
      var balls = activeBalls(world);
      var near = null, nearD = Infinity, clear = false;
      for (var i = 0; i < legal.length; i++) {
        var t = legal[i];
        var d = dist(pos.x, pos.y, t.x, t.y);
        var visible = !pathBlocked(balls, pos.x, pos.y, t.x, t.y, 2 * info.R, ignoreMap([cueId, t.id]));
        if ((visible && !clear) || (visible === clear && d < nearD)) {
          near = t; nearD = d; clear = visible;
        }
      }
      var fbSafe = {
        angle: Math.atan2(near.y - pos.y, near.x - pos.x),
        power: clamp(speedForDistance(nearD + 0.5) / physCfg().maxShotSpeed / cuePower, 0.20, 0.52),
        spinX: 0, spinY: 0,
        ballId: near.id, pocketIndex: null, confidence: 0.08, plan: 'safety',
        placement: opts.ballInHand ? pos : null
      };
      return fbSafe;
    }

    if (opts.isBreak && !opts.ballInHand) {
      var brkOpen = chooseBreakShot(world, info, legal, prof, cueId, cuePower, cueSpin, hardDeadline);
      if (brkOpen) return finishShot(brkOpen, prof, rng);
    }

    /* ---------- 自由球 / 开球违例接手：发球区限制 + 职业开球 + 多摆位优选清台 ---------- */
    if (opts.ballInHand) {
      var tightRack = isTightRack(world, info);
      if (opts.isBreak) {
        var brk = chooseBreakShot(world, info, legal, prof, cueId, cuePower, cueSpin, hardDeadline);
        if (brk) return finishShot(brk, prof, rng);
      }
      var places = findPlacements(world, opts, info, legal, prof, cueId, softDeadline);
      if (opts.kitchenOnly && tightRack && (!places.length || places[0].quality < 0.52)) {
        var brk2 = chooseBreakShot(world, info, legal, prof, cueId, cuePower, cueSpin, hardDeadline);
        if (brk2) return finishShot(brk2, prof, rng);
      }
      var maxTryPl = prof === DIFFICULTY.legend ? Math.min(4, places.length) : Math.min(2, places.length);
      var bestPlPlan = null, bestPlSc = -Infinity;
      var plSpins = prof === DIFFICULTY.legend ? [AI_DEFAULT_SPIN_Y, 0.55, -0.45] : [AI_DEFAULT_SPIN_Y];
      for (var qi = 0; qi < maxTryPl && now() < softDeadline; qi++) {
        var pl = places[qi];
        for (var psi = 0; psi < plSpins.length && now() < softDeadline; psi++) {
          var candPl = Object.assign({}, pl, { power: clamp(Math.max(pl.power, prof === DIFFICULTY.legend ? 0.22 : pl.power), 0.12, 0.85) });
          var placed = confirmedPot(candPl, 0, plSpins[psi], { x: pl.x, y: pl.y });
          if (!placed) continue;
          if (prof !== DIFFICULTY.legend) return placed;
          var plLeft = remainingAfter(legal, pl.targetId);
          var simPl = simulate(world, cueId, {
            angle: placed.angle, power: clamp(placed.power * cuePower, 0.03, 1),
            spinX: 0, spinY: clamp(placed.spinY * cueSpin, -1, 1), targetId: pl.targetId
          }, info, { x: pl.x, y: pl.y }, softDeadline);
          var plPosVal = (simPl && simPl.cueEnd) ? positionValue(simPl.world || world, simPl.cueEnd, plLeft, info, prof, cueId) : 0;
          var scPl = (pl.quality || 0) * 30 + plPosVal * 65 - qi * 2;
          if (scPl > bestPlSc) { bestPlSc = scPl; bestPlPlan = placed; }
          if (plPosVal >= 0.86) break;
        }
        if (bestPlPlan && bestPlSc >= 75) break;
      }
      if (bestPlPlan) return bestPlPlan;
      return safetyShot(fallbackSpot(world, info, !!opts.kitchenOnly) || cuePosStart);
    }

    var cuePos = cuePosStart;
    if (now() >= hardDeadline) return safetyShot(cuePos);

    /* ---------- 候选：每个合法目标球 × 6 袋（宗师档追加翻袋 + 被遮挡折返解球） ---------- */
    var cands = buildCandidates(world, opts, info, legal, prof, cuePos, cueId, eightLegal);
    if (prof.bank && now() < softDeadline && (!cands.length || cands[0].quality < 0.42)) {
      var banks = buildBankCandidates(world, info, legal, prof, cuePos, cueId, eightLegal);
      for (var bki = 0; bki < banks.length; bki++) cands.push(banks[bki]);
    }
    if (prof.kick && now() < softDeadline && (!cands.length || cands[0].quality < 0.35)) {
      var kicks = buildKickCandidates(world, info, legal, prof, cuePos, cueId, eightLegal);
      for (var kci = 0; kci < kicks.length; kci++) cands.push(kicks[kci]);
    }
    if (prof.bank || prof.kick) {
      cands.sort(function (a, b) {
        var aq = (a.cut || 0) > 1.22 ? a.quality * 0.45 : a.quality;
        var bq = (b.cut || 0) > 1.22 ? b.quality * 0.45 : b.quality;
        return bq - aq;
      });
    }

    if (!cands.length) return safetyShot(cuePos);

    var remaining = legal.slice();
    var options = [];
    var simBudget = prof.sims;
    var consider = Math.min(cands.length, prof.consider);
    var hasVerified = false;

    for (var ci = 0; ci < consider && simBudget > 0 && now() < softDeadline; ci++) {
      var cand = cands[ci];
      simBudget--;
      var res = simulate(world, cueId, cand, info, null, hardDeadline);
      if (!res) continue;
      /* 力度微调：非 refine 档，或仅在明显偏短时补试，避免双倍消耗移动端的初筛预算 */
      if (!prof.refine && !res.potted && !res.cuePotted && cand.quality >= 0.30 &&
        ci < 3 && simBudget > 0 && now() < softDeadline - 6) {
        var retry = Object.assign({}, cand, { power: clamp(cand.power * 1.35, 0.08, 1) });
        simBudget--;
        var sim2 = simulate(world, cueId, retry, info, null, hardDeadline);
        if (verifiedPot(sim2, retry.targetId, eightLegal)) { res = sim2; cand = retry; }
      }
      var isPotOk = verifiedPot(res, cand.targetId, eightLegal);
      if (isPotOk) hasVerified = true;
      var afterRemaining = remainingAfter(remaining, cand.targetId);
      var posVal = (isPotOk || now() - t0 < 80)
        ? positionValue(res.world, res.cueEnd, afterRemaining, info, prof, cueId)
        : 0;
      var oppVal = 0;
      if (prof.twoPly && (isPotOk || now() - t0 < 80)) {
        var oppT = opponentTargetIds(res.world, opts, cueId);
        if (oppT.length) oppVal = bestNextPot(res.world, res.cueEnd, oppT, info, prof, cueId);
      }
      var score = scoreCandidate(cand, res, posVal, prof, oppVal);
      options.push({ cand: cand, res: res, score: score, pos: posVal, opp: oppVal });
      if (prof.refine && ((hasVerified && ci >= 5 && (now() - t0) > 125) ||
        (!hasVerified && ci >= 8 && (now() - t0) > 145))) {
        break;
      }
    }

    if (!options.length) return safetyShot(cuePos);

    options.sort(function (a, b) { return b.score - a.score; });
    var best = options[0];

    /* 高手档：对最优候选做真实物理微调（角度 + 力度），把“差一点”变成“正好进”。
       几何瞄准存在 0.2~0.5° 系统偏差，这一步就是职业选手的练球修正。 */
    if (prof.refine && now() < hardDeadline - 25) {
      // 只对“几何上值得打”的前几个候选做微调，且优先救回那些模拟差一点没进的球
      // 顺序：① 已模拟进球的候选直接用；② 常规微调救回"差一点"的；
      // ③ 全部没进时用宽网格强制命中——高手不能放着能瞄的球改打安全球。
      var pool = options.slice();
      if (!hasVerified) {
        pool.sort(function (a, b) {
          var qa = (a.cand.quality || 0) - (a.res && a.res.cuePotted ? 0.15 : 0);
          var qb = (b.cand.quality || 0) - (b.res && b.res.cuePotted ? 0.15 : 0);
          return qb - qa;
        });
      }
      pool = pool.slice(0, 4);
      var picked = null;
      var bestPickedScore = -Infinity;
      var multiPick = (prof === DIFFICULTY.legend && !eightLegal && remaining.length > 1);
      var minRegQ = eightLegal ? 0.16 : 0.22;
      var minAggQ = eightLegal ? 0.10 : 0.16;
      var checkedGood = 0;
      for (var qi2 = 0; qi2 < pool.length; qi2++) {
        if (now() > hardDeadline - 22) break;
        var opt = pool[qi2];
        var candOpt = null;
        if (verifiedPot(opt.res, opt.cand.targetId, eightLegal)) {
          candOpt = opt;
        } else if ((opt.cand.quality || 0) >= minRegQ) {
          var tuned2 = refineShot(world, cueId, opt.cand, info, prof, refineDeadline, remaining, false);
          if (tuned2) {
            candOpt = {
              cand: Object.assign({}, opt.cand, { angle: tuned2.angle, power: tuned2.power }),
              res: tuned2.res, pos: tuned2.pos, opp: opt.opp || 0, tuned: tuned2.hits
            };
          }
        }
        if (!candOpt) continue;
        if (!multiPick) { picked = candOpt; break; }
        var pVal = candOpt.pos != null ? candOpt.pos : positionValue(candOpt.res.world || world, candOpt.res.cueEnd, remainingAfter(remaining, candOpt.cand.targetId), info, prof, cueId);
        candOpt.pos = pVal;
        var totalSc = scoreCandidate(candOpt.cand, candOpt.res, pVal, prof, candOpt.opp || 0);
        if (totalSc > bestPickedScore) { bestPickedScore = totalSc; picked = candOpt; }
        checkedGood++;
        // 若首选本身走位已经良好（pos >= 0.62）则直接锁定高命中首选；仅当首选走位受阻时才继续比较备选清台路线
        if (pVal >= 0.62 || checkedGood >= 3) break;
      }
      if (!picked && prof.aggressive) {
        for (var fi2 = 0; fi2 < Math.min(3, pool.length); fi2++) {
          if (now() > hardDeadline - 25) break;
          var fopt = pool[fi2];
          if ((fopt.cand.quality || 0) < minAggQ) continue;
          var forced = refineShot(world, cueId, fopt.cand, info, prof, refineDeadline, remaining, true);
          if (forced) {
            picked = fopt;
            picked.cand = Object.assign({}, fopt.cand, { angle: forced.angle, power: forced.power });
            picked.res = forced.res; picked.pos = forced.pos; picked.tuned = forced.hits;
            break;
          }
        }
      }
      if (picked) best = picked;
    }

    if (!verifiedPot(best.res, best.cand.targetId, eightLegal)) return safetyShot(cuePos);

    /* ---------- 走位微调：normal / hard / legend 尝试不同高低杆与加塞（传奇额外支持加力拉/推杆走位） ---------- */
    if (prof.spin && prof.spinTries > 0 && now() < Math.min(softDeadline + 25, hardDeadline)) {
      var remaining2 = remainingAfter(remaining, best.cand.targetId);
      if (remaining2.length) {
        var bestPos = best.pos;
        var spins = prof.spinTries >= 7
          ? [
              { x: 0, y: 0.45 }, { x: 0, y: -0.45 }, { x: 0, y: 0.85 }, { x: 0, y: -0.85 },
              { x: -0.65, y: 0 }, { x: 0.65, y: 0 },
              { x: -0.55, y: 0.60 }, { x: 0.55, y: 0.60 },
              { x: -0.55, y: -0.60 }, { x: 0.55, y: -0.60 }
            ]
          : (prof.spinTries >= 5
            ? [
                { x: 0, y: 0.45 }, { x: 0, y: -0.45 }, { x: 0, y: 0.75 }, { x: 0, y: -0.75 }, { x: 0, y: 0.95 }
              ]
            : (prof.spinTries >= 3
              ? [{ x: 0, y: 0.45 }, { x: 0, y: -0.45 }, { x: 0, y: 0.75 }]
              : [{ x: 0, y: 0.45 }, { x: 0, y: -0.45 }]));
        for (var si = 0; si < spins.length; si++) {
          if (now() > hardDeadline - 15) break;
          var spShot = {
            angle: best.cand.angle, power: best.cand.power,
            spinX: spins[si].x, spinY: spins[si].y, targetId: best.cand.targetId
          };
          var spRes = simulate(world, cueId, spShot, info, null, hardDeadline);
          if (!verifiedPot(spRes, best.cand.targetId, eightLegal)) continue;
          var spPos = positionValue(spRes.world, spRes.cueEnd, remaining2, info, prof, cueId);
          if (spPos > bestPos + (prof.spinGain || 0.06)) {
            bestPos = spPos;
            best.spinX = spins[si].x;
            best.spinY = spins[si].y;
            best.spinPower = best.cand.power;
          }
        }
        // 若标准力度走位仍不够理想（pos < 0.55）或基础力度偏小（< 0.24），传奇再尝试加力推/拉杆走位
        if (prof === DIFFICULTY.legend && (bestPos < 0.55 || best.cand.power < 0.24) && best.cand.power < 0.46) {
          var boostSpins = [{ x: 0, y: -0.75 }, { x: 0, y: 0.75 }, { x: 0, y: -0.45 }];
          var boostPw = clamp(best.cand.power * 1.28, 0.22, 0.74);
          for (var bsi = 0; bsi < boostSpins.length; bsi++) {
            if (now() > hardDeadline - 15) break;
            var bShot = {
              angle: best.cand.angle, power: boostPw,
              spinX: boostSpins[bsi].x, spinY: boostSpins[bsi].y, targetId: best.cand.targetId
            };
            var bRes = simulate(world, cueId, bShot, info, null, hardDeadline);
            if (!verifiedPot(bRes, best.cand.targetId, eightLegal)) continue;
            var bPos = positionValue(bRes.world, bRes.cueEnd, remaining2, info, prof, cueId);
            if (bPos > bestPos + (prof.spinGain || 0.06)) {
              bestPos = bPos;
              best.spinX = boostSpins[bsi].x;
              best.spinY = boostSpins[bsi].y;
              best.spinPower = boostPw;
            }
          }
        }
      }
    }

    // 未选走位杆法时用默认轻高杆；传奇纯侧旋的显式 spinY=0 不能被默认值覆盖。
    var c = best.spinPower != null ? Object.assign({}, best.cand, { power: best.spinPower }) : best.cand;
    var plan = confirmedPot(c, best.spinX, best.spinY, null);
    if (!plan && best.spinY != null) plan = confirmedPot(best.cand, 0, AI_DEFAULT_SPIN_Y, null);
    if (!plan && prof.verify && now() < refineDeadline - 10) {
      var lastTry = refineShot(world, cueId, best.cand, info, prof, refineDeadline, remaining, !!prof.aggressive);
      if (lastTry) {
        var tuned = Object.assign({}, best.cand, { angle: lastTry.angle, power: lastTry.power });
        plan = confirmedPot(tuned, 0, AI_DEFAULT_SPIN_Y, null);
      }
    }
    return plan || safetyShot(cuePos);
  }

  function scoreCandidate(cand, res, posVal, prof, oppVal) {
    var potted = verifiedPot(res, cand.targetId, cand.eightLegal);
    var score = potted ? 100 : -22;
    // 球好不好打必须主导：直线/近距离/低切角大幅加分
    score += cand.quality * 42;
    score -= cand.cut * 9;
    if (potted) score += 18 * (1 - cand.cut / Math.max(0.2, prof.maxCut));
    if (res.cuePotted) score -= 165;
    if (res.eightPotted) score += cand.eightLegal ? 140 : -300;
    if (res.firstHit && res.firstHit !== cand.targetId) score -= 60;
    // 走位是次级收益：封顶后最多相当于 +26 分，无法压过“好打的球”
    score += Math.min(prof.position * 46, 34) * (potted ? posVal : 0.2 * posVal);
    // 两拍（仅高手档）：主要用来挑安全球——不进球的杆法尽量别把好打的位置留给对手。
    // 进球本身价值最高，所以对进球杆只做很轻的修正，避免“为了走位而不进球”。
    if (prof.twoPly && oppVal) score -= prof.twoPly * (potted ? 8 : 42) * oppVal;
    if (prof === DIFFICULTY.legend) score -= Math.max(0, cand.power - 0.65) * 3;
    else score -= cand.power * 2.5;
    return score;
  }

  /* 加入难度误差（easy 角度/力度误差更大），返回合法范围 */
  function finishShot(result, prof, rng) {
    var direct = result.plan === 'pot' && Math.abs(result.cut || 0) < 0.035;
    var angleErr = (direct && prof.aggressive) ? 0 : prof.angleErr * (1.2 - 0.4 * (result.confidence || 0));
    var angle = result.angle + (rng() * 2 - 1) * angleErr;
    var power = result.power * (1 + (rng() * 2 - 1) * prof.powerErr);
    result.angle = angle;
    result.power = clamp(power, 0.06, 1);
    result.spinX = clamp(result.spinX || 0, -1, 1);
    result.spinY = clamp(result.spinY || 0, -1, 1);
    if (result.plan !== 'pot') result.confidence = clamp(result.confidence, 0.02, 0.35);
    result.confidence = clamp(result.confidence, 0.02, 0.98);
    return result;
  }

  /* ============================ 调试 / 测试辅助 ============================ */

  /* 只做几何分析，不做试打；不修改 world */
  function analyze(world, opts) {
    opts = opts || {};
    var info = tableInfo();
    var prof = DIFFICULTY[opts.difficulty] || DIFFICULTY.normal;
    var cueId = opts.cueBallId || 'cue';
    var legal = legalTargets(world, opts);
    var eightLegal = false;
    for (var i = 0; i < legal.length; i++) if (legal[i].number === 8) eightLegal = true;
    var cue = findBall(world, cueId);
    var cuePos = cue ? { x: cue.x, y: cue.y } : { x: info.W * 0.25, y: info.H / 2 };
    var placements = [];
    if (opts.ballInHand) {
      placements = findPlacements(world, opts, info, legal, prof, cueId);
      if (placements.length) cuePos = { x: placements[0].x, y: placements[0].y };
    }
    var cands = buildCandidates(world, opts, info, legal, prof, cuePos, cueId, eightLegal);
    var summary = [];
    for (var c = 0; c < cands.length; c++) {
      var cd = cands[c];
      summary.push({
        targetId: cd.targetId,
        pocketIndex: cd.pocketIndex,
        cutDeg: Math.round(cd.cut * 180 / Math.PI),
        dcg: Math.round(cd.dcg * 1000) / 1000,
        dtp: Math.round(cd.dtp * 1000) / 1000,
        quality: Math.round(cd.quality * 1000) / 1000,
        power: Math.round(cd.power * 1000) / 1000,
        angle: Math.round(cd.angle * 1000000) / 1000000
      });
    }
    return {
      legal: legal.map(function (b) { return b.id; }),
      cuePos: cuePos,
      candidates: summary,
      placements: placements.slice(0, 3).map(function (p) {
        return { x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, targetId: p.targetId, quality: Math.round(p.quality * 1000) / 1000 };
      }),
      table: { W: info.W, H: info.H, R: info.R, PR: info.PR }
    };
  }

  Pool.AI = {
    version: '1.1.0',
    chooseShot: chooseShot,
    analyze: analyze,
    difficulty: DIFFICULTY
  };
})();