/* 《星辉远征》战斗表现层：WebAudio 程序化音效 + canvas 粒子技能特效（每英雄独立）
   只改表现，不碰战斗事件/数值。所有入口 try/catch 兜底，无音频环境静默降级。 */
(function () {
  'use strict';

  // ================= 音效（WebAudio 合成） =================
  var actx = null, master = null;
  var muted = false;
  try { muted = localStorage.getItem('xh-muted') === '1'; } catch (e) {}

  function ensureCtx() {
    if (actx) {
      if (actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }
      return true;
    }
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 0.45;
      master.connect(actx.destination);
      return true;
    } catch (e) { return false; }
  }
  // iOS/浏览器自动播放策略：首次任意点击解锁 AudioContext
  document.addEventListener('pointerdown', function () { ensureCtx(); });

  function tone(o) {
    if (muted || !ensureCtx()) return;
    try {
      var t = actx.currentTime + (o.delay || 0);
      var osc = actx.createOscillator(), g = actx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f0, t);
      if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + o.dur + 0.05);
    } catch (e) {}
  }
  function noise(o) {
    if (muted || !ensureCtx()) return;
    try {
      var t = actx.currentTime + (o.delay || 0);
      var len = Math.max(1, Math.floor(actx.sampleRate * o.dur));
      var buf = actx.createBuffer(1, len, actx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      var src = actx.createBufferSource(); src.buffer = buf;
      var f = actx.createBiquadFilter();
      f.type = o.ftype || 'bandpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.f0 || 1000, t);
      if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.f1), t + o.dur);
      var g = actx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t); src.stop(t + o.dur + 0.05);
    } catch (e) {}
  }

  // ================= 采样音效（Kenney Interface Sounds，CC0） =================
  var SFX_FILES = { click: 'click_001', confirm: 'confirmation_001', error: 'error_001', close: 'close_001', drop: 'drop_001', bong: 'bong_001' };
  var sfxBuf = {}, sfxLoading = false;
  function loadSamples() {
    if (sfxLoading || !ensureCtx()) return;
    sfxLoading = true;
    try {
      Object.keys(SFX_FILES).forEach(function (k) {
        fetch('sfx/' + SFX_FILES[k] + '.ogg?v=' + VFX_V)
          .then(function (r) { return r.arrayBuffer(); })
          .then(function (b) { return actx.decodeAudioData(b); })
          .then(function (buf) { sfxBuf[k] = buf; })
          .catch(function () {});
      });
    } catch (e) {}
  }
  function playSample(name, vol) {
    if (muted || !ensureCtx() || !sfxBuf[name]) return;
    try {
      var src = actx.createBufferSource();
      src.buffer = sfxBuf[name];
      var g = actx.createGain();
      g.gain.value = vol == null ? 0.6 : vol;
      src.connect(g); g.connect(master);
      src.start();
    } catch (e) {}
  }
  document.addEventListener('pointerdown', function () { loadSamples(); });
  // 全局按钮点击音（节流 70ms）
  var lastClickSfx = 0;
  document.addEventListener('pointerdown', function (e) {
    try {
      var now = Date.now();
      if (now - lastClickSfx < 70) return;
      if (e.target && e.target.closest && e.target.closest('button')) {
        lastClickSfx = now;
        playSample('click', 0.35);
      }
    } catch (err) {}
  });

  // 普攻音效（按职业）
  var ATTACK_SFX = {
    tank: function () { tone({ type: 'sine', f0: 160, f1: 55, dur: 0.16, vol: 0.4 }); noise({ dur: 0.1, f0: 300, ftype: 'lowpass', vol: 0.25 }); },
    warrior: function () { noise({ dur: 0.14, f0: 2000, f1: 500, vol: 0.35 }); tone({ type: 'triangle', f0: 320, f1: 120, dur: 0.1, vol: 0.2 }); },
    mage: function () { tone({ type: 'sine', f0: 750, f1: 1500, dur: 0.16, vol: 0.28 }); tone({ type: 'sine', f0: 1125, f1: 2000, dur: 0.12, vol: 0.12, delay: 0.03 }); },
    archer: function () { tone({ type: 'triangle', f0: 720, f1: 240, dur: 0.1, vol: 0.35 }); noise({ dur: 0.06, f0: 3000, ftype: 'highpass', vol: 0.15 }); },
    assassin: function () { noise({ dur: 0.08, f0: 4000, f1: 1200, ftype: 'highpass', vol: 0.3 }); },
    priest: function () { tone({ type: 'sine', f0: 1050, f1: 1450, dur: 0.18, vol: 0.22 }); }
  };
  // 技能音效（每英雄独立）
  var SKILL_SFX = {
    ron: function () { tone({ type: 'square', f0: 190, f1: 85, dur: 0.35, vol: 0.3 }); noise({ dur: 0.25, f0: 500, ftype: 'lowpass', vol: 0.3 }); tone({ type: 'sine', f0: 660, f1: 660, dur: 0.3, vol: 0.12, delay: 0.05 }); },
    karl: function () { for (var i = 0; i < 3; i++) tone({ type: 'triangle', f0: 880, f1: 280, dur: 0.09, vol: 0.3, delay: i * 0.08 }); },
    lia: function () { tone({ type: 'sine', f0: 1318, dur: 0.4, vol: 0.25 }); tone({ type: 'sine', f0: 1975, dur: 0.3, vol: 0.1, delay: 0.06 }); },
    vera: function () { noise({ dur: 0.3, f0: 400, f1: 2600, vol: 0.35 }); tone({ type: 'sine', f0: 130, f1: 40, dur: 0.4, vol: 0.45, delay: 0.12 }); noise({ dur: 0.35, f0: 800, ftype: 'lowpass', vol: 0.3, delay: 0.12 }); },
    nightowl: function () { noise({ dur: 0.12, f0: 5000, f1: 900, ftype: 'highpass', vol: 0.35 }); noise({ dur: 0.12, f0: 4500, f1: 700, ftype: 'highpass', vol: 0.3, delay: 0.1 }); noise({ dur: 0.1, f0: 5500, f1: 800, ftype: 'highpass', vol: 0.25, delay: 0.18 }); tone({ type: 'sine', f0: 180, f1: 60, dur: 0.2, vol: 0.25, delay: 0.08 }); },
    barok: function () { for (var i = 0; i < 3; i++) noise({ dur: 0.16, f0: 350, f1: 1100, vol: 0.35, delay: i * 0.11 }); tone({ type: 'sawtooth', f0: 110, f1: 70, dur: 0.4, vol: 0.2 }); },
    sera: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone({ type: 'sine', f0: f, dur: 0.5, vol: 0.16, delay: i * 0.07 }); }); },
    thorn: function () { tone({ type: 'sawtooth', f0: 2600, f1: 180, dur: 0.22, vol: 0.3 }); noise({ dur: 0.18, f0: 3500, ftype: 'highpass', vol: 0.3 }); tone({ type: 'sawtooth', f0: 1800, f1: 120, dur: 0.18, vol: 0.2, delay: 0.1 }); },
    yueli: function () { noise({ dur: 0.1, f0: 6000, f1: 900, ftype: 'highpass', vol: 0.4 }); tone({ type: 'sine', f0: 1700, f1: 380, dur: 0.16, vol: 0.3 }); noise({ dur: 0.12, f0: 5000, f1: 700, ftype: 'highpass', vol: 0.3, delay: 0.09 }); },
    grum: function () { tone({ type: 'sine', f0: 72, f1: 42, dur: 0.55, vol: 0.5 }); noise({ dur: 0.45, f0: 220, ftype: 'lowpass', vol: 0.35 }); },
    elena: function () { for (var i = 0; i < 6; i++) tone({ type: 'triangle', f0: 950 - i * 60, f1: 300, dur: 0.07, vol: 0.2, delay: i * 0.05 }); },
    kaiser: function () { tone({ type: 'sawtooth', f0: 95, f1: 55, dur: 0.5, vol: 0.35 }); noise({ dur: 0.45, f0: 300, f1: 1800, vol: 0.4 }); tone({ type: 'sine', f0: 150, f1: 45, dur: 0.45, vol: 0.4, delay: 0.1 }); }
  };

  // ================= 开源特效素材（CC0，见 ref/vfx/LICENSES.md） =================
  // Kenney Particle Pack 纹理 + BenHickling/StumpyStrust 爆炸序列帧 + Cethiel 斩击序列帧
  // + GameProgrammingSlave 护盾/金色爆发 + wreaderror 闪电。全部 CC0，无需署名，游戏内致谢页仍列名。
  var VFX_V = '20261202y';
  var VFX_TEX = ['flame_01', 'flame_04', 'fire_01', 'magic_01', 'magic_03', 'slash_01', 'slash_03', 'spark_01', 'spark_03', 'smoke_01', 'smoke_03', 'light_01', 'light_03', 'star_01', 'star_03', 'trace_01', 'circle_01', 'twirl_01', 'muzzle_01', 'flare_01', 'scratch_01', 'symbol_01', 'shield', 'burst_gold1', 'burst_gold2', 'burst_gold3'];
  var VFX_SHEETS = {
    explosion_ben: { cols: 10, rows: 5, fw: 100, fh: 100, frames: 50, step: 2 },
    explosion_boom: { cols: 8, rows: 8, fw: 96, fh: 96, frames: 64, step: 3 },
    slash_gold: { cols: 6, rows: 1, fw: 126, fh: 150, frames: 6, step: 1 },
    slash_purple: { cols: 6, rows: 1, fw: 126, fh: 150, frames: 6, step: 1 },
    slash_blue: { cols: 6, rows: 1, fw: 126, fh: 150, frames: 6, step: 1 },
    slash_fire: { cols: 6, rows: 1, fw: 126, fh: 150, frames: 6, step: 1 }
  };
  var vfxImg = {}, tintCache = {};
  (function preloadVfx() {
    try {
      VFX_TEX.concat(Object.keys(VFX_SHEETS)).forEach(function (n) {
        var im = new Image();
        im.src = 'vfx/' + n + '.png?v=' + VFX_V;
        vfxImg[n] = im;
      });
      var lt = new Image();
      lt.src = 'vfx/lightning.jpg?v=' + VFX_V;
      vfxImg.lightning = lt;
    } catch (e) {}
  })();
  function vfxReady(n) { var im = vfxImg[n]; return im && im.complete && im.naturalWidth > 0; }
  // 纹理染色：黑底无 alpha 的（Kenney）走 multiply 保黑底，绘制时 lighter 加色；
  // 带真实 alpha 的走 source-in。结果缓存复用。
  var opaqueCache = {};
  function texOpaque(tex) {
    if (tex in opaqueCache) return opaqueCache[tex];
    var op = true;
    try {
      var im = vfxImg[tex];
      var c = document.createElement('canvas');
      c.width = 8; c.height = 8;
      var g = c.getContext('2d');
      g.drawImage(im, 0, 0, 8, 8);
      var d = g.getImageData(0, 0, 8, 8).data;
      for (var i = 3; i < d.length; i += 4) { if (d[i] < 250) { op = false; break; } }
    } catch (e) {}
    opaqueCache[tex] = op;
    return op;
  }
  function tinted(tex, color) {
    var key = tex + '|' + color;
    if (tintCache[key]) return tintCache[key];
    if (!vfxReady(tex)) return null;
    try {
      var im = vfxImg[tex];
      var c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      var g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      g.globalCompositeOperation = texOpaque(tex) ? 'multiply' : 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
      tintCache[key] = c;
      return c;
    } catch (e) { return null; }
  }
  // 序列帧播放粒子：sheet 名 + 中心点 + 显示尺寸
  function flipbook(sheet, x, y, size, life, opt) {
    opt = opt || {};
    add({
      type: 'flip', sheet: sheet, x: x, y: y, size: size, maxLife: life || 24,
      flip: opt.flip || false, rot: opt.rot || 0, alpha: opt.alpha == null ? 1 : opt.alpha,
      add: opt.add !== false, color: '#ffffff', delay: opt.delay || 0
    });
  }
  // 纹理粒子爆发（Kenney 纹理染色 + 加色混合）
  function texBurst(c, n, tex, colors, opt) {
    opt = opt || {};
    n = Math.max(2, Math.round(n * fxQuality()));
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.283, sp = (opt.spMin || 0.3) + Math.random() * (opt.spMax || 1.8);
      add({
        type: 'tex', tex: tex, x: c.x + (Math.random() - 0.5) * (opt.spread || 14),
        y: c.y + (Math.random() - 0.5) * (opt.spread || 14),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + (opt.vyBias || 0),
        grav: opt.grav || 0, size: (opt.sizeMin || 16) + Math.random() * (opt.sizeMax || 18),
        grow: opt.grow || 0, rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 0.12,
        color: colors[Math.floor(Math.random() * colors.length)],
        maxLife: (opt.life || 26) * (0.7 + Math.random() * 0.6), alpha: opt.alpha == null ? 0.9 : opt.alpha,
        delay: opt.delay || 0
      });
    }
  }
  // 闪电图（黑底加色混合，竖劈目标）
  function boltImg(c, hgt) {
    add({ type: 'boltimg', x: c.x, y: c.y, size: hgt || 120, maxLife: 13, color: '#ffffff' });
  }
  // 英雄帧图（残影粒子用）：按需加载并缓存
  var ghostImgs = {};
  function ghostImg(heroId, pose) {
    var key = heroId + '-' + pose;
    if (!ghostImgs[key]) {
      var im = new Image();
      im.src = 'art2d/' + key + '.png?v=' + VFX_V;
      ghostImgs[key] = im;
    }
    return ghostImgs[key];
  }

  // ================= 粒子特效（canvas） =================
  var canvas = null, ctx = null, particles = [], rafId = null, lastTs = 0, fxSpeed = 1;
  var MAX_PARTICLES = 220;
  // 帧率自适应降级：EMA 帧时长 >26ms 减半粒子，>40ms 降到 35%
  var dtEma = 16.7, fxQ = 1;
  function fxQuality() { return fxQ; }

  function ensureCanvas() {
    try {
      var bf = document.getElementById('battlefield');
      if (!bf) return false;
      if (!canvas || canvas.parentNode !== bf) {
        canvas = document.createElement('canvas');
        canvas.id = 'fx-canvas';
        bf.appendChild(canvas);
        ctx = canvas.getContext('2d');
      }
      var r = bf.getBoundingClientRect();
      var w = Math.max(50, Math.round(r.width)), h = Math.max(50, Math.round(r.height));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      return true;
    } catch (e) { return false; }
  }
  function centerOf(el) {
    var cr = canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - cr.left + r.width / 2, y: r.top - cr.top + r.height / 2, w: r.width, h: r.height };
  }
  function add(p) {
    if (particles.length >= MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES + 1);
    p.life = 0;
    particles.push(p);
    if (!rafId) { lastTs = 0; rafId = requestAnimationFrame(loop); }
  }
  function loop(ts) {
    rafId = null;
    if (!ctx) return;
    var dt = lastTs ? Math.min(50, ts - lastTs) : 16;
    lastTs = ts;
    dtEma = dtEma * 0.92 + dt * 0.08;
    fxQ = dtEma > 40 ? 0.35 : dtEma > 26 ? 0.6 : 1;
    var step = dt / 16.7 * fxSpeed;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles = particles.filter(function (p) { return p.life < p.maxLife; });
    particles.forEach(function (p) {
      if (p.delay && p.delay > 0) { p.delay -= step; return; }
      p.life += step;
      var t = p.life / p.maxLife;
      var alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      ctx.globalAlpha = Math.max(0, alpha) * (p.alpha == null ? 1 : p.alpha);
      ctx.fillStyle = p.color; ctx.strokeStyle = p.color;
      if (p.type === 'dot') {
        p.x += p.vx * step; p.y += p.vy * step; p.vy += (p.grav || 0) * step;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - t * 0.5), 0, 6.283); ctx.fill();
      } else if (p.type === 'streak') {
        p.x += p.vx * step; p.y += p.vy * step; p.vy += (p.grav || 0) * step;
        ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.lineTo(p.x, p.y); ctx.stroke();
      } else if (p.type === 'ring') {
        var rad = p.size * (0.2 + t * 1.1);
        ctx.lineWidth = 3 * (1 - t) + 0.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, 6.283); ctx.stroke();
      } else if (p.type === 'arc') {
        var a0 = p.angle + t * (p.spin || 4);
        ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.rad, a0, a0 + 1.9); ctx.stroke();
      } else if (p.type === 'bolt') {
        ctx.lineWidth = p.size; ctx.lineJoin = 'round';
        ctx.beginPath();
        var pts = p.pts;
        ctx.moveTo(pts[0].x, pts[0].y);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      } else if (p.type === 'plus') {
        p.y += p.vy * step;
        var s = p.size;
        ctx.lineWidth = Math.max(1.5, s / 3); ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x + s, p.y);
        ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x, p.y + s);
        ctx.stroke();
      } else if (p.type === 'crescent') {
        p.x += p.vx * step; p.y += p.vy * step;
        ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.rad, p.angle, p.angle + 2.2); ctx.stroke();
      } else if (p.type === 'tex') {
        p.x += p.vx * step; p.y += p.vy * step; p.vy += (p.grav || 0) * step;
        p.rot = (p.rot || 0) + (p.vr || 0) * step;
        var tim = tinted(p.tex, p.color);
        if (tim) {
          var ts2 = p.size * (1 + (p.grow || 0) * t);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.drawImage(tim, -ts2 / 2, -ts2 / 2, ts2, ts2);
          ctx.restore();
        }
      } else if (p.type === 'flip') {
        var sh = VFX_SHEETS[p.sheet];
        if (sh && vfxReady(p.sheet)) {
          var total = Math.ceil(sh.frames / sh.step);
          var fi = Math.min(total - 1, Math.floor(t * total)) * sh.step;
          var sx = (fi % sh.cols) * sh.fw, sy = Math.floor(fi / sh.cols) * sh.fh;
          var dw = p.size, dh = p.size * sh.fh / sh.fw;
          ctx.save();
          if (p.add) ctx.globalCompositeOperation = 'lighter';
          ctx.translate(p.x, p.y);
          if (p.rot) ctx.rotate(p.rot);
          if (p.flip) ctx.scale(-1, 1);
          ctx.drawImage(vfxImg[p.sheet], sx, sy, sh.fw, sh.fh, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        }
      } else if (p.type === 'ghost') {
        if (p.img && p.img.complete && p.img.naturalWidth > 0) {
          ctx.save();
          ctx.translate(p.x, p.y);
          if (p.flip) ctx.scale(-1, 1);
          ctx.drawImage(p.img, -p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      } else if (p.type === 'boltimg') {
        if (vfxReady('lightning')) {
          var flick = 0.55 + Math.random() * 0.45;
          ctx.save();
          ctx.globalAlpha = Math.max(0, alpha) * flick;
          ctx.globalCompositeOperation = 'lighter';
          ctx.translate(p.x, p.y - p.size / 2);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(vfxImg.lightning, -p.size / 2, -p.size / 8, p.size, p.size / 4);
          ctx.restore();
        }
      }
    });
    ctx.globalAlpha = 1;
    if (particles.length) rafId = requestAnimationFrame(loop);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  function burst(c, n, colors, opt) {
    opt = opt || {};
    n = Math.max(2, Math.round(n * fxQuality()));
    for (var i = 0; i < n; i++) {
      var a = Math.random() * 6.283, sp = (opt.spMin || 0.5) + Math.random() * (opt.spMax || 2.5);
      add({
        type: opt.type || 'dot', x: c.x + (Math.random() - 0.5) * (opt.spread || 10),
        y: c.y + (Math.random() - 0.5) * (opt.spread || 10),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + (opt.vyBias || 0),
        grav: opt.grav || 0, size: (opt.sizeMin || 2) + Math.random() * (opt.sizeMax || 3),
        color: colors[Math.floor(Math.random() * colors.length)],
        maxLife: (opt.life || 26) * (0.7 + Math.random() * 0.6),
        delay: opt.delay || 0
      });
    }
  }
  function boltPts(a, b) {
    var pts = [{ x: a.x, y: a.y }];
    var seg = 5;
    for (var i = 1; i < seg; i++) {
      var t = i / seg;
      pts.push({
        x: a.x + (b.x - a.x) * t + (Math.random() - 0.5) * 26,
        y: a.y + (b.y - a.y) * t + (Math.random() - 0.5) * 26
      });
    }
    pts.push({ x: b.x, y: b.y });
    return pts;
  }

  // 每英雄技能特效（actor: 施放者元素，targets: 受影响单位元素数组）
  function castSkillFx(heroId, actorEl, targetEls, speed) {
    fxSpeed = speed || 1;
    if (!ensureCanvas() || !actorEl) return;
    try {
      var a = centerOf(actorEl);
      var ts = (targetEls || []).map(centerOf);
      var main = ts[0] || a;
      switch (heroId) {
        case 'ron': // 盾墙：金色光环 + 护盾微光
          add({ type: 'ring', x: a.x, y: a.y, size: 46, color: '#f5c76b', maxLife: 34 });
          add({ type: 'ring', x: a.x, y: a.y, size: 34, color: '#ffe9a8', maxLife: 28 });
          burst(a, 14, ['#f5c76b', '#ffe9a8', '#fff6d6'], { spMax: 1.2, vyBias: -0.4, life: 30 });
          break;
        case 'karl': // 连珠箭：箭矢流光连射
          ts.forEach(function (t) {
            for (var i = 0; i < 3; i++) {
              var dx = t.x - a.x, dy = t.y - a.y, d = Math.hypot(dx, dy) || 1;
              add({ type: 'streak', x: a.x + dx * 0.1 * i, y: a.y + dy * 0.1 * i, vx: dx / d * 9, vy: dy / d * 9, size: 2.4, color: '#d9f99d', maxLife: Math.max(8, d / 9) });
            }
          });
          break;
        case 'lia': // 微光治愈：绿金光尘上升
          ts.forEach(function (t) {
            burst(t, 16, ['#86efac', '#fde68a', '#ffffff'], { spMax: 0.9, vyBias: -1.1, life: 38, spread: 22 });
            add({ type: 'ring', x: t.x, y: t.y, size: 30, color: '#86efac', maxLife: 30 });
          });
          break;
        case 'vera': // 火球术：火焰爆发
          ts.forEach(function (t) {
            burst(t, 34, ['#f97316', '#ef4444', '#fbbf24', '#fff7ed'], { spMax: 3.2, grav: -0.05, life: 30, sizeMax: 4 });
            add({ type: 'ring', x: t.x, y: t.y, size: 40, color: '#f97316', maxLife: 22 });
          });
          break;
        case 'nightowl': // 影袭（增强）：突袭残影 + 双层刃光 + 命中爆发 + 必暴金闪
          ts.forEach(function (t) {
            var dx = t.x - a.x, dy = t.y - a.y, dist = Math.hypot(dx, dy) || 1;
            var ux = dx / dist, uy = dy / dist;
            // 突袭残影：沿冲锋路径 3 个半透明技能帧，错峰渐隐
            [0.22, 0.48, 0.72].forEach(function (f, gi) {
              add({ type: 'ghost', img: ghostImg('nightowl', 'skill'), x: a.x + dx * f, y: a.y + dy * f, w: a.w, h: a.h, flip: dx < 0, alpha: 0.5 - gi * 0.08, maxLife: 18, delay: gi * 3, color: '#ffffff' });
            });
            // 突袭流光
            for (var si = 0; si < 4; si++) {
              add({ type: 'streak', x: a.x + dx * 0.15 * si, y: a.y + dy * 0.15 * si + (Math.random() - 0.5) * 12, vx: ux * 9, vy: uy * 9, size: 2.5, color: si % 2 ? '#7c3aed' : '#a78bfa', maxLife: Math.max(8, dist / 9), delay: si * 2 });
            }
            // 刃光：外层 3 道大月牙 + 内层 3 道亮月牙，错峰扫过
            var outerA = [-0.9, -0.3, 0.3], innerA = [-0.6, 0, 0.6];
            for (var bi = 0; bi < 3; bi++) {
              add({ type: 'crescent', x: t.x - 22 + bi * 18, y: t.y - 12 + bi * 9, vx: 2.0, vy: 0.7, rad: 28, angle: outerA[bi], size: 3.5, color: '#a78bfa', maxLife: 16, delay: 6 + bi * 2 });
              add({ type: 'crescent', x: t.x - 14 + bi * 13, y: t.y - 8 + bi * 7, vx: 2.4, vy: 0.8, rad: 18, angle: innerA[bi], size: 2.5, color: '#e9d5ff', maxLife: 14, delay: 7 + bi * 2 });
            }
            // 命中爆发（放大）：粒子加量加速 + 三层冲击环
            burst(t, 30, ['#4c1d95', '#7c3aed', '#a78bfa', '#e9d5ff'], { spMax: 3.6, life: 28, sizeMax: 4.5, delay: 6 });
            add({ type: 'ring', x: t.x, y: t.y, size: 92, color: '#7c3aed', maxLife: 24, delay: 5 });
            add({ type: 'ring', x: t.x, y: t.y, size: 70, color: '#a78bfa', maxLife: 22, delay: 6 });
            add({ type: 'ring', x: t.x, y: t.y, size: 48, color: '#e9d5ff', maxLife: 18, delay: 8 });
            // 必定暴击强调（放大）：金色闪光 + 金环（与 hitSpark 暴击金爆同体系）
            add({ type: 'tex', tex: 'burst_gold' + (1 + Math.floor(Math.random() * 3)), x: t.x, y: t.y, vx: 0, vy: 0, grav: 0, size: 104, grow: 1.1, rot: Math.random() * 6.283, vr: 0.02, color: '#ffffff', maxLife: 16, alpha: 0.95, delay: 6 });
            add({ type: 'ring', x: t.x, y: t.y, size: 76, color: '#ffd24d', maxLife: 20, delay: 6 });
            // 影袭专属大号紫斩（放大，与元素层 96 帧叠成双层）
            flipbook('slash_purple', t.x, t.y, 160, 13, { flip: true, delay: 8 });
            // 十字斩：反向小斩错峰叠加
            flipbook('slash_purple', t.x, t.y, 112, 13, { flip: false, delay: 11 });
            // 丰富层次：火花溅射 + 星芒 + 暗影烟雾 + 金色粒子 + 末环
            texBurst(t, 6, 'spark_01', ['#e9d5ff', '#a78bfa', '#ffffff'], { spMax: 2.6, sizeMin: 16, sizeMax: 24, life: 16, delay: 6 });
            texBurst(t, 4, 'star_01', ['#fde68a', '#ffffff'], { spMax: 1.2, vyBias: -0.4, sizeMin: 14, sizeMax: 20, life: 24, spread: 20, delay: 7 });
            texBurst(t, 3, 'smoke_01', ['#4c1d95', '#2e1065'], { spMax: 0.5, vyBias: -0.2, sizeMin: 36, sizeMax: 30, life: 34, grow: 0.5, alpha: 0.4, spread: 18, delay: 8 });
            burst(t, 10, ['#ffd24d', '#fbbf24', '#fff7ed'], { spMax: 2.2, life: 20, sizeMax: 3, delay: 6 });
            add({ type: 'ring', x: t.x, y: t.y, size: 34, color: '#ffffff', maxLife: 14, delay: 10 });
          });
          break;
        case 'barok': // 旋风斩：旋转斩弧
          for (var i = 0; i < 3; i++) {
            add({ type: 'arc', x: a.x, y: a.y, rad: 34 + i * 8, angle: i * 2.1, spin: 7, size: 3.4, color: '#f87171', maxLife: 30 });
          }
          burst(a, 12, ['#ef4444', '#fca5a5'], { spMax: 2.4, life: 22 });
          break;
        case 'sera': // 群体治愈：圣光十字
          ts.forEach(function (t) {
            for (var i = 0; i < 4; i++) {
              add({ type: 'plus', x: t.x + (Math.random() - 0.5) * 34, y: t.y + 14, vy: -0.9, size: 5, color: '#fde68a', maxLife: 36 });
            }
            burst(t, 10, ['#fef9c3', '#fde68a', '#ffffff'], { spMax: 0.8, vyBias: -0.8, life: 34, spread: 26 });
          });
          break;
        case 'thorn': // 连锁闪电：电弧跳跃
          var chain = [a].concat(ts);
          for (var i = 0; i < chain.length - 1; i++) {
            add({ type: 'bolt', pts: boltPts(chain[i], chain[i + 1]), size: 2.6, color: '#93c5fd', maxLife: 14 });
            add({ type: 'bolt', pts: boltPts(chain[i], chain[i + 1]), size: 1.2, color: '#ffffff', maxLife: 12 });
          }
          ts.forEach(function (t) { burst(t, 8, ['#60a5fa', '#dbeafe'], { spMax: 2.2, life: 16 }); });
          break;
        case 'yueli': // 月影绝杀：紫色月牙斩
          ts.forEach(function (t) {
            add({ type: 'crescent', x: t.x, y: t.y, vx: 0.8, vy: 0.2, rad: 30, angle: -1.1, size: 4.5, color: '#c084fc', maxLife: 20 });
            add({ type: 'crescent', x: t.x - 8, y: t.y + 4, vx: 0.8, vy: 0.2, rad: 22, angle: 0.4, size: 3, color: '#e9d5ff', maxLife: 18 });
            burst(t, 12, ['#a855f7', '#e9d5ff'], { spMax: 2.4, life: 20 });
          });
          break;
        case 'grum': // 大地守护：大地光环 + 碎石
          add({ type: 'ring', x: a.x, y: a.y + 8, size: 58, color: '#d97706', maxLife: 38 });
          add({ type: 'ring', x: a.x, y: a.y + 8, size: 44, color: '#fbbf24', maxLife: 32 });
          burst({ x: a.x, y: a.y + 16 }, 16, ['#b45309', '#f59e0b', '#92400e'], { spMax: 1.8, grav: 0.12, life: 30, spread: 36 });
          break;
        case 'elena': // 天穹箭雨：箭雨倾泻
          ts.forEach(function (t) {
            for (var i = 0; i < 9; i++) {
              add({ type: 'streak', x: t.x + (Math.random() - 0.5) * 60, y: Math.max(4, t.y - 90 - Math.random() * 40), vx: 0.8, vy: 6.5, size: 2, color: '#fde68a', maxLife: 18 });
            }
          });
          break;
        case 'kaiser': // 龙焰斩：龙焰爆发
          ts.forEach(function (t) {
            burst(t, 38, ['#dc2626', '#f97316', '#fbbf24', '#7f1d1d'], { spMax: 3.6, grav: -0.06, life: 34, sizeMax: 4.5 });
            add({ type: 'crescent', x: t.x, y: t.y, vx: 1, vy: 0.3, rad: 34, angle: -0.9, size: 5, color: '#f97316', maxLife: 22 });
            add({ type: 'ring', x: t.x, y: t.y, size: 48, color: '#dc2626', maxLife: 26 });
          });
          break;
        default: {
          // 新英雄通用技能特效：按英雄主题色爆发 + 光环（近战加斩弧，治疗加十字）
          var hd = (window.GameData && GameData.HERO_MAP[heroId]) || {};
          var col = hd.color || '#f5c76b';
          ts.forEach(function (t) {
            burst(t, 16, [col, '#ffffff', '#ffe9a8'], { spMax: 2.4, life: 26, sizeMax: 3.5 });
            add({ type: 'ring', x: t.x, y: t.y, size: 38, color: col, maxLife: 22 });
            if (hd.cls === 'tank' || hd.cls === 'warrior' || hd.cls === 'assassin') {
              add({ type: 'crescent', x: t.x, y: t.y, vx: 0.8, vy: 0.2, rad: 28, angle: -0.9, size: 4, color: col, maxLife: 18 });
            } else if (hd.cls === 'priest') {
              for (var pi = 0; pi < 3; pi++) add({ type: 'plus', x: t.x + (Math.random() - 0.5) * 30, y: t.y + 12, vy: -0.9, size: 5, color: col, maxLife: 34 });
            }
          });
          break;
        }
      }
      elementLayer(heroId, a, ts);
    } catch (e) {}
  }

  // 技能元素层：开源序列帧/纹理叠加（火=爆炸帧，雷=闪电图，圣=星光纹理，影=紫斩帧…）
  var HERO_ELEMENT = {
    vera: 'fire', kaiser: 'fire', pyre: 'fire', veylo: 'fire', emberheart: 'fire',
    grum: 'boom', barok: 'boom', aegis: 'boom', bastion: 'boom', thornking: 'boom', riftcleaver: 'boom',
    thorn: 'lightning', karan: 'lightning', stormstring: 'lightning',
    lia: 'holy', sera: 'holy', soulguide: 'holy', overflow: 'holy', ailu: 'holy', linsai: 'holy', moying: 'holy', crystwall: 'holy', frostvow: 'holy',
    nightowl: 'shadow', yueli: 'shadow', verdict: 'shadow', twinblade: 'shadow', shadowmaw: 'shadow', venomthorn: 'shadow', starfall: 'shadow', souldrain: 'shadow',
    frostveil: 'frost', ithel: 'frost', zhiwu: 'frost'
  };
  function elementLayer(heroId, a, ts) {
    try {
      var el = HERO_ELEMENT[heroId];
      var hd = (window.GameData && GameData.HERO_MAP[heroId]) || {};
      if (!el) {
        el = hd.cls === 'priest' ? 'holy' : (hd.cls === 'assassin' ? 'shadow' : (hd.cls === 'mage' ? 'arcane' : 'slash'));
      }
      var col = hd.color || '#f5c76b';
      ts.forEach(function (t) {
        switch (el) {
          case 'fire':
            flipbook('explosion_ben', t.x, t.y, 118, 26);
            texBurst(t, 5, 'flame_01', ['#f97316', '#fbbf24', '#ef4444'], { spMax: 1.4, vyBias: -0.7, sizeMin: 22, sizeMax: 26, life: 24 });
            break;
          case 'boom':
            flipbook('explosion_boom', t.x, t.y, 132, 26);
            texBurst(t, 4, 'fire_01', ['#fbbf24', '#f97316'], { spMax: 1.2, sizeMin: 26, sizeMax: 24, life: 22 });
            break;
          case 'lightning':
            boltImg(t, 130);
            texBurst(t, 4, 'spark_01', ['#93c5fd', '#dbeafe', '#60a5fa'], { spMax: 1.6, sizeMin: 24, sizeMax: 22, life: 16 });
            break;
          case 'holy':
            texBurst(t, 5, 'star_01', ['#fde68a', '#ffffff', '#fef9c3'], { spMax: 0.7, vyBias: -0.9, sizeMin: 16, sizeMax: 16, life: 32, spread: 24 });
            texBurst(t, 2, 'light_01', ['#fde68a'], { spMax: 0.3, sizeMin: 44, sizeMax: 20, life: 26, grow: 0.6, alpha: 0.55 });
            break;
          case 'shadow':
            flipbook('slash_purple', t.x, t.y, 96, 12, { flip: Math.random() < 0.5 });
            texBurst(t, 3, 'twirl_01', ['#a78bfa', '#7c3aed'], { spMax: 1.0, sizeMin: 20, sizeMax: 16, life: 18 });
            break;
          case 'frost':
            flipbook('slash_blue', t.x, t.y, 96, 12, { flip: Math.random() < 0.5 });
            texBurst(t, 4, 'spark_03', ['#7dd3fc', '#e0f2fe', '#38bdf8'], { spMax: 1.4, sizeMin: 22, sizeMax: 20, life: 18 });
            break;
          case 'arcane':
            texBurst(t, 5, 'magic_01', [col, '#ffffff'], { spMax: 1.1, sizeMin: 24, sizeMax: 22, life: 26 });
            texBurst(t, 2, 'magic_03', [col], { spMax: 0.3, sizeMin: 40, sizeMax: 16, life: 24, grow: 0.8, alpha: 0.7 });
            break;
          default: // slash
            flipbook(hd.cls === 'assassin' ? 'slash_purple' : 'slash_gold', t.x, t.y, 96, 12, { flip: Math.random() < 0.5 });
            break;
        }
      });
      // 施放者蓄力光（全职业通用）
      texBurst(a, 2, 'flare_01', [col], { spMax: 0.2, sizeMin: 36, sizeMax: 14, life: 18, grow: 0.7, alpha: 0.6 });
    } catch (e) {}
  }

  // 远程投射物（箭/火球/光弹）：DOM 元素飞行
  function projectile(fromEl, toEl, kind, speed) {
    try {
      var bf = document.getElementById('battlefield');
      if (!bf || !fromEl || !toEl) return;
      var br = bf.getBoundingClientRect(), fr = fromEl.getBoundingClientRect(), tr = toEl.getBoundingClientRect();
      var x0 = fr.left - br.left + fr.width / 2, y0 = fr.top - br.top + fr.height / 2;
      var x1 = tr.left - br.left + tr.width / 2, y1 = tr.top - br.top + tr.height / 2;
      var el = document.createElement('div');
      el.className = 'projectile proj-' + kind;
      el.style.left = x0 + 'px'; el.style.top = y0 + 'px';
      var ang = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
      el.style.transform = 'translate(-50%,-50%) rotate(' + ang + 'deg)';
      bf.appendChild(el);
      var dur = Math.max(60, 170 / (speed || 1));
      var anim = el.animate([
        { left: x0 + 'px', top: y0 + 'px', opacity: 1 },
        { left: x1 + 'px', top: y1 + 'px', opacity: 1 }
      ], { duration: dur, easing: 'linear' });
      anim.onfinish = function () { el.remove(); };
      setTimeout(function () { if (el.parentNode) el.remove(); }, dur + 120);
    } catch (e) {}
  }

  // 命中火花（普攻/技能命中瞬间的小爆发）+ Kenney 火花纹理；暴击加金色爆发闪光
  function hitSpark(el, big) {
    try {
      if (!ensureCanvas() || !el) return;
      var c = centerOf(el);
      burst(c, big ? 12 : 6, ['#ffe9a8', '#ffd24d', '#ffffff', '#ffb86b'], { spMax: big ? 3.2 : 2.2, life: 16, sizeMax: 2.5, spread: 14 });
      texBurst(c, big ? 3 : 2, 'spark_03', ['#ffd24d', '#ffffff'], { spMax: 1.6, sizeMin: 18, sizeMax: 14, life: 12 });
      if (big) {
        var bn = 'burst_gold' + (1 + Math.floor(Math.random() * 3));
        add({ type: 'tex', tex: bn, x: c.x, y: c.y, vx: 0, vy: 0, grav: 0, size: 52, grow: 0.9, rot: Math.random() * 6.283, vr: 0.02, color: '#ffffff', maxLife: 14, alpha: 0.95 });
      }
    } catch (e) {}
  }
  // 击杀魂飞：白色/金色粒子自单位升起消散 + 烟雾纹理消散
  function soulBurst(el) {
    try {
      if (!ensureCanvas() || !el) return;
      var c = centerOf(el);
      burst({ x: c.x, y: c.y + 6 }, 14, ['#ffffff', '#ffe9a8', '#d6ccff'], { spMin: 0.2, spMax: 0.9, vyBias: -1.5, life: 38, sizeMax: 3.5, spread: 16 });
      add({ type: 'ring', x: c.x, y: c.y + 4, size: 30, color: '#ffe9a8', maxLife: 24 });
      texBurst({ x: c.x, y: c.y + 4 }, 3, 'smoke_01', ['#cfd4ff', '#ffffff'], { spMax: 0.5, vyBias: -1.0, sizeMin: 26, sizeMax: 20, life: 34, grow: 1.1, alpha: 0.5 });
      texBurst(c, 2, 'star_03', ['#ffe9a8'], { spMax: 0.5, vyBias: -1.2, sizeMin: 14, sizeMax: 10, life: 30 });
    } catch (e) {}
  }
  // 近战挥击轨迹：Cethiel 斩击序列帧（按职业选色）+ 原月牙兜底
  function slashAt(el, cls) {
    try {
      if (!ensureCanvas() || !el) return;
      var c = centerOf(el);
      var sheet = cls === 'assassin' ? 'slash_purple' : (cls === 'warrior' ? 'slash_fire' : 'slash_gold');
      flipbook(sheet, c.x, c.y, 78, 11, { flip: Math.random() < 0.5 });
      add({ type: 'crescent', x: c.x, y: c.y, vx: 0, vy: 0, rad: 20, angle: -0.6 + Math.random() * 0.5, size: 3, color: '#ffffff', maxLife: 10 });
    } catch (e) {}
  }
  // 护盾获得闪光（GameProgrammingSlave 护盾纹理）
  function shieldFlash(el) {
    try {
      if (!ensureCanvas() || !el) return;
      var c = centerOf(el);
      add({ type: 'tex', tex: 'shield', x: c.x, y: c.y, vx: 0, vy: 0, grav: 0, size: 54, grow: 0.35, rot: 0, vr: 0, color: '#9fd8ff', maxLife: 20, alpha: 0.75 });
    } catch (e) {}
  }

  window.FX = {
    playAttack: function (heroId, cls) { try { (ATTACK_SFX[cls] || ATTACK_SFX.warrior)(); } catch (e) {} },
    playSkill: function (heroId) {
      try {
        (SKILL_SFX[heroId] || function () { tone({ type: 'sine', f0: 880, f1: 1320, dur: 0.25, vol: 0.3 }); })();
        var hd = (window.GameData && GameData.HERO_MAP[heroId]) || {};
        if (hd.quality === 'legend') playSample('bong', 0.4);
      } catch (e) {}
    },
    playHit: function () { playSample('drop', 0.45); noise({ dur: 0.07, f0: 900, ftype: 'lowpass', vol: 0.12 }); },
    playHeal: function () { tone({ type: 'sine', f0: 980, f1: 1400, dur: 0.2, vol: 0.14 }); },
    playDeath: function () { tone({ type: 'triangle', f0: 300, f1: 60, dur: 0.35, vol: 0.25 }); },
    playVictory: function () { playSample('confirm', 0.6); [523, 659, 784, 1046].forEach(function (f, i) { tone({ type: 'triangle', f0: f, dur: 0.28, vol: 0.22, delay: i * 0.11 }); }); },
    playDefeat: function () { playSample('error', 0.5); [392, 330, 262].forEach(function (f, i) { tone({ type: 'triangle', f0: f, dur: 0.3, vol: 0.2, delay: i * 0.14 }); }); },
    castSkillFx: castSkillFx,
    projectile: projectile,
    hitSpark: hitSpark,
    soulBurst: soulBurst,
    slashAt: slashAt,
    celebrate: function () {
      try {
        if (!ensureCanvas()) return;
        var w = canvas.width, h = canvas.height;
        var cols = ['#f5c76b', '#ffe9a8', '#fff6d6', '#fbbf24', '#ffffff'];
        for (var i = 0; i < 3; i++) {
          burst({ x: w * (0.25 + 0.25 * i), y: h * 0.42 }, 24, cols, { spMax: 3.4, grav: 0.06, life: 46, sizeMax: 4 });
          texBurst({ x: w * (0.25 + 0.25 * i), y: h * 0.42 }, 4, 'star_01', cols, { spMax: 2.2, grav: 0.05, sizeMin: 14, sizeMax: 12, life: 40 });
        }
        add({ type: 'ring', x: w / 2, y: h * 0.42, size: 92, color: '#f5c76b', maxLife: 40 });
      } catch (e) {}
    },
    shieldFlash: shieldFlash,
    playClick: function () { playSample('click', 0.5); },
    setSpeed: function (s) { fxSpeed = s || 1; },
    isMuted: function () { return muted; },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem('xh-muted', muted ? '1' : '0'); } catch (e) {}
      if (!muted) ensureCtx();
    }
  };
})();
