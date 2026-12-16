// ================================================================
//  STAR DODGER — PewPlay original, revised.
//  Weave a tiny starship through spirals, rings, aimed fans,
//  rain, flowers and crosses of glowing bullets. Only the
//  bright dot in the middle of the ship can be hit; grazing
//  bullets and collecting gold stars earn bonus points.
//  Classic keeps the original numbers (420x700 field, waves of
//  18s, level 1+wave*0.12, bullet speed 120*level, three ships,
//  10 pts/s, graze +5 within r+18, star +50, wave clear +200,
//  hit clears bullets within 160, keyboard 260 with Shift x0.45,
//  relative drag x1.2). Gentle gives five ships and slower,
//  sparser bullets; Turbo scores x1.5 against faster bullets.
//  Bullet shapes match their pattern (spiral dot, ring diamond,
//  aimed arrowhead, rain droplet, flower ring, cross plus), so
//  nothing is colour alone. All graphics/sounds from code.
//  Lantern-festival identity: ivory paper menu, plum ink, magenta/
//  cyan/amber confetti; zero bars, mode panel top-left, big score
//  top-centre, red fullscreen top-right, ghost FOCUS on touch.
// ================================================================
(function () {
  'use strict';

  var VW = 420, VH = 700, STEP = 1 / 120;
  var PATTERNS = ['spiral', 'ring', 'aimed', 'rain', 'flower', 'cross'];
  var PATTERN_NAME = { spiral: 'Spiral', ring: 'Ring', aimed: 'Aimed fan',
                       rain: 'Rain', flower: 'Flower', cross: 'Cross' };
  var COLS = ['#ff7ad9', '#7ad9ff', '#ffd27a'];
  var MODES = [
    { name: 'Gentle',  lives: 5, speed: 0.8,  cdMul: 1.3, mult: 1,   bestKey: 'best-gentle' },
    { name: 'Classic', lives: 3, speed: 1,    cdMul: 1,   mult: 1,   bestKey: 'best' },
    { name: 'Turbo',   lives: 3, speed: 1.15, cdMul: 0.9, mult: 1.5, bestKey: 'best-turbo' }
  ];

  // ── storage: old keys keep their names and JSON formats ──────
  function storeGet(key, fallback) {
    try {
      var v = localStorage.getItem('star-dodger:' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function storeSet(key, value) {
    try { localStorage.setItem('star-dodger:' + key, JSON.stringify(value)); } catch (e) { /* full/blocked */ }
  }
  function storeDel(key) {
    try { localStorage.removeItem('star-dodger:' + key); } catch (e) { /* ignore */ }
  }

  // ── seeded RNG so a flight can be saved and resumed exactly ──
  var rngState = 1;
  function rng() {
    rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rand(a, b) { return a + rng() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ── sound: tiny WebAudio synth, generated in code ────────────
  var ac = null, master = null;
  var muted = !!storeGet('muted', false);
  function audio() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return ac; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.5;
      master.connect(ac.destination);
    } catch (e) { ac = null; }
    return ac;
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (!audio() || muted) return;
    var t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.07, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (!audio() || muted) return;
    var t = ac.currentTime, n = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 1500;
    var g = ac.createGain(); g.gain.value = vol || 0.08;
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  var sfx = {
    graze: function () { tone(1500, 0.02, 'sine', 0.03); },
    star: function () { tone(1180, 0.08, 'sine', 0.07); },
    wave: function () { tone(880, 0.12, 'triangle', 0.07); },
    hit: function () { noise(0.5, 0.15, 700); tone(200, 0.3, 'sawtooth', 0.06, 90); },
    lose: function () { [440, 349, 262, 196].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.08); }, i * 140); }); },
    click: function () { tone(520, 0.05, 'triangle', 0.05); }
  };

  // ── DOM ───────────────────────────────────────────────────────
  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var hud = $('hud'), hudModeName = $('hud-mode-name'), hudModeSub = $('hud-mode-sub'),
      sbScore = $('sb-score'), sbWave = $('sb-wave'), sbShips = $('sb-ships'),
      sbGraze = $('sb-graze'), btnFs = $('btn-fullscreen'), btnFocus = $('btn-focus');
  var msgEl = $('msg'), keysHint = $('keys-hint'), corner = $('corner');
  var startEl = $('start'), overlay = $('overlay');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var W = 0, H = 0, DPR = 1, geo = { s: 1, x0: 0, y0: 0 };
  function layout() {
    var s = Math.min(W / VW, H / VH);
    geo = { s: s, x0: (W - VW * s) / 2, y0: (H - VH * s) / 2 };
  }
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    layout();
  }
  window.addEventListener('resize', resize);
  function gx(x) { return geo.x0 + x * geo.s; }
  function gy(y) { return geo.y0 + y * geo.s; }

  // ── state ─────────────────────────────────────────────────────
  var mode = clamp(storeGet('mode', 1) | 0, 0, 2);
  var state = 'menu';           // menu | play | pause | over
  var ship = null, bullets = [], emitters = [], stars = [], fx = [], floats = [], bgStars = [];
  var time = 0, score = 0, graze = 0, lives = 3, inv = 0, phase = 0, phaseT = 0;
  var waveT = 0, shake = 0, saveT = 0, starsGot = 0;
  var keys = {}, drag = null, touchMode = false, touchFocus = false, frozen = false;
  var msgTimer = 0, focusHintShown = false, noShootShown = false;

  function M() { return MODES[mode]; }
  function best() { return storeGet(M().bestKey, 0) || 0; }
  function dark() { return true; } // plum festival night in both site themes
  function lvl() { return 1 + phase * 0.12; }
  function focusing() { return !!(keys.ShiftLeft || keys.ShiftRight || keys.Space || touchFocus); }

  function announce(text) { $('sr-status').textContent = text; }
  function showMsg(text, secs) {
    msgEl.textContent = text;
    msgEl.classList.remove('hidden');
    msgTimer = secs || 1.6;
    announce(text);
  }

  function makeBgStars() {
    bgStars = [];
    for (var i = 0; i < 140; i++) bgStars.push([Math.random(), Math.random(), Math.random()]);
  }

  function nextPhase(announceIt) {
    phase++; phaseT = 0;
    var n = Math.min(3, 1 + Math.floor(phase / 3));
    emitters = [];
    for (var k = 0; k < n; k++) {
      emitters.push({
        kind: PATTERNS[(phase + k * 2) % PATTERNS.length],
        x: VW * (k + 1) / (n + 1), y: -40, ty: 110 + k * 25,
        t: 0, ang: 0, cd: 0.5, col: COLS[k]
      });
    }
    if (announceIt && phase > 1) {
      var names = emitters.map(function (e) { return PATTERN_NAME[e.kind]; }).join(' + ');
      waveT = 1.6;
      showMsg('Wave ' + phase + ' — ' + names, 1.8);
      sfx.wave();
    }
  }

  function startGame(m, seed, opts) {
    opts = opts || {};
    mode = clamp(m | 0, 0, 2);
    storeSet('mode', mode);
    rngState = (seed === undefined ? (Date.now() % 2147483647) : seed) | 0;
    if (!rngState) rngState = 1;
    ship = { x: VW / 2, y: VH * 0.82, tx: VW / 2, ty: VH * 0.82 };
    bullets = []; stars = []; fx = []; floats = [];
    time = 0; score = 0; graze = 0; lives = M().lives; inv = 2;
    phase = 0; phaseT = 0; waveT = 0; starsGot = 0; frozen = false;
    focusHintShown = false; noShootShown = false;
    nextPhase(false);
    state = 'play';
    if (!opts.noPlayed) storeSet('played', (storeGet('played', 0) || 0) + 1);
    showHud(true);
    updateHud();
    if (!opts.noSave) saveGame();
  }

  function shoot(e) {
    var sp = 120 * lvl() * M().speed;
    function fire(a, s, r) {
      bullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * (s || sp), vy: Math.sin(a) * (s || sp),
                     r: r || 6, col: e.col, kind: e.kind, grazed: false });
    }
    var i, a;
    if (e.kind === 'spiral') {
      for (i = 0; i < 3; i++) fire(e.ang + i * Math.PI * 2 / 3);
      e.ang += 0.32; e.cd = 0.09 / Math.min(1.6, lvl());
    } else if (e.kind === 'ring') {
      var n = 14 + Math.floor(phase);
      for (i = 0; i < n; i++) fire(e.ang + i * Math.PI * 2 / n, sp * 0.9, 7);
      e.ang += 0.12; e.cd = 1.1 / lvl();
    } else if (e.kind === 'aimed') {
      a = Math.atan2(ship.y - e.y, ship.x - e.x);
      for (i = -2; i <= 2; i++) fire(a + i * 0.14, sp * 1.25, 5);
      e.cd = 0.8 / lvl();
    } else if (e.kind === 'rain') {
      for (i = 0; i < 2; i++) {
        bullets.push({ x: rand(0, VW), y: -10, vx: rand(-20, 20),
                       vy: sp * rand(0.9, 1.4), r: 5, col: e.col, kind: 'rain', grazed: false });
      }
      e.cd = 0.12 / lvl();
    } else if (e.kind === 'flower') {
      for (i = 0; i < 6; i++) {
        a = e.ang + i * Math.PI / 3;
        fire(a, sp * 0.8, 6); fire(a + 0.15, sp * 1.1, 4);
      }
      e.ang += 0.5; e.cd = 0.45 / lvl();
    } else if (e.kind === 'cross') {
      for (i = 0; i < 4; i++) fire(e.ang + i * Math.PI / 2, sp * 1.1, 6);
      e.ang -= 0.18; e.cd = 0.11 / Math.min(1.6, lvl());
    }
    e.cd *= M().cdMul;
  }

  function burst(x, y, colors, n, speed, size, life) {
    if (reduced) n = Math.ceil(n / 3);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.25 + Math.random() * 0.75);
      fx.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
                life: life * (0.5 + Math.random() * 0.7), max: life,
                size: size * (0.6 + Math.random() * 0.8),
                color: colors[(Math.random() * colors.length) | 0] });
    }
  }
  function floatText(text, x, y, color) {
    floats.push({ text: text, x: x, y: y, life: 1.1, color: color });
  }

  function hit() {
    lives--; inv = 2.2;
    if (!reduced) shake = 10;
    sfx.hit();
    burst(ship.x, ship.y, ['#ff7ad9', '#ffffff', '#7ad9ff'], 50, 320, 3, 1);
    bullets = bullets.filter(function (b) { return Math.hypot(b.x - ship.x, b.y - ship.y) > 160; });
    updateHud();
    if (lives <= 0) { endGame(); return; }
    showMsg('Hit! ' + lives + (lives === 1 ? ' ship' : ' ships') + ' left — nearby bullets cleared', 1.8);
    saveGame();
  }

  function endGame() {
    state = 'over';
    var sc = Math.floor(score), prevBest = best(), rec = sc > prevBest;
    if (rec) storeSet(M().bestKey, sc);
    storeDel('save');
    sfx.lose();
    updateHud();
    showPanel(rec && prevBest > 0 ? 'New record!' : 'Shot down',
      'You survived ' + Math.floor(time) + ' seconds to wave ' + phase +
      ', grazing ' + graze + ' bullets and collecting ' + starsGot + ' stars.',
      [
        { b: String(sc), span: 'Score' },
        { b: String(Math.max(prevBest, sc)), span: 'Best' },
        { b: Math.floor(time) + 's', span: 'Time' },
        { b: String(graze), span: 'Grazes' },
        { b: String(phase), span: 'Wave' }
      ],
      'Fly again', function () { hidePanel(); storeDel('save'); startGame(mode); });
    announce('Shot down. Score ' + sc + (rec ? ', new record.' : '.'));
  }

  function update(dt) {
    if (!ship || state !== 'play') return;
    time += dt; phaseT += dt;
    inv = Math.max(0, inv - dt);
    if (waveT > 0) waveT -= dt;
    score += dt * 10 * M().mult;

    // movement: relative drag (finger stays below the ship) or keys;
    // Shift/Space = focus (precise slow movement, original x0.45)
    var slow = focusing() ? 0.45 : 1;
    var mx = 0, my = 0;
    if (keys.ArrowLeft || keys.KeyA) mx--;
    if (keys.ArrowRight || keys.KeyD) mx++;
    if (keys.ArrowUp || keys.KeyW) my--;
    if (keys.ArrowDown || keys.KeyS) my++;
    if (mx || my) {
      // keyboard moves at the documented 260/s directly: the original
      // set the target a step ahead each frame and lerped towards it,
      // which crawled at roughly 40-80/s depending on frame rate
      var mm = Math.hypot(mx, my);
      ship.x = clamp(ship.x + mx / mm * 260 * slow * dt, 12, VW - 12);
      ship.y = clamp(ship.y + my / mm * 260 * slow * dt, 60, VH - 20);
      ship.tx = ship.x; ship.ty = ship.y;
    } else {
      var follow = Math.min(1, dt * 18);
      ship.x = lerp(ship.x, clamp(ship.tx, 12, VW - 12), follow);
      ship.y = lerp(ship.y, clamp(ship.ty, 60, VH - 20), follow);
    }

    // emitters drift in (1s telegraph, dashed ring), then fire
    for (var i = 0; i < emitters.length; i++) {
      var e = emitters[i];
      e.t += dt;
      e.y = lerp(e.y, e.ty, Math.min(1, dt * 2));
      e.x += Math.sin(e.t * 0.8 + e.ty) * 30 * dt;
      e.cd -= dt;
      if (e.cd <= 0 && e.t > 1) shoot(e);
    }

    if (phaseT > 18) {
      // wave clear: +200, surviving bullets speed up a touch
      // (original scaled vx only; now both axes, same 1.02)
      for (var bi = 0; bi < bullets.length; bi++) { bullets[bi].vx *= 1.02; bullets[bi].vy *= 1.02; }
      score += 200 * M().mult;
      nextPhase(true);
    }

    // bonus stars
    if (rng() < dt * 0.6) stars.push({ x: rand(30, VW - 30), y: -20, vy: rand(60, 100), rot: 0 });
    for (var si = stars.length - 1; si >= 0; si--) {
      var st = stars[si];
      st.y += st.vy * dt; st.rot += dt * 2;
      if (Math.hypot(st.x - ship.x, st.y - ship.y) < 22) {
        stars.splice(si, 1);
        starsGot++;
        score += 50 * M().mult;
        sfx.star();
        floatText('+' + Math.round(50 * M().mult), st.x, st.y, '#ffd27a');
      } else if (st.y > VH + 30) stars.splice(si, 1);
    }

    // bullets: only the bright central dot (r=3) can be hit
    for (var j = bullets.length - 1; j >= 0; j--) {
      var b = bullets[j];
      b.x += b.vx * dt; b.y += b.vy * dt;
      var d = Math.hypot(b.x - ship.x, b.y - ship.y);
      if (d < b.r + 3 && inv <= 0) { hit(); break; }
      if (!b.grazed && d < b.r + 18 && inv <= 0) {
        b.grazed = true; graze++;
        score += 5 * M().mult;
        if (graze % 5 === 0) sfx.graze();
        if (graze % 25 === 0) showMsg(graze + ' grazes — threading the needle!', 1.4);
      }
      if (b.x < -20 || b.x > VW + 20 || b.y < -40 || b.y > VH + 20) bullets.splice(j, 1);
    }

    for (var fi = fx.length - 1; fi >= 0; fi--) {
      var p = fx[fi];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; p.life -= dt;
      if (p.life <= 0) fx.splice(fi, 1);
    }
    for (var ti = floats.length - 1; ti >= 0; ti--) {
      floats[ti].y -= 40 * dt; floats[ti].life -= dt;
      if (floats[ti].life <= 0) floats.splice(ti, 1);
    }

    saveT += dt;
    if (saveT > 1) { saveT = 0; saveGame(); updateHud(); }
  }

  // ── Continue autosave ─────────────────────────────────────────
  function saveGame() {
    if (state !== 'play' && state !== 'pause') return;
    if (!ship || lives <= 0) return;
    storeSet('save', {
      v: 1, mode: mode, ship: ship, bullets: bullets, emitters: emitters,
      stars: stars, time: time, score: score, graze: graze, lives: lives,
      inv: inv, phase: phase, phaseT: phaseT, starsGot: starsGot, rngState: rngState
    });
  }
  function loadGame() {
    var sv = storeGet('save', null);
    if (!sv || !sv.ship || !(sv.lives > 0)) return false;
    mode = clamp(sv.mode | 0, 0, 2);
    ship = sv.ship; bullets = sv.bullets || []; emitters = sv.emitters || [];
    stars = sv.stars || []; fx = []; floats = [];
    time = sv.time || 0; score = sv.score || 0; graze = sv.graze || 0;
    lives = sv.lives; inv = Math.max(sv.inv || 0, 1);
    phase = sv.phase || 1; phaseT = sv.phaseT || 0; starsGot = sv.starsGot || 0;
    rngState = sv.rngState | 0 || 1;
    frozen = false;
    state = 'play';
    hidePanel();
    showHud(true);
    updateHud();
    showMsg('Flight resumed — wave ' + phase, 1.4);
    return true;
  }

  // ── drawing ───────────────────────────────────────────────────
  function glow(x, y, r, color, alpha) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawBackground(isDark) {
    ctx.fillStyle = isDark ? '#05031a' : '#f3e8f7';
    ctx.fillRect(-20, -20, W + 40, H + 40);
    glow(W * 0.3, H * 0.3, Math.max(W, H) * 0.55, isDark ? '#7a2a9a' : '#e8b8dd', isDark ? 0.3 : 0.45);
    glow(W * 0.8, H * 0.8, Math.max(W, H) * 0.55, isDark ? '#1a3a8a' : '#b8cdf0', isDark ? 0.3 : 0.45);
    var drift = reduced ? 0 : time;
    for (var i = 0; i < bgStars.length; i++) {
      var st = bgStars[i];
      var yy = (st[1] + drift * 0.04 * (0.3 + st[2])) % 1;
      ctx.fillStyle = isDark
        ? 'rgba(255,255,255,' + (0.3 + st[2] * 0.6) + ')'
        : 'rgba(90,50,140,' + (0.18 + st[2] * 0.35) + ')';
      ctx.fillRect(st[0] * W, yy * H, st[2] > 0.85 ? 2 : 1, st[2] > 0.85 ? 3 : 1);
    }
    // lantern strings hanging in the side margins (festival night)
    var sway = reduced ? 0 : Math.sin(time * 0.7) * 6;
    [0.5, 1].forEach(function (side) {
      var mx = side < 1 ? geo.x0 : geo.x0 + VW * geo.s;
      var room = side < 1 ? geo.x0 : W - mx;
      if (room < 110) return;
      for (var str = 0; str < 3; str++) {
        var fx = side < 1 ? mx - 46 - str * Math.min(120, room / 3.4)
                          : mx + 46 + str * Math.min(120, room / 3.4);
        ctx.strokeStyle = 'rgba(255,233,168,.28)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(fx, -6);
        ctx.quadraticCurveTo(fx + sway * (str + 1) * 0.5, H * 0.45, fx + sway, H + 6);
        ctx.stroke();
        for (var li = 0; li < 7; li++) {
          var lt = (li + 0.5) / 7, lx = fx + sway * lt * lt + Math.sin(lt * 9 + str) * 4;
          var ly = lt * H, lc = COLS[(li + str) % 3], lr = 7 + ((li * 7 + str * 3) % 5);
          glow(lx, ly, lr * 3.2, lc, 0.32);
          ctx.fillStyle = lc; ctx.globalAlpha = 0.9;
          ctx.beginPath(); ctx.ellipse(lx, ly, lr * 0.78, lr, 0, 0, 7); ctx.fill();
          ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(255,255,255,.85)';
          ctx.beginPath(); ctx.arc(lx, ly, lr * 0.3, 0, 7); ctx.fill();
          ctx.fillStyle = '#ffe9a8';
          ctx.fillRect(lx - lr * 0.4, ly - lr - 3, lr * 0.8, 3);
          ctx.fillRect(lx - lr * 0.4, ly + lr, lr * 0.8, 3);
        }
      }
    });
    // arena frame (the 420x700 field, centred): double rule, corner diamonds
    ctx.fillStyle = 'rgba(10,6,36,.55)';
    ctx.fillRect(geo.x0, geo.y0, VW * geo.s, VH * geo.s);
    ctx.strokeStyle = 'rgba(255,122,217,.5)'; ctx.lineWidth = 2;
    ctx.strokeRect(geo.x0, geo.y0, VW * geo.s, VH * geo.s);
    ctx.strokeStyle = 'rgba(122,217,255,.35)'; ctx.lineWidth = 1.2;
    ctx.strokeRect(geo.x0 + 5, geo.y0 + 5, VW * geo.s - 10, VH * geo.s - 10);
    [[geo.x0, geo.y0], [geo.x0 + VW * geo.s, geo.y0],
     [geo.x0, geo.y0 + VH * geo.s], [geo.x0 + VW * geo.s, geo.y0 + VH * geo.s]
    ].forEach(function (c, ci) {
      ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = COLS[ci % 3]; ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#fff'; ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
      ctx.restore();
    });
  }

  function drawStarShape(x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath();
    for (var k = 0; k < 10; k++) {
      var a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.42 : r;
      if (k) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // bullet silhouette = pattern, white core + coloured halo,
  // dark outline in the light theme so it never washes out
  function drawBullet(b, isDark) {
    var x = gx(b.x), y = gy(b.y), r = b.r * geo.s * 1.12;
    if (isDark) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
      g.addColorStop(0, b.col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, y);
    var fillCol = isDark ? b.col
      : ({ '#ff7ad9': '#c2188f', '#7ad9ff': '#0b6f96', '#ffd27a': '#b96f00' }[b.col] || b.col);
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = isDark ? '#ffffff' : '#2a1638';
    ctx.lineWidth = Math.max(1, r * 0.28);
    var a = Math.atan2(b.vy, b.vx);
    if (b.kind === 'ring') {           // ◆ diamond
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56);
      ctx.strokeRect(-r * 0.78, -r * 0.78, r * 1.56, r * 1.56);
    } else if (b.kind === 'aimed') {   // ▲ arrowhead along velocity
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0); ctx.lineTo(-r * 0.95, r * 0.85); ctx.lineTo(-r * 0.45, 0); ctx.lineTo(-r * 0.95, -r * 0.85);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (b.kind === 'rain') {    // droplet along velocity
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(r * 1.35, 0);
      ctx.quadraticCurveTo(0, r * 0.95, -r * 0.9, 0);
      ctx.quadraticCurveTo(0, -r * 0.95, r * 1.35, 0);
      ctx.fill(); ctx.stroke();
    } else if (b.kind === 'flower') {  // ◎ hollow ring
      ctx.lineWidth = r * 0.62;
      ctx.strokeStyle = fillCol;
      ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, 7); ctx.stroke();
      ctx.lineWidth = Math.max(1, r * 0.22);
      ctx.strokeStyle = isDark ? '#ffffff' : '#2a1638';
      ctx.beginPath(); ctx.arc(0, 0, r * 1.09, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.47, 0, 7); ctx.stroke();
    } else if (b.kind === 'cross') {   // ✚ plus
      ctx.rotate(time * 2);
      var w = r * 0.42;
      ctx.beginPath();
      ctx.rect(-w, -r * 1.05, w * 2, r * 2.1);
      ctx.rect(-r * 1.05, -w, r * 2.1, w * 2);
      ctx.fill(); ctx.stroke();
    } else {                           // ● spiral dot
      ctx.beginPath(); ctx.arc(0, 0, r * 0.92, 0, 7); ctx.fill(); ctx.stroke();
    }
    // white core (the dangerous middle reads at a glance)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.34, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawEmitter(e, isDark) {
    var x = gx(e.x), y = gy(e.y), r = 18 * geo.s;
    if (isDark) glow(x, y, r * 3, e.col, 0.4);
    // telegraph: dashed ring while it drifts in, before first shot
    if (e.t <= 1) {
      ctx.save();
      ctx.strokeStyle = e.col;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(x, y, r * (1.9 - e.t * 0.7), 0, 7); ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(reduced ? 0 : e.t * 1.5);
    ctx.fillStyle = e.col;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      var a = k * Math.PI / 3;
      if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = e.col;
    ctx.beginPath();
    for (var k2 = 0; k2 < 6; k2++) {
      var a2 = k2 * Math.PI / 3;
      if (k2) ctx.lineTo(Math.cos(a2) * r * 0.55, Math.sin(a2) * r * 0.55);
      else ctx.moveTo(Math.cos(a2) * r * 0.55, Math.sin(a2) * r * 0.55);
    }
    ctx.closePath(); ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
    ctx.restore();
    // pattern symbol in the middle, upright
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = isDark ? '#ffffff' : '#2a1638';
    ctx.font = '900 ' + Math.round(r * 0.95) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var sym = { spiral: '●', ring: '◆', aimed: '▲', rain: '▼', flower: '◎', cross: '✚' }[e.kind] || '●';
    ctx.fillText(sym, 0, 1);
    ctx.restore();
  }

  function drawShip(isDark) {
    if (!ship) return;
    var x = gx(ship.x), y = gy(ship.y), s = geo.s;
    var blink = inv > 0 && state === 'play' && Math.sin(time * 30) > 0;
    ctx.save();
    ctx.globalAlpha = blink ? 0.35 : 1;
    ctx.translate(x, y); ctx.scale(s, s);
    // engine flame
    var fl = reduced ? 12 : 8 + Math.random() * 6;
    var g = ctx.createLinearGradient(0, 10, 0, 10 + fl * 2);
    g.addColorStop(0, 'rgba(160,220,255,.9)');
    g.addColorStop(1, 'rgba(120,80,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-5, 10); ctx.lineTo(0, 10 + fl * 2); ctx.lineTo(5, 10);
    ctx.closePath(); ctx.fill();
    // silver hull (original silhouette)
    var body = ctx.createLinearGradient(-14, 0, 14, 0);
    body.addColorStop(0, '#6a7a9a'); body.addColorStop(0.5, '#eef2fa'); body.addColorStop(1, '#6a7a9a');
    ctx.fillStyle = body;
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,.65)' : '#4a3a6a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -18); ctx.lineTo(14, 12); ctx.lineTo(4, 8); ctx.lineTo(0, 12);
    ctx.lineTo(-4, 8); ctx.lineTo(-14, 12);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff7ad9';
    ctx.fillRect(-12, 9, 4, 3); ctx.fillRect(8, 9, 4, 3);
    ctx.restore();
    // focus ring while moving slowly
    if (state === 'play' && focusing()) {
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(122,217,255,.8)' : 'rgba(20,90,140,.8)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(x, y, 20 * s, 0, 7); ctx.stroke();
      ctx.restore();
    }
    // the real hitbox: one bright dot
    ctx.save();
    ctx.globalAlpha = blink ? 0.5 : 1;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ff2a6a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, Math.max(2.5, 3.5 * s), 0, 7); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function draw() {
    var isDark = dark();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.86;
    } else shake = 0;
    layout();
    drawBackground(isDark);

    if (state === 'menu') {
      // decorative spiral behind the start cards
      var cx = W / 2, cy = H * 0.42;
      for (var i = 0; i < 42; i++) {
        var a = i * 0.55 + (reduced ? 0 : time * 0.25), rr = 26 + i * 5.2;
        ctx.fillStyle = COLS[i % 3];
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.72, 5, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    var si, bi, ei, fi, ti;
    for (si = 0; si < stars.length; si++) {
      var st = stars[si];
      if (isDark) glow(gx(st.x), gy(st.y), 18 * geo.s, '#ffd27a', 0.45);
      ctx.fillStyle = isDark ? '#ffe9a8' : '#d98a00';
      ctx.strokeStyle = isDark ? 'rgba(255,210,122,.8)' : '#8a5a00';
      ctx.lineWidth = 1.2;
      drawStarShape(gx(st.x), gy(st.y), 10 * geo.s, st.rot);
      ctx.stroke();
    }
    for (ei = 0; ei < emitters.length; ei++) drawEmitter(emitters[ei], isDark);
    for (bi = 0; bi < bullets.length; bi++) drawBullet(bullets[bi], isDark);
    drawShip(isDark);

    for (fi = 0; fi < fx.length; fi++) {
      var p = fx[fi];
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(gx(p.x), gy(p.y), p.size * geo.s, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (ti = 0; ti < floats.length; ti++) {
      var f = floats[ti];
      ctx.globalAlpha = clamp(f.life, 0, 1);
      ctx.fillStyle = f.color;
      ctx.font = '800 ' + Math.round(15 * geo.s) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(f.text, gx(f.x), gy(f.y));
    }
    ctx.globalAlpha = 1;

    if (waveT > 0 && state === 'play') {
      ctx.globalAlpha = Math.min(1, waveT);
      ctx.fillStyle = isDark ? '#ff7ad9' : '#b02a86';
      ctx.font = '900 ' + Math.round(30 * geo.s) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('WAVE ' + phase, gx(VW / 2), gy(VH * 0.4));
      ctx.globalAlpha = 1;
    }
  }

  // ── HUD / panels ──────────────────────────────────────────────
  function updateHud() {
    sbScore.textContent = Math.floor(score);
    var ships = '';
    for (var i = 0; i < Math.max(0, lives); i++) ships += '▲';
    sbShips.textContent = ships || '—';
    sbWave.textContent = 'Wave ' + Math.max(1, phase);
    sbGraze.textContent = 'Graze ' + graze;
    hudModeName.textContent = M().name + (M().mult > 1 ? ' ×' + M().mult : '');
    var b = best();
    hudModeSub.textContent = (focusing() && state === 'play')
      ? 'Focus — watch the dot'
      : 'Graze +5 · star +50' + (b > 0 ? ' · Best ' + b : '');
    btnFocus.classList.toggle('on', touchFocus);
    btnFocus.setAttribute('aria-pressed', touchFocus ? 'true' : 'false');
  }
  function showHud(on) {
    hud.classList.toggle('hidden', !on);
    // corner (fullscreen/pause/sound) stays reachable in the menu too;
    // pause only makes sense during a flight
    $('btn-pause').classList.toggle('hidden', !on);
    btnFocus.classList.toggle('hidden', !on);
    keysHint.classList.toggle('hidden', !on || touchMode);
    startEl.classList.toggle('hidden', on);
  }
  var panelPrimary = null;
  function showPanel(title, text, stats, primaryLabel, onPrimary) {
    $('ov-title').textContent = title;
    $('ov-name').textContent = 'Star Dodger';
    $('ov-text').textContent = text;
    var box = $('ov-stats');
    box.innerHTML = '';
    (stats || []).forEach(function (st) {
      var d = document.createElement('div');
      d.className = 'ov-stat';
      var b = document.createElement('b'); b.textContent = st.b;
      var sp = document.createElement('span'); sp.textContent = st.span;
      d.appendChild(b); d.appendChild(sp); box.appendChild(d);
    });
    var primary = $('ov-primary');
    primary.textContent = primaryLabel;
    panelPrimary = onPrimary;
    overlay.classList.remove('hidden');
    primary.focus();
  }
  function hidePanel() { overlay.classList.add('hidden'); }

  function pauseGame() {
    if (state !== 'play') return;
    state = 'pause';
    saveGame();
    showPanel('Paused',
      'Score ' + Math.floor(score) + ' · Wave ' + phase + ' · ' + lives +
      (lives === 1 ? ' ship' : ' ships') + ' left. Your flight is saved — Continue picks it up from the menu.',
      [
        { b: String(Math.floor(score)), span: 'Score' },
        { b: String(phase), span: 'Wave' },
        { b: String(graze), span: 'Grazes' }
      ],
      'Resume', function () { state = 'play'; hidePanel(); });
  }
  function toMenu() {
    if (state === 'play' || state === 'pause') saveGame();
    state = 'menu';
    hidePanel();
    showHud(false);
    refreshStart();
  }
  function refreshStart() {
    for (var i = 0; i < 3; i++) {
      $('mode-' + i).setAttribute('aria-pressed', i === mode ? 'true' : 'false');
    }
    $('btn-play').textContent = 'Launch — ' + MODES[mode].name;
    var sv = storeGet('save', null);
    var cont = $('btn-continue');
    if (sv && sv.ship && sv.lives > 0) {
      cont.classList.remove('hidden');
      cont.textContent = 'Continue flight — ' + MODES[clamp(sv.mode | 0, 0, 2)].name +
        ', wave ' + sv.phase + ', ' + Math.floor(sv.score || 0) + ' pts';
    } else cont.classList.add('hidden');
    var parts = [];
    MODES.forEach(function (m) {
      var b = storeGet(m.bestKey, 0) || 0;
      if (b > 0) parts.push(m.name + ' best ' + b);
    });
    var played = storeGet('played', 0) || 0;
    if (played > 0) parts.push(played + (played === 1 ? ' flight' : ' flights'));
    $('record').textContent = parts.length ? parts.join(' · ') : 'No flights yet — the crystals are waiting.';
  }

  // ── input ─────────────────────────────────────────────────────
  window.addEventListener('keydown', function (e) {
    var code = e.code;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].indexOf(code) >= 0 &&
        state === 'play') e.preventDefault();
    keys[code] = true;
    if ((code === 'Escape' || code === 'KeyP')) {
      if (code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (state === 'play') pauseGame();
      else if (state === 'pause') { state = 'play'; hidePanel(); }
    }
    if (code === 'KeyM') toggleSound();
    if (state === 'play' && (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Space') && !focusHintShown) {
      focusHintShown = true;
      showMsg('Focus: slow, precise movement — watch the dot', 1.4);
    }
    if (state === 'play' && (code === 'KeyZ' || code === 'KeyX' || code === 'KeyF') && !noShootShown) {
      noShootShown = true;
      showMsg('No shooting here — pure dodging. Graze for points!', 1.6);
    }
    if (state === 'play') updateHud();
  });
  window.addEventListener('keyup', function (e) {
    keys[e.code] = false;
    if (state === 'play') updateHud();
  });
  window.addEventListener('blur', function () { keys = {}; drag = null; });

  function pointerPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, id: e.pointerId, type: e.pointerType };
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'play' || drag) return;
    audio();
    var p = pointerPos(e);
    if (p.type === 'touch' || p.type === 'pen') {
      touchMode = true;
      document.body.classList.add('touch');
      keysHint.classList.add('hidden');
    }
    // relative drag: the ship keeps its offset, finger stays below it
    drag = { id: p.id, px: p.x, py: p.y, sx: ship.x, sy: ship.y };
    try { canvas.setPointerCapture(p.id); } catch (err) { /* optional */ }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var p = pointerPos(e);
    ship.tx = drag.sx + (p.x - drag.px) / geo.s * 1.2;
    ship.ty = drag.sy + (p.y - drag.py) / geo.s * 1.2;
  });
  function pointerEnd(e) {
    if (drag && e.pointerId === drag.id) drag = null;
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'play') pauseGame();
  });

  function toggleSound() {
    muted = !muted;
    storeSet('muted', muted);
    if (master) master.gain.value = muted ? 0 : 0.5;
    var btn = $('btn-sound');
    btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    btn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }

  // ── buttons ───────────────────────────────────────────────────
  for (var mi = 0; mi < 3; mi++) {
    (function (i) {
      $('mode-' + i).addEventListener('click', function () {
        mode = i; storeSet('mode', mode); sfx.click(); refreshStart();
      });
    })(mi);
  }
  $('btn-play').addEventListener('click', function () {
    audio(); sfx.click(); storeDel('save'); startGame(mode);
  });
  $('btn-continue').addEventListener('click', function () {
    audio(); sfx.click();
    if (!loadGame()) refreshStart();
  });
  $('btn-pause').addEventListener('click', function () {
    if (state === 'play') pauseGame();
    else if (state === 'pause') { state = 'play'; hidePanel(); }
  });
  $('btn-sound').addEventListener('click', toggleSound);
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden'); // e.g. iPhone Safari
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    var el = document.documentElement, pr = null;
    try {
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
    } catch (err) { pr = null; }
    if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
  });
  // ghost FOCUS button (touch only, shown by CSS): hold for slow precision
  ['pointerdown', 'pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
    btnFocus.addEventListener(ev, function (e) {
      e.preventDefault();
      touchFocus = ev === 'pointerdown';
      if (state === 'play') updateHud();
    });
  });
  btnFocus.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  $('ov-primary').addEventListener('click', function () {
    sfx.click();
    if (panelPrimary) panelPrimary();
  });
  $('ov-secondary').addEventListener('click', function () { sfx.click(); toMenu(); });

  // ── main loop: fixed-step simulation, frozen in pause ────────
  var last = 0, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000);
    last = ts;
    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) msgEl.classList.add('hidden');
    }
    if (state === 'play' && !frozen) {
      acc += dt;
      var guard = 0;
      while (acc >= STEP && guard < 40) { update(STEP); acc -= STEP; guard++; }
      if (guard >= 40) acc = 0;
    } else if (state === 'menu') {
      time += dt;
    }
    draw();
  }

  // ── screenshot scenes (deterministic, frozen) ─────────────────
  function arrange(n) {
    startGame(1, 4321 + n, { noPlayed: true, noSave: true });
    bullets = []; stars = []; fx = []; floats = [];
    function ring(cx, cy, count, radius, kind, col, r, phaseOff) {
      for (var i = 0; i < count; i++) {
        var a = phaseOff + i / count * Math.PI * 2;
        bullets.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius,
                       vx: Math.cos(a) * 90, vy: Math.sin(a) * 90,
                       r: r, col: col, kind: kind, grazed: false });
      }
    }
    function spiral(cx, cy, arms, per, kind, col) {
      for (var k = 0; k < arms; k++) {
        for (var i = 1; i <= per; i++) {
          var a = k * Math.PI * 2 / arms + i * 0.32, rr = i * 17;
          bullets.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr,
                         vx: Math.cos(a) * 110, vy: Math.sin(a) * 110,
                         r: 6, col: col, kind: kind, grazed: false });
        }
      }
    }
    if (n === 1) {
      phase = 2;
      emitters = [
        { kind: 'spiral', x: 140, y: 130, ty: 130, t: 3, ang: 1, cd: 9, col: COLS[0] },
        { kind: 'ring', x: 300, y: 150, ty: 150, t: 3, ang: 0.4, cd: 9, col: COLS[1] }
      ];
      spiral(140, 130, 3, 10, 'spiral', COLS[0]);
      ring(300, 150, 18, 78, 'ring', COLS[1], 7, 0.4);
      ring(300, 150, 18, 122, 'ring', COLS[1], 7, 0.75);
      ship.x = ship.tx = 185; ship.y = ship.ty = 540;
      stars = [{ x: 300, y: 420, vy: 0, rot: 0.4 }, { x: 90, y: 330, vy: 0, rot: 1.1 }];
      score = 1240; graze = 18; lives = 3;
    } else if (n === 2) {
      phase = 7;
      emitters = [
        { kind: 'flower', x: 105, y: 110, ty: 110, t: 3, ang: 0.5, cd: 9, col: COLS[0] },
        { kind: 'cross', x: 210, y: 135, ty: 135, t: 3, ang: 0.2, cd: 9, col: COLS[1] },
        { kind: 'ring', x: 315, y: 175, ty: 175, t: 3, ang: 0.9, cd: 9, col: COLS[2] }
      ];
      ring(105, 110, 12, 70, 'flower', COLS[0], 6, 0.5);
      ring(105, 125, 12, 108, 'flower', COLS[0], 5, 0.9);
      spiral(210, 135, 4, 9, 'cross', COLS[1]);
      ring(315, 175, 21, 82, 'ring', COLS[2], 7, 0.9);
      ring(315, 175, 21, 128, 'ring', COLS[2], 7, 1.2);
      ship.x = ship.tx = 225; ship.y = ship.ty = 565;
      stars = [{ x: 120, y: 470, vy: 0, rot: 0.2 }, { x: 330, y: 380, vy: 0, rot: 0.9 }];
      score = 5860; graze = 64; lives = 2;
    } else {
      phase = 4;
      emitters = [
        { kind: 'aimed', x: 140, y: 110, ty: 110, t: 3, ang: 0, cd: 9, col: COLS[0] },
        { kind: 'rain', x: 300, y: 135, ty: 135, t: 3, ang: 0, cd: 9, col: COLS[1] }
      ];
      ship.x = ship.tx = 210; ship.y = ship.ty = 560;
      var base = Math.atan2(ship.y - 110, ship.x - 140);
      for (var f = -2; f <= 2; f++) {
        for (var d = 1; d <= 4; d++) {
          var a = base + f * 0.14, rr = d * 62;
          bullets.push({ x: 140 + Math.cos(a) * rr, y: 110 + Math.sin(a) * rr,
                         vx: Math.cos(a) * 150, vy: Math.sin(a) * 150,
                         r: 5, col: COLS[0], kind: 'aimed', grazed: false });
        }
      }
      for (var ri = 0; ri < 26; ri++) {
        bullets.push({ x: 24 + (ri * 53) % 380, y: 60 + (ri * 97) % 430,
                       vx: (ri % 5 - 2) * 8, vy: 130,
                       r: 5, col: COLS[1], kind: 'rain', grazed: false });
      }
      stars = [{ x: 320, y: 500, vy: 0, rot: 0.6 }];
      score = 2310; graze = 27; lives = 3;
      waveT = 1.5;
    }
    inv = 0; time = 40 + n * 17; phaseT = 6;
    frozen = true;
    msgTimer = 0; msgEl.classList.add('hidden');
    updateHud();
    draw();
  }

  // ── boot ──────────────────────────────────────────────────────
  resize();
  makeBgStars();
  ship = { x: VW / 2, y: VH * 0.82, tx: VW / 2, ty: VH * 0.82 };
  refreshStart();
  var soundBtn = $('btn-sound');
  soundBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
  soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  requestAnimationFrame(frame);

  // test hooks (headless checks drive the real game through these)
  window.__starDodger = {
    state: function () {
      return { state: state, mode: mode, score: Math.floor(score), lives: lives,
               wave: phase, graze: graze, bullets: bullets.length,
               emitters: emitters.map(function (e) { return e.kind; }),
               stars: stars.length, starsGot: starsGot, inv: inv,
               time: time, phaseT: phaseT, frozen: frozen,
               ship: ship ? { x: ship.x, y: ship.y, tx: ship.tx, ty: ship.ty } : null };
    },
    start: function (m, seed) { hidePanel(); startGame(m, seed, { noPlayed: true }); },
    arrange: arrange,
    step: function (n) { for (var i = 0; i < (n || 1); i++) if (state === 'play') update(STEP); },
    ship: function () { return ship; },
    bullets: function () { return bullets; },
    emitters: function () { return emitters; },
    stars: function () { return stars; },
    keys: keys,
    setShip: function (x, y) { ship.x = ship.tx = x; ship.y = ship.ty = y; },
    addBullet: function (x, y, vx, vy, r, kind) {
      var b = { x: x, y: y, vx: vx || 0, vy: vy || 0, r: r || 6,
                col: COLS[0], kind: kind || 'spiral', grazed: false };
      bullets.push(b); return b;
    },
    clearBullets: function () { bullets = []; },
    setInv: function (v) { inv = v; },
    setScore: function (v) { score = v; updateHud(); },
    setLives: function (v) { lives = v; updateHud(); },
    setPhaseT: function (v) { phaseT = v; },
    addStar: function (x, y) { stars.push({ x: x, y: y, vy: 0, rot: 0 }); },
    saveNow: saveGame,
    load: loadGame,
    pause: pauseGame,
    world: function () { return { vw: VW, vh: VH, s: geo.s, x0: geo.x0, y0: geo.y0 }; }
  };
})();
