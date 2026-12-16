/* Bridge the Gap — an original PewPlay game.
   Hold anywhere to grow a bridge, release to tip it across the water
   to the next roof. Zero-bar HUD: mode top-left, big scoreboard
   top-centre, red fullscreen + pause/sound top-right (also in menu).
   All code, graphics and sounds were written from scratch for PewPlay. */
(function () {
  'use strict';

  var GAME_ID = 'bridge-the-gap';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('board'), ctx = canvas.getContext('2d');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

  function load(key, fallback) {
    try { var v = localStorage.getItem(GAME_ID + ':' + key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(GAME_ID + ':' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  var mode = load('mode', 'classic');
  if (['classic', 'zen', 'sprint'].indexOf(mode) < 0) mode = 'classic';
  var muted = !!load('muted', false);
  var best = { classic: load('best-classic', 0) || 0, zen: load('best-zen', 0) || 0, sprint: load('best-sprint', 0) || 0 };

  var theme = (window.PewPlayTheme && PewPlayTheme.get()) || 'light';
  window.addEventListener('pewplay-theme', function (e) { theme = e.detail.theme; });

  var PAL = {
    light: { sky0: '#a8dcf2', sky1: '#eaf7fb', far: '#9fc6dd', water: '#2e9db8', waterHi: '#7fd4e8',
             roofs: ['#e07a4c', '#2e9e8f', '#4a7fd4', '#e8b04c'], bodies: ['#5a6b9e', '#4c5f8f', '#3f6b7a', '#7a5a6e'],
             win: '#ffe9b8', winOff: 'rgba(255,255,255,0.35)', bridge: '#c98a3e', bridgeDark: '#9a6524',
             player: '#ff6b5e', face: '#ffe3c2', marker: '#e83a3a', cloud: 'rgba(255,255,255,0.85)', text: '#241a52' },
    dark: { sky0: '#171136', sky1: '#3a2470', far: '#2c1e5c', water: '#173f63', waterHi: '#3fb6c9',
            roofs: ['#f09a5c', '#3fbfa8', '#6a9ae8', '#e8c46a'], bodies: ['#4a3f8f', '#3d3678', '#2f4a63', '#5c3a5e'],
            win: '#ffd97a', winOff: 'rgba(255,255,255,0.14)', bridge: '#e8a04c', bridgeDark: '#b97a2e',
            player: '#ff6b5e', face: '#ffe3c2', marker: '#ff5a5a', cloud: 'rgba(190,175,255,0.20)', text: '#ffffff' }
  };

  /* ---------- sound: tiny WebAudio synth, all from code ---------- */
  var AC = null, humOsc = null, humGain = null;
  function audio() {
    if (!AC) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      AC = new Ctor();
    }
    if (AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var n = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 900;
    var g = ac.createGain(); g.gain.value = vol || 0.15;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  }
  function humStart() {
    if (muted) return;
    var ac = audio(); if (!ac || humOsc) return;
    humOsc = ac.createOscillator(); humGain = ac.createGain();
    humOsc.type = 'triangle'; humOsc.frequency.value = 140;
    humGain.gain.value = 0.045;
    humOsc.connect(humGain); humGain.connect(ac.destination); humOsc.start();
  }
  function humPitch(len) { if (humOsc && AC) humOsc.frequency.setTargetAtTime(140 + len * 0.55, AC.currentTime, 0.03); }
  function humStop() {
    if (humOsc) { try { humOsc.stop(); } catch (e) {} humOsc = null; humGain = null; }
  }
  var sfx = {
    click: function () { tone(660, 0.07, 'triangle', 0.08); },
    tip: function () { tone(300, 0.28, 'sine', 0.07, 120); },
    thud: function () { noise(0.12, 0.18, 500); tone(90, 0.14, 'sine', 0.14, 55); },
    step: function () { noise(0.03, 0.03, 1400); },
    perfect: function () { tone(880, 0.14, 'sine', 0.12); tone(1318, 0.22, 'sine', 0.12, null, 0.09); },
    point: function () { tone(587, 0.12, 'triangle', 0.1); tone(880, 0.16, 'triangle', 0.1, null, 0.08); },
    fall: function () { tone(700, 0.55, 'sine', 0.09, 160); },
    splash: function () { noise(0.4, 0.2, 1100); },
    flip: function () { tone(440, 0.12, 'triangle', 0.1, 880); tone(880, 0.16, 'triangle', 0.1, 440, 0.14); },
    over: function () { tone(392, 0.2, 'triangle', 0.11); tone(330, 0.2, 'triangle', 0.11, null, 0.18); tone(262, 0.34, 'triangle', 0.11, null, 0.36); }
  };

  /* ---------- world ---------- */
  var W = 0, H = 0, DPR = 1;
  var state = 'menu'; // menu ready growing tipping walking falling splashed paused over
  var prevState = 'ready';
  var buildings = [], idx = 0, dir = 1, sinceFlip = 0, nextFlipAt = 7;
  var score = 0, crossings = 0, perfects = 0, streak = 0, lives = 1, timeLeft = 60;
  var bridgeLen = 0, bridgeAngle = 0, tipVel = 0, holding = false;
  var playerX = 0, playerY = 0, playerRot = 0, walkPhase = 0, fallVel = 0, walkTarget = 0, walkOk = false;
  var camX = 0, camTarget = 0, shake = 0, stateT = 0, elapsed = 0;
  var popups = [], particles = [], bannerT = 0;
  var seedBase = Math.floor(Math.random() * 1e9);

  function rand(a, b) { return a + Math.random() * (b - a); }
  function growthSpeed() { return Math.min(540, 330 + crossings * 7); }

  function makeBuilding(x, first) {
    var shrink = Math.min(46, crossings * 1.6);
    var w = first ? 190 : rand(78, 168 - shrink * 0.6);
    return { x: x, w: w, tone: Math.floor(rand(0, 4)), seed: seedBase + buildings.length * 7919 };
  }
  function ensureBuildings() {
    while (buildings.length < idx + 4) {
      var last = buildings[buildings.length - 1];
      var gap = rand(95, 215 + Math.min(150, crossings * 13));
      buildings.push(makeBuilding(last.x + last.w + gap, false));
    }
  }
  function cur() { return buildings[idx]; }
  function nxt() { return buildings[idx + 1]; }
  function edgeX() { return cur().x + cur().w; }
  function baseX() { return edgeX() - 7; }
  function roofY() { return H * 0.66; }
  function scale() { return Math.max(0.42, Math.min(1.15, Math.min(W / 780, H / 540))); }
  function viewW() { return W / scale(); }

  function resetRun() {
    buildings = []; idx = 0; dir = 1; sinceFlip = 0;
    nextFlipAt = Math.floor(rand(6, 10));
    score = 0; crossings = 0; perfects = 0; streak = 0;
    lives = mode === 'zen' ? 3 : 1;
    timeLeft = 60;
    buildings.push(makeBuilding(0, true));
    ensureBuildings();
    placeAtEdge(true);
    updateHud();
  }
  function placeAtEdge(snap) {
    bridgeLen = 0; bridgeAngle = 0; tipVel = 0; holding = false;
    playerX = edgeX() - 26; playerY = 0; playerRot = 0; fallVel = 0;
    camTarget = edgeX() - viewW() * 0.30;
    if (snap) camX = camTarget;
    state = 'ready'; stateT = 0;
  }

  /* ---------- HUD / panels ---------- */
  function updateHud() {
    $('sb-score').textContent = score;
    $('sb-best').textContent = 'BEST ' + Math.max(best[mode], score);
    $('sb-streak').textContent = 'STREAK ' + streak;
    var lab = $('sb-extra-label'), val = $('sb-extra');
    if (mode === 'zen') { lab.textContent = 'Falls left'; val.textContent = lives; }
    else if (mode === 'sprint') { lab.textContent = 'Time'; val.textContent = Math.max(0, Math.ceil(timeLeft)) + 's'; }
    else { lab.textContent = 'Crossings'; val.textContent = crossings; }
    $('hud-mode-name').textContent = mode === 'classic' ? 'Classic' : mode === 'zen' ? 'Zen \u00b7 3 falls' : 'Sprint \u00b7 60s';
    $('hud-mode-sub').textContent = dir < 0 ? '\u2190 Next roof \u00b7 REVERSED' : 'Next roof \u2192';
    $('hint').style.opacity = crossings >= 3 ? '0' : '1'; // known gesture: get out of the way
  }
  function announce(msg) { $('live').textContent = msg; }
  function banner(msg) {
    var b = $('banner'); b.textContent = msg; b.classList.remove('hidden'); bannerT = 1.5;
  }
  function recordLine() {
    $('record').textContent = 'Best — Classic ' + best.classic + ' · Zen ' + best.zen + ' · Sprint ' + best.sprint;
  }
  function showOverlay(eyebrow, text, primary, secondary) {
    $('ov-title').textContent = eyebrow;
    $('ov-text').textContent = text;
    $('ov-primary').textContent = primary;
    $('ov-secondary').textContent = secondary;
    $('overlay').classList.remove('hidden');
    $('ov-primary').focus();
  }
  function hideOverlay() { $('overlay').classList.add('hidden'); }

  function startGame() {
    audio(); sfx.click();
    $('start').classList.add('hidden');
    $('play').classList.remove('hidden');
    hideOverlay();
    resize();
    resetRun();
    announce('Hold to grow the bridge, release to drop it.');
  }
  function toMenu() {
    sfx.click(); humStop();
    state = 'menu'; hideOverlay();
    $('play').classList.add('hidden');
    $('start').classList.remove('hidden');
    recordLine();
    $('btn-play').focus();
  }
  function pauseGame() {
    if (state === 'menu' || state === 'over' || state === 'paused') return;
    prevState = state; state = 'paused'; humStop();
    showOverlay('Paused', 'Score ' + score + ' · ' + crossings + ' crossings · ' + perfects + ' perfect landings.', 'Resume', 'Restart');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    hideOverlay(); state = prevState === 'growing' ? 'ready' : prevState;
    if (state === 'ready') { bridgeLen = 0; bridgeAngle = 0; }
    sfx.click();
  }
  function gameOver(reason) {
    state = 'over'; humStop(); sfx.over();
    if (score > best[mode]) { best[mode] = score; save('best-' + mode, score); }
    updateHud(); recordLine();
    var label = mode === 'classic' ? 'Classic' : mode === 'zen' ? 'Zen' : 'Sprint';
    showOverlay(label + ' · ' + reason,
      'Score ' + score + ' (best ' + best[mode] + ') · ' + crossings + ' crossings · ' + perfects + ' perfect landings.',
      'Play again', 'Main menu');
    announce('Game over. Score ' + score + '.');
  }

  /* ---------- input ---------- */
  function pressDown() {
    if (state !== 'ready') return;
    audio();
    state = 'growing'; holding = true; bridgeLen = 0; bridgeAngle = 0;
    humStart();
  }
  function pressUp() {
    if (state !== 'growing') { holding = false; return; }
    holding = false; humStop(); sfx.tip();
    state = 'tipping'; tipVel = 0.6; stateT = 0;
  }
  function bindHold(el) {
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      pressDown();
    });
    el.addEventListener('pointerup', function (e) { e.preventDefault(); pressUp(); });
    el.addEventListener('pointercancel', function () { pressUp(); });
  }
  bindHold($('stage')); // hold anywhere on the scene: no touch button needed
  $('stage').addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (state === 'menu' || state === 'over' || state === 'paused') return; // let buttons work
      e.preventDefault();
      if (!e.repeat) pressDown();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (e.code === 'Escape' && fsElement()) return; // Esc exits fullscreen, no pause
      if (state === 'paused') resumeGame(); else pauseGame();
    } else if (e.code === 'KeyM') {
      toggleMute();
    } else if (e.code === 'KeyR' && state === 'over') {
      startGame();
    }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (state === 'growing') { e.preventDefault(); pressUp(); }
    }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseGame();
  });

  function toggleMute() {
    muted = !muted; save('muted', muted);
    if (muted) humStop();
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    b.querySelector('.wave').style.opacity = muted ? '0.25' : '1';
    if (!muted) sfx.click();
  }
  $('btn-sound').addEventListener('click', function () { toggleMute(); this.blur(); });
  $('btn-pause').addEventListener('click', function () { pauseGame(); this.blur(); });
  $('btn-play').addEventListener('click', function () { startGame(); this.blur(); });
  $('ov-primary').addEventListener('click', function () {
    this.blur();
    if (state === 'paused') resumeGame(); else startGame();
  });
  $('ov-secondary').addEventListener('click', function () {
    this.blur();
    if (state === 'paused') startGame(); else toMenu();
  });
  $('ov-tertiary').addEventListener('click', function () { this.blur(); toMenu(); });

  var segBtns = document.querySelectorAll('.pp-seg [data-mode]');
  function paintSeg() {
    segBtns.forEach(function (b) {
      var on = b.getAttribute('data-mode') === mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  segBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-mode'); save('mode', mode);
      paintSeg(); updateHud(); sfx.click(); this.blur();
    });
  });
  paintSeg(); recordLine(); updateHud();
  if (muted) { var sb = $('btn-sound'); sb.setAttribute('aria-pressed', 'false'); sb.setAttribute('aria-label', 'Sound off'); sb.querySelector('.wave').style.opacity = '0.25'; }

  /* ---------- fullscreen: red button in the game, also in the menu ----------
     Safari iPhone has no element fullscreen: the button stays hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  btnFs.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

  /* ---------- gameplay ---------- */
  function landBridge() {
    sfx.thud(); shake = reduced ? 0 : 5;
    var tip = baseX() + bridgeLen;
    var n = nxt(), centre = n.x + n.w / 2;
    walkOk = tip >= n.x && tip <= n.x + n.w;
    if (walkOk) {
      var perfect = Math.abs(tip - centre) <= 11;
      crossings++; sinceFlip++;
      if (perfect) {
        perfects++; streak++; score += 2;
        sfx.perfect();
        popups.push({ x: centre, y: -70, text: 'PERFECT +2', t: 0, col: '#ff5a5a' });
        announce('Perfect landing! Score ' + score + '.');
        burst(centre, -6, '#ffd97a', 16);
      } else {
        streak = 0; score += 1;
        sfx.point();
        popups.push({ x: tip, y: -70, text: '+1', t: 0, col: null });
        announce('Across! Score ' + score + '.');
      }
      if (score > best[mode]) { best[mode] = score; save('best-' + mode, score); }
      walkTarget = n.x + n.w - 26;
    } else {
      streak = 0;
      walkTarget = tip - 4;
      announce(tip < n.x ? 'Too short!' : 'Too long!');
    }
    updateHud();
    state = 'walking'; stateT = 0;
  }
  function burst(x, y, col, count) {
    if (reduced) return;
    for (var i = 0; i < count; i++) {
      particles.push({ x: x, y: y, vx: rand(-90, 90), vy: rand(-190, -40), t: 0, life: rand(0.4, 0.8), col: col, r: rand(2, 4.5) });
    }
  }
  function afterCrossing() {
    idx++; ensureBuildings();
    if (buildings.length > 14) { var cut = idx - 3; buildings.splice(0, cut); idx -= cut; }
    if (sinceFlip >= nextFlipAt) {
      sinceFlip = 0; nextFlipAt = Math.floor(rand(6, 10));
      dir = -dir; sfx.flip();
      banner(dir < 0 ? 'REVERSED — build to the left!' : 'Back to normal — build to the right!');
      updateHud();
      announce(dir < 0 ? 'Reversed! The next roof is on the left.' : 'Direction restored: next roof on the right.');
    }
    placeAtEdge(false);
  }
  function afterFall() {
    if (mode === 'sprint') {
      timeLeft -= 3;
      if (timeLeft <= 0) { timeLeft = 0; updateHud(); gameOver('time up'); return; }
      banner('Splash! −3 seconds');
      placeAtEdge(false); updateHud();
    } else if (mode === 'zen' && lives > 1) {
      lives--; updateHud();
      banner('Splash! ' + lives + (lives === 1 ? ' fall' : ' falls') + ' left');
      placeAtEdge(false);
    } else {
      gameOver('you fell in the water');
    }
  }

  function update(dt) {
    elapsed += dt; stateT += dt;
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.add('hidden'); }
    popups = popups.filter(function (p) { p.t += dt; return p.t < 1.1; });
    particles = particles.filter(function (p) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt;
      return p.t < p.life;
    });
    shake = Math.max(0, shake - dt * 26);
    camX += (camTarget - camX) * Math.min(1, dt * 3.2);

    if (mode === 'sprint' && ['ready', 'growing', 'tipping', 'walking', 'falling', 'splashed'].indexOf(state) >= 0) {
      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft = 0; updateHud();
        if (state === 'ready' || state === 'growing') { humStop(); gameOver('time up'); return; }
      }
      if (Math.ceil(timeLeft) !== updateHud._s) { updateHud._s = Math.ceil(timeLeft); updateHud(); }
    }

    if (state === 'growing') {
      bridgeLen += growthSpeed() * dt;
      humPitch(bridgeLen);
      if (bridgeLen >= 580) { bridgeLen = 580; pressUp(); }
    } else if (state === 'tipping') {
      tipVel += dt * 5.2;
      bridgeAngle += tipVel * dt;
      if (bridgeAngle >= Math.PI / 2) { bridgeAngle = Math.PI / 2; landBridge(); }
    } else if (state === 'walking') {
      var sp = 235;
      playerX += sp * dt; walkPhase += dt * 11;
      if (Math.floor(walkPhase / Math.PI) !== update._step) { update._step = Math.floor(walkPhase / Math.PI); sfx.step(); }
      camTarget = Math.max(camTarget, playerX - viewW() * 0.34);
      if (playerX >= walkTarget) {
        playerX = walkTarget;
        if (walkOk) afterCrossing();
        else { state = 'falling'; fallVel = 30; stateT = 0; sfx.fall(); }
      }
    } else if (state === 'falling') {
      fallVel += 1500 * dt;
      playerY += fallVel * dt;
      playerX += 46 * dt;
      playerRot += dt * 2.6;
      var waterOff = (H * 0.90 - roofY()) / scale();
      if (playerY >= waterOff) {
        playerY = waterOff; state = 'splashed'; stateT = 0;
        sfx.splash(); burst(playerX, waterOff, PAL[theme].waterHi, 22);
      }
    } else if (state === 'splashed') {
      if (stateT > 0.85) afterFall();
    }
  }

  /* ---------- drawing ---------- */
  function resize() {
    var stage = $('stage');
    W = stage.clientWidth; H = stage.clientHeight;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    if (buildings.length) camTarget = edgeX() - viewW() * 0.30;
  }
  window.addEventListener('resize', resize);

  function hash(n) { var x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }

  function draw() {
    if (!W || !H) return;
    var P = PAL[theme], s = scale(), ry = roofY();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, P.sky0); sky.addColorStop(1, P.sky1);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

    // sun / moon and clouds (screen space)
    var sunX = W < 640 ? W - 62 : Math.max(90, Math.min(W * 0.78, W - 252));
    var sunY = W < 640 ? 172 : (H < 520 ? 98 : 84);
    ctx.fillStyle = theme === 'dark' ? 'rgba(255,233,184,.22)' : 'rgba(255,217,76,.3)';
    ctx.beginPath(); ctx.arc(sunX, sunY, 40, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = theme === 'dark' ? '#ffe9b8' : '#ffd94c';
    ctx.beginPath(); ctx.arc(sunX, sunY, 26, 0, Math.PI * 2); ctx.fill();
    if (theme !== 'dark') {
      ctx.strokeStyle = 'rgba(23,48,62,.55)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (var bd2 = 0; bd2 < 4; bd2++) {
        var bx2 = ((hash(bd2 * 7 + 2) * (W + 200) + (reduced ? 0 : elapsed * (9 + bd2 * 3))) % (W + 200)) - 100;
        var by2 = 120 + hash(bd2 * 11 + 4) * H * 0.16 + Math.sin(elapsed * 2 + bd2) * 3;
        var flap = reduced ? 2 : Math.sin(elapsed * 7 + bd2 * 1.7) * 3.4;
        ctx.beginPath();
        ctx.moveTo(bx2 - 9, by2 + flap); ctx.quadraticCurveTo(bx2 - 3, by2 - 4, bx2, by2);
        ctx.quadraticCurveTo(bx2 + 3, by2 - 4, bx2 + 9, by2 + flap);
        ctx.stroke();
      }
    }
    if (theme === 'dark') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (var i = 0; i < 42; i++) {
        var sx = hash(i * 3 + 1) * W, sy = hash(i * 7 + 2) * H * 0.42;
        ctx.globalAlpha = 0.35 + hash(i) * 0.6;
        ctx.fillRect(sx, sy, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = P.cloud;
    for (var c = 0; c < 5; c++) {
      var drift = reduced ? 0 : (elapsed * (4 + c * 1.6)) % (W + 260);
      var cx = ((hash(c * 13 + 5) * (W + 260) + drift) % (W + 260)) - 130;
      var cy = 34 + hash(c * 17 + 3) * H * 0.20, cw = 46 + hash(c * 19) * 52;
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, cw * 0.30, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + cw * 0.45, cy + 5, cw * 0.62, cw * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // distant skyline, parallax
    ctx.fillStyle = P.far;
    var off = -(camX * s * 0.32) % 150;
    for (var b = -1; b < W / 150 + 2; b++) {
      var bh = (70 + hash(b + Math.floor(camX * s * 0.32 / 150) * 31) * 130) * s + 30;
      ctx.fillRect(off + b * 150 + 8, ry - bh + 44 * s, 104, bh);
      ctx.fillStyle = theme === 'dark' ? 'rgba(255,217,122,.5)' : 'rgba(255,255,255,.4)';
      for (var sw = 0; sw < 7; sw++) {
        if (hash(b * 41 + sw * 13 + Math.floor(camX * s * 0.32 / 150)) > 0.45)
          ctx.fillRect(off + b * 150 + 22 + (sw % 3) * 30, ry - bh + 62 * s + Math.floor(sw / 3) * 34, 9, 12);
      }
      ctx.fillStyle = P.far;
    }

    // world (mirrored when reversed)
    ctx.save();
    if (dir < 0) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake) * 0.6);
    ctx.translate(-camX * s, ry);
    ctx.scale(s, s);

    // water
    var waterY = (H * 0.90 - ry) / s;
    ctx.fillStyle = P.water;
    ctx.fillRect(camX - 60, waterY, viewW() + 120, H / s);
    ctx.strokeStyle = P.waterHi; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (var wv = 0; wv < 3; wv++) {
      ctx.beginPath();
      var wy = waterY + 12 + wv * 17, ph = reduced ? 0 : elapsed * (1.1 + wv * 0.35);
      for (var wx = camX - 40; wx < camX + viewW() + 40; wx += 26) {
        var yy = wy + Math.sin(wx * 0.045 + ph + wv * 2) * 3.2;
        if (wx === camX - 40) ctx.moveTo(wx, yy); else ctx.lineTo(wx, yy);
      }
      ctx.globalAlpha = 0.75 - wv * 0.2; ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = P.waterHi;
    for (var sp2 = 0; sp2 < 26; sp2++) {
      var sxp = camX + hash(sp2 * 17 + Math.floor(camX / 90)) * viewW();
      var syp = waterY + 8 + hash(sp2 * 23 + 5) * Math.max(20, H / s - waterY - 16);
      ctx.globalAlpha = 0.16 + hash(sp2 * 3) * 0.25;
      ctx.fillRect(sxp, syp, 14 + hash(sp2 * 7) * 26, 2.4);
    }
    ctx.globalAlpha = 1;

    // buildings
    buildings.forEach(function (bd, bi) {
      if (bd.x + bd.w < camX - 80 || bd.x > camX + viewW() + 80) return;
      ctx.fillStyle = P.bodies[bd.tone];
      ctx.fillRect(bd.x, 0, bd.w, waterY + 90);
      ctx.fillStyle = 'rgba(0,0,0,.13)';
      ctx.fillRect(bd.x + bd.w - Math.max(14, bd.w * 0.2), 0, Math.max(14, bd.w * 0.2), waterY + 90);
      ctx.fillStyle = 'rgba(255,255,255,.1)';
      ctx.fillRect(bd.x, 0, 5, waterY + 90);
      // rooftop furniture, away from the walker's edge: hut, tank, antenna
      var rh = hash(bd.seed + 99);
      ctx.fillStyle = P.bodies[bd.tone];
      if (rh > 0.35) { ctx.fillRect(bd.x + 12, -30, 30, 22); }
      if (rh > 0.62) {
        ctx.fillStyle = P.roofs[bd.tone];
        ctx.beginPath(); ctx.moveTo(bd.x + 9, -30); ctx.lineTo(bd.x + 27, -42); ctx.lineTo(bd.x + 45, -30); ctx.closePath(); ctx.fill();
      }
      if (rh <= 0.35) {
        ctx.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,.5)' : 'rgba(23,48,62,.5)';
        ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(bd.x + 22, -8); ctx.lineTo(bd.x + 22, -46); ctx.stroke();
        ctx.fillStyle = P.marker;
        ctx.beginPath(); ctx.arc(bd.x + 22, -49, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = P.roofs[bd.tone];
      roundRect(bd.x - 4, -9, bd.w + 8, 13, 4); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.fillRect(bd.x - 4, -9, bd.w + 8, 3);
      // windows
      var cols = Math.max(1, Math.floor((bd.w - 18) / 30));
      for (var r = 0; r < 6; r++) {
        for (var cc = 0; cc < cols; cc++) {
          var lit = hash(bd.seed + r * 31 + cc * 7) > 0.45;
          ctx.fillStyle = lit ? P.win : P.winOff;
          ctx.fillRect(bd.x + 11 + cc * 30, 20 + r * 38, 15, 20);
          ctx.fillStyle = 'rgba(0,0,0,.18)';
          ctx.fillRect(bd.x + 11 + cc * 30, 38 + r * 38, 15, 2);
        }
      }
      // perfect marker on the target roof
      if (bi === idx + 1 && state !== 'menu') {
        var cxm = bd.x + bd.w / 2;
        var pulse = reduced ? 0 : Math.sin(elapsed * 4) * 1.6;
        ctx.fillStyle = P.marker;
        ctx.beginPath();
        ctx.moveTo(cxm, -22 + pulse); ctx.lineTo(cxm + 8, -11 + pulse);
        ctx.lineTo(cxm, pulse); ctx.lineTo(cxm - 8, -11 + pulse);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = P.marker; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(cxm, 1, 13, 4.4, 0, 0, Math.PI * 2); ctx.stroke();
      }
    });

    // bridge
    if (bridgeLen > 0 && state !== 'menu') {
      // angle 0 = straight up, PI/2 = flat across
      var bx = baseX(), by = -4;
      var tx = bx + Math.sin(bridgeAngle) * bridgeLen;
      var ty = by - Math.cos(bridgeAngle) * bridgeLen;
      ctx.strokeStyle = P.bridge; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.strokeStyle = P.bridgeDark; ctx.lineWidth = 2.6;
      var segs = Math.max(1, Math.floor(bridgeLen / 34));
      for (var sg = 1; sg < segs; sg++) {
        var f = sg / segs;
        var px = bx + (tx - bx) * f, py = by + (ty - by) * f;
        var nx = Math.cos(bridgeAngle), ny = Math.sin(bridgeAngle);
        ctx.beginPath();
        ctx.moveTo(px - nx * 5, py - ny * 5); ctx.lineTo(px + nx * 5, py + ny * 5);
        ctx.stroke();
      }
      ctx.fillStyle = P.bridgeDark;
      ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.fill();
    }

    // particles
    particles.forEach(function (p) {
      ctx.globalAlpha = 1 - p.t / p.life;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;

    // player
    if (state !== 'menu' && state !== 'splashed') {
      ctx.save();
      ctx.translate(playerX, playerY - 4);
      ctx.rotate(playerRot * dir);
      var bob = state === 'walking' ? Math.abs(Math.sin(walkPhase)) * 3 : 0;
      ctx.translate(0, -bob);
      // legs
      ctx.strokeStyle = '#33304d'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      var swing = state === 'walking' ? Math.sin(walkPhase) * 9 : 0;
      ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(swing, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(-swing, 0); ctx.stroke();
      // body + hood
      ctx.fillStyle = P.player;
      ctx.beginPath(); ctx.arc(0, -26, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-10, -28, 20, 16);
      ctx.fillStyle = P.face;
      ctx.beginPath(); ctx.arc(4, -29, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#33304d';
      ctx.beginPath(); ctx.arc(7.5, -30, 1.7, 0, Math.PI * 2); ctx.fill();
      // scarf tail
      ctx.strokeStyle = '#ffd94c'; ctx.lineWidth = 4.4;
      ctx.beginPath(); ctx.moveTo(-9, -22);
      ctx.quadraticCurveTo(-19, -20 + (reduced ? 0 : Math.sin(elapsed * 6) * 2.4), -24, -14);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // popups (screen space, never mirrored)
    popups.forEach(function (p) {
      var px = (p.x - camX) * s;
      if (dir < 0) px = W - px;
      var py = ry + (p.y - p.t * 46) * s;
      ctx.globalAlpha = 1 - Math.max(0, p.t - 0.55) / 0.55;
      ctx.font = '800 ' + Math.round(26 * Math.max(0.7, s)) + 'px ' + getComputedStyle(document.body).fontFamily;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(16,12,44,0.65)';
      ctx.strokeText(p.text, px, py);
      ctx.fillStyle = p.col || '#ffffff';
      ctx.fillText(p.text, px, py);
      ctx.globalAlpha = 1;
    });
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------- loop ---------- */
  var last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
    last = ts;
    if (state !== 'paused' && state !== 'menu') update(dt);
    else { elapsed += dt; }
    if (!$('play').classList.contains('hidden')) draw();
  }
  resize();
  requestAnimationFrame(frame);

  /* Small read-only snapshot, handy for automated checks. */
  window.BridgeTheGap = {
    snapshot: function () {
      var n = buildings.length > idx + 1 ? nxt() : null;
      return {
        state: state, mode: mode, dir: dir, score: score, crossings: crossings,
        perfects: perfects, streak: streak, lives: lives, timeLeft: timeLeft,
        bridgeLen: bridgeLen, growthSpeed: growthSpeed(),
        needCentre: n ? (n.x + n.w / 2) - baseX() : null,
        needMin: n ? n.x - baseX() : null,
        needMax: n ? n.x + n.w - baseX() : null,
        playerX: playerX, best: best[mode]
      };
    },
    /* Arrange a frozen scene for screenshots: 0 bridge tipping,
       1 walking the plank, 2 bridge growing in Sprint. */
    arrange: function (n) {
      var conf = [
        { mode: 'classic', score: 7, crossings: 6, streak: 2, angle: 1.08 },
        { mode: 'zen', score: 12, crossings: 10, streak: 1, angle: Math.PI / 2, walk: 0.45, lives: 2 },
        { mode: 'sprint', score: 18, crossings: 15, streak: 3, angle: 0.12, len: 250, time: 34 }
      ][n] || {};
      mode = conf.mode || 'classic';
      $('start').classList.add('hidden');
      $('play').classList.remove('hidden');
      hideOverlay(); resize(); resetRun();
      score = conf.score || 0; crossings = conf.crossings || 0; streak = conf.streak || 0;
      if (conf.lives) lives = conf.lives;
      if (conf.time) timeLeft = conf.time;
      var need = (nxt().x + nxt().w / 2) - baseX();
      bridgeLen = conf.len || need;
      bridgeAngle = conf.angle || 0;
      if (conf.walk) playerX = baseX() + bridgeLen * conf.walk;
      camX = camTarget;
      state = 'paused'; prevState = 'ready'; // frozen scene, no overlay
      updateHud(); draw();
    }
  };
})();
