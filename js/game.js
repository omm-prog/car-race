/* APEX CIRCUIT — game flow, race logic, HUD and results */
(function () {
  'use strict';
  const U = window.Racer.U;
  const Track = window.Racer.Track;
  const Car = window.Racer.Car;
  const Input = window.Racer.Input;
  const Audio = window.Racer.Audio;
  const View = window.Racer.View;
  const { CAR_OPTIONS, AI_DRIVERS, DIFFICULTY, AI_BASE, KMH } = window.Racer;
  const $ = (id) => document.getElementById(id);

  const state = { selectedCarIndex: 0, difficulty: 'pro', totalLaps: 3 };
  const game = {
    mode: 'menu', cars: [], player: null, race: null,
    countdownLeft: 0, countdownKey: '', goTimer: 0,
    finishDelay: 0, resultsShown: false, finalResults: null, finalPos: 0,
    standingsTimer: 0, hudPos: 0, posPulseTimer: 0, wallCooldown: 0, carHitCooldown: 0, damageTimer: 0,
    autoPilot: false, prevMode: null, lastTs: 0, newRecord: false, toastTimer: 0,
    wasBoosting: false, wasOffroad: false,
  };
  const el = {};

  const IDS = [
    'gameCanvas', 'menuOverlay', 'hud', 'touchControls', 'countdownOverlay', 'boostVignette', 'damageFlash',
    'wrongWay', 'toast', 'pauseOverlay', 'resultsOverlay', 'carList', 'carCount', 'difficultyGroup', 'lapsGroup',
    'startBtn', 'bestRecord', 'menuSoundBtn', 'hudSoundBtn', 'pauseBtn', 'minimapCanvas', 'minimapLen', 'speedoCanvas',
    'lapValue', 'totalLapsValue', 'timeValue', 'bestLapValue', 'positionValue', 'fieldSizeValue', 'positionSuffix',
    'standings', 'nitroFill', 'nitroWrap', 'boostVignette', 'driftHint', 'resultsKicker', 'resultsTitle',
    'resultsSubtitle', 'resultsBadge', 'resultsTotal', 'resultsBest', 'resultsTopSpeed', 'resultsDrift', 'resultsBody', 'resultsNote',
    'raceAgainBtn', 'changeCarBtn', 'quitBtnResults', 'resumeBtn', 'restartBtnPause', 'quitBtnPause',
  ];

  /* ======================================================================
     INIT
     ====================================================================== */
  function init() {
    for (const id of IDS) el[id] = $(id);
    el.posCluster = document.querySelector('.pos-cluster');
    loadSettings();
    Track.build();
    View.setup(el.gameCanvas, el.minimapCanvas, el.speedoCanvas);
    el.minimapLen.textContent = (Track.length * 0.19 / 1000).toFixed(2) + ' KM';
    document.body.classList.toggle('touch-mode', !!Input.isTouch);
    bindUi();
    buildCarCards();
    applyMuteUi();
    syncSetupUI();
    setupMenuGrid();
    updateBestRecordUI();
    Input.isTouch = Input.isTouch || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    game.lastTs = performance.now();
    requestAnimationFrame(frame);
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem('apex.settings.v1');
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s && Number.isInteger(s.car) && CAR_OPTIONS[s.car]) state.selectedCarIndex = s.car;
      if (s && DIFFICULTY[s.difficulty]) state.difficulty = s.difficulty;
      if (s && [2, 3, 5].includes(s.laps)) state.totalLaps = s.laps;
    } catch (err) { /* storage unavailable or corrupt */ }
  }

  function saveSettings() {
    try {
      localStorage.setItem('apex.settings.v1', JSON.stringify({
        car: state.selectedCarIndex, difficulty: state.difficulty, laps: state.totalLaps,
      }));
    } catch (err) { /* storage unavailable */ }
  }

  /* ======================================================================
     MENU & GARAGE
     ====================================================================== */
  function buildCarCards() {
    const bars = (c) => [['SPEED', c.stats.speed], ['ACCEL', c.stats.accel], ['GRIP', c.stats.grip], ['HANDLING', c.stats.handling]]
      .map(([label, val]) => `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${val * 10}%"></i></div></div>`).join('');
    el.carList.innerHTML = CAR_OPTIONS.map((c, i) => `
      <button type="button" class="car-card${i === state.selectedCarIndex ? ' selected' : ''}" data-car="${i}" style="--card-accent:${c.body}" aria-pressed="${i === state.selectedCarIndex}">
        <div class="car-info">
          <span class="car-tag">${c.tag}</span>
          <div class="car-name">${c.name}<small>${c.model}</small></div>
          <p class="car-blurb">${c.blurb}</p>
          <div class="car-stats">${bars(c)}</div>
        </div>
        <div class="car-visual"><canvas width="256" height="168"></canvas></div>
        <span class="car-select-dot"></span>
      </button>`).join('');
    el.carList.querySelectorAll('.car-card').forEach((card, i) => {
      Car.drawPreview(card.querySelector('canvas'), CAR_OPTIONS[i]);
    });
    el.carCount.textContent = String(state.selectedCarIndex + 1).padStart(2, '0') + ' / ' + String(CAR_OPTIONS.length).padStart(2, '0');
  }

  function selectCar(index) {
    if (index === state.selectedCarIndex || !CAR_OPTIONS[index]) return;
    state.selectedCarIndex = index;
    saveSettings();
    el.carList.querySelectorAll('.car-card').forEach((card, i) => {
      card.classList.toggle('selected', i === index);
      card.setAttribute('aria-pressed', String(i === index));
    });
    el.carCount.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(CAR_OPTIONS.length).padStart(2, '0');
    setupMenuGrid();
    updateBestRecordUI();
    Audio.init(); Audio.click();
  }

  function selectDifficulty(diff) {
    if (!DIFFICULTY[diff] || diff === state.difficulty) return;
    state.difficulty = diff;
    saveSettings();
    syncSetupUI();
    setupMenuGrid();
    updateBestRecordUI();
    Audio.init(); Audio.click();
  }

  function selectLaps(n) {
    if (n === state.totalLaps || ![2, 3, 5].includes(n)) return;
    state.totalLaps = n;
    saveSettings();
    syncSetupUI();
    updateBestRecordUI();
    Audio.init(); Audio.click();
  }

  function syncSetupUI() {
    el.difficultyGroup.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.difficulty === state.difficulty));
    el.lapsGroup.querySelectorAll('button').forEach(b => b.classList.toggle('active', parseInt(b.dataset.laps, 10) === state.totalLaps));
  }

  function setupMenuGrid() {
    const built = buildCars();
    game.cars = built.cars;
    game.player = built.player;
    game.race = null;
  }

  function buildCars() {
    const cfg = DIFFICULTY[state.difficulty];
    const opt = CAR_OPTIONS[state.selectedCarIndex];
    const cars = [];
    const player = new Car({
      id: 'player', isPlayer: true, name: 'YOU', number: opt.number,
      body: opt.body, accent: opt.accent, spec: opt,
    });
    player.className = opt.className;
    player.model = opt.model;
    player.carLabel = opt.name + ' ' + opt.model;
    player.aiProfile = { laneBias: 0, lookBias: 0 };
    player.placeOnGrid(Track.gridSlots[5]);
    cars.push(player);

    AI_DRIVERS.forEach((d, i) => {
      const mult = {
        speed: cfg.speed * d.skill,
        accel: cfg.accel * (0.95 + 0.05 * d.skill),
        grip: 0.985,
        steer: 1.0,
      };
      const c = new Car({
        id: 'ai' + i, isPlayer: false, name: d.name, number: d.number,
        body: d.body, accent: d.accent, spec: AI_BASE, mult,
        aiCornerMul: d.skill, aiProfile: { laneBias: d.laneBias, lookBias: i % 2 === 0 ? -3 : 4 },
      });
      c.className = d.className;
      c.carLabel = 'RIVAL ' + d.className;
      c.placeOnGrid(Track.gridSlots[i]);
      cars.push(c);
    });
    return { cars, player, cfg };
  }

  function recordKey() {
    const c = CAR_OPTIONS[state.selectedCarIndex];
    return `apex.record.v1.${c.id}.${state.difficulty}.${state.totalLaps}`;
  }

  function loadRecord() {
    try {
      const raw = localStorage.getItem(recordKey());
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }

  function saveRecord(rec) {
    try { localStorage.setItem(recordKey(), JSON.stringify(rec)); } catch (err) { /* storage unavailable */ }
  }

  function updateBestRecordUI() {
    if (!el.bestRecord) return;
    const rec = loadRecord();
    const tag = `${state.totalLaps} LAPS · ${state.difficulty.toUpperCase()}`;
    if (rec && typeof rec.time === 'number') {
      el.bestRecord.innerHTML = `<span>PERSONAL BEST · ${tag}</span><strong>${U.formatTime(rec.time)}</strong>`;
    } else {
      el.bestRecord.innerHTML = `<span>NO RECORD YET · ${tag}</span><strong>SET THE PACE</strong>`;
    }
  }

  function applyMuteUi() {
    document.body.classList.toggle('is-muted', !!Audio.muted);
    [el.menuSoundBtn, el.hudSoundBtn].forEach((btn) => {
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(!!Audio.muted));
      btn.title = Audio.muted ? 'Unmute (M)' : 'Mute (M)';
    });
  }

  function toggleMute() {
    Audio.init();
    Audio.setMuted(!Audio.muted);
    applyMuteUi();
    if (!Audio.muted) Audio.click();
  }

  /* ======================================================================
     UI BINDINGS
     ====================================================================== */
  function bindUi() {
    el.startBtn.addEventListener('click', () => { Audio.init(); Audio.click(); startRace(); });
    el.carList.addEventListener('click', (e) => {
      const card = e.target.closest('.car-card');
      if (card) selectCar(parseInt(card.dataset.car, 10));
    });
    el.difficultyGroup.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-difficulty]');
      if (b) selectDifficulty(b.dataset.difficulty);
    });
    el.lapsGroup.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-laps]');
      if (b) selectLaps(parseInt(b.dataset.laps, 10));
    });
    el.menuSoundBtn.addEventListener('click', toggleMute);
    el.hudSoundBtn.addEventListener('click', toggleMute);
    el.pauseBtn.addEventListener('click', () => pauseGame());
    el.resumeBtn.addEventListener('click', resumeGame);
    el.restartBtnPause.addEventListener('click', () => { Audio.click(); startRace(); });
    el.quitBtnPause.addEventListener('click', () => { Audio.click(); goToMenu(); });
    el.raceAgainBtn.addEventListener('click', () => { Audio.click(); startRace(); });
    el.changeCarBtn.addEventListener('click', () => { Audio.click(); goToMenu(); });
    el.quitBtnResults.addEventListener('click', () => { Audio.click(); goToMenu(); });
    window.addEventListener('keydown', onKeyDown);
  }

  function onKeyDown(e) {
    if (e.code === 'KeyM' && !e.repeat) { toggleMute(); return; }
    if (e.code === 'Enter' && !e.repeat) {
      if (game.mode === 'menu') {
        e.preventDefault(); Audio.init(); Audio.click(); startRace();
      } else if (game.mode === 'finished' && game.resultsShown) {
        e.preventDefault(); Audio.click(); startRace();
      }
      return;
    }
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
      if (game.mode === 'racing' || game.mode === 'countdown') { e.preventDefault(); pauseGame(); }
      else if (game.mode === 'paused') { e.preventDefault(); resumeGame(); }
      return;
    }
  }

  /* ======================================================================
     RACE LIFECYCLE
     ====================================================================== */
  function setCountdown(text, cls) {
    el.countdownOverlay.innerHTML = `<span class="${cls || ''}">${text}</span>`;
    el.countdownOverlay.classList.remove('hidden');
  }

  function startRace() {
    Audio.init();
    Audio.resume();
    const built = buildCars();
    game.cars = built.cars;
    game.player = built.player;
    game.race = {
      time: 0, active: false, totalLaps: state.totalLaps, difficultyCfg: built.cfg,
      events: [], nextFinishOrder: 0, finished: false, finishTime: null, player: built.player,
    };
    game.mode = 'countdown';
    game.prevMode = null;
    game.countdownLeft = 3.35;
    game.countdownKey = 'ready';
    game.goTimer = 0;
    game.finishDelay = 0;
    game.resultsShown = false;
    game.finalResults = null;
    game.finalPos = 0;
    game.standingsTimer = 0;
    game.hudPos = 0;
    game.posPulseTimer = 0;
    game.newRecord = false;
    game.wasBoosting = false;
    game.wasOffroad = false;
    game.wallCooldown = 0;
    game.carHitCooldown = 0;
    game.damageTimer = 0;
    View.resetFX();

    el.menuOverlay.classList.add('hidden');
    el.pauseOverlay.classList.add('hidden');
    el.resultsOverlay.classList.add('hidden');
    el.hud.classList.remove('hidden');
    el.wrongWay.classList.add('hidden');
    el.toast.classList.remove('show');
    el.boostVignette.classList.remove('active');
    el.damageFlash.classList.remove('active');
    el.nitroWrap.classList.remove('boosting', 'empty');
    el.posCluster.classList.remove('pulse');
    const useTouch = !!Input.isTouch;
    document.body.classList.toggle('touch-mode', useTouch);
    el.touchControls.classList.toggle('hidden', !useTouch);

    el.totalLapsValue.textContent = String(state.totalLaps);
    el.fieldSizeValue.textContent = String(game.cars.length);
    el.positionSuffix.textContent = 'OF ' + game.cars.length;
    el.lapValue.textContent = '1';
    el.timeValue.textContent = '00:00.00';
    el.bestLapValue.textContent = '--:--.--';
    el.positionValue.textContent = String(game.cars.length);
    el.nitroFill.style.width = game.player.nitro.toFixed(1) + '%';

    View.resetFX();
    View.followCamera(0, game.player, { snap: true });
    updateStandingsUI(true);
    setCountdown('READY', 'final');
    Input.clear();
    Audio.stopEngine();
  }

  function beginGo() {
    game.mode = 'racing';
    game.race.active = true;
    game.race.time = 0;
    game.goTimer = 0.85;
    game.countdownKey = 'go';
    setCountdown('GO!', 'go');
    Audio.countdown(true);
  }

  function pauseGame() {
    if (game.mode !== 'racing' && game.mode !== 'countdown') return;
    game.prevMode = game.mode;
    game.mode = 'paused';
    Input.clear();
    Audio.stopEngine();
    el.pauseOverlay.classList.remove('hidden');
    el.touchControls.classList.add('hidden');
  }

  function resumeGame() {
    if (game.mode !== 'paused') return;
    game.mode = game.prevMode || 'racing';
    game.prevMode = null;
    el.pauseOverlay.classList.add('hidden');
    if (Input.isTouch) el.touchControls.classList.remove('hidden');
    if (Audio.ctx && Audio.ctx.state === 'suspended') Audio.ctx.resume().catch(() => {});
    game.lastTs = performance.now();
  }

  function goToMenu() {
    game.mode = 'menu';
    game.race = null;
    game.prevMode = null;
    game.resultsShown = false;
    game.goTimer = 0;
    game.finishDelay = 0;
    Audio.stopEngine();
    Input.clear();
    View.resetFX();
    el.pauseOverlay.classList.add('hidden');
    el.resultsOverlay.classList.add('hidden');
    el.hud.classList.add('hidden');
    el.touchControls.classList.add('hidden');
    el.countdownOverlay.classList.add('hidden');
    el.boostVignette.classList.remove('active');
    el.damageFlash.classList.remove('active');
    el.menuOverlay.classList.remove('hidden');
    if (el.toast) el.toast.classList.remove('show');
    document.body.classList.toggle('touch-mode', !!Input.isTouch);
    setupMenuGrid();
    updateBestRecordUI();
    View.snapMenu();
    game.lastTs = performance.now();
  }

  /* ======================================================================
     UPDATE LOOP (fixed-max-step physics)
     ====================================================================== */
  const ZERO_INPUT = Object.freeze({ throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false });

  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - game.lastTs) / 1000;
    game.lastTs = now;
    if (!isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.1);
    if (game.mode === 'paused') { View.render(game); return; }
    let remaining = dt, guard = 0;
    while (remaining > 1e-5 && guard++ < 8) {
      const h = Math.min(remaining, 1 / 60);
      update(h);
      remaining -= h;
    }
    View.render(game);
  }

  function update(h) {
    switch (game.mode) {
      case 'menu':
        View.updateMenuCamera(h);
        break;
      case 'countdown':
        updateCountdown(h);
        break;
      case 'racing':
        updateRacing(h);
        break;
      case 'finished':
        updateFinished(h);
        break;
      default:
        break;
    }
  }

  function updateCountdown(h) {
    const player = game.player;
    if (!player) return;
    game.countdownLeft -= h;
    const t = game.countdownLeft;
    const key = t > 3.0 ? 'ready' : t > 2.0 ? '3' : t > 1.0 ? '2' : t > 0 ? '1' : 'go';
    if (key !== game.countdownKey) {
      game.countdownKey = key;
      if (key === '3' || key === '2' || key === '1') {
        setCountdown(key, '');
        Audio.countdown(false);
      }
    }
    View.followCamera(h, player, {});
    View.updateFX(h, null, false);
    Audio.updateEngine({ active: true, ratio: 0, throttle: false, boost: false, drift: 0, offroad: false });
    if (t <= 0) beginGo();
  }

  function updateCamera(h) {
    const p = game.player;
    if (!p) return;
    if (game.mode === 'finished') View.followCamera(h, p, { finished: true });
    else View.followCamera(h, p, { boost: p.boosting });
  }

  function updateRacing(h) {
    const race = game.race, player = game.player;
    if (!race || !player) return;
    race.time += h;
    game.wallCooldown = Math.max(0, game.wallCooldown - h);
    game.carHitCooldown = Math.max(0, game.carHitCooldown - h);
    if (game.damageTimer > 0) {
      game.damageTimer -= h;
      if (game.damageTimer <= 0) el.damageFlash.classList.remove('active');
    }
    if (game.goTimer > 0) {
      game.goTimer -= h;
      if (game.goTimer <= 0) el.countdownOverlay.classList.add('hidden');
    }

    // Inputs: player (or test autopilot) + AI opponents
    let pInput;
    if (game.autoPilot) {
      pInput = player.computeAI(h, game.cars, race);
    } else {
      pInput = Input.getState();
    }
    for (const car of game.cars) {
      if (car !== player) car.computeAI(h, game.cars, race);
    }
    for (const car of game.cars) {
      const inp = car === player ? pInput : car.aiInput;
      car.step(h, inp || ZERO_INPUT, race);
    }
    resolveCarCollisions(h);

    // Wall impacts + ambient effects
    for (const car of game.cars) {
      const wh = car.wallHit;
      if (wh) {
        View.impactSparks(wh.x, wh.y, Math.round(5 + wh.strength * 15), wh.strength, -wh.ny, wh.nx);
        View.addSmokePuff(wh.x - wh.nx * 5, wh.y - wh.ny * 5, 1, 0.2);
        if (car === player) {
          View.addShake(2 + wh.strength * 8);
          if (wh.strength > 0.16 && game.wallCooldown <= 0) {
            Audio.collision(wh.strength * 0.8);
            game.wallCooldown = 0.18;
          }
          flashDamage(wh.strength * 0.55);
        }
      }
      if (car === player && car.offroad && Math.abs(car.vf) > 80) {
        View.addShake(0.9 + Math.abs(car.vf) / 420);
      }
    }
    View.updateFX(h, game.cars, true);

    if (player.boosting && !game.wasBoosting) Audio.nitro();
    game.wasBoosting = !!player.boosting;
    if (player.offroad && !game.wasOffroad && Math.abs(player.vf) > 140) Audio.offroadThud(0.5);
    game.wasOffroad = !!player.offroad;

    processRaceEvents();
    if (game.mode !== 'racing') return;

    updateHud(h);
    updateCamera(h);

    // Nitro + boost HUD state
    el.nitroFill.style.width = U.clamp(player.nitro, 0, 100).toFixed(1) + '%';
    el.nitroWrap.classList.toggle('boosting', !!player.boosting);
    el.nitroWrap.classList.toggle('empty', player.nitro < 2);
    el.boostVignette.classList.toggle('active', !!player.boosting && !race.finished);
    if (player.wrongWayTime > 0.7 && !player.finished) el.wrongWay.classList.remove('hidden');
    else el.wrongWay.classList.add('hidden');

    // Engine audio follows the player's car
    const ratio = U.clamp(Math.abs(player.vf) / (player.baseMax * 1.38), 0, 1.06);
    Audio.updateEngine({
      active: true, ratio, throttle: (pInput.throttle || 0) > 0.1, boost: player.boosting,
      drift: player.offroad ? 0 : player.driftAmount, offroad: player.offroad,
    });
  }

  function updateFinished(h) {
    const race = game.race, player = game.player;
    if (!race || !player) return;
    if (game.finishDelay > 0) {
      game.finishDelay -= h;
      if (game.finishDelay <= 0 && !game.resultsShown) showResults();
    }
    // Cars cool down and follow the ribbon gently under the results screen
    for (const car of game.cars) {
      const tgt = Track.posAt(car.trackS + 100 + Math.abs(car.vf) * 0.2, U.clamp(car.lateral * 0.4, -30, 30));
      const desired = Math.atan2(tgt.y - car.y, tgt.x - car.x);
      const steer = U.clamp(U.angleDiff(car.angle, desired) * 1.9, -1, 1);
      car.step(h, { throttle: 0.24, brake: 0, steer, handbrake: false, boost: false }, race);
    }
    resolveCarCollisions(h);
    View.updateFX(h, game.cars, false);
    updateCamera(h);
  }

  /* ======================================================================
     CAR-TO-CAR COLLISIONS (two circles per car)
     ====================================================================== */
  function resolveCarCollisions(h) {
    const cars = game.cars;
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        const ca = Math.cos(a.angle), sa = Math.sin(a.angle);
        const cb = Math.cos(b.angle), sb = Math.sin(b.angle);
        let touched = false, maxRel = 0, cx = 0, cy = 0, tx = 0, ty = 0;
        for (const oa of [-12, 12]) {
          const ax = a.x + ca * oa, ay = a.y + sa * oa;
          for (const ob of [-12, 12]) {
            const bx = b.x + cb * ob, by = b.y + sb * ob;
            let dx = bx - ax, dy = by - ay;
            let d2 = dx * dx + dy * dy;
            const R = 24.5;
            if (d2 < R * R) {
              let d = Math.sqrt(d2);
              if (d < 0.01) { dx = 1; dy = 0; d = 0.01; }
              const nx = dx / d, ny = dy / d, overlap = R - d;
              const push = overlap * 0.4;
              a.x -= nx * push; a.y -= ny * push;
              b.x += nx * push; b.y += ny * push;
              const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
              if (rvn < 0) {
                const jimp = -(1 + 0.26) * rvn * 0.42;
                a.vx -= jimp * nx; a.vy -= jimp * ny;
                b.vx += jimp * nx; b.vy += jimp * ny;
                if (-rvn > maxRel) {
                  maxRel = -rvn;
                  cx = (ax + bx) / 2; cy = (ay + by) / 2;
                  tx = -ny; ty = nx;
                }
              }
              touched = true;
            }
          }
        }
        if (touched && maxRel > 22) {
          View.impactSparks(cx, cy, Math.round(4 + maxRel * 0.035), maxRel / 280, tx, ty);
          if (maxRel > 70) View.addSmokePuff(cx, cy, 1, 0.2);
          if (game.mode === 'racing' && (a.isPlayer || b.isPlayer) && game.carHitCooldown <= 0) {
            const str = U.clamp(maxRel / 300, 0.18, 1);
            View.addShake(2 + str * 7);
            Audio.collision(str * 0.8);
            flashDamage(str * 0.45);
            game.carHitCooldown = 0.22;
          }
        }
      }
    }
  }

  function flashDamage(strength) {
    if (strength < 0.08) return;
    el.damageFlash.classList.add('active');
    game.damageTimer = 0.07 + Math.min(0.13, strength * 0.14);
  }

  function showToast(text, variant, duration) {
    if (!el.toast) return;
    clearTimeout(game.toastTimer);
    el.toast.textContent = text;
    el.toast.className = 'toast show' + (variant ? ' ' + variant : '');
    game.toastTimer = setTimeout(() => { el.toast.classList.remove('show'); }, (duration || 1.9) * 1000);
  }

  function processRaceEvents() {
    const race = game.race, player = game.player;
    if (!race) return;
    const events = race.events;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'lap' && ev.car === player) {
        const isFinal = ev.lap === race.totalLaps - 1;
        let msg;
        if (isFinal) msg = 'FINAL LAP · ' + U.formatTime(ev.lapTime);
        else if (ev.isBest) msg = 'FASTEST LAP · ' + U.formatTime(ev.lapTime);
        else msg = 'LAP ' + ev.lap + ' COMPLETE · ' + U.formatTime(ev.lapTime);
        if (ev.isBest && isFinal) msg += ' · FASTEST';
        showToast(msg, ev.isBest ? 'gold' : '', 2.2);
        Audio.lap(ev.isBest);
      } else if (ev.type === 'finish' && ev.car === player) {
        finishRace();
        break;
      }
    }
    events.length = 0;
  }

  function getOrderedCars() {
    return game.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishOrder - b.finishOrder;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalDist - a.totalDist;
    });
  }

  function finishRace() {
    const race = game.race, player = game.player;
    if (!race || race.finished) return;
    race.finished = true;
    race.active = false;
    race.finishTime = player.finishTime != null ? player.finishTime : race.time;
    game.mode = 'finished';
    game.finishDelay = 0.95;
    game.goTimer = 0;
    el.countdownOverlay.classList.add('hidden');
    el.wrongWay.classList.add('hidden');
    el.boostVignette.classList.remove('active');
    el.nitroWrap.classList.remove('boosting');
    el.damageFlash.classList.remove('active');
    el.touchControls.classList.add('hidden');
    el.toast.classList.remove('show');
    clearTimeout(game.toastTimer);

    const standings = getOrderedCars();
    const pos = standings.indexOf(player) + 1;
    game.finalPos = pos;
    game.finalResults = buildFinalResults(standings, pos);

    const prev = loadRecord();
    if (!prev || player.finishTime < prev.time) {
      saveRecord({
        time: player.finishTime, bestLap: player.bestLap,
        car: CAR_OPTIONS[state.selectedCarIndex].name, date: Date.now(),
      });
      game.newRecord = true;
    } else {
      game.newRecord = false;
    }
    updateFinalHud(standings);
    Audio.stopEngine();
    Audio.finish(pos === 1);
    Input.clear();
  }

  /* ======================================================================
     STANDINGS, HUD & RESULTS
     ====================================================================== */
  function updateStandingsUI() {
    if (!el.standings || !game.cars.length) return;
    const ordered = getOrderedCars();
    const L = Track.length;
    const race = game.race;
    const leader = ordered[0];
    const leaderTime = leader && leader.finished ? leader.finishTime : null;
    const rows = ordered.map((car, i) => {
      let gap;
      if (car.finished && car.finishTime != null) {
        gap = U.formatTime(car.finishTime);
      } else if (i === 0) {
        gap = 'LEADER';
      } else {
        const behind = Math.max(0, leader.totalDist - car.totalDist);
        if (behind > L * 0.985) {
          gap = '+' + Math.max(1, Math.floor(behind / L)) + ' LAP';
        } else {
          const pace = Math.max(210, Math.abs(leader.vf), car.baseMax * 0.58);
          const secs = behind / pace;
          gap = secs < 9.95 ? '+' + secs.toFixed(1) + 's' : '+' + Math.round(secs) + 's';
        }
      }
      return `<div class="standing-row${car.isPlayer ? ' me' : ''}${car.finished ? ' finished' : ''}">` +
        `<span class="pos">${i + 1}</span>` +
        `<span class="chip" style="background:${car.body}"></span>` +
        `<span class="name">${car.isPlayer ? 'YOU' : car.name}</span>` +
        `<span class="gap">${gap}</span></div>`;
    }).join('');
    const title = race && race.totalLaps ? `LIVE ORDER · LAP ${U.clamp(game.player ? Math.min(race.totalLaps, game.player.lapsDone + 1) : 1, 1, race.totalLaps)}/${race.totalLaps}` : 'LIVE ORDER';
    el.standings.innerHTML = `<div class="standings-title">${title}</div>` + rows;
  }

  function updateHud(h) {
    const race = game.race, player = game.player;
    if (!race || !player) return;
    const pos = getOrderedCars().indexOf(player) + 1;
    if (pos !== game.hudPos) {
      const prev = game.hudPos;
      game.hudPos = pos;
      el.positionValue.textContent = String(pos);
      if (prev > 0 && pos < prev && el.posCluster) {
        el.posCluster.classList.remove('pulse');
        void el.posCluster.offsetWidth;
        el.posCluster.classList.add('pulse');
        game.posPulseTimer = 0.6;
      }
    }
    if (game.posPulseTimer > 0) {
      game.posPulseTimer -= h;
      if (game.posPulseTimer <= 0 && el.posCluster) el.posCluster.classList.remove('pulse');
    }

    el.lapValue.textContent = String(Math.min(race.totalLaps, player.lapsDone + 1));
    el.timeValue.textContent = U.formatTime(race.time);
    el.bestLapValue.textContent = player.bestLap != null ? U.formatTime(player.bestLap) : '--:--.--';
    el.driftHint.textContent = player.boosting ? 'NITRO ENGAGED' : player.drifting ? 'DRIFT CHARGE · +NITRO' : 'DRIFT TO REFILL';

    game.standingsTimer -= h;
    if (game.standingsTimer <= 0) {
      updateStandingsUI();
      game.standingsTimer = 0.2;
    }
  }

  function updateFinalHud() {
    const race = game.race, player = game.player;
    if (!race || !player) return;
    el.lapValue.textContent = String(race.totalLaps);
    el.timeValue.textContent = U.formatTime(race.finishTime != null ? race.finishTime : race.time);
    el.bestLapValue.textContent = player.bestLap != null ? U.formatTime(player.bestLap) : '--:--.--';
    el.positionValue.textContent = String(game.finalPos);
    updateStandingsUI();
  }

  function buildFinalResults(standings, playerPos) {
    const race = game.race;
    const L = Track.length;
    const totalDistTarget = race.totalLaps * L;
    const rows = standings.map((car, i) => {
      let time, projected = false;
      if (car.finished && car.finishTime != null) {
        time = car.finishTime;
      } else {
        const remaining = Math.max(0, totalDistTarget - car.totalDist);
        const pace = Math.max(190, Math.abs(car.vf), car.baseMax * 0.62);
        time = race.time + remaining / pace;
        projected = true;
      }
      return { car, pos: i + 1, time, projected };
    });
    const winnerTime = rows.length ? rows[0].time : race.finishTime;
    for (const r of rows) r.gap = Math.max(0, r.time - winnerTime);
    return { rows, pos: playerPos, winnerTime, totalLaps: race.totalLaps, difficulty: state.difficulty };
  }

  function showResults() {
    if (game.resultsShown || !game.finalResults || !game.player) return;
    game.resultsShown = true;
    const res = game.finalResults, pos = res.pos, p = game.player;

    el.resultsKicker.textContent = game.newRecord ? 'NEW PERSONAL BEST' : `RACE COMPLETE · ${res.totalLaps} LAPS · ${res.difficulty.toUpperCase()}`;
    el.resultsTitle.textContent = `P${pos} FINISH`;
    const subtitles = {
      1: 'Untouchable at sunset. The checkered flag is yours.',
      2: 'So close you could taste the champagne. One more run?',
      3: 'A podium under the golden hour. Beautifully driven.',
    };
    el.resultsSubtitle.textContent = subtitles[pos] || `P${pos} today — the sunset keeps its secrets. Shake it off and run it back.`;
    el.resultsBadge.textContent = `P${pos}`;
    el.resultsBadge.className = 'results-badge' + (pos === 1 ? '' : pos === 2 ? ' silver' : pos === 3 ? ' bronze' : ' plain');

    el.resultsTotal.textContent = U.formatTime(game.race.finishTime);
    el.resultsBest.textContent = p.bestLap != null ? U.formatTime(p.bestLap) : '--:--.--';
    el.resultsTopSpeed.innerHTML = `${Math.round(p.topSpeedKmh)} <small>KM/H</small>`;
    el.resultsDrift.textContent = String(Math.round(p.driftScore));

    el.resultsBody.innerHTML = res.rows.map((r) => {
      const c = r.car;
      const cls = [c.isPlayer ? 'me' : '', r.pos === 1 ? 'top1' : ''].filter(Boolean).join(' ');
      const carLabel = c.isPlayer ? `${CAR_OPTIONS[state.selectedCarIndex].name} ${CAR_OPTIONS[state.selectedCarIndex].model}` : `RIVAL ${c.className}`;
      return `<tr${cls ? ` class="${cls}"` : ''}>` +
        `<td>${r.pos}</td>` +
        `<td><span class="driver-cell"><span class="driver-chip" style="background:${c.body}"></span>${c.isPlayer ? 'YOU' : c.name}</span></td>` +
        `<td>${carLabel}</td>` +
        `<td title="${r.projected ? 'Projected finish time' : 'Finish time'}">${U.formatTime(r.time)}${r.projected ? '<span style="opacity:.5"> *</span>' : ''}</td></tr>`;
    }).join('');

    const anyProjected = res.rows.some((r) => r.projected);
    el.resultsNote.textContent = anyProjected ? '* Projected finish time — rival still on track' : '';
    el.resultsNote.classList.toggle('hidden', !anyProjected);

    el.resultsOverlay.classList.remove('hidden');
  }

  /* ======================================================================
     DEBUG / TEST API
     ====================================================================== */
  window.RacerGame = {
    game, state,
    startRace,
    skipCountdown: beginGo,
    pauseGame,
    resumeGame,
    goToMenu,
    finishRace,
    showResults,
    getOrderedCars,
    updateStandingsUI,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
