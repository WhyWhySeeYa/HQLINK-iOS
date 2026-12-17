/* ============================================================
   红旗LINK · 3D 展车（WebGL / three.js r147 + GLTFLoader）
   外观：红旗 H5 混元3D 清晰字标版 v2（h5.glb，PBR 贴图 + 独立字标/尾标贴花）
         浅色棚拍环境 + 车漆着色 + 地面软阴影
   内景：程序化 3D 座舱（进入车内第一视角）
   支持：360° 拖拽旋转 / 自动转台 / 惯性 / 进入车内环视
   ============================================================ */
(function () {
  'use strict';

  if (!window.THREE) {
    window.Car3D = function () { return null; };
    return;
  }

  var T = window.THREE;
  var PI = Math.PI;

  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ====================== 纹理绘制 ====================== */
  function makeCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function makeCenterTexture() {
    var c = makeCanvas(640, 300), g = c.getContext('2d');
    var grd = g.createLinearGradient(0, 0, 640, 300);
    grd.addColorStop(0, '#071121'); grd.addColorStop(0.55, '#0e1c33'); grd.addColorStop(1, '#141b2c');
    g.fillStyle = grd; g.fillRect(0, 0, 640, 300);
    var d = new Date();
    g.fillStyle = 'rgba(230,238,255,.9)'; g.font = '700 26px "Microsoft YaHei",sans-serif'; g.textAlign = 'left';
    g.fillText('红旗LINK', 34, 46);
    g.textAlign = 'right';
    g.fillText((d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(), 606, 46);
    g.fillStyle = 'rgba(160,185,225,.7)'; g.font = '500 18px sans-serif';
    g.fillText('22.5°C  车内舒适', 606, 74);
    g.fillStyle = 'rgba(38,58,96,.72)'; g.fillRect(34, 98, 300, 160);
    g.fillStyle = 'rgba(90,150,255,.85)'; g.beginPath(); g.moveTo(60, 228); g.lineTo(104, 140); g.lineTo(156, 176); g.lineTo(210, 128); g.lineTo(288, 196); g.lineTo(288, 236); g.lineTo(60, 236); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.86)'; g.font = '600 18px "Microsoft YaHei",sans-serif'; g.fillText('仪表盘 · 驾驶数据', 56, 132);
    g.fillStyle = 'rgba(46,40,70,.72)'; g.fillRect(356, 98, 250, 160);
    g.fillStyle = '#e0303a'; g.beginPath(); g.arc(404, 148, 24, 0, PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = '700 20px "Microsoft YaHei",sans-serif'; g.fillText('正在播放', 442, 142);
    g.fillStyle = 'rgba(200,215,240,.75)'; g.font = '500 16px sans-serif'; g.fillText('红旗 · 一路同行', 442, 170);
    for (var i = 0; i < 5; i++) { g.fillStyle = i === 0 ? '#e0303a' : 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(286 + i * 18, 282, 4, 0, PI * 2); g.fill(); }
    var tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function makeRoadTexture() {
    var c = makeCanvas(1024, 512), g = c.getContext('2d');
    var sky = g.createLinearGradient(0, 0, 0, 250);
    sky.addColorStop(0, '#0f1830'); sky.addColorStop(0.45, '#2c3a63');
    sky.addColorStop(0.75, '#8b5f79'); sky.addColorStop(0.92, '#e0906c'); sky.addColorStop(1, '#f6bd90');
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 260);
    var sun = g.createRadialGradient(620, 242, 4, 620, 242, 190);
    sun.addColorStop(0, 'rgba(255,225,190,.95)'); sun.addColorStop(0.25, 'rgba(255,170,120,.55)'); sun.addColorStop(1, 'rgba(255,140,100,0)');
    g.fillStyle = sun; g.fillRect(0, 100, 1024, 220);
    g.fillStyle = 'rgba(24,28,48,.85)';
    g.beginPath(); g.moveTo(0, 262); g.lineTo(0, 240);
    var seeds = [40, 78, 120, 165, 210, 260, 300, 345, 392, 430, 470, 520, 560, 600, 640, 690, 730, 780, 830, 870, 910, 960, 1000];
    for (var i = 0; i < seeds.length; i++) {
      var x = seeds[i]; var h = 236 - (i % 4) * 8 - ((i * 37) % 13);
      g.lineTo(x, h);
    }
    g.lineTo(1024, 262); g.closePath(); g.fill();
    var rnd = 12345;
    function rr() { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280; }
    for (var k = 0; k < 160; k++) {
      var lx = rr() * 1024, ly = 218 + rr() * 38;
      g.fillStyle = 'rgba(255,' + (190 + Math.floor(rr() * 40)) + ',150,' + (0.25 + rr() * 0.55) + ')';
      g.fillRect(lx, ly, 2.2, 1.6);
    }
    var grd = g.createLinearGradient(0, 255, 0, 512);
    grd.addColorStop(0, '#252a36'); grd.addColorStop(0.35, '#1a1d26'); grd.addColorStop(1, '#0d0f14');
    g.fillStyle = grd; g.fillRect(0, 252, 1024, 260);
    g.fillStyle = '#1f222b';
    g.beginPath(); g.moveTo(512, 252); g.lineTo(660, 252); g.lineTo(1024, 512); g.lineTo(160, 512); g.closePath(); g.fill();
    var rg = g.createLinearGradient(512, 252, 512, 512);
    rg.addColorStop(0, 'rgba(70,74,88,.55)'); rg.addColorStop(0.3, 'rgba(40,42,52,.6)'); rg.addColorStop(1, 'rgba(20,21,26,.9)');
    g.fillStyle = rg;
    g.beginPath(); g.moveTo(512, 252); g.lineTo(660, 252); g.lineTo(1024, 512); g.lineTo(160, 512); g.closePath(); g.fill();
    g.fillStyle = 'rgba(235,235,225,.82)';
    for (var d = 0; d < 8; d++) {
      var t0 = d / 8, t1 = t0 + 0.06;
      var y0 = 258 + Math.pow(t0, 1.8) * 250, y1 = 258 + Math.pow(t1, 1.8) * 250;
      var w0 = 2 + t0 * 12, w1 = 2 + t1 * 12;
      g.beginPath(); g.moveTo(512 - w0, y0); g.lineTo(512 + w0, y0); g.lineTo(512 + w1, y1); g.lineTo(512 - w1, y1); g.closePath(); g.fill();
      var cx = 512 + 70 + Math.pow(t0, 1.6) * 230;
      var cx1 = 512 + 70 + Math.pow(t1, 1.6) * 230;
      g.beginPath(); g.moveTo(cx - w0 * 0.8, y0); g.lineTo(cx + w0 * 0.8, y0); g.lineTo(cx1 + w1 * 0.8, y1); g.lineTo(cx1 - w1 * 0.8, y1); g.closePath(); g.fill();
    }
    for (var s = 0; s < 46; s++) {
      var side = s % 2 === 0 ? 0 : 1;
      var tt = rr();
      var yy = 256 + Math.pow(tt, 1.5) * 250;
      var spread = 60 + Math.pow(tt, 1.4) * 480;
      var xx = side ? 512 + spread : 512 - spread;
      var col = rr() > 0.45 ? '255,190,120' : '255,80,80';
      var rad = 2 + tt * 9;
      var rg2 = g.createRadialGradient(xx, yy, 0, xx, yy, rad * 3);
      rg2.addColorStop(0, 'rgba(' + col + ',' + (0.18 + 0.32 * rr()) + ')');
      rg2.addColorStop(1, 'rgba(' + col + ',0)');
      g.fillStyle = rg2; g.beginPath(); g.arc(xx, yy, rad * 3, 0, PI * 2); g.fill();
    }
    var vg = g.createRadialGradient(512, 300, 160, 512, 300, 640);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = vg; g.fillRect(0, 0, 1024, 512);
    var tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function makeSkyTexture(open) {
    var c = makeCanvas(512, 280), g = c.getContext('2d');
    if (open) {
      var grd = g.createLinearGradient(0, 0, 0, 280);
      grd.addColorStop(0, '#2f6fd0'); grd.addColorStop(0.55, '#6aa7ef'); grd.addColorStop(1, '#c7e2fb');
      g.fillStyle = grd; g.fillRect(0, 0, 512, 280);
      function cloud(x, y, s, a) {
        g.fillStyle = 'rgba(255,255,255,' + a + ')';
        g.beginPath(); g.ellipse(x, y, 70 * s, 22 * s, 0, 0, PI * 2); g.fill();
        g.beginPath(); g.ellipse(x + 36 * s, y - 12 * s, 46 * s, 20 * s, 0, 0, PI * 2); g.fill();
        g.beginPath(); g.ellipse(x - 40 * s, y + 4 * s, 36 * s, 14 * s, 0, 0, PI * 2); g.fill();
      }
      cloud(120, 90, 1.1, 0.85); cloud(360, 150, 1.4, 0.7); cloud(250, 40, 0.7, 0.5);
    } else {
      var grd2 = g.createLinearGradient(0, 0, 0, 280);
      grd2.addColorStop(0, '#101a2e'); grd2.addColorStop(0.6, '#22304d'); grd2.addColorStop(1, '#394866');
      g.fillStyle = grd2; g.fillRect(0, 0, 512, 280);
      g.fillStyle = 'rgba(180,200,235,.26)';
      g.beginPath(); g.ellipse(140, 96, 90, 26, 0, 0, PI * 2); g.fill();
      g.beginPath(); g.ellipse(360, 170, 110, 30, 0, 0, PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,.10)';
      g.beginPath(); g.moveTo(40, 280); g.lineTo(190, 0); g.lineTo(260, 0); g.lineTo(110, 280); g.closePath(); g.fill();
    }
    var tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function makeContactShadowTexture() {
    var c = makeCanvas(256, 128), g = c.getContext('2d');
    var grd = g.createRadialGradient(128, 64, 6, 128, 64, 124);
    grd.addColorStop(0, 'rgba(0,0,0,.80)'); grd.addColorStop(0.55, 'rgba(0,0,0,.38)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(128, 64); g.scale(1, 0.5); g.translate(-128, -64);
    g.fillStyle = grd; g.fillRect(0, 0, 256, 128); g.restore();
    return new T.CanvasTexture(c);
  }

  /* ====================== 主体 ====================== */
  function Car3D(canvas) {
    if (!canvas) return null;
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      try { console.log('car3d webgl fail ' + e); } catch (_) {}
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.84;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    var scene = new T.Scene();
    scene.background = new T.Color(0x05070b);
    var camera = new T.PerspectiveCamera(28, 1.5, 0.05, 120);

    /* ---------- 环境反射贴图（浅色棚拍） ---------- */
    (function buildEnv() {
      var es = new T.Scene();
      var geo = new T.SphereGeometry(40, 32, 20);
      var pos = geo.attributes.position;
      var cols = [];
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i) / 40, y = pos.getY(i) / 40;
        var h = y, b;
        if (h > 0) b = lerp(0.95, 0.48, Math.pow(h, 0.6));
        else b = lerp(0.58, 0.14, Math.pow(-h, 0.7));
        b += Math.exp(-Math.pow(h / 0.09, 2)) * 0.26;
        b += Math.pow(Math.max(0, Math.abs(x)), 2.5) * 0.20;
        cols.push(b * 0.95, b * 0.975, b * 1.04);
      }
      geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
      es.add(new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));

      function panel(w, h, x, y, z, rx, ry, rz, pr, pg, pb) {
        var m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ side: T.DoubleSide }));
        m.material.color.setRGB(pr, pg === undefined ? pr : pg, pb === undefined ? pr : pb);
        m.position.set(x, y, z);
        m.rotation.set(rx, ry, rz);
        es.add(m);
      }
      panel(30, 10, 0, 21, 0, PI / 2, 0, 0, 5.2);
      panel(26, 1.6, -22, 6.2, 0, 0, PI / 2, 0, 4.4);
      panel(26, 1.6, 22, 6.2, 0, 0, -PI / 2, 0, 4.4);
      panel(26, 0.9, -22, 2.8, 0, 0, PI / 2, 0, 2.4);
      panel(26, 0.9, 22, 2.8, 0, 0, -PI / 2, 0, 2.4);
      panel(22, 4, 0, 8, 24, 0, PI, 0, 3.0);
      panel(20, 3, 0, 6, -24, 0, 0, 0, 2.2);
      panel(3, 14, -12, 10, 16, 0, PI / 4, 0, 3.6);
      panel(3, 14, 12, 10, 16, 0, -PI / 4, 0, 3.6);
      var pmrem = new T.PMREMGenerator(renderer);
      var rt = pmrem.fromScene(es, 0.035);
      scene.environment = rt.texture;
      pmrem.dispose();
    })();

    /* ---------- 灯光 ---------- */
    var keyLight = new T.DirectionalLight(0xffffff, 0.82);
    keyLight.position.set(3.2, 9.0, 4.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.left = -3.6; keyLight.shadow.camera.right = 3.6;
    keyLight.shadow.camera.top = 3.6; keyLight.shadow.camera.bottom = -3.6;
    keyLight.shadow.camera.near = 1; keyLight.shadow.camera.far = 26;
    keyLight.shadow.bias = -0.0008;
    keyLight.shadow.radius = 4;
    scene.add(keyLight);
    var fillLight = new T.DirectionalLight(0xdbe6ff, 0.20);
    fillLight.position.set(-5, 4.5, -3.5);
    scene.add(fillLight);
    var rimLight = new T.DirectionalLight(0xffffff, 0.28);
    rimLight.position.set(-2, 4.0, 7);
    scene.add(rimLight);
    scene.add(new T.HemisphereLight(0xeaf0ff, 0x8f96a4, 0.18));

    /* ---------- 材质（内景用） ---------- */
    var matChrome = new T.MeshStandardMaterial({ color: 0xe4e8ee, metalness: 1.0, roughness: 0.10, envMapIntensity: 1.05 });
    var matBlack = new T.MeshStandardMaterial({ color: 0x090b0e, metalness: 0.35, roughness: 0.30, envMapIntensity: 0.9 });
    var matRed = new T.MeshStandardMaterial({ color: 0xc91c26, metalness: 0.4, roughness: 0.28, envMapIntensity: 1.0 });
    var matSeat = new T.MeshStandardMaterial({ color: 0x34251f, metalness: 0.05, roughness: 0.62 });

    /* ---------- 组 ---------- */
    var exteriorGroup = new T.Group();
    var cabinInteriorGroup = new T.Group();
    var interiorOnlyGroup = new T.Group();
    scene.add(exteriorGroup);
    scene.add(cabinInteriorGroup);
    scene.add(interiorOnlyGroup);

    function gridGeo(cols, rows, fn) {
      var pos = [];
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var p = fn(c / (cols - 1), r / (rows - 1));
          pos.push(p[0], p[1], p[2]);
        }
      }
      var idx = [];
      for (var r2 = 0; r2 < rows - 1; r2++) {
        for (var c2 = 0; c2 < cols - 1; c2++) {
          var a = r2 * cols + c2, b = a + 1, d = a + cols, e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
      }
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals();
      return g;
    }

    function extrudeZY(profileZY, width, mat, bevel) {
      var shape = new T.Shape();
      profileZY.forEach(function (p, i) {
        var x = -p[0], y = p[1];
        if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
      });
      shape.closePath();
      var geo = new T.ExtrudeGeometry(shape, {
        depth: width, bevelEnabled: !!bevel, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2, curveSegments: 6
      });
      geo.translate(0, 0, -width / 2);
      geo.rotateY(PI / 2);
      return new T.Mesh(geo, mat);
    }

    /* ============================================================
       一、外观：加载 CC0 写实轿车 GLB（sedan.glb）
       ============================================================ */
    var carRoot = null;
    var CAR_FLIP = true;
    var carMats = [];
    var paintMats = [];
    var paintName = 'blue';
    var PAINT_COLORS = {
      blue: [26, 72, 146],
      black: [24, 27, 34],
      white: [232, 235, 236],
      silver: [168, 177, 188],
      gold: [176, 144, 96]
    };
    function paintLinear(name) {
      var c = PAINT_COLORS[name] || PAINT_COLORS.blue;
      return [Math.pow(c[0] / 255, 2.2), Math.pow(c[1] / 255, 2.2), Math.pow(c[2] / 255, 2.2)];
    }
    var paintTex = null, paintSrcData = null, paintCanvas = null, paintCtx = null, paintW = 0, paintH = 0;
    var paintBodyMask = null, paintMaskLoaded = false;
    // 预生成的漆面遮罩（按 3D 表面积+轮毂位置排除计算）：包含车身全部漆面面片，排除轮毂/格栅/镀铬饰条
    (function loadPaintBodyMask() {
      var im = new Image();
      im.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = paintW || im.width; c.height = paintH || im.height;
          var g = c.getContext('2d');
          g.drawImage(im, 0, 0, c.width, c.height);
          var md = g.getImageData(0, 0, c.width, c.height).data;
          var m = new Uint8Array(c.width * c.height);
          for (var i = 0, j = 0; i < m.length; i++, j += 4) m[i] = md[j] > 128 ? 1 : 0;
          paintBodyMask = m;
          paintMaskLoaded = true;
          if (paintTex && paintSrcData) {
            tintPaintTexture(paintName || 'white');
            paintTex.needsUpdate = true;
            needsRender = true;
          }
        } catch (e) { try { console.log('car3d mask fail ' + e); } catch (_) {} }
      };
      im.src = 'data:image/png;base64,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';
    })();
    function loadPaintTextures() {}
    /**
     * 从基础色贴图里提取「大面积连续浅色区域」作为车身漆面遮罩：
     * 车漆面片通常是整块浅色区域，而轮毂、格栅镀铬、车标、灯组都是细碎小块或带颜色，
     * 只对大连通块做主题色着色，从而保证轮毂 / 镀铬件保持原色。
     */
    function buildPaintBodyMask(data, w, h) {
      var n = w * h;
      var mask = new Uint8Array(n);
      for (var i = 0, p = 0; i < n; i++, p += 4) {
        var r = data[p], g = data[p + 1], b = data[p + 2];
        var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
        var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
        var luma = r * 0.299 + g * 0.587 + b * 0.114;
        if (mx - mn < 34 && luma > 146) mask[i] = 1;
      }
      var labels = new Int32Array(n);
      var lumas = new Float32Array(n);
      for (var li = 0, lp = 0; li < n; li++, lp += 4) {
        lumas[li] = data[lp] * 0.299 + data[lp + 1] * 0.587 + data[lp + 2] * 0.114;
      }
      var stack = new Int32Array(n);
      var sizes = [0], sumLuma = [0];
      for (var s = 0; s < n; s++) {
        if (!mask[s] || labels[s]) continue;
        var id = sizes.length, sp = 0, cnt = 0, sl = 0;
        labels[s] = id; stack[sp++] = s;
        while (sp > 0) {
          var q = stack[--sp]; cnt++; sl += lumas[q];
          var qx = q % w, qy = (q - qx) / w;
          if (qx > 0 && mask[q - 1] && !labels[q - 1]) { labels[q - 1] = id; stack[sp++] = q - 1; }
          if (qx < w - 1 && mask[q + 1] && !labels[q + 1]) { labels[q + 1] = id; stack[sp++] = q + 1; }
          if (qy > 0 && mask[q - w] && !labels[q - w]) { labels[q - w] = id; stack[sp++] = q - w; }
          if (qy < h - 1 && mask[q + w] && !labels[q + w]) { labels[q + w] = id; stack[sp++] = q + w; }
        }
        sizes.push(cnt);
        sumLuma.push(sl);
      }
      var bigArea = Math.round(n * 0.00045);
      var smallArea = Math.max(16, Math.round(n * 0.00002));
      var body = new Uint8Array(n);
      for (var j = 0; j < n; j++) {
        var lb = labels[j];
        if (!lb) continue;
        var sz = sizes[lb];
        // 大块浅色区域 = 车身漆面；小块只有整体足够亮（纯漆面反照率）才纳入，偏灰的轮毂/镀铬小块保持原色
        if (sz >= bigArea || (sz >= smallArea && sumLuma[lb] / sz >= 202)) body[j] = 1;
      }
      return body;
    }
    function initPaintTextureFromMap(map) {
      if (paintTex || !map || !map.image) return;
      var img = map.image;
      var w = img.width || 1024, h = img.height || 1024;
      if (!w || !h) return;
      var sc = Math.min(1, 1024 / Math.max(w, h));
      paintW = Math.max(1, Math.round(w * sc)); paintH = Math.max(1, Math.round(h * sc));
      try {
        paintCanvas = document.createElement('canvas');
        paintCanvas.width = paintW; paintCanvas.height = paintH;
        paintCtx = paintCanvas.getContext('2d', { willReadFrequently: true });
        paintCtx.drawImage(img, 0, 0, paintW, paintH);
        paintSrcData = paintCtx.getImageData(0, 0, paintW, paintH);
        if (!paintMaskLoaded) paintBodyMask = buildPaintBodyMask(paintSrcData.data, paintW, paintH);
        paintTex = new T.CanvasTexture(paintCanvas);
        paintTex.encoding = T.sRGBEncoding;
        var maxAniso = 8;
        try { maxAniso = renderer.capabilities.getMaxAnisotropy(); } catch (_) {}
        paintTex.anisotropy = Math.min(16, maxAniso);
        paintTex.minFilter = T.LinearMipmapLinearFilter;
        paintTex.magFilter = T.LinearFilter;
        paintTex.flipY = map.flipY;
        paintTex.wrapS = map.wrapS; paintTex.wrapT = map.wrapT;
      } catch (e) {
        paintTex = null; paintSrcData = null; paintBodyMask = null;
        try { console.log('car3d paint tex fail ' + e); } catch (_) {}
      }
    }
    function tintPaintTexture(name) {
      if (!paintTex || !paintSrcData || !paintCtx) return false;
      var src = paintSrcData.data;
      var out = paintCtx.createImageData(paintW, paintH);
      var od = out.data;
      var pc = PAINT_COLORS[name] || PAINT_COLORS.white;
      
      var keep = name === 'white';
      for (var i = 0; i < src.length; i += 4) {
        var r = src[i], g = src[i + 1], b = src[i + 2], a = src[i + 3];
        if (keep) {
          od[i] = r; od[i + 1] = g; od[i + 2] = b; od[i + 3] = a;
          continue;
        }
        var pxIndex = i >> 2;
        var isBody = !paintBodyMask || paintBodyMask[pxIndex] === 1;
        if (isBody) {
          // 取消纹理：车身漆面直接平涂主题色；车轮、格栅镀铬、灯组等不在遮罩内，保持原贴图
          od[i] = pc[0]; od[i + 1] = pc[1]; od[i + 2] = pc[2];
        } else {
          od[i] = r; od[i + 1] = g; od[i + 2] = b;
        }
        od[i + 3] = a;
      }
      paintCtx.putImageData(out, 0, 0);
      paintTex.needsUpdate = true;
      return true;
    }
    function applyPaint(name) {
      paintName = name || 'blue';
      if (paintTex) {
        if (paintSrcData) tintPaintTexture(paintName);
        for (var j = 0; j < paintMats.length; j++) {
          paintMats[j].color.setRGB(1, 1, 1);
          paintMats[j].needsUpdate = true;
        }
        needsRender = true;
        return;
      }
      var lin = paintLinear(paintName);
      for (var i = 0; i < paintMats.length; i++) {
        paintMats[i].color.setRGB(lin[0], lin[1], lin[2]);
        paintMats[i].needsUpdate = true;
      }
      needsRender = true;
    }
    (function loadCar() {
      // 展台：纯黑棚拍底 + 地面方格线条
      var grid = new T.GridHelper(60, 60, 0x6b768c, 0x3a4355);
      gridHelper = grid;
      grid.position.y = 0.006;
      if (grid.material) {
        grid.material.transparent = true;
        grid.material.opacity = 0.78;
        grid.material.depthWrite = false;
        grid.material.toneMapped = false;
      }
      exteriorGroup.add(grid);

      // 棚拍地面软阴影
      var shadowPlane = new T.Mesh(new T.PlaneGeometry(12, 12), new T.ShadowMaterial({ opacity: 0.22 }));
      shadowPlane.rotation.x = -PI / 2;
      shadowPlane.position.y = 0.002;
      shadowPlane.receiveShadow = true;
      shadowPlaneRef = shadowPlane;
      exteriorGroup.add(shadowPlane);
      var contact = new T.Mesh(new T.PlaneGeometry(6.9, 3.9), new T.MeshBasicMaterial({
        map: makeContactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.46
      }));
      contact.rotation.x = -PI / 2;
      contact.position.set(0, 0.004, 0);
      contactRef = contact;
      exteriorGroup.add(contact);

      if (!T.GLTFLoader) { try { console.log('JSERR no GLTFLoader'); } catch (_) {} return; }
      var loader = new T.GLTFLoader();
      loader.load(window.__HQ_GLB_URL || 'hqapp://local/h5.glb', function (gltf) {
        var root = gltf.scene;
        root.updateMatrixWorld(true);
        var box = new T.Box3().setFromObject(root);
        var size = new T.Vector3(); box.getSize(size);
        var s = 4.945 / size.z;
        root.scale.setScalar(s);
        if (CAR_FLIP) root.rotation.y = PI;
        root.updateMatrixWorld(true);
        box.setFromObject(root);
        var c = new T.Vector3(); box.getCenter(c);
        root.position.x -= c.x;
        root.position.z -= c.z;
        root.position.y -= box.min.y;
        root.traverse(function (o) {
          if (!o.isMesh) return;
          o.castShadow = false;
          o.receiveShadow = false;
          var mats = Array.isArray(o.material) ? o.material : [o.material];
          var nm = ((o.name || '') + ' ' + (o.parent && o.parent.name || '')).toLowerCase();
          var isDecal = nm.indexOf('decal') >= 0;
          if (isDecal) {
            // 车标 / 尾标 / 牌照贴花：无光照渲染，字标保持清晰
            mats.forEach(function (m) {
              if (!m) return;
              var map = m.map || null;
              if (map) { map.encoding = T.sRGBEncoding; map.anisotropy = 8; }
              var bm = new T.MeshBasicMaterial({ map: map, color: 0xffffff, transparent: true, alphaTest: 0.08 });
              bm.toneMapped = false;
              o.material = bm;
              if (nm.indexOf('decal_front_plate') >= 0) o.visible = false;
            });
            return;
          }
          // 主车体：反照率（Albedo / 无光照）风格，直接渲染基础色贴图，去掉 PBR 反射与明暗
          var outMats = [];
          mats.forEach(function (m) {
            if (!m) return;
            if (m.map) {
              m.map.encoding = T.sRGBEncoding; m.map.anisotropy = 8;
              initPaintTextureFromMap(m.map);
              var bm = new T.MeshBasicMaterial({
                map: paintTex || m.map,
                color: 0xffffff,
                transparent: !!m.transparent,
                opacity: m.opacity === undefined ? 1 : m.opacity,
                alphaTest: m.alphaTest || 0,
                side: m.side === undefined ? T.FrontSide : m.side,
                depthWrite: m.depthWrite !== false,
                vertexColors: !!m.vertexColors
              });
              bm.toneMapped = false;
              paintMats.push(bm);
              outMats.push(bm);
              return;
            }
            var lin1 = paintLinear(paintName);
            var pm = new T.MeshBasicMaterial({ color: new T.Color().setRGB(lin1[0], lin1[1], lin1[2]), vertexColors: true });
            pm.toneMapped = false;
            paintMats.push(pm);
            outMats.push(pm);
          });
          if (outMats.length) o.material = Array.isArray(o.material) ? outMats : outMats[0];
        });
        if (paintTex) applyPaint(paintName);
        exteriorGroup.add(root);
        carRoot = root;
        needsRender = true;
        try { console.log('car3d glb loaded scale=' + s); } catch (_) {}
      }, undefined, function (e) {
        try { console.log('JSERR glb load fail ' + (e && e.message ? e.message : e)); } catch (_) {}
      });
    })();

    /* ============================================================
       二、内饰（进入车内第一视角）
       ============================================================ */
    var clusterCanvas, clusterTex, clusterMesh;
    var skyClosedTex = makeSkyTexture(false), skyOpenTex = makeSkyTexture(true);
    var roofSkyMat = new T.MeshBasicMaterial({ map: skyClosedTex, toneMapped: false, side: T.DoubleSide });
    var warningState = false;

    function drawCluster(doorOpen) {
      if (!clusterCanvas) {
        clusterCanvas = makeCanvas(512, 176);
        clusterTex = new T.CanvasTexture(clusterCanvas);
        clusterTex.encoding = T.sRGBEncoding;
      }
      var g = clusterCanvas.getContext('2d');
      var grd = g.createLinearGradient(0, 0, 512, 176);
      grd.addColorStop(0, '#05080f'); grd.addColorStop(0.5, '#0d1524'); grd.addColorStop(1, '#070b13');
      g.fillStyle = grd; g.fillRect(0, 0, 512, 176);
      g.strokeStyle = 'rgba(120,170,255,.16)'; g.lineWidth = 10;
      g.beginPath(); g.arc(256, 118, 62, PI, PI * 2); g.stroke();
      g.fillStyle = '#eef4ff'; g.font = '800 58px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
      g.fillText('0', 256, 108);
      g.fillStyle = 'rgba(190,210,240,.8)'; g.font = '600 17px sans-serif';
      g.fillText('km/h', 256, 134);
      g.textAlign = 'left'; g.fillStyle = 'rgba(180,205,245,.85)'; g.font = '700 24px sans-serif';
      g.fillText('P', 56, 70); g.fillText('19°C', 56, 128);
      g.textAlign = 'right'; g.fillText('22.5°', 456, 70); g.fillText('续航 620', 456, 128);
      g.fillStyle = '#d9232f'; g.fillRect(216, 22, 80, 5);
      if (doorOpen) {
        g.fillStyle = 'rgba(216,35,47,.94)';
        g.fillRect(140, 140, 232, 30);
        g.fillStyle = '#fff'; g.font = '700 19px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
        g.fillText('左前门未关', 256, 161);
      }
      if (clusterTex) clusterTex.needsUpdate = true;
    }

    (function buildInterior() {
      var road = new T.Mesh(new T.PlaneGeometry(36, 18), new T.MeshBasicMaterial({ map: makeRoadTexture(), toneMapped: false }));
      road.position.set(0, 5.0, 22);
      road.rotation.y = PI;
      interiorOnlyGroup.add(road);

      var headlinerMat = new T.MeshStandardMaterial({ color: 0x23262e, roughness: 0.92, side: T.DoubleSide });
      var hy = 1.415;
      var b1 = new T.Mesh(new T.BoxGeometry(1.40, 0.02, 0.14), headlinerMat); b1.position.set(0, hy, 0.06); interiorOnlyGroup.add(b1);
      var b2 = new T.Mesh(new T.BoxGeometry(1.40, 0.02, 0.62), headlinerMat); b2.position.set(0, hy, -0.42); interiorOnlyGroup.add(b2);
      var b3 = new T.Mesh(new T.BoxGeometry(0.38, 0.02, 0.42), headlinerMat); b3.position.set(-0.53, hy, -0.14); interiorOnlyGroup.add(b3);
      var b4 = new T.Mesh(new T.BoxGeometry(0.38, 0.02, 0.42), headlinerMat); b4.position.set(0.53, hy, -0.14); interiorOnlyGroup.add(b4);

      var rgeo = gridGeo(8, 6, function (u, v) {
        var x = lerp(-0.335, 0.335, u);
        var z = lerp(0.06, -0.35, v);
        return [x, 1.408, z];
      });
      interiorOnlyGroup.add(new T.Mesh(rgeo, roofSkyMat));
      var frameBox = new T.Mesh(new T.BoxGeometry(0.74, 0.03, 0.05), matBlack);
      frameBox.position.set(0, 1.42, 0.075); interiorOnlyGroup.add(frameBox);
      var frameBox2 = new T.Mesh(new T.BoxGeometry(0.74, 0.03, 0.05), matBlack);
      frameBox2.position.set(0, 1.42, -0.365); interiorOnlyGroup.add(frameBox2);

      function beam(p1, p2, w, h, mat, group) {
        var v1 = new T.Vector3(p1[0], p1[1], p1[2]), v2 = new T.Vector3(p2[0], p2[1], p2[2]);
        var len = v1.distanceTo(v2);
        var m = new T.Mesh(new T.BoxGeometry(w, h, len), mat);
        m.position.copy(v1).add(v2).multiplyScalar(0.5);
        m.lookAt(v2);
        group.add(m);
        return m;
      }
      beam([-0.70, 0.975, 0.70], [-0.56, 1.34, 0.20], 0.085, 0.09, headlinerMat, interiorOnlyGroup);
      beam([0.70, 0.975, 0.70], [0.56, 1.34, 0.20], 0.085, 0.09, headlinerMat, interiorOnlyGroup);
      var header = new T.Mesh(new T.BoxGeometry(1.46, 0.06, 0.10), headlinerMat);
      header.position.set(0, 1.335, 0.195); interiorOnlyGroup.add(header);

      var mirrorBody = new T.Mesh(new T.BoxGeometry(0.225, 0.07, 0.035), matBlack);
      mirrorBody.position.set(0, 1.285, 0.215); interiorOnlyGroup.add(mirrorBody);
      var mirrorGlass = new T.Mesh(new T.PlaneGeometry(0.20, 0.052), new T.MeshStandardMaterial({ color: 0x9fb4d2, metalness: 1, roughness: 0.06, side: T.DoubleSide }));
      mirrorGlass.position.set(0, 1.285, 0.194); mirrorGlass.rotation.y = PI; interiorOnlyGroup.add(mirrorGlass);
      var stem = new T.Mesh(new T.BoxGeometry(0.035, 0.085, 0.03), matBlack);
      stem.position.set(0, 1.33, 0.215); interiorOnlyGroup.add(stem);

      var sideDarkMat = new T.MeshBasicMaterial({ color: 0x0a0e18, side: T.DoubleSide });
      var sl = new T.Mesh(new T.PlaneGeometry(3.2, 1.6), sideDarkMat); sl.position.set(-1.02, 1.05, -0.1); sl.rotation.y = PI / 2; interiorOnlyGroup.add(sl);
      var sr = new T.Mesh(new T.PlaneGeometry(3.2, 1.6), sideDarkMat); sr.position.set(1.02, 1.05, -0.1); sr.rotation.y = -PI / 2; interiorOnlyGroup.add(sr);

      var dash = extrudeZY([
        [0.88, 0.52], [0.48, 0.52], [0.48, 0.86], [0.54, 0.92], [0.66, 0.965],
        [0.80, 0.982], [0.87, 0.945], [0.88, 0.85]
      ], 1.62, new T.MeshStandardMaterial({ color: 0x191b21, roughness: 0.72, metalness: 0.05 }), true);
      cabinInteriorGroup.add(dash);
      var dashTrim = new T.Mesh(new T.BoxGeometry(1.48, 0.016, 0.025), matChrome);
      dashTrim.position.set(0, 0.975, 0.60); cabinInteriorGroup.add(dashTrim);
      var amb1 = new T.Mesh(new T.BoxGeometry(1.40, 0.010, 0.012), new T.MeshBasicMaterial({ color: 0xff2f3f }));
      amb1.position.set(0, 0.955, 0.555); cabinInteriorGroup.add(amb1);
      var amb2 = new T.Mesh(new T.BoxGeometry(0.46, 0.012, 0.012), new T.MeshBasicMaterial({ color: 0xff3b48 }));
      amb2.position.set(0.34, 0.885, 0.548); cabinInteriorGroup.add(amb2);

      var bezel = new T.Mesh(new T.BoxGeometry(0.42, 0.165, 0.028), matBlack);
      bezel.position.set(-0.37, 1.015, 0.632);
      bezel.rotation.x = -0.18;
      cabinInteriorGroup.add(bezel);
      clusterCanvas = makeCanvas(512, 176);
      clusterTex = new T.CanvasTexture(clusterCanvas);
      clusterTex.encoding = T.sRGBEncoding;
      clusterMesh = new T.Mesh(new T.PlaneGeometry(0.385, 0.132), new T.MeshBasicMaterial({ map: clusterTex, toneMapped: false }));
      clusterMesh.position.set(-0.37, 1.017, 0.616);
      clusterMesh.rotation.set(-0.18, PI, 0);
      cabinInteriorGroup.add(clusterMesh);
      drawCluster(false);

      var wheelGrp = new T.Group();
      wheelGrp.position.set(-0.37, 0.975, 0.475);
      wheelGrp.rotation.x = 0.28;
      var rimMat = new T.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.1 });
      wheelGrp.add(new T.Mesh(new T.TorusGeometry(0.185, 0.022, 14, 48), rimMat));
      var rimChrome = new T.Mesh(new T.TorusGeometry(0.185, 0.005, 8, 48), matChrome);
      rimChrome.position.z = 0.012;
      wheelGrp.add(rimChrome);
      var hub = new T.Mesh(new T.CylinderGeometry(0.062, 0.066, 0.035, 24), rimMat);
      hub.rotation.x = PI / 2; wheelGrp.add(hub);
      var emblem = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.008, 20), matRed);
      emblem.rotation.x = PI / 2; emblem.position.z = 0.026; wheelGrp.add(emblem);
      var spokeMat = new T.MeshStandardMaterial({ color: 0x9aa2ae, metalness: 0.85, roughness: 0.3 });
      var spL = new T.Mesh(new T.BoxGeometry(0.135, 0.032, 0.016), spokeMat); spL.position.set(-0.105, -0.012, 0.004); wheelGrp.add(spL);
      var spR = new T.Mesh(new T.BoxGeometry(0.135, 0.032, 0.016), spokeMat); spR.position.set(0.105, -0.012, 0.004); wheelGrp.add(spR);
      var spB = new T.Mesh(new T.BoxGeometry(0.034, 0.135, 0.016), spokeMat); spB.position.set(0, -0.105, 0.004); wheelGrp.add(spB);
      cabinInteriorGroup.add(wheelGrp);

      var centerBezel = new T.Mesh(new T.BoxGeometry(0.47, 0.225, 0.028), matBlack);
      centerBezel.position.set(0.10, 1.035, 0.565);
      centerBezel.rotation.x = -0.12;
      cabinInteriorGroup.add(centerBezel);
      var screen = new T.Mesh(new T.PlaneGeometry(0.43, 0.195), new T.MeshBasicMaterial({ map: makeCenterTexture(), toneMapped: false }));
      screen.position.set(0.10, 1.037, 0.549);
      screen.rotation.set(-0.12, PI, 0);
      cabinInteriorGroup.add(screen);

      var console1 = new T.Mesh(new T.BoxGeometry(0.26, 0.30, 0.98), new T.MeshStandardMaterial({ color: 0x1b1d23, roughness: 0.75 }));
      console1.position.set(0.02, 0.54, 0.06); cabinInteriorGroup.add(console1);
      var consoleTop = new T.Mesh(new T.BoxGeometry(0.235, 0.02, 0.78), new T.MeshStandardMaterial({ color: 0x0b0d11, metalness: 0.5, roughness: 0.18 }));
      consoleTop.position.set(0.02, 0.70, 0.0); cabinInteriorGroup.add(consoleTop);
      var gear = new T.Mesh(new T.BoxGeometry(0.075, 0.10, 0.12), new T.MeshStandardMaterial({ color: 0x111318, metalness: 0.4, roughness: 0.25 }));
      gear.position.set(0.02, 0.76, 0.18); cabinInteriorGroup.add(gear);
      var startBtn = new T.Mesh(new T.CylinderGeometry(0.024, 0.024, 0.016, 20), new T.MeshStandardMaterial({ color: 0xd6202c, emissive: 0x9c1018, emissiveIntensity: 0.9 }));
      startBtn.position.set(0.02, 0.72, 0.34); cabinInteriorGroup.add(startBtn);

      function seat(x, z, scaleW) {
        var g = new T.Group();
        var base = new T.Mesh(new T.BoxGeometry(0.50 * scaleW, 0.15, 0.52), matSeat);
        base.position.set(0, 0.60, 0); g.add(base);
        var back = new T.Mesh(new T.BoxGeometry(0.50 * scaleW, 0.58, 0.13), matSeat);
        back.position.set(0, 0.93, -0.27); back.rotation.x = -0.22; g.add(back);
        var head = new T.Mesh(new T.BoxGeometry(0.27 * scaleW, 0.17, 0.11), matSeat);
        head.position.set(0, 1.29, -0.385); g.add(head);
        var b1 = new T.Mesh(new T.BoxGeometry(0.07, 0.48, 0.15), matSeat);
        b1.position.set(-0.235 * scaleW, 0.93, -0.245); b1.rotation.x = -0.22; g.add(b1);
        var b2 = new T.Mesh(new T.BoxGeometry(0.07, 0.48, 0.15), matSeat);
        b2.position.set(0.235 * scaleW, 0.93, -0.245); b2.rotation.x = -0.22; g.add(b2);
        g.position.set(x, 0, z);
        cabinInteriorGroup.add(g);
      }
      seat(-0.37, -0.16, 1); seat(0.37, -0.16, 1);
      var rbase = new T.Mesh(new T.BoxGeometry(1.32, 0.15, 0.50), matSeat); rbase.position.set(0, 0.60, -1.02); cabinInteriorGroup.add(rbase);
      var rback = new T.Mesh(new T.BoxGeometry(1.32, 0.50, 0.14), matSeat); rback.position.set(0, 0.90, -1.30); rback.rotation.x = -0.3; cabinInteriorGroup.add(rback);
      var rh1 = new T.Mesh(new T.BoxGeometry(0.26, 0.14, 0.10), matSeat); rh1.position.set(-0.42, 1.18, -1.40); cabinInteriorGroup.add(rh1);
      var rh2 = new T.Mesh(new T.BoxGeometry(0.26, 0.14, 0.10), matSeat); rh2.position.set(0.42, 1.18, -1.40); cabinInteriorGroup.add(rh2);

      [-1, 1].forEach(function (s) {
        var p = new T.Mesh(new T.BoxGeometry(0.045, 0.60, 1.85), new T.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.82 }));
        p.position.set(s * 0.845, 0.68, -0.12);
        cabinInteriorGroup.add(p);
        var sill = new T.Mesh(new T.BoxGeometry(0.055, 0.045, 1.80), new T.MeshStandardMaterial({ color: 0x252830, roughness: 0.6 }));
        sill.position.set(s * 0.835, 0.985, -0.12);
        cabinInteriorGroup.add(sill);
        var redline = new T.Mesh(new T.BoxGeometry(0.012, 0.010, 1.55), new T.MeshBasicMaterial({ color: 0xff3542 }));
        redline.position.set(s * 0.820, 0.93, -0.10);
        cabinInteriorGroup.add(redline);
      });

      var floor = new T.Mesh(new T.BoxGeometry(1.62, 0.05, 2.2), new T.MeshStandardMaterial({ color: 0x0e0f13, roughness: 0.95 }));
      floor.position.set(0, 0.33, -0.2); cabinInteriorGroup.add(floor);
    })();

    /* ============================================================
       三、状态 / 动画
       ============================================================ */
    var st = { doorOpen: false, trunkOpen: false, sunroofOpen: false, mirrorsFolded: false, windowsOpen: false, locked: true };
    var viewBoost = 0, viewBoostTarget = 0;

    var mode = 'exterior';
    var yaw = 3.8016, pitch = 0.135, thetaVel = 0;
    var studio25 = false; var gridHelper; var shadowPlaneRef; var contactRef;
    var camR = 8.0;
    var lastInteract = 0;
    var dragging = false, lastX = 0, lastY = 0;

    var panYaw = 0, panPitch = 0, panYawTarget = 0, panPitchTarget = 0;
    var interiorCamPos = new T.Vector3(-0.27, 1.15, -0.46);
    var interiorBaseYaw = PI + 0.05, interiorBasePitch = -0.035;

    var needsRender = true;
    var alive = true, raf = 0, lastTs = 0, blinkTimer = 0;

    /* 动态车牌：覆盖在车头原车牌位置的独立面片，按登录账号实际车牌重绘 */
    var plateCanvas = null, plateTex = null, plateMesh = null;
    function drawPlate(t) {
      var g = plateCanvas.getContext('2d');
      var w = plateCanvas.width, h = plateCanvas.height;
      g.fillStyle = '#1648c8'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#f3f6ff'; g.lineWidth = 8; g.strokeRect(12, 12, w - 24, h - 24);
      g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
      var s = String(t || '').replace(/\s+/g, '').toUpperCase() || '——';
      var head = s.length > 2 ? s.slice(0, 2) : s;
      var tail = s.length > 2 ? s.slice(2) : '';
      var fs = 92;
      g.font = 'bold ' + fs + 'px "Microsoft YaHei","PingFang SC",sans-serif';
      if (tail) {
        g.textAlign = 'left'; g.fillText(head, 34, h / 2 + 2);
        var hw = g.measureText(head).width;
        g.beginPath(); g.arc(34 + hw + 26, h / 2 - 18, 6, 0, Math.PI * 2); g.fill();
        var maxTail = w - (34 + hw + 52) - 28;
        while (g.measureText(tail).width > maxTail && fs > 44) {
          fs -= 4; g.font = 'bold ' + fs + 'px "Microsoft YaHei","PingFang SC",sans-serif';
        }
        g.textAlign = 'right'; g.fillText(tail, w - 30, h / 2 + 2);
      } else {
        g.textAlign = 'center'; g.fillText(head, w / 2, h / 2 + 2);
      }
      if (plateTex) plateTex.needsUpdate = true;
    }
    (function initPlate() {
      plateCanvas = makeCanvas(512, 160);
      plateTex = new T.CanvasTexture(plateCanvas);
      plateTex.encoding = T.sRGBEncoding;
      plateTex.anisotropy = 4;
      plateMesh = new T.Mesh(new T.PlaneGeometry(0.492, 0.157), new T.MeshBasicMaterial({ map: plateTex, toneMapped: false }));
      plateMesh.position.set(0, 0.376, -2.475);
      plateMesh.rotation.y = Math.PI;
      plateMesh.renderOrder = 3;
      exteriorGroup.add(plateMesh);
      drawPlate('');
    })();

    function setExteriorVisible(v) {
      exteriorGroup.visible = v;
      cabinInteriorGroup.visible = !v;
      interiorOnlyGroup.visible = !v;
      if (gridHelper) gridHelper.visible = !studio25;
      if (shadowPlaneRef) shadowPlaneRef.visible = !studio25;
      if (contactRef) { contactRef.visible = true; contactRef.material.opacity = studio25 ? 0.20 : 0.46; }
      if (v) { scene.background = new T.Color(studio25 ? 0xf2f5fb : 0x05070b); camera.fov = studio25 ? 30 : 28; }
      else { scene.background = new T.Color(0x070b14); camera.fov = 58; }
      camera.updateProjectionMatrix();
      needsRender = true;
    }

    function updateExteriorCamera() {
      var ty = 0.62;
      var r = camR + viewBoost;
      camera.position.set(
        r * Math.cos(pitch) * Math.sin(yaw),
        ty + r * Math.sin(pitch),
        r * Math.cos(pitch) * Math.cos(yaw)
      );
      camera.lookAt(0, ty, 0);
    }
    function updateInteriorCamera() {
      camera.position.copy(interiorCamPos);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = interiorBaseYaw + panYaw;
      camera.rotation.x = interiorBasePitch + panPitch;
      camera.rotation.z = 0;
    }

    function loop(ts) {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      if (ts - lastTs < 30) return;
      var dt = Math.min(0.06, (ts - lastTs) / 1000 || 0.033);
      lastTs = ts;

      /* 车外展台由实拍转台接管时，暂停 WebGL 渲染循环，避免后台空转拖慢整个界面 */
      if (window.__HQL_PANO_ACTIVE && mode !== 'interior') { needsRender = true; return; }

      var moving = false;
      var bdiff = viewBoostTarget - viewBoost;
      if (Math.abs(bdiff) > 0.002) { viewBoost += bdiff * Math.min(1, dt * 4); moving = true; } else viewBoost = viewBoostTarget;

      if (mode === 'interior') {
        if (!dragging) {
          var pd = panYawTarget - panYaw, pd2 = panPitchTarget - panPitch;
          if (Math.abs(pd) > 0.001 || Math.abs(pd2) > 0.001) {
            panYaw += pd * Math.min(1, dt * 8);
            panPitch += pd2 * Math.min(1, dt * 8);
            moving = true;
          }
        }
        updateInteriorCamera();
        if (st.doorOpen) {
          blinkTimer += dt;
          if (blinkTimer > 0.55) { blinkTimer = 0; needsRender = true; }
        }
        if (needsRender || moving) {
          renderer.render(scene, camera);
          needsRender = false;
        }
        return;
      }

      if (!dragging) {
        if (Math.abs(thetaVel) > 0.0004) {
          yaw += thetaVel;
          thetaVel *= Math.pow(0.9, dt * 30);
          moving = true;
        } else {
          thetaVel = 0;
          if (!studio25 && ts - lastInteract > 2600) {
            yaw -= 0.14 * dt;
            moving = true;
          }
        }
      }
      updateExteriorCamera();
      if (needsRender || moving || thetaVel !== 0 || true) renderer.render(scene, camera);
      needsRender = false;
    }

    /* ============================================================
       四、交互
       ============================================================ */
    function onDown(e) {
      dragging = true;
      lastX = e.clientX; lastY = e.clientY;
      thetaVel = 0;
      lastInteract = performance.now();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      if (e.cancelable) e.preventDefault();
    }
    function onMove(e) {
      if (!dragging) return;
      var dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      lastInteract = performance.now();
      if (mode === 'interior') {
        panYawTarget = clamp(panYawTarget + dx * 0.0038, -0.62, 0.62);
        panPitchTarget = clamp(panPitchTarget + dy * 0.0028, -0.16, 0.20);
        panYaw = clamp(panYaw + dx * 0.006, -0.68, 0.68);
        panPitch = clamp(panPitch + dy * 0.0045, -0.18, 0.22);
        needsRender = true;
      } else {
        yaw -= dx * (studio25 ? 0.0075 : 0.0085);
        thetaVel = -dx * (studio25 ? 0.0075 : 0.0085) * 0.55;
        if (!studio25) pitch = clamp(pitch + dy * 0.0032, 0.045, 0.58);
      }
      if (e.cancelable) e.preventDefault();
    }
    function onUp(e) {
      dragging = false;
      lastInteract = performance.now();
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', function () { if (dragging) dragging = false; });

    /* ============================================================
       五、尺寸适配
       ============================================================ */
    function resize() {
      var w = canvas.clientWidth || 340, h = canvas.clientHeight || 214;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      var aspect = w / h;
      var baseR = studio25 ? 6.2 : 8.0;
      camR = aspect < 1.45 ? baseR * (1.45 / aspect) * 0.98 : baseR;
      if (camR > 12.5) camR = 12.5;
      needsRender = true;
    }
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { resize(); }); ro.observe(canvas); }
    window.addEventListener('resize', resize);

    resize();
    setExteriorVisible(true);
    updateExteriorCamera();
    drawCluster(false);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);

    /* ============================================================
       六、对外 API
       ============================================================ */
    return {
      setState: function (s) {
        if (!s) return;
        st.doorOpen = !!s.doorOpen;
        st.trunkOpen = !!s.trunkOpen;
        st.sunroofOpen = !!s.sunroofOpen;
        st.mirrorsFolded = !!s.mirrorsFolded;
        st.windowsOpen = !!s.windowsOpen;
        st.locked = s.locked !== false;
        if (roofSkyMat) { roofSkyMat.map = st.sunroofOpen ? skyOpenTex : skyClosedTex; roofSkyMat.needsUpdate = true; }
        if (warningState !== st.doorOpen || !clusterTex) { warningState = st.doorOpen; drawCluster(st.doorOpen); }
        viewBoostTarget = 0;
        needsRender = true;
      },
      setInterior: function (v) {
        var to = !!v;
        if (to === (mode === 'interior')) return;
        mode = to ? 'interior' : 'exterior';
        if (to) {
          panYaw = 0; panPitch = 0; panYawTarget = 0; panPitchTarget = 0;
          setExteriorVisible(false);
          updateInteriorCamera();
        } else {
          setExteriorVisible(true);
          lastInteract = performance.now();
          updateExteriorCamera();
        }
        needsRender = true;
        renderer.render(scene, camera);
      },
      isInterior: function () { return mode === 'interior'; },
      resetView: function () { yaw = 3.8016; pitch = 0.135; thetaVel = 0; panYaw = 0; panPitch = 0; needsRender = true; },
      setPlate: function (t) { drawPlate(t); needsRender = true; },
      setPaint: function (name) { applyPaint(name); },
      getPaint: function () { return paintName; },
      setView: function (y, p) { yaw = y; if (p !== undefined) pitch = p; thetaVel = 0; lastInteract = performance.now(); updateExteriorCamera(); needsRender = true; },
      setStudio25: function (on) {
        var to = !!on;
        if (to === studio25) return;
        studio25 = to;
        if (mode === 'interior') { mode = 'exterior'; }
        if (gridHelper) gridHelper.visible = !studio25;
        if (studio25) {
          yaw = Math.PI; pitch = 0.15; thetaVel = 0; lastInteract = performance.now();
        } else {
          yaw = 3.8016; pitch = 0.135; thetaVel = 0;
        }
        setExteriorVisible(true);
        resize();
        updateExteriorCamera();
        needsRender = true;
        renderer.render(scene, camera);
      },
      isStudio25: function () { return studio25; },
      resize: resize,
      destroy: function () { alive = false; cancelAnimationFrame(raf); if (ro) ro.disconnect(); }
    };
  }

  window.Car3D = Car3D;
})();