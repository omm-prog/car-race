/* Rendering, camera, particle effects, minimap and speedometer */
(function () {
  'use strict';
  const U = window.Racer.U;
  const Track = window.Racer.Track;
  const Car = window.Racer.Car;
  const KMH = window.Racer.KMH;
  const SPEEDO_MAX = window.Racer.SPEEDO_MAX;

  const View = {
    canvas: null, ctx: null, minimapEl: null, minimapCtx: null, speedoEl: null, speedoCtx: null,
    viewW: 1280, viewH: 720, dpr: 1, baseZoom: 1,
    cam: { x: 1600, y: 1800, zoom: 1, shake: 0 },
    menuT: 0, particles: [], skids: [], fxTime: 0,
    mm: { path: null, scale: 1, ox: 0, oy: 0, roadW: 12, start: { x: 0, y: 0, angle: 0 } },
  };

  /* ----------------------------------------------------------------------
     Setup & resize
     ---------------------------------------------------------------------- */
  View.setup = function (canvas, minimapEl, speedoEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimapEl = minimapEl;
    this.minimapCtx = minimapEl.getContext('2d');
    this.speedoEl = speedoEl;
    this.speedoCtx = speedoEl.getContext('2d');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  };

  View.resize = function () {
    const w = Math.max(320, window.innerWidth), h = Math.max(240, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = w; this.viewH = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    // Portrait phones need a wider world view; desktop scales up gently with the window
    if (w / h < 0.85) this.baseZoom = Math.min(1.05, Math.max(0.72, w / 540));
    else this.baseZoom = Math.min(1.7, Math.max(0.8, w / 1260, h / 790));
    this.minimapEl.width = Math.round(220 * dpr);
    this.minimapEl.height = Math.round(164 * dpr);
    this.speedoEl.width = Math.round(244 * dpr);
    this.speedoEl.height = Math.round(170 * dpr);
    // If menu hasn't positioned camera yet, snap it
    if (!this._ready) {
      this._ready = true;
      this.snapMenu();
    } else {
      this.clampCam();
    }
  };

  View.buildMinimap = function () {
    const b = Track.bounds, W = 220, H = 164, padX = 15, padY = 13;
    const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
    const scale = Math.min((W - padX * 2) / bw, (H - padY * 2) / bh);
    const ox = (W - bw * scale) / 2 - b.minX * scale;
    const oy = (H - bh * scale) / 2 - b.minY * scale;
    const path = new Path2D();
    for (let i = 0; i < Track.N; i++) {
      const sm = Track.samples[i];
      const x = sm.x * scale + ox, y = sm.y * scale + oy;
      if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
    }
    path.closePath();
    const startSm = Track.samples[Track.startIdx];
    this.mm = {
      path, scale, ox, oy,
      roadW: (Track.ROAD_HALF + Track.CURB_W) * 2 * scale,
      start: { x: startSm.x * scale + ox, y: startSm.y * scale + oy, angle: startSm.angle },
    };
  };

  View.snapMenu = function () {
    this.menuT = 0;
    this.buildMinimap();
    this.updateMenuCamera(0, true);
  };

  View.updateMenuCamera = function (dt, snap) {
    this.menuT += dt;
    const s = 140 + 340 * Math.sin(this.menuT * 0.085 - 0.55);
    const p = Track.posAt(s, 0);
    const z = this.baseZoom * 0.955;
    const tx = p.x, ty = p.y + 42;
    if (snap) {
      this.cam.x = tx; this.cam.y = ty; this.cam.zoom = z; this.cam.shake = 0;
    } else {
      this.cam.x = U.damp(this.cam.x, tx, 2.2, dt);
      this.cam.y = U.damp(this.cam.y, ty, 2.2, dt);
      this.cam.zoom = U.damp(this.cam.zoom, z, 2.0, dt);
      this.cam.shake = 0;
    }
    this.clampCam();
  };

  View.followCamera = function (dt, target, opts) {
    opts = opts || {};
    const z = this.baseZoom * (opts.finished ? 0.92 : (opts.boost ? 0.955 : 1.0));
    // Portrait phones: lift the action just above the thumb pads / speedo corner
    const portrait = this.viewH > this.viewW * 1.25;
    const offX = portrait ? this.viewW * 0.085 / z : 0;
    const offY = portrait ? this.viewH * 0.075 / z : 0;
    const tx = target.x + target.vx * 0.29 + offX;
    const ty = target.y + target.vy * 0.29 + offY;
    if (opts.snap) {
      this.cam.x = tx; this.cam.y = ty; this.cam.zoom = z; this.cam.shake = 0;
    } else {
      this.cam.x = U.damp(this.cam.x, tx, 4.4, dt);
      this.cam.y = U.damp(this.cam.y, ty, 4.4, dt);
      this.cam.zoom = U.damp(this.cam.zoom, z, 2.5, dt);
      this.cam.shake = U.damp(this.cam.shake, 0, 7, dt);
    }
    this.clampCam();
  };

  View.addShake = function (amount) {
    this.cam.shake = Math.min(16, Math.max(this.cam.shake, amount));
  };

  View.clampCam = function () {
    const W = Track.WORLD_W, H = Track.WORLD_H;
    const hw = this.viewW / 2 / this.cam.zoom, hh = this.viewH / 2 / this.cam.zoom;
    this.cam.x = hw * 2 >= W ? W / 2 : U.clamp(this.cam.x, hw, W - hw);
    this.cam.y = hh * 2 >= H ? H / 2 : U.clamp(this.cam.y, hh, H - hh);
  };

  /* ----------------------------------------------------------------------
     Minimap (220 x 164 logical px)
     ---------------------------------------------------------------------- */
  View.drawMinimap = function (cars, player) {
    const c = this.minimapCtx, dpr = this.dpr, mm = this.mm;
    if (!c || !mm.path) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, 220, 164);
    c.lineJoin = 'round'; c.lineCap = 'round';
    // Track ribbon
    c.strokeStyle = 'rgba(6, 11, 20, 0.9)'; c.lineWidth = mm.roadW + 3.2; c.stroke(mm.path);
    c.strokeStyle = 'rgba(244, 234, 215, 0.16)'; c.lineWidth = mm.roadW; c.stroke(mm.path);
    c.strokeStyle = 'rgba(244, 234, 215, 0.42)'; c.lineWidth = Math.max(1.4, mm.roadW * 0.14); c.stroke(mm.path);
    // subtle centre dashes
    c.save();
    c.strokeStyle = 'rgba(247, 237, 217, 0.30)';
    c.lineWidth = 1;
    c.setLineDash([2, 5]);
    c.stroke(mm.path);
    c.restore();
    // Start/finish tick
    c.save();
    c.translate(mm.start.x, mm.start.y);
    c.rotate(mm.start.angle);
    c.fillStyle = '#f7edd9';
    c.fillRect(-1.3, -(mm.roadW * 0.6), 2.6, mm.roadW * 1.2);
    c.restore();
    // Rival dots
    for (const car of cars) {
      if (car === player) continue;
      const x = car.x * mm.scale + mm.ox, y = car.y * mm.scale + mm.oy;
      c.beginPath(); c.arc(x, y, 3.1, 0, U.TAU);
      c.fillStyle = car.body; c.fill();
      c.lineWidth = 1.4; c.strokeStyle = 'rgba(7, 13, 22, 0.9)'; c.stroke();
    }
    // Player marker
    if (player) {
      const x = player.x * mm.scale + mm.ox, y = player.y * mm.scale + mm.oy;
      c.fillStyle = 'rgba(255, 200, 87, 0.22)';
      c.beginPath(); c.arc(x, y, 9, 0, U.TAU); c.fill();
      c.beginPath(); c.arc(x, y, 4.6, 0, U.TAU);
      c.fillStyle = player.body; c.fill();
      c.lineWidth = 2; c.strokeStyle = '#fff7e6'; c.stroke();
      // heading notch
      c.fillStyle = '#fff7e6';
      c.beginPath();
      c.arc(x + Math.cos(player.angle) * 2.2, y + Math.sin(player.angle) * 2.2, 1.5, 0, U.TAU);
      c.fill();
    }
  };

  /* ----------------------------------------------------------------------
     Speedometer (244 x 170 logical px)
     ---------------------------------------------------------------------- */
  View.drawSpeedo = function (player) {
    const c = this.speedoCtx, dpr = this.dpr;
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, 244, 170);
    const cx = 122, cy = 124, R = 82;
    const start = Math.PI * 5 / 6, sweep = Math.PI * 4 / 3;
    const kmh = player ? Math.max(0, player.vf * KMH) : 0;
    const ratio = U.clamp(kmh / SPEEDO_MAX, 0, 1);
    const boosting = !!(player && player.boosting);

    // Dome panel
    const dome = c.createRadialGradient(cx, cy - 44, 8, cx, cy, 112);
    dome.addColorStop(0, 'rgba(28, 44, 68, 0.94)');
    dome.addColorStop(0.72, 'rgba(13, 22, 37, 0.9)');
    dome.addColorStop(1, 'rgba(8, 14, 26, 0.84)');
    c.fillStyle = dome;
    c.beginPath(); c.arc(cx, cy, 104, 0, U.TAU); c.fill();
    c.strokeStyle = boosting ? 'rgba(255, 176, 92, 0.58)' : 'rgba(247, 237, 217, 0.17)';
    c.lineWidth = 1.6; c.stroke();
    // inner face ring
    c.strokeStyle = 'rgba(247, 237, 217, 0.06)'; c.lineWidth = 1;
    c.beginPath(); c.arc(cx, cy, 70, start + 0.2, start + sweep - 0.2); c.stroke();

    // Base arc
    c.lineCap = 'round';
    c.strokeStyle = 'rgba(247, 237, 217, 0.11)';
    c.lineWidth = 9;
    c.beginPath(); c.arc(cx, cy, R, start, start + sweep); c.stroke();

    // Ticks + labels
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let v = 0; v <= 320; v += 20) {
      const major = v % 80 === 0;
      const a = start + sweep * (v / 320);
      const r1 = R + 8.5, r2 = R + (major ? 15 : 11.5);
      c.strokeStyle = major ? 'rgba(247, 237, 217, 0.62)' : 'rgba(247, 237, 217, 0.24)';
      c.lineWidth = major ? 2 : 1.4;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      c.stroke();
      if (major) {
        c.fillStyle = 'rgba(247, 237, 217, 0.45)';
        c.font = '700 8px Bahnschrift, Arial, sans-serif';
        c.fillText(String(v), cx + Math.cos(a) * (R - 19), cy + Math.sin(a) * (R - 19));
      }
    }

    // Active arc
    if (ratio > 0.004) {
      const end = start + sweep * ratio;
      const grad = c.createLinearGradient(42, 160, 202, 44);
      grad.addColorStop(0, '#62ead9');
      grad.addColorStop(0.55, '#ffc857');
      grad.addColorStop(1, '#ff5c3b');
      c.save();
      c.shadowColor = boosting ? 'rgba(255, 165, 80, 0.85)' : 'rgba(102, 242, 226, 0.45)';
      c.shadowBlur = 14;
      c.strokeStyle = grad;
      c.lineWidth = 9;
      c.lineCap = 'round';
      c.beginPath(); c.arc(cx, cy, R, start, end); c.stroke();
      c.restore();
      // Knob at the head of the arc
      const kx = cx + Math.cos(end) * R, ky = cy + Math.sin(end) * R;
      c.fillStyle = '#fff7e8';
      c.beginPath(); c.arc(kx, ky, 4.4, 0, U.TAU); c.fill();
      c.strokeStyle = 'rgba(13, 21, 35, 0.65)'; c.lineWidth = 1.6; c.stroke();
    }

    // Digital speed
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = boosting ? '#ffe0a3' : '#f7edd9';
    if (boosting) { c.save(); c.shadowColor = 'rgba(255, 170, 80, 0.75)'; c.shadowBlur = 16; }
    c.font = 'italic 900 45px Bahnschrift, "Arial Black", sans-serif';
    c.fillText(String(Math.round(kmh)), cx, 101);
    if (boosting) c.restore();

    c.fillStyle = 'rgba(247, 237, 217, 0.58)';
    c.font = '700 9.5px Bahnschrift, Arial, sans-serif';
    if ('letterSpacing' in c) c.letterSpacing = '2.6px';
    c.fillText('KM/H', cx + 1, 127);

    // Gear indicator
    let gearLabel = 'N';
    if (player) {
      if (player.vf < -12) gearLabel = 'R';
      else if (kmh > 3) {
        const thresholds = [0.16, 0.32, 0.48, 0.64, 0.80];
        const r = Math.abs(player.vf) / player.baseMax;
        let g = 1;
        for (const t of thresholds) if (r >= t) g++;
        gearLabel = String(Math.min(6, g + (player.boosting && g < 6 ? 1 : 0)));
      }
    }
    c.fillStyle = boosting ? '#ffc857' : 'rgba(247, 237, 217, 0.42)';
    c.font = '800 9px Bahnschrift, Arial, sans-serif';
    if ('letterSpacing' in c) c.letterSpacing = '2.2px';
    c.fillText('GEAR ' + gearLabel, cx + 1, 146);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
  };

  /* ----------------------------------------------------------------------
     Effects: skid marks, tyre smoke, dust, boost sparks, collision sparks
     ---------------------------------------------------------------------- */
  View.resetFX = function () {
    this.particles.length = 0;
    this.skids.length = 0;
    this.fxTime = 0;
  };

  View._addParticle = function (p) {
    if (this.particles.length >= 560) return;
    p.maxLife = p.life;
    this.particles.push(p);
  };

  View.impactSparks = function (x, y, count, power, tangentX, tangentY) {
    const base = Math.atan2(tangentY || 0, tangentX || 1);
    const cols = ['255,214,120', '255,246,205', '255,160,74'];
    const n = Math.min(26, Math.round(count));
    for (let i = 0; i < n; i++) {
      const a = base + (Math.random() - 0.5) * 3.0;
      const sp = (70 + Math.random() * 250) * (0.55 + power * 0.85);
      this._addParticle({
        type: 'spark', layer: 1, x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 8,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.2 + Math.random() * 0.34, size: 1.4 + Math.random() * 1.5, grow: -1.6, drag: 1.3,
        color: cols[(Math.random() * cols.length) | 0], alpha: 1,
      });
    }
    for (let i = 0; i < Math.min(4, 1 + n / 5); i++) {
      this._addParticle({
        type: 'glow', layer: 1, x, y,
        vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.5) * 90,
        life: 0.18 + Math.random() * 0.16, size: 5 + Math.random() * 5, grow: 18, drag: 2,
        color: '255,196,110', alpha: 0.5,
      });
    }
  };

  View.addSmokePuff = function (x, y, count, alpha) {
    for (let i = 0; i < count; i++) {
      this._addParticle({
        type: 'smoke', layer: 0, x: x + (Math.random() - 0.5) * 12, y: y + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 70, vy: (Math.random() - 0.5) * 70 - 12,
        life: 0.4 + Math.random() * 0.45, size: 4 + Math.random() * 4, grow: 22 + Math.random() * 12, drag: 1.7,
        color: '240,235,225', alpha: alpha || 0.26,
      });
    }
  };

  View.updateFX = function (dt, cars, active) {
    this.fxTime += dt;
    if (cars) {
      for (const car of cars) {
        if (!car._fx) car._fx = { smoke: 0, boost: 0, alt: 0, wheels: null };
        const fx = car._fx;
        const cos = Math.cos(car.angle), sin = Math.sin(car.angle);
        const rx = -sin, ry = cos;

        if (active) {
          // Drift smoke from the rear tyres
          if (car.drifting && !car.offroad && Math.abs(car.vf) > 100) {
            fx.smoke += dt * (9 + car.driftAmount * 34);
            let guard = 0;
            while (fx.smoke >= 1 && guard++ < 4) {
              fx.smoke -= 1; fx.alt++;
              const side = (fx.alt % 2 === 0) ? 1 : -1;
              const px = car.x - cos * 16 + rx * side * 10 + (Math.random() - 0.5) * 6;
              const py = car.y - sin * 16 + ry * side * 10 + (Math.random() - 0.5) * 6;
              this._addParticle({
                type: 'smoke', layer: 0, x: px, y: py,
                vx: car.vx * 0.12 - cos * (24 + Math.random() * 36) + rx * side * (10 + Math.random() * 20),
                vy: car.vy * 0.12 - sin * (24 + Math.random() * 36) + ry * side * (10 + Math.random() * 20),
                life: 0.5 + Math.random() * 0.45, size: 3 + Math.random() * 3, grow: 22 + Math.random() * 16,
                drag: 1.5, color: '246,239,227', alpha: 0.26 + car.driftAmount * 0.14,
              });
            }
          } else { fx.smoke = 0; }

          // Off-road dust / grass
          if (car.offroad && Math.abs(car.vf) > 35) {
            car.dustTimer = Math.min(car.dustTimer, 6);
            let guard = 0;
            while (car.dustTimer >= 1 && guard++ < 3) {
              car.dustTimer -= 1; fx.alt++;
              const side = (fx.alt % 2 === 0) ? 1 : -1;
              const px = car.x - cos * (13 + Math.random() * 8) + rx * side * (6 + Math.random() * 6);
              const py = car.y - sin * (13 + Math.random() * 8) + ry * side * (6 + Math.random() * 6);
              const cols = ['208,186,144', '194,170,126', '122,128,92'];
              this._addParticle({
                type: 'dust', layer: 0, x: px, y: py,
                vx: car.vx * 0.1 - cos * (18 + Math.random() * 26) + (Math.random() - 0.5) * 30,
                vy: car.vy * 0.1 - sin * (18 + Math.random() * 26) + (Math.random() - 0.5) * 30,
                life: 0.5 + Math.random() * 0.45, size: 3.5 + Math.random() * 3.5, grow: 20 + Math.random() * 14,
                drag: 1.8, color: cols[(Math.random() * cols.length) | 0], alpha: 0.32,
              });
            }
          }

          // Nitro sparks trailing from the exhausts
          if (car.boosting) {
            fx.boost += dt * 52;
            let guard = 0;
            while (fx.boost >= 1 && guard++ < 4) {
              fx.boost -= 1;
              const side = Math.random() < 0.5 ? -1 : 1;
              const px = car.x - cos * 26 + rx * side * 4.8 + (Math.random() - 0.5) * 2;
              const py = car.y - sin * 26 + ry * side * 4.8 + (Math.random() - 0.5) * 2;
              this._addParticle({
                type: 'glow', layer: 1, x: px, y: py,
                vx: car.vx * 0.22 - cos * (85 + Math.random() * 100) + (Math.random() - 0.5) * 35,
                vy: car.vy * 0.22 - sin * (85 + Math.random() * 100) + (Math.random() - 0.5) * 35,
                life: 0.18 + Math.random() * 0.24, size: 2.2 + Math.random() * 1.9, grow: -3.5, drag: 2.0,
                color: Math.random() < 0.5 ? '120,238,255' : '255,195,110', alpha: 0.7,
              });
            }
          } else { fx.boost = 0; }
        }

        // Skid marks from rear tyres
        const wheels = [[-14.8, -10.1], [-14.8, 10.1]];
        const marking = active && !car.offroad && ((car.drifting && Math.abs(car.vf) > 85) || (car.braking && Math.abs(car.vf) > 270));
        const markAlpha = car.drifting ? 0.10 + car.driftAmount * 0.24 : 0.09;
        if (!fx.wheels) fx.wheels = [null, null];
        for (let w = 0; w < 2; w++) {
          const lx = wheels[w][0], ly = wheels[w][1];
          const wx = car.x + cos * lx + rx * ly, wy = car.y + sin * lx + ry * ly;
          const prev = fx.wheels[w];
          if (marking && prev) {
            const dx = wx - prev.x, dy = wy - prev.y, d2 = dx * dx + dy * dy;
            if (d2 > 0.12) {
              if (d2 < 900) {
                if (this.skids.length > 1500) this.skids.splice(0, 120);
                this.skids.push({ x1: prev.x, y1: prev.y, x2: wx, y2: wy, w: 3.8, a: markAlpha });
              }
              fx.wheels[w] = { x: wx, y: wy };
            }
          } else {
            fx.wheels[w] = { x: wx, y: wy };
          }
        }
      }
    }

    // Integrate particles
    const ps = this.particles;
    let n = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const d = Math.exp(-(p.drag || 0) * dt);
      p.vx *= d; p.vy *= d;
      if (p.type === 'spark') p.vy += 260 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.size = Math.max(0.2, p.size + (p.grow || 0) * dt);
      ps[n++] = p;
    }
    ps.length = n;
  };

  View._drawSkids = function (ctx) {
    const sk = this.skids;
    if (!sk.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < sk.length; i++) {
      const s = sk[i];
      ctx.strokeStyle = 'rgba(10,11,16,' + s.a.toFixed(3) + ')';
      ctx.lineWidth = s.w;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.restore();
  };

  View._drawParticles = function (ctx, layer) {
    const ps = this.particles;
    if (!ps.length) return;
    ctx.save();
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.layer !== layer) continue;
      const lf = U.clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (p.type === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = lf;
        ctx.strokeStyle = 'rgb(' + p.color + ')';
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.022, p.y - p.vy * 0.022);
        ctx.stroke();
      } else if (p.type === 'glow') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(' + p.color + ',' + (p.alpha * lf).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, U.TAU); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(' + p.color + ',' + (p.alpha * lf).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, U.TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  };

  /* ----------------------------------------------------------------------
     Frame renderer
     ---------------------------------------------------------------------- */
  View.render = function (game) {
    const ctx = this.ctx, cam = this.cam, dpr = this.dpr, W = this.viewW, H = this.viewH;
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#13211b';
    ctx.fillRect(0, 0, W, H);

    let shx = 0, shy = 0;
    if (cam.shake > 0.08) { shx = (Math.random() * 2 - 1) * cam.shake; shy = (Math.random() * 2 - 1) * cam.shake; }
    ctx.save();
    ctx.translate(W / 2 + shx, H / 2 + shy);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // Static world map (only the visible sub-rectangle is blitted)
    const hw = W / 2 / cam.zoom + 6, hh = H / 2 / cam.zoom + 6;
    const map = Track.mapCanvas, ms = Track.MAP_SCALE;
    if (map) {
      const sx = Math.max(0, Math.floor((cam.x - hw) * ms));
      const sy = Math.max(0, Math.floor((cam.y - hh) * ms));
      const ex = Math.min(map.width, Math.ceil((cam.x + hw) * ms));
      const ey = Math.min(map.height, Math.ceil((cam.y + hh) * ms));
      if (ex > sx && ey > sy) {
        ctx.drawImage(map, sx, sy, ex - sx, ey - sy, sx / ms, sy / ms, (ex - sx) / ms, (ey - sy) / ms);
      }
    }

    this._drawSkids(ctx);
    this._drawParticles(ctx, 0);

    const cars = game.cars || [];
    if (cars.length) {
      const sorted = cars.slice().sort((a, b) => a.y - b.y);
      for (const car of sorted) Car.draw(ctx, car, this.fxTime);
    }
    this._drawParticles(ctx, 1);
    ctx.restore();

    if (game.mode !== 'menu') {
      // Soft screen vignette
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.76);
      vg.addColorStop(0, 'rgba(4,9,14,0)');
      vg.addColorStop(1, 'rgba(4,9,14,0.46)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      // HUD canvases
      this.drawMinimap(cars, game.player);
      this.drawSpeedo(game.player);
    }
  };

  window.Racer = window.Racer || {};
  window.Racer.View = View;
})();
