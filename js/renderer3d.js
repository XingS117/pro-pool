/* 一杆入袋 · Three.js WebGL 3D 渲染引擎（P0+P1：3D 球台/袋口/库边/滚球 + 10 支 3D 球杆建模与出杆动画）
 * 与 Pool.Renderer（2D 瞄准辅助线与 HUD 叠层）双画布叠加协作，可随时零成本回退经典 2D。 */
(function () {
  'use strict';

  var Pool = (window.Pool = window.Pool || {});
  var THREE = window.__THREE_POOL__ || (typeof __THREE_POOL__ !== 'undefined' ? __THREE_POOL__ : null);
  if (THREE && !window.__THREE_POOL__) window.__THREE_POOL__ = THREE;

  var TW = 2.54, TH = 1.27, FR = 0.028575, FP = 0.052;
  var RAIL_TOP_Z = 0.044;
  var CUSH_H = 0.036;
  var POCKET_DROP_Z = -0.092;
  var TAU = Math.PI * 2;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function seededRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function makeCanvasTex(w, h, drawFn, repeatX, repeatY) {
    var cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    var ctx = cv.getContext('2d');
    drawFn(ctx, w, h);
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    if (repeatX || repeatY) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    tex.needsUpdate = true;
    return tex;
  }

  /* ---------- 程序化纹理生成（零外部图片依赖） ---------- */
  function createClothTexture() {
    return makeCanvasTex(512, 256, function (g, w, h) {
      var base = g.createLinearGradient(0, 0, w * 0.4, h);
      base.addColorStop(0, '#2d9b4d');
      base.addColorStop(0.5, '#258744');
      base.addColorStop(1, '#1b6d35');
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);

      // 精纺台呢交叉微织纹
      var rng = seededRng(0x51a7c3);
      var i;
      g.fillStyle = 'rgba(255,255,255,0.025)';
      for (i = 0; i < 1600; i++) {
        g.fillRect((rng() * w) | 0, (rng() * h) | 0, 2, 1);
      }
      g.fillStyle = 'rgba(0,0,0,0.045)';
      for (i = 0; i < 1600; i++) {
        g.fillRect((rng() * w) | 0, (rng() * h) | 0, 1, 2);
      }

      // 顶灯照射中心微暖亮区与四周暗角
      var spot = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.08, w * 0.5, h * 0.5, w * 0.62);
      spot.addColorStop(0, 'rgba(235,255,228,0.14)');
      spot.addColorStop(0.55, 'rgba(180,235,198,0.04)');
      spot.addColorStop(1, 'rgba(6,24,12,0.28)');
      g.fillStyle = spot;
      g.fillRect(0, 0, w, h);

      // 开球线（仅弱暗灰细线，保持比赛级质感）
      g.strokeStyle = 'rgba(230,248,232,0.14)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(w * 0.25, 0);
      g.lineTo(w * 0.25, h);
      g.stroke();
      g.beginPath();
      g.arc(w * 0.25, h * 0.5, 3, 0, TAU);
      g.arc(w * 0.75, h * 0.5, 3, 0, TAU);
      g.fillStyle = 'rgba(230,248,232,0.20)';
      g.fill();
    });
  }

  function createWoodTexture() {
    return makeCanvasTex(512, 256, function (g, w, h) {
      var bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#8d6139');
      bg.addColorStop(0.35, '#724b2a');
      bg.addColorStop(0.7, '#58371c');
      bg.addColorStop(1, '#3d2511');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);

      var rng = seededRng(0x9e3779b9);
      var i, x;
      for (i = 0; i < 48; i++) {
        var bx = rng() * w, by = rng() * h, br = 8 + rng() * 34;
        var gr = g.createRadialGradient(bx, by, 0, bx, by, br);
        var light = rng() < 0.42;
        gr.addColorStop(0, light ? 'rgba(222,180,126,0.14)' : 'rgba(24,11,4,0.22)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(bx - br, by - br, br * 2, br * 2);
      }
      for (i = 0; i < 80; i++) {
        var yy = rng() * h, amp = 1.5 + rng() * 5.5, ph = rng() * TAU;
        g.beginPath();
        for (x = -12; x <= w + 12; x += 24) {
          var py = yy + Math.sin(x * 0.02 + ph) * amp + Math.sin(x * 0.05 + ph * 1.4) * amp * 0.3;
          if (x === -12) g.moveTo(x, py); else g.lineTo(x, py);
        }
        g.strokeStyle = rng() < 0.55 ? 'rgba(18,8,2,0.34)' : 'rgba(196,144,92,0.16)';
        g.lineWidth = 0.7 + rng() * 1.2;
        g.stroke();
      }
    });
  }

  function createLeatherTexture() {
    return makeCanvasTex(128, 64, function (g, w, h) {
      g.fillStyle = '#120e0b';
      g.fillRect(0, 0, w, h);
      var rng = seededRng(0x3a2f11);
      for (var i = 0; i < 600; i++) {
        g.fillStyle = rng() < 0.5 ? 'rgba(255,220,180,0.045)' : 'rgba(0,0,0,0.38)';
        g.fillRect((rng() * w) | 0, (rng() * h) | 0, 2, 2);
      }
    });
  }

  function createFloorTexture() {
    return makeCanvasTex(256, 256, function (g, w, h) {
      var bg = g.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.45, w * 0.58);
      bg.addColorStop(0, '#1c1510');
      bg.addColorStop(0.55, '#100c09');
      bg.addColorStop(1, '#060504');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    });
  }

  function createContactShadowTexture() {
    return makeCanvasTex(128, 128, function (g, w, h) {
      var gr = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.06, w * 0.5, h * 0.5, w * 0.48);
      gr.addColorStop(0, 'rgba(0,0,0,0.68)');
      gr.addColorStop(0.45, 'rgba(0,0,0,0.34)');
      gr.addColorStop(0.8, 'rgba(0,0,0,0.08)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
    });
  }

  function createCueShadowTexture() {
    return makeCanvasTex(256, 64, function (g, w, h) {
      // 从前端皮头（清晰窄投影）到后端把尾（柔和弥散投影）的软阴影带
      g.clearRect(0, 0, w, h);
      for (var x = 0; x < w; x++) {
        var t = x / (w - 1);
        var halfH = (0.14 + 0.34 * Math.pow(t, 0.85)) * h;
        var alpha = (0.68 - 0.30 * t) * Math.sin(Math.min(1, t * 28) * Math.PI * 0.5) * Math.sin(Math.min(1, (1 - t) * 18) * Math.PI * 0.5);
        var gr = g.createLinearGradient(0, h * 0.5 - halfH, 0, h * 0.5 + halfH);
        gr.addColorStop(0, 'rgba(0,0,0,0)');
        gr.addColorStop(0.32, 'rgba(0,0,0,' + (alpha * 0.45).toFixed(3) + ')');
        gr.addColorStop(0.5, 'rgba(0,0,0,' + alpha.toFixed(3) + ')');
        gr.addColorStop(0.68, 'rgba(0,0,0,' + (alpha * 0.45).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x, 0, 1, h);
      }
    });
  }

  function createBallTexture(num, kind, color) {
    return makeCanvasTex(512, 256, function (g, w, h) {
      var ivory = '#fffdf5';
      if (num === 0 || kind === 'cue') {
        g.fillStyle = '#fffef8';
        g.fillRect(0, 0, w, h);
        // 专业练习母球 6 点红色标记（高饱和正红，旋转极易辨识）
        var spots = [
          [0.25, 0.5], [0.75, 0.5], [0.0, 0.5], [0.5, 0.5],
          [0.25, 0.16], [0.25, 0.84]
        ];
        g.fillStyle = '#cf241c';
        for (var i = 0; i < spots.length; i++) {
          var sx = spots[i][0] * w, sy = spots[i][1] * h;
          var lat = (spots[i][1] - 0.5) * Math.PI;
          var rx = 10 / Math.max(0.38, Math.cos(lat));
          g.beginPath();
          g.ellipse(sx, sy, rx, 10, 0, 0, TAU);
          g.fill();
          if (sx < rx) {
            g.beginPath();
            g.ellipse(sx + w, sy, rx, 10, 0, 0, TAU);
            g.fill();
          }
        }
        return;
      }

      if (kind === 'stripe') {
        g.fillStyle = ivory;
        g.fillRect(0, 0, w, h);
        g.fillStyle = color;
        g.fillRect(0, h * 0.245, w, h * 0.51);
      } else {
        g.fillStyle = color;
        g.fillRect(0, 0, w, h);
      }
    });
  }

  function drawMedallionCanvas(cv, num, size) {
    if (cv.width !== size || cv.height !== size) {
      cv.width = size;
      cv.height = size;
    }
    var g = cv.getContext('2d');
    g.clearRect(0, 0, size, size);
    var c = size * 0.5;
    var discR = size * 0.468;
    g.beginPath();
    g.arc(c, c, discR, 0, TAU);
    g.fillStyle = '#ffffff';
    g.fill();
    g.strokeStyle = 'rgba(10,8,4,0.38)';
    g.lineWidth = Math.max(0.7, discR * 0.055);
    g.stroke();

    var txt = String(num);
    var fs = discR * (txt.length > 1 ? 1.36 : 1.78);
    g.font = '800 ' + fs.toFixed(2) + 'px Arial, "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var tw = g.measureText(txt).width;
    if (tw > discR * 1.76) {
      fs *= (discR * 1.76) / tw;
      g.font = '800 ' + fs.toFixed(2) + 'px Arial, "Segoe UI", sans-serif';
    }
    g.fillStyle = '#050505';
    g.fillText(txt, c, c + discR * 0.05);
  }

  function createMedallionTexture(num, pxSize) {
    var cv = document.createElement('canvas');
    drawMedallionCanvas(cv, num, pxSize || 36);
    var tex = new THREE.CanvasTexture(cv);
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return { tex: tex, canvas: cv };
  }

  function createSphericalCapGeo(sphereR, capR, rings, segs) {
    var rSurf = sphereR * 1.0022;
    var pos = [], nrm = [], uvs = [], idx = [];
    pos.push(0, 0, rSurf);
    nrm.push(0, 0, 1);
    uvs.push(0.5, 0.5);

    var ri, j;
    for (ri = 1; ri <= rings; ri++) {
      var rad = capR * (ri / rings);
      for (j = 0; j < segs; j++) {
        var ang = (j / segs) * TAU;
        var x = Math.cos(ang) * rad;
        var y = Math.sin(ang) * rad;
        var z0 = Math.sqrt(Math.max(0.00001, sphereR * sphereR - x * x - y * y));
        var nx = x / sphereR, ny = y / sphereR, nz = z0 / sphereR;
        pos.push(nx * rSurf, ny * rSurf, nz * rSurf);
        nrm.push(nx, ny, nz);
        uvs.push(0.5 + x / (2 * capR), 0.5 - y / (2 * capR));
      }
    }

    for (j = 0; j < segs; j++) {
      var n = (j + 1) % segs;
      idx.push(0, 1 + j, 1 + n);
    }
    for (ri = 1; ri < rings; ri++) {
      var base0 = 1 + (ri - 1) * segs;
      var base1 = 1 + ri * segs;
      for (j = 0; j < segs; j++) {
        var nj = (j + 1) % segs;
        idx.push(base0 + j, base1 + j, base1 + nj);
        idx.push(base0 + j, base1 + nj, base0 + nj);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    return geo;
  }

  /* ---------- 平面 XY 归一化顶面 UV 投影 ---------- */
  function assignPlanarUV(geo, minX, minY, spanX, spanY) {
    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    if (!pos || !uv) return;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i);
      uv.setXY(i, (x - minX) / spanX, (y - minY) / spanY);
    }
    uv.needsUpdate = true;
  }

  /* ---------- 3D 曲线变半径管体（星辉双螺旋 / 神龙盘身） ---------- */
  function createCurveTubeGeo(points, radii, radialSegs) {
    var nPts = points.length;
    var segs = radialSegs || 8;
    var stride = segs + 1;
    var pos = [], nrm = [], uvs = [], idx = [];
    var tan = [], normals = [], binormals = [];
    var i, j;

    for (i = 0; i < nPts; i++) {
      var pPrev = points[Math.max(0, i - 1)];
      var pNext = points[Math.min(nPts - 1, i + 1)];
      var t = new THREE.Vector3().subVectors(pNext, pPrev);
      if (t.lengthSq() < 1e-10) t.set(1, 0, 0);
      else t.normalize();
      tan.push(t);
    }

    var n0 = new THREE.Vector3(0, 0, 1);
    if (Math.abs(tan[0].dot(n0)) > 0.9) n0.set(0, 1, 0);
    n0.addScaledVector(tan[0], -n0.dot(tan[0])).normalize();
    var b0 = new THREE.Vector3().crossVectors(tan[0], n0).normalize();
    normals.push(n0);
    binormals.push(b0);

    var qRot = new THREE.Quaternion();
    for (i = 1; i < nPts; i++) {
      qRot.setFromUnitVectors(tan[i - 1], tan[i]);
      var ni = normals[i - 1].clone().applyQuaternion(qRot).normalize();
      ni.addScaledVector(tan[i], -ni.dot(tan[i])).normalize();
      var bi = new THREE.Vector3().crossVectors(tan[i], ni).normalize();
      normals.push(ni);
      binormals.push(bi);
    }

    var vTmp = new THREE.Vector3();
    for (i = 0; i < nPts; i++) {
      var p = points[i];
      var r = Math.max(0.0005, typeof radii === 'number' ? radii : radii[i]);
      var uCoord = i / Math.max(1, nPts - 1);
      for (j = 0; j <= segs; j++) {
        var ang = (j / segs) * TAU;
        var ca = Math.cos(ang), sa = Math.sin(ang);
        vTmp.set(0, 0, 0)
          .addScaledVector(normals[i], ca)
          .addScaledVector(binormals[i], sa);
        nrm.push(vTmp.x, vTmp.y, vTmp.z);
        pos.push(p.x + vTmp.x * r, p.y + vTmp.y * r, p.z + vTmp.z * r);
        uvs.push(uCoord, j / segs);
      }
    }

    for (i = 0; i < nPts - 1; i++) {
      var r0 = i * stride, r1 = (i + 1) * stride;
      for (j = 0; j < segs; j++) {
        idx.push(r0 + j, r1 + j, r1 + j + 1);
        idx.push(r0 + j, r1 + j + 1, r0 + j + 1);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    return geo;
  }

  /* ---------- 10 支球杆程序化表面纹理 ---------- */
  function createCuePatternTex(kind) {
    if (kind === 'oakWood' || kind === 'mapleWood') {
      var isMaple = kind === 'mapleWood';
      return makeCanvasTex(256, 128, function (g, w, h) {
        var bg = g.createLinearGradient(0, 0, w, 0);
        bg.addColorStop(0, isMaple ? '#f0d6ae' : '#e0c298');
        bg.addColorStop(0.5, isMaple ? '#e4c291' : '#d2b080');
        bg.addColorStop(1, isMaple ? '#d3a870' : '#be9766');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        var rng = seededRng(isMaple ? 0x41a2b : 0x77b13);
        for (var i = 0; i < 42; i++) {
          var yy = (i / 42) * h;
          g.beginPath();
          g.moveTo(0, yy);
          for (var x = 16; x <= w; x += 16) {
            g.lineTo(x, yy + Math.sin(x * 0.04 + i) * 2.1);
          }
          g.strokeStyle = i % 2 === 0 ? 'rgba(90,46,16,0.16)' : 'rgba(255,244,218,0.14)';
          g.lineWidth = 0.8 + rng() * 1.1;
          g.stroke();
        }
      }, 2, 1);
    }
    if (kind === 'carbonWeave') {
      return makeCanvasTex(128, 128, function (g, w, h) {
        g.fillStyle = '#252a32';
        g.fillRect(0, 0, w, h);
        var step = 16;
        for (var y = 0; y < h; y += step) {
          for (var x = 0; x < w; x += step) {
            var alt = (((x + y) / step) | 0) % 2 === 0;
            g.fillStyle = alt ? '#363d48' : '#1b1f25';
            g.fillRect(x, y, step - 1, step - 1);
            g.fillStyle = alt ? 'rgba(180,204,230,0.08)' : 'rgba(0,0,0,0.18)';
            g.fillRect(x + 2, y + 2, step - 5, 3);
          }
        }
      }, 6, 3);
    }
    if (kind === 'goldHelixWrap') {
      return makeCanvasTex(256, 128, function (g, w, h) {
        g.fillStyle = '#111013';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#eec858';
        g.lineWidth = 9;
        for (var x = -h; x < w + h; x += 64) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x + h, h);
          g.stroke();
        }
        g.strokeStyle = 'rgba(255,242,188,0.45)';
        g.lineWidth = 2;
        for (var x2 = -h - 4; x2 < w + h; x2 += 64) {
          g.beginPath();
          g.moveTo(x2, 0);
          g.lineTo(x2 + h, h);
          g.stroke();
        }
      }, 3, 1);
    }
    if (kind === 'linenBrown' || kind === 'crimsonWrap' || kind === 'emeraldGrip') {
      var cA = kind === 'crimsonWrap' ? '#9e1915' : (kind === 'emeraldGrip' ? '#174f2f' : '#3a2116');
      var cB = kind === 'crimsonWrap' ? '#68100d' : (kind === 'emeraldGrip' ? '#0d2e1b' : '#24130c');
      return makeCanvasTex(128, 128, function (g, w, h) {
        g.fillStyle = cA;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = cB;
        g.lineWidth = kind === 'emeraldGrip' ? 3 : 2;
        var sp = kind === 'emeraldGrip' ? 14 : 6;
        for (var x = -h; x < w + h; x += sp) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x + (kind === 'emeraldGrip' ? h * 0.5 : 4), h);
          g.stroke();
        }
      }, 4, 2);
    }
    // dragonScale
    return makeCanvasTex(128, 128, function (g, w, h) {
      g.fillStyle = '#4e555c';
      g.fillRect(0, 0, w, h);
      var sp = 16;
      for (var r = 0; r < h / sp + 1; r++) {
        for (var c = 0; c < w / sp + 1; c++) {
          var cx = c * sp + (r % 2) * (sp * 0.5);
          var cy = r * sp;
          g.beginPath();
          g.arc(cx, cy, sp * 0.58, 0, TAU);
          g.fillStyle = ((c + r) % 3 === 0) ? '#7a6f52' : '#5e656d';
          g.fill();
          g.lineWidth = 1.6;
          g.strokeStyle = '#1b1d20';
          g.stroke();
        }
      }
    }, 6, 2);
  }

  /* ---------- 主类 Pool.Renderer3D ---------- */
  function Renderer3D(glCanvas, ownerRenderer, opts) {
    this.canvas = glCanvas;
    this.owner = ownerRenderer || null;
    this._glContext = (opts && opts.context) || (ownerRenderer && ownerRenderer._glContext3d) || null;
    this._overlayCanvas = (opts && opts.overlayCanvas) || (ownerRenderer && ownerRenderer.overlayCanvas) || null;
    this._uiTex = null;
    this._uiScene = null;
    this._uiCam = null;
    this._sceneDirty = true;
    this._lastComp3d = null;
    this.active = false;
    this.failed = false;
    this.tiltDeg = 0; // 0 = 精准垂直立体俯视；10 = 倾斜立体视角
    this._curTiltDeg = 0;
    this._renderedOnce = false;
    this._camMotionEnabled = true;
    this._camPanX = 0;
    this._camPanY = 0;
    this._camExtraTilt = 0;
    this._camZoom = 0;
    this._camImpulseZoom = 0;
    this._camImpulseT = 0;
    this._qualityTier = 'high';
    this._dprCap = 2;
    this._keyLight = null;
    this._forcePerfWatch = false;
    this._lastActiveTs = 0;
    this._lastCamTs = 0;
    this._perf = {
      avgFrameMs: 16.7,
      avgDrawMs: 1.5,
      fps: 60,
      framesRendered: 0,
      activeSampleFrames: 0,
      slowWindowSec: 0,
      fallbackReason: null,
      isSoftwareGL: false,
      gpuRenderer: '',
      autoAdjusted: false
    };
    this._onAutoFallback = (ownerRenderer && ownerRenderer.on3dAutoFallback) || null;
    this._onPerfAdjust = (ownerRenderer && ownerRenderer.on3dPerfAdjust) || null;
    this._onContextRestored = (ownerRenderer && ownerRenderer.on3dContextRestored) || null;

    this.cssW = 1;
    this.cssH = 1;
    this.dpr = 1;
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.portraitRotate = 0;
    this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    this._tableW = TW;
    this._tableH = TH;
    this._frame = 0.145;
    this._cush = 0.05;
    this._ballR = FR;
    this._pocketR = FP;

    this._balls = {};
    this._ballSpin = {};
    this._pocketDrops = [];
    this._pockets = [];
    this._cueModels = {};
    this._cueTexCache = {};
    this._activeCueId = '';
    this._cueRoot = null;
    this._cuePivot = null;
    this._cueAnim = null;
    this._lastAimPose = null;
    this._lastCueSig = '';
    this._portraitClipPlanes = null;
    this._lastClipRot = null;
    this._textures = [];
    this._materials = [];
    this._geometries = [];
    this._tableTextures = [];
    this._tableMaterials = [];
    this._tableGeometries = [];
    this._builtFrame = 0;
    this._envRT = null;
    this._dirtyFrames = 4;
    this._lastBallSig = '';
    this._lastMenuTs = 0;
    this._lastIsMenu = false;
    this._vTmp = null;
    this._vRay = null;
    this._planeBall = null;
    this._qTmp = null;
    this._axTmp = null;

    if (!THREE || !glCanvas) {
      this.failed = true;
      this._perf.fallbackReason = 'webgl_unsupported';
      return;
    }

    try {
      this._initEngine();
      this.active = true;
    } catch (e) {
      this.failed = true;
      this.active = false;
      this._perf.fallbackReason = 'webgl_unsupported';
    }
  }

  Renderer3D.prototype._track = function (tex, mat, geo) {
    if (tex) this._textures.push(tex);
    if (mat) this._materials.push(mat);
    if (geo) this._geometries.push(geo);
  };

  Renderer3D.prototype._trackTable = function (tex, mat, geo) {
    if (tex) this._tableTextures.push(tex);
    if (mat) this._tableMaterials.push(mat);
    if (geo) this._tableGeometries.push(geo);
  };

  Renderer3D.prototype._clearTableGroup = function () {
    if (this.tableGroup && this.scene) {
      this.scene.remove(this.tableGroup);
      this.tableGroup = null;
    }
    var i;
    for (i = 0; i < this._tableTextures.length; i++) this._tableTextures[i].dispose();
    for (i = 0; i < this._tableMaterials.length; i++) this._tableMaterials[i].dispose();
    for (i = 0; i < this._tableGeometries.length; i++) this._tableGeometries[i].dispose();
    this._tableTextures = [];
    this._tableMaterials = [];
    this._tableGeometries = [];
  };

  Renderer3D.prototype._initEngine = function () {
    var owner = this.owner;
    if (owner && owner.table) {
      this._tableW = owner.table.width || TW;
      this._tableH = owner.table.height || TH;
      this._ballR = owner.ballRadius || FR;
      this._pocketR = owner.pocketRadius || FP;
    }
    var initPortrait = !!(owner && owner.portraitRotate);
    this._frame = initPortrait ? 0.088 : clamp((owner && owner.FRAME) || 0.145, 0.088, 0.20);
    this._cush = (owner && owner.CUSHION) || 0.05;
    this._pockets = (owner && owner.pockets) || [
      { x: 0, y: 0, corner: true },
      { x: this._tableW * 0.5, y: 0, corner: false },
      { x: this._tableW, y: 0, corner: true },
      { x: 0, y: this._tableH, corner: true },
      { x: this._tableW * 0.5, y: this._tableH, corner: false },
      { x: this._tableW, y: this._tableH, corner: true }
    ];

    var gl = new THREE.WebGLRenderer({
      canvas: this.canvas,
      context: this._glContext || undefined,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    gl.localClippingEnabled = false;
    gl.toneMapping = THREE.NoToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl = gl;

    var ctx = gl.getContext ? gl.getContext() : null;
    var gpuName = '';
    try {
      var dbg = ctx && ctx.getExtension ? ctx.getExtension('WEBGL_debug_renderer_info') : null;
      if (dbg) gpuName = String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
      else if (ctx && ctx.RENDERER) gpuName = String(ctx.getParameter(ctx.RENDERER) || '');
    } catch (e) {}
    this._perf.gpuRenderer = gpuName;
    this._perf.isSoftwareGL = /swiftshader|llvmpipe|software|basic render/i.test(gpuName);

    var self = this;
    this.canvas.addEventListener('webglcontextlost', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      self.active = false;
      self.failed = true;
      self._perf.fallbackReason = 'context_lost';
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.remove('render-3d');
      }
      if (typeof self._onAutoFallback === 'function') self._onAutoFallback('context_lost');
    });
    this.canvas.addEventListener('webglcontextrestored', function () {
      self.failed = false;
      if (self._perf && self._perf.fallbackReason === 'context_lost') {
        self._perf.fallbackReason = null;
      }
      try {
        if (self._envRT) { self._envRT.dispose(); self._envRT = null; }
        self._buildEnvMap();
        var envTex = self._envRT ? self._envRT.texture : null;
        var i;
        for (i = 0; i < self._textures.length; i++) {
          if (self._textures[i]) self._textures[i].needsUpdate = true;
        }
        for (i = 0; i < self._tableTextures.length; i++) {
          if (self._tableTextures[i]) self._tableTextures[i].needsUpdate = true;
        }
        var matLists = [self._materials, self._tableMaterials];
        for (var li = 0; li < matLists.length; li++) {
          var ml = matLists[li];
          for (i = 0; i < ml.length; i++) {
            var mt = ml[i];
            if (mt && 'envMap' in mt && mt.envMap) {
              mt.envMap = envTex;
              mt.needsUpdate = true;
            }
          }
        }
      } catch (re) {}
      self._dirtyFrames = 4;
      if (self.gl && self.gl.shadowMap && self.gl.shadowMap.enabled) self.gl.shadowMap.needsUpdate = true;
      if (typeof self._onContextRestored === 'function') self._onContextRestored();
      else self.setActive(true);
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#070605');

    this.camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.25, 22);
    this._vTmp = new THREE.Vector3();
    this._vRay = new THREE.Vector3();
    this._planeBall = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this._ballR);
    this._qTmp = new THREE.Quaternion();
    this._axTmp = new THREE.Vector3();
    this._qId = new THREE.Quaternion(0, 0, 0, 1);
    this._qFlipY = new THREE.Quaternion(0, 1, 0, 0);
    this._qPort = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI * 0.5);
    this._qPortFlip = this._qPort.clone().multiply(this._qFlipY);
    this._wasSettling = false;

    this._buildEnvMap();
    this._buildLights();
    this._buildTable();
    this._buildBallPool();

    var mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 0;
    var cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 0;
    var touchEnv = !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('touch-device'));
    if (touchEnv && ((mem > 0 && mem <= 3) || (cores > 0 && cores <= 4))) {
      this.setQualityTier('balanced', true);
    }

    this._cueRoot = new THREE.Group();
    this._cuePivot = new THREE.Group();
    this._cueRoot.add(this._cuePivot);
    this._cueRoot.visible = false;
    this.scene.add(this._cueRoot);

    var cShTex = createCueShadowTexture();
    var cShGeo = new THREE.PlaneGeometry(1, 0.066);
    cShGeo.translate(0.5, 0, 0);
    var cShMat = new THREE.MeshBasicMaterial({
      map: cShTex, transparent: true, opacity: 0.54, depthWrite: false
    });
    this._cueShadowMat = cShMat;
    this._cueShadowMesh = new THREE.Mesh(cShGeo, cShMat);
    this._cueShadowMesh.position.z = 0.0012;
    this._cueShadowMesh.renderOrder = 1;
    this._cueShadowMesh.visible = false;
    this.scene.add(this._cueShadowMesh);
    this._track(cShTex, cShMat, cShGeo);

    this._updateClipPlanes();

    if (this._overlayCanvas) {
      var uiTex = new THREE.CanvasTexture(this._overlayCanvas);
      uiTex.generateMipmaps = false;
      uiTex.minFilter = THREE.LinearFilter;
      uiTex.magFilter = THREE.LinearFilter;
      uiTex.colorSpace = THREE.SRGBColorSpace;
      uiTex.needsUpdate = true;
      var uiGeo = new THREE.PlaneGeometry(2, 2);
      var uiMat = new THREE.MeshBasicMaterial({
        map: uiTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide
      });
      this._uiTex = uiTex;
      this._uiCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
      this._uiScene = new THREE.Scene();
      var uiMesh = new THREE.Mesh(uiGeo, uiMat);
      uiMesh.position.z = 0;
      this._uiScene.add(uiMesh);
      this._track(uiTex, uiMat, uiGeo);
    }
  };

  Renderer3D.prototype._buildEnvMap = function () {
    // 暗室聚光球房反射图：高反差聚光点落在球体左上肩部，正顶号码区无乳白反光雾
    try {
      var pmrem = new THREE.PMREMGenerator(this.gl);
      var envScene = new THREE.Scene();
      envScene.background = new THREE.Color('#020303');

      var keySpotMat = new THREE.MeshBasicMaterial({ color: '#fff8ec' });
      var stripGeo = new THREE.PlaneGeometry(1.15, 0.42);
      var s1 = new THREE.Mesh(stripGeo, keySpotMat);
      s1.position.set(-1.45, 1.15, 2.20);
      s1.lookAt(0, 0, 0);
      envScene.add(s1);

      var rimMat = new THREE.MeshBasicMaterial({ color: '#46504b' });
      var sideGeo = new THREE.PlaneGeometry(0.95, 0.28);
      var side1 = new THREE.Mesh(sideGeo, rimMat);
      side1.position.set(1.85, -1.05, 0.85);
      side1.lookAt(0, 0, 0);
      envScene.add(side1);

      var floorMat = new THREE.MeshBasicMaterial({ color: '#090b09' });
      var fl = new THREE.Mesh(new THREE.PlaneGeometry(5, 3), floorMat);
      fl.position.set(0, 0, -1.4);
      envScene.add(fl);

      this._envRT = pmrem.fromScene(envScene, 0.005);

      stripGeo.dispose();
      sideGeo.dispose();
      fl.geometry.dispose();
      keySpotMat.dispose();
      rimMat.dispose();
      floorMat.dispose();
      pmrem.dispose();
    } catch (e) {
      this._envRT = null;
    }
  };

  Renderer3D.prototype._buildLights = function () {
    var hemi = new THREE.HemisphereLight('#fff7eb', '#0b140e', 0.42);
    this.scene.add(hemi);

    // 左上侧主聚光：高光落在球面肩部，让球体饱满立体、正面数字始终保持高对比清晰
    var key = new THREE.DirectionalLight('#fff8ed', 2.08);
    key.position.set(-0.72, 0.56, 2.95);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 512);
    key.shadow.camera.near = 1.2;
    key.shadow.camera.far = 5.5;
    key.shadow.camera.left = -1.62;
    key.shadow.camera.right = 1.62;
    key.shadow.camera.top = 0.96;
    key.shadow.camera.bottom = -0.96;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.006;
    this._keyLight = key;
    this.scene.add(key);

    // 轻量背侧补光：保留暗面细节同时绝不发灰发雾
    var fill = new THREE.DirectionalLight('#f8efe0', 0.26);
    fill.position.set(0.90, -0.65, 2.15);
    this.scene.add(fill);
  };

  Renderer3D.prototype._buildTable = function (frameWidth) {
    this._clearTableGroup();
    var tw = this._tableW, th = this._tableH;
    var hw = tw * 0.5, hh = th * 0.5;
    var F = clamp(frameWidth || this._frame || 0.145, 0.085, 0.20);
    var C = this._cush, PR = this._pocketR;
    this._frame = F;
    this._builtFrame = F;

    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    // 1. 俱乐部地面（渐暗地毯纹理直出，避免大面积灯光片元消耗）
    var stTex = this._sharedTableTex;
    if (!stTex) {
      stTex = this._sharedTableTex = {
        floor: createFloorTexture(),
        wood: createWoodTexture(),
        cloth: createClothTexture(),
        leather: createLeatherTexture()
      };
      this._track(stTex.floor, null, null);
      this._track(stTex.wood, null, null);
      this._track(stTex.cloth, null, null);
      this._track(stTex.leather, null, null);
    }
    var floorTex = stTex.floor;
    var floorMat = new THREE.MeshBasicMaterial({ map: floorTex });
    var floorGeo = new THREE.PlaneGeometry(8, 8);
    var floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, 0, -0.155);
    this.tableGroup.add(floor);
    this._trackTable(null, floorMat, floorGeo);

    // 2. 实体球桌底座围板（比外框略缩，体现厚重木质台身立体透视）
    var skirtTex = stTex.wood;
    var skirtMat = new THREE.MeshLambertMaterial({
      map: skirtTex, color: '#5c3c24'
    });
    var skirtGeo = new THREE.BoxGeometry(tw + F * 2 - 0.024, th + F * 2 - 0.024, 0.14);
    var skirt = new THREE.Mesh(skirtGeo, skirtMat);
    skirt.position.set(0, 0, -0.072);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    this.tableGroup.add(skirt);
    this._trackTable(null, skirtMat, skirtGeo);

    // 3. 石板与绿呢台面（真挖出 6 个袋口圆孔，外沿深入木框底侧消除透缝）
    var bedShape = new THREE.Shape();
    var bx = hw + C + 0.026, by = hh + C + 0.026;
    bedShape.moveTo(-bx, -by);
    bedShape.lineTo(bx, -by);
    bedShape.lineTo(bx, by);
    bedShape.lineTo(-bx, by);
    bedShape.closePath();

    var pockets = this._pockets;
    var i;
    for (i = 0; i < pockets.length; i++) {
      var pk = pockets[i];
      var px = pk.x - hw, py = -(pk.y - hh);
      var hole = new THREE.Path();
      hole.absarc(px, py, PR * 0.94, 0, TAU, true);
      bedShape.holes.push(hole);
    }

    var clothGeo = new THREE.ExtrudeGeometry(bedShape, {
      depth: 0.024,
      bevelEnabled: false,
      curveSegments: 16
    });
    clothGeo.translate(0, 0, -0.024);
    assignPlanarUV(clothGeo, -hw, -hh, tw, th);

    var clothTex = stTex.cloth;
    var clothMat = new THREE.MeshLambertMaterial({
      map: clothTex
    });
    var clothMesh = new THREE.Mesh(clothGeo, clothMat);
    clothMesh.receiveShadow = true;
    this.tableGroup.add(clothMesh);
    this._trackTable(null, clothMat, clothGeo);

    // 4. 6 个真立体下沉袋口（皮质内杯 + 皮质咽喉垫圈 + 深黑底 + 刷金袋口包边护圈）
    var leatherTex = stTex.leather;
    var pocketLinerMat = new THREE.MeshLambertMaterial({
      map: leatherTex, color: '#261b14', side: THREE.DoubleSide
    });
    var pocketDarkMat = new THREE.MeshBasicMaterial({ color: '#030404' });
    var brassMat = new THREE.MeshStandardMaterial({
      color: '#c49a52', roughness: 0.34, metalness: 0.82,
      envMap: this._envRT ? this._envRT.texture : null, envMapIntensity: 0.78
    });
    this._trackTable(null, pocketLinerMat, null);
    this._trackTable(null, pocketDarkMat, null);
    this._trackTable(null, brassMat, null);

    var cupGeo = new THREE.CylinderGeometry(PR * 0.94, PR * 0.72, 0.098, 28, 1, true);
    cupGeo.rotateX(Math.PI * 0.5);
    var cupBottomGeo = new THREE.CircleGeometry(PR * 0.74, 24);
    this._trackTable(null, null, cupGeo);
    this._trackTable(null, null, cupBottomGeo);

    for (i = 0; i < pockets.length; i++) {
      var p0 = pockets[i];
      var kx = p0.x - hw, ky = -(p0.y - hh);
      var cup = new THREE.Mesh(cupGeo, pocketLinerMat);
      cup.position.set(kx, ky, -0.048);
      cup.receiveShadow = true;
      this.tableGroup.add(cup);

      var bot = new THREE.Mesh(cupBottomGeo, pocketDarkMat);
      bot.position.set(kx, ky, -0.096);
      this.tableGroup.add(bot);

      // 角袋沿 45° 对角线外展；中袋沿木框垂直外侧包边，并与库边弧形倒角无缝贴合
      var angOut = p0.corner
        ? Math.atan2(ky >= 0 ? 1 : -1, kx >= 0 ? 1 : -1)
        : (ky >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      var span = p0.corner ? Math.PI * 1.14 : Math.PI * 1.02;
      var a0 = angOut - span * 0.5, a1 = angOut + span * 0.5;
      var rimOuter = PR * 1.24, rimInner = PR * 0.92;

      var collarShape = new THREE.Shape();
      collarShape.absarc(0, 0, PR * 1.26, angOut - span * 0.54, angOut + span * 0.54, false);
      collarShape.absarc(0, 0, rimInner, angOut + span * 0.54, angOut - span * 0.54, true);
      collarShape.closePath();
      var collarGeo = new THREE.ExtrudeGeometry(collarShape, {
        depth: RAIL_TOP_Z - 0.007,
        bevelEnabled: false,
        curveSegments: 16
      });
      var collarMesh = new THREE.Mesh(collarGeo, pocketLinerMat);
      collarMesh.position.set(kx, ky, 0.0005);
      collarMesh.receiveShadow = true;
      this.tableGroup.add(collarMesh);
      this._trackTable(null, null, collarGeo);

      var rimShape = new THREE.Shape();
      rimShape.absarc(0, 0, rimOuter, a0, a1, false);
      rimShape.absarc(0, 0, rimInner, a1, a0, true);
      rimShape.closePath();
      var rimGeo = new THREE.ExtrudeGeometry(rimShape, {
        depth: 0.009,
        bevelEnabled: true,
        bevelThickness: 0.0020,
        bevelSize: 0.0020,
        bevelSegments: 2,
        curveSegments: 16
      });
      var rimMesh = new THREE.Mesh(rimGeo, brassMat);
      rimMesh.position.set(kx, ky, RAIL_TOP_Z - 0.0065);
      rimMesh.castShadow = true;
      rimMesh.receiveShadow = true;
      this.tableGroup.add(rimMesh);
      this._trackTable(null, null, rimGeo);
    }

    // 5. 6 段立体 K-66 斜面橡胶库边（袋口采用真实球桌圆弧倒角收口，严丝合缝贴入皮质袋湾）
    var cushMat = new THREE.MeshLambertMaterial({
      map: clothTex,
      color: '#bfe8c8'
    });
    this._trackTable(null, cushMat, null);

    var cushBevel = 0.006;
    var addCushion = function (totalSpan, xMid, yMid, rotZ, cornerAtNeg, cornerAtPos) {
      var back = C + 0.008 - cushBevel;
      var half = totalSpan * 0.5;
      // 负端与正端按角袋 / 中袋从袋口中心向内退让，确保外沿延伸进袋口弧湾不留缺口
      var backNeg = PR * (cornerAtNeg ? 0.85 : 0.88);
      var backPos = PR * (cornerAtPos ? 0.85 : 0.88);
      var noseNeg = PR * (cornerAtNeg ? 1.44 : 1.24);
      var nosePos = PR * (cornerAtPos ? 1.44 : 1.24);
      var tanNeg = PR * (cornerAtNeg ? 1.72 : 1.54);
      var tanPos = PR * (cornerAtPos ? 1.72 : 1.54);

      var xNegBack = -half + backNeg, xPosBack = half - backPos;
      var xNegNose = -half + noseNeg, xPosNose = half - nosePos;
      var xNegTan = -half + tanNeg, xPosTan = half - tanPos;

      var s = new THREE.Shape();
      s.moveTo(xNegBack, 0);
      s.lineTo(xPosBack, 0);
      // 正端袋口圆弧倒角（牛角外缘圆顺包进袋口皮衬）
      s.quadraticCurveTo(xPosBack + 0.004, back * 0.48, (xPosBack + xPosNose) * 0.5, back * 0.78);
      s.quadraticCurveTo(xPosNose, back, xPosTan, back);
      // 直库边击球面
      s.lineTo(xNegTan, back);
      // 负端袋口圆弧倒角
      s.quadraticCurveTo(xNegNose, back, (xNegBack + xNegNose) * 0.5, back * 0.78);
      s.quadraticCurveTo(xNegBack - 0.004, back * 0.48, xNegBack, 0);
      s.closePath();

      var cg = new THREE.ExtrudeGeometry(s, {
        depth: CUSH_H - cushBevel,
        bevelEnabled: true,
        bevelThickness: cushBevel,
        bevelSize: cushBevel,
        bevelSegments: 2,
        curveSegments: 14
      });
      var cm = new THREE.Mesh(cg, cushMat);
      cm.position.set(xMid, yMid, 0.002);
      cm.rotation.z = rotZ;
      cm.castShadow = true;
      cm.receiveShadow = true;
      this.tableGroup.add(cm);
      this._trackTable(null, null, cg);
    }.bind(this);

    // 上库（+Y 侧：rotZ = Math.PI 使 +X_local 朝 -X_world）
    addCushion(hw, -hw * 0.5, hh + C + 0.008, Math.PI, false, true);
    addCushion(hw, hw * 0.5, hh + C + 0.008, Math.PI, true, false);
    // 下库（-Y 侧：rotZ = 0 使 +X_local 朝 +X_world）
    addCushion(hw, -hw * 0.5, -hh - C - 0.008, 0, true, false);
    addCushion(hw, hw * 0.5, -hh - C - 0.008, 0, false, true);
    // 左库（-X 侧：两端皆为角袋）
    addCushion(th, -hw - C - 0.008, 0, -Math.PI * 0.5, true, true);
    // 右库（+X 侧：两端皆为角袋）
    addCushion(th, hw + C + 0.008, 0, Math.PI * 0.5, true, true);

    // 6. 整圈胡桃木立体外框（严格贴合四条库边通道 + 6 处真圆弧袋口让位）
    var ox = hw + F, oy = hh + F, cr = Math.min(0.048, F * 0.48);
    var pBayR = PR * 1.16; // 0.0603m > C(0.05m)，与 0.0045 bevel 合并后稳落入黄铜护圈内侧

    var woodShape = new THREE.Shape();
    woodShape.moveTo(-ox + cr, -oy);
    woodShape.lineTo(ox - cr, -oy);
    woodShape.quadraticCurveTo(ox, -oy, ox, -oy + cr);
    woodShape.lineTo(ox, oy - cr);
    woodShape.quadraticCurveTo(ox, oy, ox - cr, oy);
    woodShape.lineTo(-ox + cr, oy);
    woodShape.quadraticCurveTo(-ox, oy, -ox, oy - cr);
    woodShape.lineTo(-ox, -oy + cr);
    woodShape.quadraticCurveTo(-ox, -oy, -ox + cr, -oy);

    var dInt = Math.sqrt(Math.max(0.0001, pBayR * pBayR - C * C));
    var holePts = [];
    var arcPts = function (cx, cy, r, aStart, aEnd, steps) {
      for (var s = 0; s <= steps; s++) {
        var ang = aStart + (aEnd - aStart) * (s / steps);
        holePts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
      }
    };
    // 严格沿 x=±(hw+C), y=±(hh+C) 内框线及 6 个外凸圆形袋口湾顺次连接
    arcPts(-hw, -hh, pBayR, Math.atan2(dInt, -C), Math.atan2(-C, dInt) + TAU, 12);
    arcPts(0, -hh, pBayR, Math.PI + Math.atan2(C, dInt), TAU - Math.atan2(C, dInt), 10);
    arcPts(hw, -hh, pBayR, Math.PI + Math.atan2(C, dInt), TAU + Math.atan2(dInt, C), 12);
    arcPts(hw, hh, pBayR, Math.atan2(-dInt, C), Math.PI - Math.atan2(C, dInt), 12);
    arcPts(0, hh, pBayR, Math.atan2(C, dInt), Math.PI - Math.atan2(C, dInt), 10);
    arcPts(-hw, hh, pBayR, Math.atan2(C, dInt), Math.PI + Math.atan2(dInt, C), 12);

    var cleanHole = new THREE.Path();
    cleanHole.moveTo(holePts[0][0], holePts[0][1]);
    for (i = 1; i < holePts.length; i++) cleanHole.lineTo(holePts[i][0], holePts[i][1]);
    cleanHole.closePath();
    woodShape.holes.push(cleanHole);

    var woodGeo = new THREE.ExtrudeGeometry(woodShape, {
      depth: RAIL_TOP_Z - 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0045,
      bevelSize: 0.0045,
      bevelSegments: 2
    });
    woodGeo.translate(0, 0, 0.004);
    assignPlanarUV(woodGeo, -ox, -oy, ox * 2, oy * 2);

    var woodTex = stTex.wood;
    var woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.56,
      metalness: 0.02
    });
    var woodMesh = new THREE.Mesh(woodGeo, woodMat);
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;
    this.tableGroup.add(woodMesh);
    this._trackTable(null, woodMat, woodGeo);

    // 7. 18 颗嵌入式黄铜菱形瞄点
    var diamGeo = new THREE.BoxGeometry(0.011, 0.011, 0.003);
    diamGeo.rotateZ(Math.PI * 0.25);
    this._trackTable(null, null, diamGeo);
    var railMidOffset = (F + C) * 0.5;
    var longOffsets = [1, 2, 3, 5, 6, 7];
    for (i = 0; i < longOffsets.length; i++) {
      var dx = tw * (longOffsets[i] / 8) - hw;
      var dt = new THREE.Mesh(diamGeo, brassMat);
      dt.position.set(dx, hh + railMidOffset, RAIL_TOP_Z + 0.0005);
      this.tableGroup.add(dt);
      var db = new THREE.Mesh(diamGeo, brassMat);
      db.position.set(dx, -hh - railMidOffset, RAIL_TOP_Z + 0.0005);
      this.tableGroup.add(db);
    }
    var shortOffsets = [0.25, 0.5, 0.75];
    for (i = 0; i < shortOffsets.length; i++) {
      var dy = th * shortOffsets[i] - hh;
      var dl = new THREE.Mesh(diamGeo, brassMat);
      dl.position.set(-hw - railMidOffset, dy, RAIL_TOP_Z + 0.0005);
      this.tableGroup.add(dl);
      var dr = new THREE.Mesh(diamGeo, brassMat);
      dr.position.set(hw + railMidOffset, dy, RAIL_TOP_Z + 0.0005);
      this.tableGroup.add(dr);
    }
    if (this.gl) this.gl.shadowMap.needsUpdate = true;
    this._dirtyFrames = 4;
  };

  Renderer3D.prototype._buildBallPool = function () {
    var R = this._ballR;
    this.ballGroup = new THREE.Group();
    this.scene.add(this.ballGroup);

    var sphereGeo = new THREE.SphereGeometry(R, 32, 24);
    var capGeo = createSphericalCapGeo(R, R * 0.62, 3, 28);
    var shadowGeo = new THREE.PlaneGeometry(R * 2.55, R * 2.55);
    var shadowTex = createContactShadowTexture();
    var shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, opacity: 0.66, depthWrite: false
    });
    this._ballGeo = sphereGeo;
    this._capGeo = capGeo;
    this._medBucket = 36;
    this._shadowGeo = shadowGeo;
    this._shadowMat = shadowMat;
    this._track(shadowTex, shadowMat, sphereGeo);
    this._track(null, null, capGeo);
    this._track(null, null, shadowGeo);

    var colors = (this.owner && this.owner.ballColors) || {
      0: '#fffef8', 1: '#f3bc18', 2: '#1657cb', 3: '#db2b1e', 4: '#6825aa',
      5: '#ef6f15', 6: '#157b3d', 7: '#881b26', 8: '#111215',
      9: '#f3bc18', 10: '#1657cb', 11: '#db2b1e', 12: '#6825aa',
      13: '#ef6f15', 14: '#157b3d', 15: '#881b26'
    };

    for (var n = 0; n <= 15; n++) {
      var kind = n === 0 ? 'cue' : (n === 8 ? 'eight' : (n > 8 ? 'stripe' : 'solid'));
      var col = colors[n] || '#f3bc18';
      var needsTex = (kind === 'cue' || kind === 'stripe');
      var tex = needsTex ? createBallTexture(n, kind, col) : null;
      var mat = new THREE.MeshPhysicalMaterial({
        color: needsTex ? '#ffffff' : col,
        map: tex,
        roughness: 0.24,
        metalness: 0.0,
        clearcoat: 0.90,
        clearcoatRoughness: 0.030,
        reflectivity: 0.55,
        envMap: this._envRT ? this._envRT.texture : null,
        envMapIntensity: 0.42
      });
      var mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.visible = false;

      var capMat = null;
      var capTex = null;
      var capCanvas = null;
      if (n > 0) {
        var med = createMedallionTexture(n, this._medBucket);
        capTex = med.tex;
        capCanvas = med.canvas;
        capMat = new THREE.MeshLambertMaterial({
          map: capTex,
          color: '#d4d4d0',
          emissive: '#ffffff',
          emissiveMap: capTex,
          emissiveIntensity: 0.36,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2
        });
        var capFront = new THREE.Mesh(capGeo, capMat);
        capFront.renderOrder = 2;
        var capBack = new THREE.Mesh(capGeo, capMat);
        capBack.rotation.y = Math.PI;
        capBack.renderOrder = 2;
        mesh.add(capFront);
        mesh.add(capBack);
        this._track(capTex, capMat, null);
      }

      var sh = new THREE.Mesh(shadowGeo, shadowMat);
      sh.position.z = 0.0008;
      sh.visible = false;

      this.ballGroup.add(sh);
      this.ballGroup.add(mesh);
      this._balls[n] = { mesh: mesh, shadow: sh, mat: mat, capMat: capMat, capTex: capTex, capCanvas: capCanvas };
      this._track(tex, mat, null);
    }
  };

  Renderer3D.prototype._syncMedallionRes = function (isMenu) {
    if (!this._balls) return;
    var effDpr = Math.min(this.dpr || 1, this._dprCap || 2);
    var fovRatio = (this.camera && this.camera.fov) ? (this.camera.fov / 26) : 1;
    var baseScale = (this.scale || 250) * fovRatio;
    var medDevPx = Math.max(12, this._ballR * baseScale * 1.24 * effDpr);
    if (isMenu) medDevPx *= 2.2;
    var want = medDevPx <= 15 ? 28 : (medDevPx <= 22 ? 36 : (medDevPx <= 32 ? 52 : 84));
    if (want === this._medBucket) return;
    this._medBucket = want;
    for (var n = 1; n <= 15; n++) {
      var entry = this._balls[n];
      if (!entry || !entry.capMat) continue;
      // 不可原地改 CanvasTexture 尺寸（Three.js WebGL2 走 texStorage2D+texSubImage2D 会残留旧图子块），重建纹理
      var oldTex = entry.capTex;
      if (oldTex) {
        var idx = this._textures.indexOf(oldTex);
        if (idx >= 0) this._textures.splice(idx, 1);
        oldTex.dispose();
      }
      var med = createMedallionTexture(n, want);
      entry.capTex = med.tex;
      entry.capCanvas = med.canvas;
      entry.capMat.map = med.tex;
      entry.capMat.emissiveMap = med.tex;
      entry.capMat.needsUpdate = true;
      this._textures.push(med.tex);
    }
    this._dirtyFrames = Math.max(this._dirtyFrames, 2);
  };

  Renderer3D.prototype.setActive = function (on) {
    if (this.failed) { this.active = false; return false; }
    this.active = !!on;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('render-3d', this.active);
    }
    if (this.active) {
      this._perf.activeSampleFrames = 0;
      this._perf.slowWindowSec = 0;
      this._lastActiveTs = 0;
    }
    this._dirtyFrames = 4;
    if (this.gl && this.gl.shadowMap && this.gl.shadowMap.enabled) this.gl.shadowMap.needsUpdate = true;
    if (this.active) this._updateCamera();
    return this.active;
  };

  Renderer3D.prototype.setTilt = function (deg, immediate) {
    var next = clamp(Number(deg) || 0, 0, 18);
    this.tiltDeg = next;
    if (immediate || !this._renderedOnce || Math.abs((this._curTiltDeg || 0) - next) < 0.02) {
      this._curTiltDeg = next;
    }
    this._dirtyFrames = Math.max(this._dirtyFrames, 8);
    this._updateCamera();
  };

  Renderer3D.prototype.setCamMotion = function (on) {
    this._camMotionEnabled = (on !== false);
    if (!this._camMotionEnabled) {
      this._camImpulseZoom = 0;
      this._camImpulseT = 0;
    }
    this._dirtyFrames = Math.max(this._dirtyFrames, 4);
  };

  Renderer3D.prototype.setQualityTier = function (tier, silent) {
    var nextTier = (tier === 'lite' || tier === 'balanced') ? tier : 'high';
    this._qualityTier = nextTier;
    this._dprCap = nextTier === 'lite' ? 1.0 : (nextTier === 'balanced' ? 1.5 : 2.0);
    var shadowOn = nextTier !== 'lite';
    var envI = nextTier === 'lite' ? 0.28 : (nextTier === 'balanced' ? 0.36 : 0.42);
    if (this.gl && this.gl.shadowMap) {
      this.gl.shadowMap.enabled = shadowOn;
      if (shadowOn) this.gl.shadowMap.needsUpdate = true;
    }
    if (this._keyLight) this._keyLight.castShadow = shadowOn;
    if (this._balls) {
      for (var n = 0; n <= 15; n++) {
        var b = this._balls[n];
        if (!b) continue;
        if (b.mesh) b.mesh.castShadow = shadowOn;
        if (b.mat) b.mat.envMapIntensity = envI;
      }
    }
    if (this.gl && this.cssW > 0 && this.cssH > 0) {
      this.gl.setPixelRatio(Math.min(this.dpr || 1, this._dprCap));
      this.gl.setSize(this.cssW, this.cssH, false);
    }
    this._syncMedallionRes(this._lastIsMenu);
    this._dirtyFrames = Math.max(this._dirtyFrames, 4);
    if (!silent && nextTier === 'lite') {
      this._perf.autoAdjusted = true;
      if (typeof this._onPerfAdjust === 'function') this._onPerfAdjust(nextTier, this.getPerfStats());
    }
    return nextTier;
  };

  Renderer3D.prototype.enablePerfWatch = function (on) {
    this._forcePerfWatch = !!on;
    this._perf.activeSampleFrames = 0;
    this._perf.slowWindowSec = 0;
    this._lastActiveTs = 0;
  };

  Renderer3D.prototype.triggerAutoFallback = function (reason) {
    if (!this.active && this._perf.fallbackReason === reason) return;
    this._perf.fallbackReason = reason || 'low_fps';
    this.setActive(false);
    if (typeof this._onAutoFallback === 'function') this._onAutoFallback(this._perf.fallbackReason);
  };

  Renderer3D.prototype.simulatePerfPressure = function (frameMs, sampleCount, dtSec) {
    var n = Math.max(1, sampleCount | 0);
    var ms = Math.max(1, Number(frameMs) || 16.7);
    var dt = Number(dtSec) || (ms / 1000);
    this._forcePerfWatch = true;
    for (var i = 0; i < n; i++) {
      this._recordPerfSample(ms, ms * 0.45, dt, true);
      if (!this.active) break;
    }
    return this.getPerfStats();
  };

  Renderer3D.prototype.getPerfStats = function () {
    var info = (this.gl && this.gl.info) ? this.gl.info : null;
    return {
      active3d: !!this.active,
      failed: !!this.failed,
      tier: this._qualityTier,
      dpr: this.dpr,
      effectiveDpr: Math.min(this.dpr || 1, this._dprCap || 2),
      avgFrameMs: +this._perf.avgFrameMs.toFixed(2),
      avgDrawMs: +this._perf.avgDrawMs.toFixed(2),
      fps: this._perf.fps,
      framesRendered: this._perf.framesRendered,
      fallbackReason: this._perf.fallbackReason,
      isSoftwareGL: !!this._perf.isSoftwareGL,
      gpuRenderer: this._perf.gpuRenderer,
      autoAdjusted: !!this._perf.autoAdjusted,
      drawCalls: info && info.render ? info.render.calls : 0,
      triangles: info && info.render ? info.render.triangles : 0,
      gpuTextures: info && info.memory ? info.memory.textures : 0,
      gpuGeometries: info && info.memory ? info.memory.geometries : 0,
      trackedTextures: this._textures.length,
      trackedGeometries: this._geometries.length,
      camMotion: {
        enabled: !!this._camMotionEnabled,
        tiltDeg: this.tiltDeg,
        curTiltDeg: +this._curTiltDeg.toFixed(3),
        panX: +this._camPanX.toFixed(5),
        panY: +this._camPanY.toFixed(5),
        extraTilt: +this._camExtraTilt.toFixed(3),
        zoom: +this._camZoom.toFixed(5)
      }
    };
  };

  Renderer3D.prototype._recordPerfSample = function (frameMs, drawMs, dtSec, forceWatch) {
    if (!forceWatch && typeof navigator !== 'undefined' && navigator.webdriver && !this._forcePerfWatch) return;
    if (!(frameMs > 0 && frameMs < 240)) return;
    this._perf.avgFrameMs = this._perf.avgFrameMs * 0.86 + frameMs * 0.14;
    this._perf.avgDrawMs = this._perf.avgDrawMs * 0.86 + drawMs * 0.14;
    this._perf.fps = Math.round(1000 / Math.max(1, this._perf.avgFrameMs));
    this._perf.activeSampleFrames++;

    var dt = clamp(dtSec || (frameMs / 1000), 0.004, 0.22);
    if (this._qualityTier !== 'lite') {
      if (this._perf.avgFrameMs > 44) this._perf.slowWindowSec += dt;
      else this._perf.slowWindowSec = Math.max(0, this._perf.slowWindowSec - dt * 0.7);
      if (this._perf.activeSampleFrames >= 20 && this._perf.slowWindowSec >= 2.0) {
        this._perf.activeSampleFrames = 0;
        this._perf.slowWindowSec = 0;
        this.setQualityTier('lite');
      }
    } else {
      if (this._perf.avgFrameMs > 68) this._perf.slowWindowSec += dt;
      else this._perf.slowWindowSec = Math.max(0, this._perf.slowWindowSec - dt * 0.6);
      if (this._perf.activeSampleFrames >= 24 && this._perf.slowWindowSec >= 3.0) {
        this._perf.activeSampleFrames = 0;
        this._perf.slowWindowSec = 0;
        this.triggerAutoFallback('low_fps');
      }
    }
  };

  Renderer3D.prototype._stepCamera = function (step, state, ballsMoving) {
    if (!this._renderedOnce) this._curTiltDeg = this.tiltDeg;

    var targetPanX = 0, targetPanY = 0, targetExtraTilt = 0, targetZoom = 0;
    var aiming = !!(state && state.aim && state.aim.visible) && !ballsMoving;

    if (this._camMotionEnabled && !this._lastIsMenu && !aiming) {
      if (this._camImpulseT > 0) {
        this._camImpulseT = Math.max(0, this._camImpulseT - step);
        if (this._camImpulseT <= 0) this._camImpulseZoom = 0;
      }
      if (ballsMoving && state && state.world && state.world.balls) {
        var balls = state.world.balls;
        var sumW = 0, wxSum = 0, wySum = 0, maxSpd = 0;
        var hw = this._tableW * 0.5, hh = this._tableH * 0.5;
        for (var i = 0; i < balls.length; i++) {
          var b = balls[i];
          if (!b || !b.active) continue;
          var sp = Math.hypot(b.vx || 0, b.vy || 0);
          if (sp > maxSpd) maxSpd = sp;
          if (sp < 0.03) continue;
          var w = (b.number === 0 ? 1.6 : 1.0) * Math.min(3, sp + 0.15);
          sumW += w;
          wxSum += (b.x - hw) * w;
          wySum += (-(b.y - hh)) * w;
        }
        if (sumW > 0) {
          var nx = clamp((wxSum / sumW) / Math.max(0.5, hw), -1, 1);
          var ny = clamp((wySum / sumW) / Math.max(0.3, hh), -1, 1);
          targetPanX = nx * 0.022;
          targetPanY = ny * 0.014;
          targetExtraTilt = this.tiltDeg > 0 ? clamp(maxSpd * 0.38, 0, 1.4) : 0;
          if (maxSpd > 1.85 && this._camImpulseZoom <= 0) targetZoom = -0.011;
        }
      } else if (state && state.phase === 'over') {
        targetZoom = 0.012;
      }
      if (this._camImpulseT > 0 && this._camImpulseZoom > 0) {
        var pulse = Math.sin(clamp(this._camImpulseT / 0.55, 0, 1) * Math.PI);
        targetZoom += this._camImpulseZoom * pulse;
      }
    } else if (aiming) {
      this._camImpulseZoom = 0;
      this._camImpulseT = 0;
    }

    var camNow = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var camDt = step;
    if (this._lastCamTs > 0) {
      var realSec = (camNow - this._lastCamTs) / 1000;
      if (realSec > 0.002 && realSec < 0.12) camDt = Math.max(step, realSec);
    }
    this._lastCamTs = camNow;

    var kTilt = 1 - Math.exp(-13 * camDt);
    var kCam = 1 - Math.exp(-(aiming ? 26 : 8) * camDt);
    var changed = false;

    var dTilt = this.tiltDeg - this._curTiltDeg;
    if (Math.abs(dTilt) > 0.04) {
      this._curTiltDeg += dTilt * kTilt;
      changed = true;
    } else if (this._curTiltDeg !== this.tiltDeg) {
      this._curTiltDeg = this.tiltDeg;
      this._tiltJustSettled = true;
      changed = true;
    }

    var dPx = targetPanX - this._camPanX;
    if (Math.abs(dPx) > 0.00025) { this._camPanX += dPx * kCam; changed = true; }
    else if (this._camPanX !== targetPanX) { this._camPanX = targetPanX; changed = true; }

    var dPy = targetPanY - this._camPanY;
    if (Math.abs(dPy) > 0.00025) { this._camPanY += dPy * kCam; changed = true; }
    else if (this._camPanY !== targetPanY) { this._camPanY = targetPanY; changed = true; }

    var dEt = targetExtraTilt - this._camExtraTilt;
    if (Math.abs(dEt) > 0.025) { this._camExtraTilt += dEt * kCam; changed = true; }
    else if (this._camExtraTilt !== targetExtraTilt) { this._camExtraTilt = targetExtraTilt; changed = true; }

    var dZm = targetZoom - this._camZoom;
    if (Math.abs(dZm) > 0.00025) { this._camZoom += dZm * kCam; changed = true; }
    else if (this._camZoom !== targetZoom) { this._camZoom = targetZoom; changed = true; }

    return changed;
  };

  Renderer3D.prototype.resize = function (cssW, cssH, dpr, insets, portraitRotate, frameWidth) {
    if (!this.gl) return;
    this.cssW = Math.max(1, cssW || 1);
    this.cssH = Math.max(1, cssH || 1);
    this.dpr = clamp(dpr || window.devicePixelRatio || 1, 1, 2);
    this.insets = insets || { top: 0, right: 0, bottom: 0, left: 0 };
    this.portraitRotate = portraitRotate || 0;

    var wantFrame = this.portraitRotate
      ? 0.088
      : clamp(frameWidth || this._frame || 0.145, 0.088, 0.20);
    if (Math.abs(wantFrame - this._builtFrame) > 0.001) {
      this._buildTable(wantFrame);
    }
    this._updateClipPlanes();

    this.gl.setPixelRatio(Math.min(this.dpr, this._dprCap || 2));
    this.gl.setSize(this.cssW, this.cssH, false);
    this._dirtyFrames = 4;
    this._updateCamera();
  };

  Renderer3D.prototype._updateCamera = function (shakePxX, shakePxY) {
    if (!this.camera) return;
    var w = this.cssW, h = this.cssH;
    var ins = this.insets || { top: 0, right: 0, bottom: 0, left: 0 };
    var rot = this.portraitRotate || 0;
    var outerW = this._tableW + this._frame * 2;
    var outerH = this._tableH + this._frame * 2;
    var viewOuterW = rot ? outerH : outerW;
    var viewOuterH = rot ? outerW : outerH;

    var padX = Math.max(rot ? 1 : 8, w * (rot ? 0.001 : 0.018));
    var padY = Math.max(rot ? 2 : 4, h * (rot ? 0.0025 : 0.016));
    var availW = Math.max(40, w - ins.left - ins.right);
    var availH = Math.max(40, h - ins.top - ins.bottom);

    var targetScaleAtRail = Math.min((availW - padX * 2) / viewOuterW, (availH - padY * 2) / viewOuterH);
    if (!isFinite(targetScaleAtRail) || targetScaleAtRail <= 0) targetScaleAtRail = 1;

    var baseFov = 26;
    var zoomFactor = 1 + clamp(this._camZoom || 0, -0.018, 0.022);
    var fov = baseFov / zoomFactor;
    this.camera.fov = fov;
    var baseTanHalf = Math.tan(baseFov * Math.PI / 360);
    var effTilt = clamp((this._curTiltDeg || 0) + (this._camExtraTilt || 0), 0, 18);
    var tiltRad = effTilt * Math.PI / 180;
    var tiltPad = 1 + Math.sin(tiltRad) * 0.42;
    var distRail = (h * tiltPad) / (2 * targetScaleAtRail * baseTanHalf);
    var distCenter = distRail + RAIL_TOP_Z;

    var panX = this._camPanX || 0;
    var panY = this._camPanY || 0;
    var cx = ins.left + availW * 0.5 + (shakePxX || 0);
    var cy = ins.top + availH * 0.5 + (shakePxY || 0);

    if (rot) {
      this.camera.up.set(1, 0, 0);
      this.camera.position.set(
        panX - Math.sin(tiltRad) * distCenter,
        panY,
        Math.cos(tiltRad) * distCenter
      );
    } else {
      this.camera.up.set(0, 1, 0);
      this.camera.position.set(
        panX,
        panY - Math.sin(tiltRad) * distCenter,
        Math.cos(tiltRad) * distCenter
      );
    }
    this.camera.lookAt(panX, panY, 0);
    this.camera.setViewOffset(w, h, -(cx - w * 0.5), -(cy - h * 0.5), w, h);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    // 将等效 scale/tx/ty 同步给 2D 辅助层，保证 --table-l / --table-w 与测试几何严格对齐
    var pLeft = this.worldToScreen(0, 0);
    var pRight = this.worldToScreen(this._tableW, 0);
    if (rot) {
      this.scale = Math.hypot(pRight.x - pLeft.x, pRight.y - pLeft.y) / this._tableW;
    } else {
      this.scale = (pRight.x - pLeft.x) / this._tableW;
    }
    this.tx = pLeft.x;
    this.ty = pLeft.y;
    if (this.owner) {
      this.owner.scale = this.scale;
      this.owner.tx = this.tx;
      this.owner.ty = this.ty;
    }
    this._syncMedallionRes(this._lastIsMenu);
  };

  Renderer3D.prototype.worldToScreen = function (wx, wy) {
    if (!this.camera || !this._vTmp) return { x: 0, y: 0 };
    this._vTmp.set(wx - this._tableW * 0.5, -(wy - this._tableH * 0.5), this._ballR);
    this._vTmp.project(this.camera);
    return {
      x: (this._vTmp.x + 1) * 0.5 * this.cssW,
      y: (1 - this._vTmp.y) * 0.5 * this.cssH
    };
  };

  Renderer3D.prototype.screenToWorld = function (px, py) {
    if (!this.camera || !this._vTmp || !this._vRay || !this._planeBall) return { x: 0, y: 0 };
    var ndcX = (px / Math.max(1, this.cssW)) * 2 - 1;
    var ndcY = 1 - (py / Math.max(1, this.cssH)) * 2;
    this._vTmp.set(ndcX, ndcY, 0.5).unproject(this.camera);
    this._vRay.copy(this._vTmp).sub(this.camera.position).normalize();
    var hit = new THREE.Vector3();
    var ray = new THREE.Ray(this.camera.position, this._vRay);
    if (!ray.intersectPlane(this._planeBall, hit)) return { x: 0, y: 0 };
    return {
      x: hit.x + this._tableW * 0.5,
      y: this._tableH * 0.5 - hit.y
    };
  };

  Renderer3D.prototype.handleEvent = function (evt) {
    if (!evt) return;
    if (Object.prototype.toString.call(evt) === '[object Array]') {
      for (var k = 0; k < evt.length; k++) this.handleEvent(evt[k]);
      return;
    }
    if (evt.type === 'strike') {
      var pose = this._lastAimPose;
      var ballS = evt.ball;
      var bx = typeof evt.x === 'number' ? evt.x : (ballS ? ballS.x : (pose ? pose.cueX : 0));
      var by = typeof evt.y === 'number' ? evt.y : (ballS ? ballS.y : (pose ? pose.cueY : 0));
      var spdAng = (ballS && Math.hypot(ballS.vx || 0, ballS.vy || 0) > 0.01)
        ? Math.atan2(ballS.vy, ballS.vx)
        : (pose ? pose.angle : 0);
      var spwr = clamp(typeof evt.power === 'number' ? evt.power : (pose ? pose.power : 0.45), 0.05, 1);
      var pull = pose && pose.valid ? Math.max(pose.power, spwr * 0.42) : spwr * 0.55;
      // 出杆事件自带真实角度/旋转/敌我标记时以其为准，避免没有对手瞄准帧时
      // 随挥动画误用上一帧残留的本机瞄准姿态与不透明度。
      var hasEvtAngle = typeof evt.angle === 'number' && isFinite(evt.angle);
      this._cueAnim = {
        active: true,
        t: 0,
        cueId: evt.cueId || (pose && pose.cueId) || this._activeCueId || 'oak',
        x: bx,
        y: by,
        angle: hasEvtAngle ? evt.angle : (pose && pose.valid ? pose.angle : spdAng),
        spinX: typeof evt.spinX === 'number' && isFinite(evt.spinX) ? evt.spinX : (pose ? pose.spinX : 0),
        spinY: typeof evt.spinY === 'number' && isFinite(evt.spinY) ? evt.spinY : (pose ? pose.spinY : 0),
        gap0: 0.035 + pull * 0.20,
        power: spwr,
        isOpponent: typeof evt.isOpponent === 'boolean' ? evt.isOpponent : !!(pose && pose.isOpponent)
      };
      this._dirtyFrames = Math.max(this._dirtyFrames, 4);
      return;
    }
    if (evt.type === 'pocket' && evt.ball) {
      var b = evt.ball;
      var pk = (evt.pocketIndex != null && this._pockets[evt.pocketIndex]) ? this._pockets[evt.pocketIndex] : null;
      var px = typeof evt.x === 'number' ? evt.x : (pk ? pk.x : b.x);
      var py = typeof evt.y === 'number' ? evt.y : (pk ? pk.y : b.y);
      this._pocketDrops.push({
        num: b.number || 0,
        x0: typeof b.x === 'number' ? b.x : px,
        y0: typeof b.y === 'number' ? b.y : py,
        px: px,
        py: py,
        t: 0,
        dur: 0.28
      });
      if (this._camMotionEnabled && !this._lastIsMenu) {
        this._camImpulseZoom = 0.011;
        this._camImpulseT = 0.55;
        this._dirtyFrames = Math.max(this._dirtyFrames, 12);
      }
    }
  };

  /* ============================================================================
   * 10 支 3D 球杆建模（oak/maple/carbon/rosewood/gold + rod/pistol/wand/golf/dragon）
   * 与实时桥手抬高防穿模、旋转偏心及出杆前冲随挥动画
   * ==========================================================================*/
  Renderer3D.prototype._updateClipPlanes = function () {
    var hw = this._tableW * 0.5, hh = this._tableH * 0.5, F = this._frame || 0.145;
    this._portraitClipPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), hw + F),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), hw + F),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), hh + F),
      new THREE.Plane(new THREE.Vector3(0, -1, 0), hh + F)
    ];
    if (this.gl) this.gl.localClippingEnabled = !!this.portraitRotate;
    if (this._cueShadowMat) {
      var shPlanes = this.portraitRotate ? this._portraitClipPlanes : null;
      if (this._cueShadowMat.clippingPlanes !== shPlanes) {
        this._cueShadowMat.clippingPlanes = shPlanes;
        this._cueShadowMat.needsUpdate = true;
      }
    }
    for (var id in this._cueModels) {
      if (Object.prototype.hasOwnProperty.call(this._cueModels, id)) {
        this._applyCueClipping(this._cueModels[id]);
      }
    }
    this._lastClipRot = !!this.portraitRotate;
  };

  Renderer3D.prototype._applyCueClipping = function (model) {
    if (!model || !model.mats) return;
    var planes = this.portraitRotate ? this._portraitClipPlanes : null;
    for (var i = 0; i < model.mats.length; i++) {
      if (model.mats[i].clippingPlanes !== planes) {
        model.mats[i].clippingPlanes = planes;
        model.mats[i].needsUpdate = true;
      }
    }
  };

  Renderer3D.prototype._getCueTex = function (kind) {
    if (!this._cueTexCache[kind]) {
      var tex = createCuePatternTex(kind);
      this._cueTexCache[kind] = tex;
      this._track(tex, null, null);
    }
    return this._cueTexCache[kind];
  };

  Renderer3D.prototype._makeCueMat = function (model, opts) {
    var cfg = Object.assign({ roughness: 0.34, metalness: 0.08 }, opts || {});
    if (cfg.metalness > 0.35 && this._envRT && cfg.envMap === undefined) {
      cfg.envMap = this._envRT.texture;
      cfg.envMapIntensity = cfg.envMapIntensity != null ? cfg.envMapIntensity : 0.85;
    }
    var mat = new THREE.MeshStandardMaterial(cfg);
    mat.userData.baseOpacity = cfg.opacity != null ? cfg.opacity : 1;
    mat.userData.baseTransparent = !!cfg.transparent;
    model.mats.push(mat);
    this._track(null, mat, null);
    return mat;
  };

  Renderer3D.prototype._addCueCyl = function (parent, x0, x1, r0, r1, mat, segs, cast) {
    var len = x1 - x0;
    if (len <= 0.0002) return null;
    var geo = new THREE.CylinderGeometry(r1, r0, len, segs || 16);
    geo.rotateZ(-Math.PI * 0.5);
    this._track(null, null, geo);
    var mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x0 + x1) * 0.5, 0, 0);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  Renderer3D.prototype._addCueInlays = function (parent, x0, x1, rSurf, colorMat, count, w) {
    var len = x1 - x0;
    var n = count || 4;
    var bw = w || 0.0038;
    var geo = new THREE.BoxGeometry(len, bw, bw);
    this._track(null, null, geo);
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * TAU;
      var m = new THREE.Mesh(geo, colorMat);
      m.position.set((x0 + x1) * 0.5, Math.cos(ang) * rSurf, Math.sin(ang) * rSurf);
      m.rotation.x = ang;
      parent.add(m);
    }
  };

  Renderer3D.prototype._getCueModel = function (cueDef) {
    var id = (cueDef && cueDef.id) || 'oak';
    if (this._cueModels[id]) return this._cueModels[id];

    var lenMap = { rod: 1.28, pistol: 1.22, wand: 1.26, golf: 1.26, dragon: 1.32 };
    var L = lenMap[id] || 1.45;
    var group = new THREE.Group();
    var model = { id: id, length: L, group: group, mats: [], lastAlpha: 1 };

    var colors = (cueDef && cueDef.colors) || {
      butt: '#6b3a22', wrap: '#24150f', shaft: '#d8b98e', accent: '#c9a24a', tip: '#4a78a6'
    };

    var tipMat = this._makeCueMat(model, {
      color: id === 'rod' ? '#42ecff' : (colors.tip || '#4a78a6'),
      roughness: id === 'rod' ? 0.16 : 0.72,
      metalness: 0.02,
      emissive: id === 'rod' ? '#16a8d0' : '#000000',
      emissiveIntensity: id === 'rod' ? 0.9 : 0
    });
    var ferMat = this._makeCueMat(model, { color: '#f2ead8', roughness: 0.28, metalness: 0.04 });
    var rubberMat = this._makeCueMat(model, { color: '#141618', roughness: 0.82, metalness: 0.02 });
    var goldMat = this._makeCueMat(model, {
      color: id === 'gold' ? '#f5cd5e' : (id === 'maple' ? '#dce2e8' : (id === 'carbon' ? '#7b8da6' : (colors.accent || '#c9a24a'))),
      roughness: 0.20,
      metalness: 0.88
    });

    // 1. 通用皮头 + 先角 + 金属头环（钓竿与魔杖保留自身发光尖/宝石尖细节）
    var tipDome = new THREE.SphereGeometry(id === 'rod' ? 0.0048 : 0.0056, 12, 8);
    this._track(null, null, tipDome);
    var tipCap = new THREE.Mesh(tipDome, tipMat);
    tipCap.scale.set(0.75, 1, 1);
    tipCap.position.set(0.0036, 0, 0);
    tipCap.castShadow = false;
    group.add(tipCap);

    if (id === 'rod') {
      this._addCueCyl(group, 0.004, 0.044, 0.0046, 0.0052, tipMat, 14);
      var rodShaftMat = this._makeCueMat(model, { color: '#154b5e', roughness: 0.26, metalness: 0.45 });
      var rodTrimMat = this._makeCueMat(model, { color: '#d4b05c', roughness: 0.24, metalness: 0.86 });
      var cyanGlowMat = this._makeCueMat(model, {
        color: '#46f0ff', emissive: '#16a8cf', emissiveIntensity: 0.78, roughness: 0.16, metalness: 0.18
      });
      var chromeMat = this._makeCueMat(model, { color: '#d6dde4', roughness: 0.20, metalness: 0.88 });
      this._addCueCyl(group, 0.044, 0.76, 0.0052, 0.0094, rodShaftMat, 16);
      // 5 枚导线金属环（微倾上方立环，正俯视角亦清晰可辨）
      var guides = [0.16, 0.28, 0.41, 0.55, 0.69];
      for (var gi = 0; gi < guides.length; gi++) {
        var gx = guides[gi];
        var gr = 0.0052 + (0.0094 - 0.0052) * ((gx - 0.044) / (0.76 - 0.044));
        var ringG = new THREE.RingGeometry(0.0052, 0.0078, 12);
        ringG.rotateY(Math.PI * 0.5);
        this._track(null, null, ringG);
        var rMesh = new THREE.Mesh(ringG, chromeMat);
        rMesh.position.set(gx, 0.003, gr + 0.0085);
        rMesh.rotation.x = -0.35;
        rMesh.castShadow = false;
        group.add(rMesh);
        var postG = new THREE.BoxGeometry(0.0045, 0.0024, 0.0075);
        this._track(null, null, postG);
        var post = new THREE.Mesh(postG, chromeMat);
        post.position.set(gx, 0.001, gr + 0.0030);
        group.add(post);
        this._addCueCyl(group, gx - 0.004, gx + 0.004, gr + 0.0005, gr + 0.0005, rodTrimMat, 12, false);
      }
      // 纺车渔轮座 + 立体渔轮 + 金青线轮 + 摇柄（侧展角度在 0°/10° 下皆立体凸显）
      this._addCueCyl(group, 0.76, 0.89, 0.0102, 0.0114, rodTrimMat, 16);
      var reelGrp = new THREE.Group();
      reelGrp.position.set(0.83, 0.010, 0.012);
      reelGrp.rotation.x = -0.92;
      var reelStemG = new THREE.BoxGeometry(0.022, 0.006, 0.018);
      this._track(null, null, reelStemG);
      var reelStem = new THREE.Mesh(reelStemG, rodTrimMat);
      reelStem.position.set(0, 0, 0.008);
      reelGrp.add(reelStem);
      var spoolG = new THREE.CylinderGeometry(0.020, 0.020, 0.018, 18);
      spoolG.rotateX(Math.PI * 0.5);
      this._track(null, null, spoolG);
      var spool = new THREE.Mesh(spoolG, cyanGlowMat);
      spool.position.set(0, 0.015, 0.018);
      spool.castShadow = false;
      reelGrp.add(spool);
      var rimReelG = new THREE.CylinderGeometry(0.024, 0.024, 0.008, 18);
      rimReelG.rotateX(Math.PI * 0.5);
      this._track(null, null, rimReelG);
      var rimReel = new THREE.Mesh(rimReelG, rodTrimMat);
      rimReel.position.set(0, 0.023, 0.018);
      rimReel.castShadow = false;
      reelGrp.add(rimReel);
      var crankG = new THREE.BoxGeometry(0.005, 0.006, 0.030);
      this._track(null, null, crankG);
      var crank = new THREE.Mesh(crankG, chromeMat);
      crank.position.set(-0.010, 0.027, 0.026);
      crank.rotation.y = 0.48;
      reelGrp.add(crank);
      var knobG = new THREE.CylinderGeometry(0.0055, 0.0055, 0.014, 10);
      this._track(null, null, knobG);
      var knob = new THREE.Mesh(knobG, cyanGlowMat);
      knob.position.set(-0.020, 0.032, 0.036);
      reelGrp.add(knob);
      group.add(reelGrp);
      // 握把 + 尾端发光晶石
      var tealGripMat = this._makeCueMat(model, { color: '#0d2630', map: this._getCueTex('carbonWeave'), roughness: 0.45 });
      this._addCueCyl(group, 0.89, 1.24, 0.0114, 0.0128, tealGripMat, 16);
      this._addCueCyl(group, 1.24, 1.258, 0.0128, 0.0132, rodTrimMat, 16);
      var pomG = new THREE.SphereGeometry(0.0135, 14, 10);
      this._track(null, null, pomG);
      var pom = new THREE.Mesh(pomG, cyanGlowMat);
      pom.scale.set(1.4, 1, 1);
      pom.position.set(1.266, 0, 0);
      pom.castShadow = false;
      group.add(pom);
    } else if (id === 'pistol') {
      this._addCueCyl(group, 0.004, 0.028, 0.0054, 0.0059, ferMat, 14);
      var steelMat = this._makeCueMat(model, { color: '#22272e', roughness: 0.25, metalness: 0.78 });
      var recMat = this._makeCueMat(model, { color: '#3b424c', roughness: 0.28, metalness: 0.72 });
      var brassBandMat = this._makeCueMat(model, { color: '#cda554', roughness: 0.24, metalness: 0.85 });
      var lensMat = this._makeCueMat(model, { color: '#c48628', emissive: '#382208', emissiveIntensity: 0.45, roughness: 0.14, metalness: 0.40 });
      var walnutStockMat = this._makeCueMat(model, { map: this._getCueTex('mapleWood'), color: '#7a4424', roughness: 0.36, metalness: 0.06 });

      // 狙击长枪管 + 金环
      this._addCueCyl(group, 0.028, 0.56, 0.0059, 0.0092, steelMat, 16);
      this._addCueCyl(group, 0.56, 0.585, 0.0102, 0.0112, brassBandMat, 16);
      // 机匣 + 右侧拉栓柄
      this._addCueCyl(group, 0.585, 0.82, 0.0116, 0.0128, recMat, 16);
      var recTopG = new THREE.BoxGeometry(0.22, 0.016, 0.014);
      this._track(null, null, recTopG);
      var recTop = new THREE.Mesh(recTopG, steelMat);
      recTop.position.set(0.70, 0, 0.009);
      recTop.castShadow = false;
      group.add(recTop);
      var boltArmG = new THREE.CylinderGeometry(0.0028, 0.0028, 0.024, 10);
      this._track(null, null, boltArmG);
      var boltArm = new THREE.Mesh(boltArmG, recMat);
      boltArm.position.set(0.73, 0.016, 0.005);
      boltArm.rotation.z = -0.35;
      group.add(boltArm);
      var boltBallG = new THREE.SphereGeometry(0.0058, 10, 8);
      this._track(null, null, boltBallG);
      var boltBall = new THREE.Mesh(boltBallG, brassBandMat);
      boltBall.position.set(0.738, 0.026, 0.005);
      group.add(boltBall);

      // 顶部高倍光学瞄准镜
      var scopeGrp = new THREE.Group();
      scopeGrp.position.set(0, 0, 0.028);
      var mntG = new THREE.BoxGeometry(0.018, 0.018, 0.020);
      this._track(null, null, mntG);
      var m1 = new THREE.Mesh(mntG, steelMat); m1.position.set(0.62, 0, -0.010); scopeGrp.add(m1);
      var m2 = new THREE.Mesh(mntG, steelMat); m2.position.set(0.74, 0, -0.010); scopeGrp.add(m2);
      this._addCueCyl(scopeGrp, 0.57, 0.76, 0.010, 0.010, steelMat, 14);
      this._addCueCyl(scopeGrp, 0.52, 0.57, 0.0155, 0.010, steelMat, 14);
      this._addCueCyl(scopeGrp, 0.76, 0.81, 0.010, 0.014, steelMat, 14);
      var turretG = new THREE.CylinderGeometry(0.006, 0.006, 0.012, 12);
      turretG.rotateX(Math.PI * 0.5);
      this._track(null, null, turretG);
      var turret = new THREE.Mesh(turretG, brassBandMat);
      turret.position.set(0.68, 0, 0.012);
      scopeGrp.add(turret);
      var lensG = new THREE.CircleGeometry(0.0135, 14);
      lensG.rotateY(-Math.PI * 0.5);
      this._track(null, null, lensG);
      var lens = new THREE.Mesh(lensG, lensMat);
      lens.position.set(0.519, 0, 0);
      scopeGrp.add(lens);
      group.add(scopeGrp);

      // 人体工学胡桃木步枪托（微倾呈现弯曲握把与托底轮廓，顶视角一目了然）
      var stockShape = new THREE.Shape();
      stockShape.moveTo(0.78, 0.012);
      stockShape.lineTo(0.95, 0.011);
      stockShape.quadraticCurveTo(1.06, 0.015, 1.205, 0.011);
      stockShape.lineTo(1.215, -0.048);
      stockShape.quadraticCurveTo(1.06, -0.032, 0.94, -0.015);
      stockShape.quadraticCurveTo(0.895, -0.058, 0.865, -0.060);
      stockShape.quadraticCurveTo(0.835, -0.056, 0.842, -0.018);
      stockShape.lineTo(0.78, -0.010);
      stockShape.closePath();
      var stockGeo = new THREE.ExtrudeGeometry(stockShape, {
        depth: 0.022, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2
      });
      stockGeo.translate(0, 0, -0.011);
      this._track(null, null, stockGeo);
      var stockMesh = new THREE.Mesh(stockGeo, walnutStockMat);
      stockMesh.rotation.x = 1.24;
      stockMesh.castShadow = false;
      group.add(stockMesh);
      var buttPadG = new THREE.BoxGeometry(0.009, 0.056, 0.024);
      this._track(null, null, buttPadG);
      var buttPad = new THREE.Mesh(buttPadG, rubberMat);
      buttPad.position.set(1.213, -0.012, -0.015);
      buttPad.rotation.x = 1.24;
      group.add(buttPad);
    } else if (id === 'wand') {
      var sapMat = this._makeCueMat(model, { color: '#4ea8ff', emissive: '#1e66cc', emissiveIntensity: 0.65, roughness: 0.18 });
      var wandBodyMat = this._makeCueMat(model, { color: '#2b1248', roughness: 0.28, metalness: 0.22 });
      var helixGoldMat = this._makeCueMat(model, { color: '#ffe37a', emissive: '#8a6612', emissiveIntensity: 0.50, roughness: 0.22, metalness: 0.65 });
      var helixAquaMat = this._makeCueMat(model, { color: '#56ffd4', emissive: '#12986e', emissiveIntensity: 0.60, roughness: 0.20, metalness: 0.25 });
      var orbMat = this._makeCueMat(model, { color: '#38fab4', emissive: '#109c68', emissiveIntensity: 0.88, roughness: 0.12, metalness: 0.10 });

      this._addCueCyl(group, 0.004, 0.016, 0.0048, 0.0052, sapMat, 14);
      this._addCueCyl(group, 0.016, 0.024, 0.0052, 0.0054, goldMat, 14);
      this._addCueCyl(group, 0.024, 1.155, 0.0052, 0.0098, wandBodyMat, 16);

      // 双螺旋 3D 光丝缠绕魔杖（金丝 + 翡翠流光藤）
      var ptsA = [], ptsB = [], radA = [], radB = [];
      var hSteps = 46;
      for (var hi = 0; hi <= hSteps; hi++) {
        var ht = hi / hSteps;
        var hx = 0.48 + ht * (1.145 - 0.48);
        var env = Math.sin(clamp(ht * 5.0, 0, 1) * Math.PI * 0.5) * Math.sin(clamp((1 - ht) * 7.0, 0.18, 1) * Math.PI * 0.5);
        var amp = (0.013 + 0.011 * ht) * env;
        var phi = ht * TAU * 3.1;
        ptsA.push(new THREE.Vector3(hx, Math.cos(phi) * amp, Math.sin(phi) * amp));
        ptsB.push(new THREE.Vector3(hx, Math.cos(phi + Math.PI) * amp, Math.sin(phi + Math.PI) * amp));
        var tr = 0.0028 + 0.0014 * Math.sin(ht * Math.PI);
        radA.push(tr);
        radB.push(tr * 0.94);
      }
      var geoA = createCurveTubeGeo(ptsA, radA, 8);
      var geoB = createCurveTubeGeo(ptsB, radB, 8);
      this._track(null, null, geoA);
      this._track(null, null, geoB);
      var mA = new THREE.Mesh(geoA, helixGoldMat); mA.castShadow = false; group.add(mA);
      var mB = new THREE.Mesh(geoB, helixAquaMat); mB.castShadow = false; group.add(mB);

      // 尾部新月金托 + 发光翠绿魔法晶球
      var cresc = new THREE.Shape();
      cresc.absarc(0, 0, 0.036, Math.PI * 0.30, Math.PI * 1.70, false);
      cresc.absarc(0.010, 0, 0.029, Math.PI * 1.65, Math.PI * 0.35, true);
      cresc.closePath();
      var crescGeo = new THREE.ExtrudeGeometry(cresc, {
        depth: 0.010, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 16
      });
      crescGeo.translate(1.198, 0, -0.005);
      this._track(null, null, crescGeo);
      var crescMesh = new THREE.Mesh(crescGeo, helixGoldMat);
      crescMesh.castShadow = false;
      group.add(crescMesh);

      var orbGeo = new THREE.SphereGeometry(0.021, 18, 14);
      this._track(null, null, orbGeo);
      var orbMesh = new THREE.Mesh(orbGeo, orbMat);
      orbMesh.position.set(1.202, 0, 0);
      orbMesh.castShadow = false;
      group.add(orbMesh);
    } else if (id === 'golf') {
      this._addCueCyl(group, 0.004, 0.028, 0.0054, 0.0058, ferMat, 14);
      this._addCueCyl(group, 0.026, 0.031, 0.0058, 0.0060, goldMat, 14);
      var tiShaftMat = this._makeCueMat(model, { color: '#ced6dc', roughness: 0.22, metalness: 0.84 });
      var ringDarkMat = this._makeCueMat(model, { color: '#2b3238', roughness: 0.38, metalness: 0.55 });
      var gripMat = this._makeCueMat(model, { map: this._getCueTex('emeraldGrip'), roughness: 0.48, metalness: 0.04 });
      var putterMetalMat = this._makeCueMat(model, { color: '#c8d0d7', roughness: 0.20, metalness: 0.86 });
      var emeraldGemMat = this._makeCueMat(model, { color: '#34f288', emissive: '#10944a', emissiveIntensity: 0.72, roughness: 0.14 });

      // 4 段分段式金属推杆前节
      var stages = [[0.031, 0.19, 0.0058, 0.0070], [0.19, 0.36, 0.0074, 0.0086], [0.36, 0.53, 0.0090, 0.0102], [0.53, 0.68, 0.0106, 0.0118]];
      for (var si = 0; si < stages.length; si++) {
        var st = stages[si];
        this._addCueCyl(group, st[0], st[1], st[2], st[3], tiShaftMat, 16);
        if (si > 0) this._addCueCyl(group, st[0] - 0.004, st[0] + 0.003, st[2] + 0.0005, st[2] + 0.0005, ringDarkMat, 16, false);
      }
      // 墨绿防滑缠把与双金环
      this._addCueCyl(group, 0.68, 0.70, 0.0124, 0.0130, goldMat, 16);
      this._addCueCyl(group, 0.70, 1.03, 0.0130, 0.0142, gripMat, 16);
      this._addCueCyl(group, 1.03, 1.055, 0.0144, 0.0148, goldMat, 16);

      // 宽幅流线形果岭推杆银灰金属头 + 中线准星槽 + 3 颗绿宝石
      var headShape = new THREE.Shape();
      headShape.moveTo(1.05, -0.014);
      headShape.quadraticCurveTo(1.08, -0.044, 1.15, -0.045);
      headShape.lineTo(1.235, -0.036);
      headShape.quadraticCurveTo(1.26, 0, 1.235, 0.036);
      headShape.lineTo(1.15, 0.045);
      headShape.quadraticCurveTo(1.08, 0.044, 1.05, 0.014);
      headShape.closePath();
      var headGeo = new THREE.ExtrudeGeometry(headShape, {
        depth: 0.020, bevelEnabled: true, bevelThickness: 0.0025, bevelSize: 0.0025, bevelSegments: 2
      });
      headGeo.translate(0, 0, -0.010);
      this._track(null, null, headGeo);
      var headMesh = new THREE.Mesh(headGeo, putterMetalMat);
      headMesh.castShadow = false;
      group.add(headMesh);

      var slotG = new THREE.BoxGeometry(0.115, 0.007, 0.004);
      this._track(null, null, slotG);
      var slotMesh = new THREE.Mesh(slotG, ringDarkMat);
      slotMesh.position.set(1.155, 0, 0.0118);
      group.add(slotMesh);

      var gemG = new THREE.SphereGeometry(0.0052, 10, 8);
      this._track(null, null, gemG);
      var gemPos = [[1.115, 0], [1.185, 0.024], [1.185, -0.024]];
      for (var gpi = 0; gpi < gemPos.length; gpi++) {
        var gm = new THREE.Mesh(gemG, emeraldGemMat);
        gm.position.set(gemPos[gpi][0], gemPos[gpi][1], 0.0125);
        group.add(gm);
      }
    } else if (id === 'dragon') {
      this._addCueCyl(group, 0.004, 0.030, 0.0056, 0.0061, ferMat, 14);
      var obsMat = this._makeCueMat(model, { color: '#161519', roughness: 0.30, metalness: 0.32 });
      var dragGoldMat = this._makeCueMat(model, { color: '#eec556', roughness: 0.18, metalness: 0.90 });
      var scaleMat = this._makeCueMat(model, { map: this._getCueTex('dragonScale'), color: '#d8cfb4', roughness: 0.24, metalness: 0.78 });
      var jadeGlowMat = this._makeCueMat(model, { color: '#56e6c8', emissive: '#14846c', emissiveIntensity: 0.65, roughness: 0.18, metalness: 0.20 });
      var eyeMat = this._makeCueMat(model, { color: '#ffe668', emissive: '#cc8814', emissiveIntensity: 0.9, roughness: 0.15 });

      // 乌金前节 + 4 条金色流光镶筋 + 青铜龙纹中轮
      this._addCueCyl(group, 0.030, 0.65, 0.0061, 0.0102, obsMat, 16);
      this._addCueInlays(group, 0.06, 0.64, 0.0080, dragGoldMat, 4, 0.0022);
      this._addCueCyl(group, 0.65, 0.70, 0.0108, 0.0114, dragGoldMat, 16);
      this._addCueCyl(group, 0.70, 1.18, 0.0108, 0.0132, obsMat, 16);

      // 3.5 圈盘绕立体的金属鳞甲龙身
      var dPts = [], dRad = [];
      var dSteps = 54;
      for (var di = 0; di <= dSteps; di++) {
        var dt2 = di / dSteps;
        var dx = 0.68 + dt2 * (1.20 - 0.68);
        var coilR = 0.012 + 0.004 * dt2;
        var angD = dt2 * TAU * 3.4;
        dPts.push(new THREE.Vector3(dx, Math.cos(angD) * coilR, Math.sin(angD) * coilR));
        dRad.push(0.0032 + 0.0068 * Math.pow(dt2, 0.65));
      }
      var dragBodyGeo = createCurveTubeGeo(dPts, dRad, 9);
      this._track(null, null, dragBodyGeo);
      var dragBody = new THREE.Mesh(dragBodyGeo, scaleMat);
      dragBody.castShadow = false;
      group.add(dragBody);

      // 雕刻 3D 金翠神龙首
      var headBlk = new THREE.Shape();
      headBlk.moveTo(1.16, -0.014);
      headBlk.lineTo(1.22, -0.024);
      headBlk.lineTo(1.29, -0.016);
      headBlk.lineTo(1.318, -0.004);
      headBlk.lineTo(1.312, 0.012);
      headBlk.lineTo(1.245, 0.026);
      headBlk.lineTo(1.17, 0.016);
      headBlk.closePath();
      var dhGeo = new THREE.ExtrudeGeometry(headBlk, {
        depth: 0.024, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2
      });
      dhGeo.translate(0, 0, -0.012);
      this._track(null, null, dhGeo);
      var dhMesh = new THREE.Mesh(dhGeo, dragGoldMat);
      dhMesh.rotation.x = 0.35;
      dhMesh.castShadow = false;
      group.add(dhMesh);

      // 后掠金角与苍翠龙鬃（沿 +X 向后上方昂扬舒展）
      var hornGeo = new THREE.ConeGeometry(0.0055, 0.072, 8);
      hornGeo.rotateZ(-Math.PI * 0.42);
      this._track(null, null, hornGeo);
      var hL = new THREE.Mesh(hornGeo, dragGoldMat); hL.position.set(1.275, 0.022, 0.018); hL.rotation.z = 0.42; group.add(hL);
      var hR = new THREE.Mesh(hornGeo, dragGoldMat); hR.position.set(1.275, -0.022, 0.018); hR.rotation.z = -0.42; group.add(hR);

      var maneGeo = new THREE.ConeGeometry(0.0085, 0.056, 8);
      maneGeo.rotateZ(-Math.PI * 0.46);
      this._track(null, null, maneGeo);
      var mL = new THREE.Mesh(maneGeo, jadeGlowMat); mL.position.set(1.265, 0.025, 0.006); mL.rotation.z = 0.52; group.add(mL);
      var mR = new THREE.Mesh(maneGeo, jadeGlowMat); mR.position.set(1.265, -0.025, 0.006); mR.rotation.z = -0.52; group.add(mR);

      var eyeG = new THREE.SphereGeometry(0.0042, 8, 6);
      this._track(null, null, eyeG);
      var e1 = new THREE.Mesh(eyeG, eyeMat); e1.position.set(1.248, 0.014, 0.013); group.add(e1);
      var e2 = new THREE.Mesh(eyeG, eyeMat); e2.position.set(1.248, -0.014, 0.013); group.add(e2);
    } else {
      // 经典 5 支：oak / maple / carbon / rosewood / gold
      this._addCueCyl(group, 0.004, 0.030, 0.0054, 0.0059, ferMat, 16);
      if (id === 'oak' || id === 'rosewood' || id === 'gold') {
        this._addCueCyl(group, 0.028, 0.033, 0.0059, 0.0061, goldMat, 16, false);
      }

      var isCarbon = id === 'carbon';
      var shaftMat = isCarbon
        ? this._makeCueMat(model, { map: this._getCueTex('carbonWeave'), roughness: 0.34, metalness: 0.24 })
        : this._makeCueMat(model, {
          map: this._getCueTex(id === 'maple' ? 'mapleWood' : 'oakWood'),
          color: id === 'gold' ? '#f4da9a' : (id === 'rosewood' ? '#eed8b6' : '#ffffff'),
          roughness: 0.30, metalness: 0.04
        });
      this._addCueCyl(group, 0.032, 0.715, 0.0059, 0.0098, shaftMat, 16);

      // 中轮接环（maple 含白环+银接牙，rosewood/gold 含双环，oak/carbon 含精密螺纹环）
      if (id === 'maple') {
        this._addCueCyl(group, 0.692, 0.718, 0.0098, 0.0101, ferMat, 16);
        this._addCueCyl(group, 0.718, 0.760, 0.0101, 0.0104, goldMat, 16);
      } else if (id === 'carbon') {
        var slateMat = this._makeCueMat(model, { color: '#74869c', roughness: 0.24, metalness: 0.80 });
        this._addCueCyl(group, 0.695, 0.720, 0.0098, 0.0101, slateMat, 16);
        this._addCueCyl(group, 0.720, 0.758, 0.0101, 0.0104, goldMat, 16);
      } else {
        var preBandCol = id === 'gold' ? '#e7bf58' : (id === 'rosewood' ? '#e0b85c' : '#d0a852');
        var preMat = this._makeCueMat(model, { color: preBandCol, roughness: 0.26, metalness: 0.75 });
        this._addCueCyl(group, 0.696, 0.718, 0.0098, 0.0100, preMat, 16);
        this._addCueCyl(group, 0.718, 0.760, 0.0100, 0.0104, goldMat, 16);
      }

      // 前臂过渡段
      var foreMat = isCarbon
        ? shaftMat
        : this._makeCueMat(model, {
          map: this._getCueTex(id === 'maple' ? 'mapleWood' : 'oakWood'),
          color: id === 'gold' ? '#efc974' : (id === 'rosewood' ? '#e4c49a' : '#d9ba8f'),
          roughness: 0.30, metalness: 0.04
        });
      this._addCueCyl(group, 0.760, 0.840, 0.0104, 0.0110, foreMat, 16);

      // 装饰环 + 签名握把（gold 斜缠鎏金黑把、rosewood 烈焰红把、carbon 黑编织、oak/maple 深棕麻线）
      var cuffMat = id === 'rosewood'
        ? this._makeCueMat(model, { color: '#df3424', roughness: 0.28, metalness: 0.16 })
        : (id === 'maple' || id === 'gold' ? goldMat : ferMat);
      this._addCueCyl(group, 0.840, 0.858, 0.0110, 0.0112, cuffMat, 16);
      var wrapMat = id === 'gold'
        ? this._makeCueMat(model, { map: this._getCueTex('goldHelixWrap'), roughness: 0.34, metalness: 0.30 })
        : (id === 'rosewood'
          ? this._makeCueMat(model, { map: this._getCueTex('crimsonWrap'), roughness: 0.56, metalness: 0.04 })
          : (id === 'carbon'
            ? this._makeCueMat(model, { map: this._getCueTex('carbonWeave'), color: '#14161a', roughness: 0.52, metalness: 0.14 })
            : this._makeCueMat(model, { map: this._getCueTex('linenBrown'), roughness: 0.62, metalness: 0.02 })));
      this._addCueCyl(group, 0.858, 1.185, 0.0112, 0.0132, wrapMat, 16);
      this._addCueCyl(group, 1.185, 1.204, 0.0132, 0.0134, cuffMat, 16);

      // 后把段 + 四向镶嵌插角 + 金属尾环 + 橡胶尾堵
      var buttColor = id === 'gold' ? '#e7bd52' : (id === 'rosewood' ? '#701b18' : (id === 'maple' ? '#9e5d2c' : (id === 'carbon' ? '#2c313a' : '#cfa878')));
      var buttMat = this._makeCueMat(model, {
        map: isCarbon ? this._getCueTex('carbonWeave') : this._getCueTex('oakWood'),
        color: buttColor,
        roughness: id === 'gold' ? 0.22 : 0.30,
        metalness: id === 'gold' ? 0.72 : (isCarbon ? 0.28 : 0.06)
      });
      this._addCueCyl(group, 1.204, 1.402, 0.0134, 0.0148, buttMat, 16);
      var inlayMat = id === 'rosewood' ? cuffMat : (id === 'gold' ? rubberMat : (isCarbon ? goldMat : this._makeCueMat(model, { color: '#2b180e', roughness: 0.45 })));
      this._addCueInlays(group, 1.23, 1.38, 0.0128, inlayMat, 4, 0.0036);
      this._addCueCyl(group, 1.402, 1.422, 0.0148, 0.0148, goldMat, 16);
      this._addCueCyl(group, 1.422, 1.450, 0.0148, 0.0130, rubberMat, 14);
    }

    this._applyCueClipping(model);
    this._cueModels[id] = model;
    this._cuePivot.add(group);
    return model;
  };

  Renderer3D.prototype._setCueOpacity = function (model, alpha) {
    if (!model || !model.mats) return;
    if (Math.abs((model.lastAlpha == null ? 1 : model.lastAlpha) - alpha) < 0.008) return;
    model.lastAlpha = alpha;
    for (var i = 0; i < model.mats.length; i++) {
      var m = model.mats[i];
      var a = (m.userData.baseOpacity != null ? m.userData.baseOpacity : 1) * alpha;
      var wantTrans = m.userData.baseTransparent || a < 0.995;
      if (m.transparent !== wantTrans) {
        m.transparent = wantTrans;
        m.needsUpdate = true;
      }
      m.opacity = a;
    }
  };

  Renderer3D.prototype._updateCue = function (state, step, wasMenu) {
    if (!this._cueRoot || !this._cuePivot) return false;
    var world = state && state.world;
    var aim = (state && state.aim) || {};
    var cueBall = world && (world.cueBall || (world.getBall ? world.getBall('cue') : null));
    var def = (state && state.cue) || (this.owner && this.owner._getCueDef ? this.owner._getCueDef(state) : null);
    var cueId = (def && def.id) || 'oak';
    var R = this._ballR, hw = this._tableW * 0.5, hh = this._tableH * 0.5;

    // 取消/新开局时清掉残留出杆动画
    if (state && (state.phase === 'menu' || (state.phase === 'aim' && aim.visible && aim.showCue !== false && this._cueAnim && this._cueAnim.t > 0.04))) {
      this._cueAnim = null;
    }

    var showAimCue = !!(cueBall && cueBall.active && aim.visible !== false && aim.showCue !== false);
    var cueSig = '';
    var pose = null;

    if (showAimCue) {
      var ang = (typeof aim.angle === 'number' && isFinite(aim.angle)) ? aim.angle : 0;
      var pwr = clamp(typeof aim.power === 'number' ? aim.power : 0, 0, 1);
      var sx = clamp(typeof aim.spinX === 'number' ? aim.spinX : 0, -1, 1);
      var sy = clamp(typeof aim.spinY === 'number' ? aim.spinY : 0, -1, 1);
      var gap = 0.035 + pwr * 0.22;
      var alpha = aim.isOpponent ? 0.84 : 1.0;

      this._lastAimPose = {
        valid: true, angle: ang, power: pwr, cueX: cueBall.x, cueY: cueBall.y,
        spinX: sx, spinY: sy, cueId: cueId, isOpponent: !!aim.isOpponent
      };
      pose = { x: cueBall.x, y: cueBall.y, angle: ang, spinX: sx, spinY: sy, gap: gap, alpha: alpha, cueId: cueId };
      cueSig = cueId + '|' + ((ang * 1e4) | 0) + '|' + ((gap * 1e4) | 0) + '|' + ((cueBall.x * 1e4) | 0) + '|' + ((cueBall.y * 1e4) | 0) + '|' + ((sx * 100) | 0) + '|' + ((sy * 100) | 0) + '|' + (aim.isOpponent ? 1 : 0);
    } else if (this._cueAnim && this._cueAnim.active) {
      var an = this._cueAnim;
      an.t += step;
      var hitDur = 0.068;
      var holdDur = 0.19;
      var fadeDur = 0.36;
      if (an.t >= fadeDur) {
        an.active = false;
      } else {
        var fwd = -(0.042 + an.power * 0.075);
        var curGap = fwd;
        var curAlpha = an.isOpponent ? 0.84 : 1.0;
        if (an.t < hitDur) {
          var u = an.t / hitDur;
          var eIn = u * u;
          curGap = an.gap0 + (fwd - an.gap0) * eIn;
        } else if (an.t >= holdDur) {
          var f = (an.t - holdDur) / (fadeDur - holdDur);
          curGap = fwd + f * 0.06;
          curAlpha *= Math.max(0, 1 - f * f);
        }
        pose = { x: an.x, y: an.y, angle: an.angle, spinX: an.spinX, spinY: an.spinY, gap: curGap, alpha: curAlpha, cueId: an.cueId };
        cueSig = 'anim|' + an.cueId + '|' + ((an.t * 1000) | 0);
      }
    }

    if (!pose) {
      var wasVisible = this._cueRoot.visible;
      this._cueRoot.visible = false;
      if (this._cueShadowMesh) this._cueShadowMesh.visible = false;
      this._lastCueSig = '';
      return wasVisible;
    }

    this._activeCueId = pose.cueId;
    var activeModel = this._getCueModel({ id: pose.cueId, colors: def && def.colors });
    for (var id in this._cueModels) {
      if (Object.prototype.hasOwnProperty.call(this._cueModels, id)) {
        this._cueModels[id].group.visible = (id === pose.cueId);
      }
    }
    this._setCueOpacity(activeModel, pose.alpha);

    // 定位在球心后侧（含塞点微移 + 库边抬高避让）
    var ca = Math.cos(pose.angle), sa = Math.sin(pose.angle);
    var distFromBall = R + pose.gap;
    var lat = pose.spinX * R * 0.36;
    var vert = pose.spinY * R * 0.32;
    var tipWX = (pose.x - hw) - ca * distFromBall - sa * lat;
    var tipWY = -(pose.y - hh) + sa * distFromBall - ca * lat;
    var tipZ = Math.max(R * 0.48, R + vert);

    // 采样杆身沿线是否跨越库边/木框区域，贴库打球时自动抬高后桥避开穿模
    var bx = -ca, by = sa;
    var elevRad = 0.068;
    var samp = [0.04, 0.14, 0.30, 0.52, 0.80];
    for (var si = 0; si < samp.length; si++) {
      var st = samp[si];
      if (st > activeModel.length) break;
      var sxw = tipWX + bx * st;
      var syw = tipWY + by * st;
      if (Math.abs(sxw) >= hw - 0.006 || Math.abs(syw) >= hh - 0.006) {
        var clearanceZ = (Math.abs(sxw) >= hw + this._cush || Math.abs(syw) >= hh + this._cush)
          ? (RAIL_TOP_Z + 0.018)
          : (CUSH_H + 0.016);
        var minH = Math.max(0, clearanceZ - tipZ);
        var reqSlope = minH / Math.max(0.08, st);
        elevRad = Math.max(elevRad, clamp(Math.atan(reqSlope), 0.068, 0.24));
      }
    }

    this._cueRoot.position.set(tipWX, tipWY, tipZ);
    this._cueRoot.rotation.set(0, 0, Math.PI - pose.angle);
    this._cuePivot.rotation.set(0, -elevRad, 0);
    this._cueRoot.visible = true;

    // 与主灯方向 (-0.72, 0.56, 2.95) 一致的零阴影贴图开销桌面软阴影带
    if (this._cueShadowMesh && this._cueShadowMat) {
      var kdx = 0.72 / 2.95, kdy = -0.56 / 2.95;
      var cEl = Math.cos(elevRad), sEl = Math.sin(elevRad);
      var shX0 = tipWX + tipZ * kdx;
      var shY0 = tipWY + tipZ * kdy;
      var buttZ = tipZ + activeModel.length * sEl;
      var shX1 = tipWX + bx * activeModel.length * cEl + buttZ * kdx;
      var shY1 = tipWY + by * activeModel.length * cEl + buttZ * kdy;
      var sdX = shX1 - shX0, sdY = shY1 - shY0;
      this._cueShadowMesh.position.set(shX0, shY0, 0.0012);
      this._cueShadowMesh.rotation.z = Math.atan2(sdY, sdX);
      this._cueShadowMesh.scale.set(Math.max(0.05, Math.hypot(sdX, sdY)), 1, 1);
      this._cueShadowMat.opacity = 0.54 * pose.alpha;
      this._cueShadowMesh.visible = true;
    }

    var changed = wasMenu || (cueSig !== this._lastCueSig);
    this._lastCueSig = cueSig;
    return changed;
  };

  Renderer3D.prototype._uprightCandidates = function () {
    return this.portraitRotate
      ? [this._qPort, this._qPortFlip]
      : [this._qId, this._qFlipY];
  };

  Renderer3D.prototype._pickUprightQuat = function (q) {
    var cands = this._uprightCandidates();
    if (!q) return cands[0];
    var d0 = Math.abs(q.dot(cands[0]));
    var d1 = Math.abs(q.dot(cands[1]));
    return d0 >= d1 ? cands[0] : cands[1];
  };

  Renderer3D.prototype._syncBallRoll = function (ball, entry, dt) {
    var num = ball.number || 0;
    var st = this._ballSpin[num];
    if (!st) {
      st = {
        px: ball.x, py: ball.y,
        still: 0, settling: false, settleT: 0,
        q0: null, qTarget: null
      };
      this._ballSpin[num] = st;
      entry.mesh.quaternion.copy(this._uprightCandidates()[0]);
      return false;
    }
    var dx = ball.x - st.px;
    var dy = -(ball.y - st.py);
    st.px = ball.x;
    st.py = ball.y;

    var ds = Math.hypot(dx, dy);
    var speed = Math.hypot(ball.vx || 0, ball.vy || 0);
    if (ds > 1e-5 && (ds > 0.00025 || speed > 0.005)) {
      st.still = 0;
      st.settling = false;
      var angle = ds / this._ballR;
      this._axTmp.set(-dy / ds, dx / ds, 0).normalize();
      this._qTmp.setFromAxisAngle(this._axTmp, angle);
      entry.mesh.quaternion.premultiply(this._qTmp);
      if (ball.spinX && speed > 0.02) {
        var yaw = clamp(ball.spinX, -1, 1) * (dt || 1 / 60) * Math.min(8, speed * 2.5);
        this._axTmp.set(0, 0, 1);
        this._qTmp.setFromAxisAngle(this._axTmp, yaw);
        entry.mesh.quaternion.premultiply(this._qTmp);
      }
      return false;
    }

    // 与 2D 方案一致：停稳后自动将球号平滑回正朝上，便于辨认球号
    if (!st.settling) {
      st.still += dt;
      if (st.still >= 0.06) {
        var target = this._pickUprightQuat(entry.mesh.quaternion);
        if (Math.abs(entry.mesh.quaternion.dot(target)) < 0.9996) {
          st.settling = true;
          st.settleT = 0;
          st.q0 = entry.mesh.quaternion.clone();
          st.qTarget = target.clone();
        } else {
          entry.mesh.quaternion.copy(target);
        }
      }
    }
    if (st.settling) {
      st.settleT += dt;
      var u = clamp(st.settleT / 0.16, 0, 1);
      var ease = u * u * (3 - 2 * u);
      entry.mesh.quaternion.copy(st.q0).slerp(st.qTarget, ease);
      if (u >= 1) {
        entry.mesh.quaternion.copy(st.qTarget);
        st.settling = false;
        st.still = 0;
        return false;
      }
      return true;
    }
    return false;
  };

  Renderer3D.prototype.render = function (state, dt, isMenu, shakeX, shakeY) {
    if (!this.active || !this.gl || !this.scene || !this.camera) return;
    if (isMenu && this._lastIsMenu && this._dirtyFrames <= 0) return;
    var step = clamp(typeof dt === 'number' ? dt : 1 / 60, 0.001, 0.05);
    var hw = this._tableW * 0.5, hh = this._tableH * 0.5, R = this._ballR;

    var n, entry;
    for (n = 0; n <= 15; n++) {
      entry = this._balls[n];
      if (!entry) continue;
      entry.mesh.visible = false;
      entry.shadow.visible = false;
    }

    if (isMenu) {
      if (this._lastIsMenu && this._dirtyFrames <= 0) {
        return;
      }
      var enteringMenu = !this._lastIsMenu;
      this._lastIsMenu = true;
      this._renderedOnce = true;
      this._lastActiveTs = 0;
      if (this._dirtyFrames > 0) this._dirtyFrames--;
      this._ballSpin = {};
      this._pocketDrops = [];
      this._cueAnim = null;
      this._lastAimPose = null;
      this._camPanX = 0;
      this._camPanY = 0;
      this._camExtraTilt = 0;
      this._camZoom = 0;
      this._camImpulseZoom = 0;
      this._camImpulseT = 0;
      if (this._cueRoot) this._cueRoot.visible = false;
      if (this._cueShadowMesh) this._cueShadowMesh.visible = false;
      if (enteringMenu && this.gl.shadowMap && this.gl.shadowMap.enabled) this.gl.shadowMap.needsUpdate = true;
      this._syncMedallionRes(true);
      // 首页背景呈现稳定倾角的 3D 球桌与开球堆（兼容竖屏，静态零耗电；微尘粒子在 2D 上层持续飘动）
      var aspect = this.cssW / Math.max(1, this.cssH);
      var menuDist = aspect < 1 ? (3.65 / Math.max(0.56, Math.sqrt(aspect))) : 3.65;
      this.camera.up.set(0, 1, 0);
      this.camera.clearViewOffset();
      this.camera.aspect = aspect;
      this.camera.fov = 30;
      this.camera.position.set(
        aspect < 1 ? 0.52 : 0.36,
        -1.38 * (aspect < 1 ? 1.15 : 1),
        menuDist * 0.86
      );
      this.camera.lookAt(aspect < 1 ? 0.30 : 0.18, 0.04, 0);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld(true);

      if (state && state.world && state.world.balls) {
        var mb = state.world.balls;
        for (var mi = 0; mi < mb.length; mi++) {
          var b0 = mb[mi];
          if (!b0 || !b0.active) continue;
          entry = this._balls[b0.number || 0];
          if (!entry) continue;
          entry.mesh.visible = true;
          entry.mesh.quaternion.copy(this._qId);
          entry.mesh.position.set(b0.x - hw, -(b0.y - hh), R);
          entry.shadow.visible = true;
          entry.shadow.position.set(b0.x - hw, -(b0.y - hh), 0.0008);
          entry.mat.opacity = 1;
          entry.mat.transparent = false;
          if (entry.capMat) entry.capMat.opacity = 1;
        }
      }
      this.gl.render(this.scene, this.camera);
      this._perf.framesRendered++;
      // 切出菜单回到对局时恢复准确相机
      this._cameraNeedsReset = true;
      return;
    }

    var wasMenu = this._lastIsMenu;
    this._lastIsMenu = false;

    if (this._cameraNeedsReset) {
      this._cameraNeedsReset = false;
      this._curTiltDeg = this.tiltDeg;
      this._dirtyFrames = Math.max(this._dirtyFrames, 3);
      this._updateCamera();
      this._syncMedallionRes(false);
    }

    var world = state && state.world;
    var sigParts = [];
    var anySettling = false;
    var ballsMoving = !!(this._cueAnim && this._cueAnim.active);
    if (world && world.balls) {
      var balls = world.balls;
      for (var i = 0; i < balls.length; i++) {
        var ball = balls[i];
        if (!ball || !ball.active) continue;
        if (Math.hypot(ball.vx || 0, ball.vy || 0) > 0.025) ballsMoving = true;
        var num = ball.number || 0;
        entry = this._balls[num];
        if (!entry) continue;
        if (this._syncBallRoll(ball, entry, step)) anySettling = true;
        entry.mesh.visible = true;
        entry.mesh.scale.setScalar(1);
        entry.mesh.position.set(ball.x - hw, -(ball.y - hh), R);
        entry.mat.transparent = false;
        entry.mat.opacity = 1;
        if (entry.capMat) entry.capMat.opacity = 1;
        entry.shadow.visible = true;
        entry.shadow.position.set(ball.x - hw, -(ball.y - hh), 0.0008);
        sigParts.push(num + ':' + ((ball.x * 1e4) | 0) + ':' + ((ball.y * 1e4) | 0));
      }
    }
    var sig = sigParts.join(';');
    var cueChanged = this._updateCue(state, step, wasMenu);
    var hadDrops = !!this._hadPocketDrops || this._pocketDrops.length > 0;
    var camMoved = this._stepCamera(step, state, ballsMoving || hadDrops);

    // 同步屏震偏移（与 2D 层的 offX/offY 同一像素幅度）
    var sx = shakeX || 0, sy = shakeY || 0;
    var shakeMoved = false;
    if (sx || sy || camMoved) {
      this._updateCamera(sx, sy);
      this._shakeOffsetApplied = !!(sx || sy);
      shakeMoved = true;
    } else if (this._shakeOffsetApplied) {
      this._shakeOffsetApplied = false;
      this._dirtyFrames = Math.max(this._dirtyFrames, 2);
      this._updateCamera(0, 0);
    }
    if (this._tiltJustSettled) {
      this._tiltJustSettled = false;
      if (this.owner && typeof this.owner._onAfterResize === 'function') this.owner._onAfterResize();
    }

    var posChanged = wasMenu || sig !== this._lastBallSig || hadDrops;
    var ballsChanged = posChanged || anySettling || !!this._wasSettling;
    this._lastBallSig = sig;
    this._wasSettling = anySettling;
    if (!ballsChanged && !cueChanged && !shakeMoved && !camMoved && this._dirtyFrames <= 0) {
      this._lastActiveTs = 0;
      this._lastCamTs = 0;
      return;
    }
    if (posChanged && this.gl.shadowMap && this.gl.shadowMap.enabled) this.gl.shadowMap.needsUpdate = true;
    if (this._dirtyFrames > 0) this._dirtyFrames--;

    // 真实落袋下坠动画（沿洞口物理掉入皮质球袋内）
    for (var d = this._pocketDrops.length - 1; d >= 0; d--) {
      var drop = this._pocketDrops[d];
      drop.t += step;
      var p = drop.t / drop.dur;
      if (p >= 1) {
        this._pocketDrops.splice(d, 1);
        continue;
      }
      entry = this._balls[drop.num];
      if (!entry || entry.mesh.visible) continue;
      var ease = 1 - Math.pow(1 - p, 2);
      var dropX = drop.x0 + (drop.px - drop.x0) * ease;
      var dropY = drop.y0 + (drop.py - drop.y0) * ease;
      var dropZ = R + (POCKET_DROP_Z - R) * (p * p);
      entry.mesh.visible = true;
      entry.mesh.position.set(dropX - hw, -(dropY - hh), dropZ);
      entry.mesh.scale.setScalar(1 - 0.14 * p);
      entry.mat.transparent = true;
      var dropAlpha = p < 0.45 ? 1 : Math.max(0, 1 - (p - 0.45) / 0.55);
      entry.mat.opacity = dropAlpha;
      if (entry.capMat) entry.capMat.opacity = dropAlpha;
    }
    this._hadPocketDrops = this._pocketDrops.length > 0;

    if (this._overlayCanvas) {
      this._sceneDirty = true;
      this._lastStepWasMoving = (ballsChanged || camMoved);
      this._lastStepDt = step;
      return;
    }

    var nowTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this.gl.render(this.scene, this.camera);
    var drawMs = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - nowTs;
    this._renderedOnce = true;
    this._perf.framesRendered++;
    if (!wasMenu && this._lastActiveTs > 0 && (ballsChanged || camMoved)) {
      this._recordPerfSample(nowTs - this._lastActiveTs, drawMs, step, false);
    }
    this._lastActiveTs = nowTs;
  };

  Renderer3D.prototype.compositeOverlay = function (show3dScene, uiDirty) {
    if (!this.gl || !this._overlayCanvas || !this._uiScene || !this._uiCam || !this._uiTex) return;
    var use3d = !!(show3dScene && this.active && !this.failed);
    var needDraw = !!uiDirty || !!this._sceneDirty || (use3d !== this._lastComp3d);
    if (!needDraw) return;
    this._lastComp3d = use3d;
    if (uiDirty) this._uiTex.needsUpdate = true;

    var nowTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    this.gl.autoClear = true;
    if (use3d) {
      this.gl.render(this.scene, this.camera);
      this.gl.autoClear = false;
      this.gl.clearDepth();
      this.gl.render(this._uiScene, this._uiCam);
      this.gl.autoClear = true;
      var drawMs = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - nowTs;
      this._renderedOnce = true;
      this._perf.framesRendered++;
      if (this._sceneDirty && this._lastActiveTs > 0 && this._lastStepWasMoving) {
        this._recordPerfSample(nowTs - this._lastActiveTs, drawMs, this._lastStepDt || (1 / 60), false);
      }
      this._lastActiveTs = nowTs;
    } else {
      this.gl.clear();
      this.gl.render(this._uiScene, this._uiCam);
    }
    this._sceneDirty = false;
  };

  Renderer3D.prototype.destroy = function () {
    this.active = false;
    this._clearTableGroup();
    var i;
    for (i = 0; i < this._textures.length; i++) this._textures[i].dispose();
    for (i = 0; i < this._materials.length; i++) this._materials[i].dispose();
    for (i = 0; i < this._geometries.length; i++) this._geometries[i].dispose();
    if (this._envRT) this._envRT.dispose();
    if (this.gl) this.gl.dispose();
  };

  Pool.Renderer3D = Renderer3D;
})();
