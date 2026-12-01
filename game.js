// ================================================================
//  STAR DODGER — PewPlay
//  @bg #07051a
//  @accent #ff7ad9
//  @files art.js
//  Schiva piogge di proiettili luminosi: spirali, anelli, ventagli.
//  Il bersaglio è solo il puntino al centro della navicella.
//  Sfiorare i colpi e raccogliere stelle vale punti extra.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;

  const GAME_ID = 'star-dodger';
  const VW = 420, VH = 700;
  const PATTERNS = ['spiral', 'ring', 'aimed', 'rain', 'flower', 'cross'];

  let ship, bullets, emitters, stars, time, score, graze, lives, inv, over, phase, phaseT, best, bgStars;
  let geo = {};

  function prep() {
    ship = { x: VW / 2, y: VH * 0.82, tx: VW / 2, ty: VH * 0.82 };
    bullets = []; emitters = []; stars = []; time = 0; score = 0; graze = 0; lives = 3; inv = 2; over = false; phase = 0; phaseT = 0;
    best = store.get('best', 0);
    nextPhase();
  }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  function nextPhase() {
    phase++; phaseT = 0;
    const n = Math.min(3, 1 + Math.floor(phase / 3));
    emitters = [];
    for (let k = 0; k < n; k++) emitters.push({ kind: PATTERNS[(phase + k * 2) % PATTERNS.length], x: VW * (k + 1) / (n + 1), y: -40, ty: 110 + k * 25, t: 0, ang: 0, cd: 0.5, col: ['#ff7ad9', '#7ad9ff', '#ffd27a'][k] });
    if (phase > 1) PP.floatText(`Wave ${phase}`, PP.W / 2, PP.H * 0.4, '#ff7ad9', 26);
  }
  const lvl = () => 1 + phase * 0.12;

  function shoot(e) {
    const sp = 120 * lvl(), base = { col: e.col };
    const fire = (a, s = sp, r = 6) => bullets.push({ ...base, x: e.x, y: e.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r, grazed: false });
    if (e.kind === 'spiral') { for (let k = 0; k < 3; k++) fire(e.ang + k * Math.PI * 2 / 3); e.ang += 0.32; e.cd = 0.09 / Math.min(1.6, lvl()); }
    if (e.kind === 'ring') { const n = 14 + Math.floor(phase); for (let k = 0; k < n; k++) fire(e.ang + k * Math.PI * 2 / n, sp * 0.9, 7); e.ang += 0.12; e.cd = 1.1 / lvl(); }
    if (e.kind === 'aimed') { const a = Math.atan2(ship.y - e.y, ship.x - e.x); for (let k = -2; k <= 2; k++) fire(a + k * 0.14, sp * 1.25, 5); e.cd = 0.8 / lvl(); }
    if (e.kind === 'rain') { for (let k = 0; k < 2; k++) bullets.push({ col: e.col, x: rand(0, VW), y: -10, vx: rand(-20, 20), vy: sp * rand(0.9, 1.4), r: 5, grazed: false }); e.cd = 0.12 / lvl(); }
    if (e.kind === 'flower') { for (let k = 0; k < 6; k++) { const a = e.ang + k * Math.PI / 3; fire(a, sp * 0.8, 6); fire(a + 0.15, sp * 1.1, 4); } e.ang += 0.5; e.cd = 0.45 / lvl(); }
    if (e.kind === 'cross') { for (let k = 0; k < 4; k++) fire(e.ang + k * Math.PI / 2, sp * 1.1, 6); e.ang -= 0.18; e.cd = 0.11 / Math.min(1.6, lvl()); }
  }

  function update(dt) {
    if (!ship || over) return;
    dt = Math.min(dt, 1 / 30);
    time += dt; phaseT += dt; inv = Math.max(0, inv - dt);
    score += dt * 10;
    // movimento: segue il dito con un margine sopra, oppure frecce (Shift = lento)
    const slow = PP.keys.ShiftLeft || PP.keys.ShiftRight ? 0.45 : 1;
    let mx = 0, my = 0;
    if (PP.keys.ArrowLeft || PP.keys.KeyA) mx--; if (PP.keys.ArrowRight || PP.keys.KeyD) mx++;
    if (PP.keys.ArrowUp || PP.keys.KeyW) my--; if (PP.keys.ArrowDown || PP.keys.KeyS) my++;
    if (mx || my) { const m = Math.hypot(mx, my); ship.tx = ship.x + mx / m * 260 * slow * dt; ship.ty = ship.y + my / m * 260 * slow * dt; }
    if (auto) dodge();
    ship.x = lerp(ship.x, clamp(ship.tx, 12, VW - 12), Math.min(1, dt * 18));
    ship.y = lerp(ship.y, clamp(ship.ty, 60, VH - 20), Math.min(1, dt * 18));
    // emettitori: entrano, ondeggiano, sparano
    for (const e of emitters) {
      e.t += dt; e.y = lerp(e.y, e.ty, Math.min(1, dt * 2)); e.x += Math.sin(e.t * 0.8 + e.ty) * 30 * dt;
      e.cd -= dt; if (e.cd <= 0 && e.t > 1) shoot(e);
    }
    if (phaseT > 18) { for (const b of bullets) { b.vx *= 1.02; } nextPhase(); score += 200; sfx.tone(880, 0.12, 'triangle', 0.07); }
    // stelle bonus
    if (Math.random() < dt * 0.6) stars.push({ x: rand(30, VW - 30), y: -20, vy: rand(60, 100), rot: 0 });
    for (const s of stars) { s.y += s.vy * dt; s.rot += dt * 2; if (Math.hypot(s.x - ship.x, s.y - ship.y) < 22) { s.got = true; score += 50; sfx.tone(1180, 0.08, 'sine', 0.07); PP.floatText('+50', gx(s.x), gy(s.y), '#ffd27a', 15); } }
    stars = stars.filter(s => !s.got && s.y < VH + 30);
    // proiettili
    for (const b of bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      const d = Math.hypot(b.x - ship.x, b.y - ship.y);
      if (d < b.r + 3 && inv <= 0) { hit(); break; }
      if (!b.grazed && d < b.r + 18 && inv <= 0) { b.grazed = true; graze++; score += 5; if (graze % 5 === 0) sfx.tone(1500, 0.02, 'sine', 0.03); }
    }
    bullets = bullets.filter(b => b.x > -20 && b.x < VW + 20 && b.y > -40 && b.y < VH + 20);
  }
  function dodge() {
    // demo: si sposta verso il punto più libero vicino
    let bestP = null, bv = Infinity;
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * Math.PI * 2, px = clamp(ship.x + Math.cos(a) * 40, 20, VW - 20), py = clamp(ship.y + Math.sin(a) * 40, 300, VH - 40);
      let v = Math.abs(py - VH * 0.8) * 0.02;
      for (const b of bullets) { const d = Math.hypot(b.x + b.vx * 0.15 - px, b.y + b.vy * 0.15 - py); if (d < 60) v += (60 - d) * (60 - d); }
      if (v < bv) { bv = v; bestP = [px, py]; }
    }
    if (bestP) { ship.tx = bestP[0]; ship.ty = bestP[1]; }
  }
  function hit() {
    if (auto) return;
    lives--; inv = 2.2; PP.shake = 10;
    sfx.noise(0.5, 0.15, 700); sfx.tone(200, 0.3, 'sawtooth', 0.06, 90);
    PP.burst(gx(ship.x), gy(ship.y), ['#ff7ad9', '#fff', '#7ad9ff'], 50, 320, 3, 1, 0);
    // pulisce lo schermo vicino alla navicella
    bullets = bullets.filter(b => Math.hypot(b.x - ship.x, b.y - ship.y) > 160);
    if (lives <= 0) end();
  }
  function end() {
    over = true;
    const sc = Math.floor(score), rec = sc > best; if (rec) store.set('best', sc);
    sfx.lose();
    PP.game.overDelay = 800;
    PP.result({ title: 'Shot down', score: sc, record: rec && best > 0, best: Math.max(best, sc), stats: [{ label: 'Time', value: `${Math.floor(time)}s` }, { label: 'Grazes', value: graze }, { label: 'Wave', value: phase }] });
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() { const W = PP.W, H = PP.H, s = Math.min(W / VW, H / VH); geo = { W, H, s, x0: (W - VW * s) / 2, y0: (H - VH * s) / 2 }; }
  const gx = x => geo.x0 + x * geo.s, gy = y => geo.y0 + y * geo.s;
  function draw(ctx, W, H) {
    if (!ship) prep();
    layout();
    ctx.fillStyle = '#05031a'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.28;
    ctx.fillStyle = A.pat(ctx, 'clouds', { seed: 91, scale: 3 }); ctx.translate(0, (PP.time * 20) % 768); ctx.fillRect(0, -768, W, H + 768); ctx.restore();
    A.glow(ctx, W * 0.3, H * 0.3, Math.max(W, H) * 0.5, '#7a2a9a', 0.3);
    A.glow(ctx, W * 0.8, H * 0.8, Math.max(W, H) * 0.5, '#1a3a8a', 0.3);
    if (!bgStars) bgStars = Array.from({ length: 120 }, () => [Math.random(), Math.random(), Math.random()]);
    for (const [x, y, b] of bgStars) { const yy = (y + PP.time * 0.04 * (0.3 + b)) % 1; ctx.fillStyle = `rgba(255,255,255,${0.3 + b * 0.6})`; ctx.fillRect(x * W, yy * H, b > 0.85 ? 2 : 1, b > 0.85 ? 3 : 1); }
    // bordo dell'area
    ctx.strokeStyle = 'rgba(255,122,217,.25)'; ctx.lineWidth = 1; ctx.strokeRect(geo.x0, geo.y0, VW * geo.s, VH * geo.s);
    const s = geo.s;
    for (const st of stars) { ctx.save(); ctx.translate(gx(st.x), gy(st.y)); ctx.rotate(st.rot); A.glow(ctx, 0, 0, 18 * s, '#ffd27a', 0.5); ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = (k % 2 ? 4 : 10) * s; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.restore(); }
    // emettitori: cristalli rotanti
    for (const e of emitters) {
      const x = gx(e.x), y = gy(e.y), r = 18 * s;
      A.glow(ctx, x, y, r * 3, e.col, 0.45);
      ctx.save(); ctx.translate(x, y); ctx.rotate(e.t * 1.5);
      ctx.fillStyle = A.shade(e.col, -0.3); ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
      ctx.fillStyle = A.shade(e.col, 0.3); ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.lineTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55); } ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // proiettili: nucleo bianco con alone colorato
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const b of bullets) { const x = gx(b.x), y = gy(b.y), r = b.r * s; const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2); g.addColorStop(0, A.alpha(b.col, 0.9)); g.addColorStop(1, A.alpha(b.col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill(); }
    ctx.restore();
    for (const b of bullets) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(gx(b.x), gy(b.y), b.r * s * 0.6, 0, 7); ctx.fill(); }
    // navicella
    if (!(inv > 0 && Math.sin(PP.time * 30) > 0) || over) {
      const x = gx(ship.x), y = gy(ship.y);
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
      const fl = 8 + Math.random() * 6; const g = ctx.createLinearGradient(0, 10, 0, 10 + fl); g.addColorStop(0, 'rgba(160,220,255,.9)'); g.addColorStop(1, 'rgba(120,80,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-5, 10); ctx.lineTo(0, 10 + fl * 2); ctx.lineTo(5, 10); ctx.fill();
      const body = ctx.createLinearGradient(-14, 0, 14, 0); body.addColorStop(0, '#6a7a9a'); body.addColorStop(0.5, '#eef2fa'); body.addColorStop(1, '#6a7a9a');
      ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(14, 12); ctx.lineTo(4, 8); ctx.lineTo(0, 12); ctx.lineTo(-4, 8); ctx.lineTo(-14, 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff7ad9'; ctx.fillRect(-12, 9, 4, 3); ctx.fillRect(8, 9, 4, 3);
      ctx.restore();
      // il vero bersaglio: un puntino
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#ff2a6a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 3.5 * s, 0, 7); ctx.fill(); ctx.stroke();
    }
    PP.drawFx();
    PP.text(`${Math.floor(score)}`, 14, 28, 24, '#fff', 'left', 900);
    PP.text(`wave ${phase} · grazes ${graze} · best ${Math.max(best || 0, Math.floor(score))}`, 14, 49, 11.5, 'rgba(255,255,255,.72)', 'left', 650);
    for (let k = 0; k < lives; k++) { ctx.fillStyle = '#ff7ad9'; ctx.beginPath(); ctx.moveTo(W - 120 - k * 22, 18); ctx.lineTo(W - 113 - k * 22, 32); ctx.lineTo(W - 127 - k * 22, 32); ctx.fill(); }
  }

  // il dito resta sotto la navicella: la si vede sempre
  let drag = null, auto = false;
  function pointerDown(p) { drag = { px: p.x, py: p.y, sx: ship.x, sy: ship.y }; }
  function pointerMove(p) {
    if (drag) { ship.tx = drag.sx + (p.x - drag.px) / geo.s * 1.2; ship.ty = drag.sy + (p.y - drag.py) / geo.s * 1.2; }
  }
  function pointerUp() { drag = null; }

  function demo(n) {
    start(); auto = true;
    for (let k = 0; k < [0, 700, 2400, 120][n]; k++) update(1 / 60);
    PP.clearFx();
  }
  const _start = start;

  function icon(c, S) {
    c.fillStyle = '#05031a'; c.fillRect(0, 0, S, S);
    A.glow(c, S * 0.4, S * 0.3, S * 0.6, '#7a2a9a', 0.5);
    c.save(); c.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, r = S * 0.12 + (k % 3) * S * 0.08, x = S / 2 + Math.cos(a + k * 0.3) * r, y = S * 0.38 + Math.sin(a + k * 0.3) * r; const g = c.createRadialGradient(x, y, 0, x, y, S * 0.03); g.addColorStop(0, ['#ff7ad9', '#7ad9ff', '#ffd27a'][k % 3]); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.beginPath(); c.arc(x, y, S * 0.03, 0, 7); c.fill(); }
    c.restore();
    c.save(); c.translate(S / 2, S * 0.8); c.scale(S / 120, S / 120);
    const body = c.createLinearGradient(-14, 0, 14, 0); body.addColorStop(0, '#6a7a9a'); body.addColorStop(0.5, '#eef2fa'); body.addColorStop(1, '#6a7a9a');
    c.fillStyle = body; c.beginPath(); c.moveTo(0, -18); c.lineTo(14, 12); c.lineTo(4, 8); c.lineTo(0, 12); c.lineTo(-4, 8); c.lineTo(-14, 12); c.closePath(); c.fill(); c.restore();
  }

  PP.run({
    id: GAME_ID,
    title: 'Star Dodger',
    intro: 'Weave through storms of glowing bullets: spirals, rings and fans.\nOnly the bright dot in the middle of your ship can be hit. Brush past bullets and grab stars for extra points.',
    stats: () => [{ label: 'Best', value: store.get('best', 0), hi: true }, { label: 'Games', value: store.get('played', 0) }],
    playLabel: 'Launch',
    pauseText: () => `Wave ${phase} · ${Math.floor(score)} points`,
    start() { auto = false; _start(); }, update, draw, pointerDown, pointerMove, pointerUp, demo, icon,
  });
})();
