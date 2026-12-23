/* Cars: specs, arcade physics, racing AI and the top-down car renderer */
(function () {
  'use strict';
  const U = window.Racer.U;
  const KMH = 0.43;
  const SPEEDO_MAX = 320;

  const CAR_OPTIONS = [
    {
      id: 'vortex', name: 'VORTEX', model: 'GT', tag: 'BALANCED · V8', number: '07',
      blurb: 'The all-rounder. Quick on the straights, friendly in the bends.',
      body: '#ff5b3b', accent: '#f7edd9', className: 'GT',
      stats: { speed: 8, accel: 7, grip: 8, handling: 8 },
      maxSpeed: 540, accel: 405, grip: 7.6, steer: 3.05, brake: 730,
    },
    {
      id: 'bandit', name: 'BANDIT', model: '77', tag: 'AGILE · TURBO I4', number: '77',
      blurb: 'Light and telepathic. Carves apexes, gives up a little top end.',
      body: '#2a9d8f', accent: '#ffd166', className: 'TURBO',
      stats: { speed: 7, accel: 8, grip: 9, handling: 9 },
      maxSpeed: 516, accel: 432, grip: 8.4, steer: 3.34, brake: 760,
    },
    {
      id: 'sunfire', name: 'SUNFIRE', model: 'RS', tag: 'TOP SPEED · V12', number: '12',
      blurb: 'A blunt instrument. Monster speed that demands respect in the bends.',
      body: '#ffc857', accent: '#142033', className: 'RS',
      stats: { speed: 10, accel: 6, grip: 6, handling: 6 },
      maxSpeed: 572, accel: 378, grip: 6.85, steer: 2.86, brake: 690,
    },
  ];

  const AI_DRIVERS = [
    { name: 'K. SATO', number: '21', body: '#3f7cff', accent: '#f7edd9', className: 'RSR', skill: 1.0, laneBias: -8, gridSide: -27 },
    { name: 'M. ORTEGA', number: '44', body: '#9b5de5', accent: '#ffc857', className: 'GTX', skill: 0.978, laneBias: 7, gridSide: 27 },
    { name: 'L. NOIR', number: '88', body: '#ff5d8f', accent: '#f7edd9', className: 'EVO', skill: 0.962, laneBias: -5, gridSide: -27 },
    { name: 'J. HOLT', number: '09', body: '#f2eadc', accent: '#ff5b3b', className: 'S', skill: 0.948, laneBias: 9, gridSide: 27 },
    { name: 'A. RIVERA', number: '63', body: '#8ac926', accent: '#142033', className: 'R', skill: 0.935, laneBias: 0, gridSide: -27 },
  ];

  const DIFFICULTY = {
    rookie: { speed: 0.885, accel: 0.92, corner: 0.87, rubberAhead: 0.95, rubberBehind: 1.0 },
    pro: { speed: 0.962, accel: 0.97, corner: 0.965, rubberAhead: 0.975, rubberBehind: 1.028 },
    legend: { speed: 1.012, accel: 1.01, corner: 1.025, rubberAhead: 0.99, rubberBehind: 1.04 },
  };

  const AI_BASE = { maxSpeed: 536, accel: 400, grip: 7.5, steer: 3.02, brake: 725 };

  class Car {
    constructor(opts) {
      this.id = opts.id || 'car';
      this.isPlayer = !!opts.isPlayer;
      this.name = opts.name || 'DRIVER';
      this.number = opts.number || '00';
      this.className = 'GT';
      this.body = opts.body || '#ff5b3b';
      this.accent = opts.accent || '#f7edd9';
      this.spec = opts.spec;

      // Base performance (multipliers let AI scale with difficulty)
      const m = opts.mult || {};
      this.baseMax = this.spec.maxSpeed * (m.speed || 1);
      this.baseAccel = this.spec.accel * (m.accel || 1);
      this.baseGrip = this.spec.grip * (m.grip || 1);
      this.baseSteer = this.spec.steer * (m.steer || 1);
      this.baseBrake = this.spec.brake;
      this.aiCornerMul = opts.aiCornerMul || 1;
      this.rubber = { ahead: 1, behind: 1 };
      this.aiProfile = opts.aiProfile || null;
      this.carLength = 46;
      this.carWidth = 24;

      this.x = 0; this.y = 0; this.angle = 0;
      this.vx = 0; this.vy = 0;
      this.vf = 0; this.vl = 0;
      this.yawRate = 0;
      this.steer = 0;
      this.nitro = 42;
      this.boosting = false;
      this.braking = false;
      this.offroad = false;
      this.drifting = false;
      this.driftAmount = 0;
      this.dustTimer = 0;
      this.lateral = 0;
      this.trackS = 0;
      this.hintIdx = null;
      this.prevS = 0;
      this.totalDist = 0;
      this.lapsDone = 0;
      this.lapTimes = [];
      this.bestLap = null;
      this.lapStartTime = 0;
      this.finished = false;
      this.finishTime = null;
      this.finishOrder = -1;
      this.topSpeedKmh = 0;
      this.driftScore = 0;
      this.wrongWayTime = 0;

      // AI working state
      this.aiLat = 0;
      this.stuckTimer = 0;
      this.recover = 0;
      this.wallHit = null;
      this.events = [];
    }

    placeOnGrid(slot) {
      const p = window.Racer.Track.posAt(slot.s, slot.lateral);
      this.x = p.x; this.y = p.y; this.angle = p.angle;
      this.vx = 0; this.vy = 0; this.vf = 0; this.vl = 0; this.steer = 0; this.yawRate = 0;
      this.lateral = slot.lateral;
      this.hintIdx = null;
      const near = window.Racer.Track.nearest(this.x, this.y, null);
      this.hintIdx = near.i;
      this.prevS = near.s;
      this.totalDist = slot.s;
      this.trackS = near.s;
      this.lapsDone = 0; this.lapTimes = []; this.bestLap = null; this.lapStartTime = 0;
      this.finished = false; this.finishTime = null; this.finishOrder = -1;
      this.nitro = 42; this.boosting = false; this.offroad = false; this.drifting = false;
      this.driftAmount = 0; this.topSpeedKmh = 0; this.driftScore = 0;
      this.wrongWayTime = 0; this.wallHit = null; this.events.length = 0;
      this.aiLat = slot.lateral; this.stuckTimer = 0; this.recover = 0;
      this.aiInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
    }

    get speedKmh() { return Math.abs(this.vf) * KMH; }
    get displayLap() { return Math.min(this.lapsDone + 1, 999); }

    step(dt, input, race) {
      const Track = window.Racer.Track;
      const ROAD_HALF = 78, BARRIER_OFF = 116, WALL_LIMIT = BARRIER_OFF - 11;
      const L = Track.length;
      this.wallHit = null;

      input = input || { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false };
      const throttle = U.clamp(input.throttle || 0, 0, 1);
      const brake = U.clamp(input.brake || 0, 0, 1);
      let steerInput = U.clamp(input.steer || 0, -1, 1);
      const handbrake = !!input.handbrake;

      // Where are we on the ribbon right now?
      let near = Track.nearest(this.x, this.y, this.hintIdx);
      this.hintIdx = near.i;
      this.lateral = near.lateral;
      this.trackS = near.s;
      const wasOffroad = Math.abs(near.lateral) > ROAD_HALF + 4;
      this.offroad = wasOffroad;

      const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
      const fx = cos, fy = sin, rx = -sin, ry = cos;
      let vf = this.vx * fx + this.vy * fy;
      let vl = this.vx * rx + this.vy * ry;

      // Difficulty rubber-banding (AI only)
      let rubber = 1;
      if (!this.isPlayer && race && race.player && race.difficultyCfg) {
        const gap = this.totalDist - race.player.totalDist;
        if (gap > 430) rubber = race.difficultyCfg.rubberAhead;
        else if (gap < -430) rubber = race.difficultyCfg.rubberBehind;
      }
      const maxBase = this.baseMax * rubber;

      // Nitro boost
      const wantBoost = !!input.boost && throttle > 0.1 && this.nitro > 0.5 && vf > 30 && !handbrake;
      if (wantBoost) {
        this.boosting = true;
        this.nitro = Math.max(0, this.nitro - 27 * dt);
        if (this.nitro <= 0.01) this.boosting = false;
      } else {
        this.boosting = false;
      }
      const maxSpeed = maxBase * (this.boosting ? 1.36 : 1.0);

      // ---- Longitudinal forces ----
      const accelMul = this.boosting ? 1.72 : 1.0;
      if (throttle > 0) {
        if (vf < -18) {
          vf += this.baseBrake * throttle * dt;
        } else {
          const fade = 1 - 0.55 * U.clamp(vf / Math.max(1, maxSpeed), 0, 1);
          const offMul = wasOffroad ? 0.66 : 1;
          vf += this.baseAccel * (rubber < 1 ? rubber : 1) * throttle * accelMul * fade * offMul * dt;
        }
      }
      if (brake > 0) {
        if (vf > 8) {
          vf -= this.baseBrake * brake * dt;
          if (vf < 0 && vf > -20) vf = 0;
        } else {
          // Reverse gear
          const revMax = this.baseMax * 0.30;
          if (vf > -revMax) vf -= this.baseAccel * 0.6 * brake * dt;
        }
      }
      // Clamp forward speed to cap
      if (vf > maxSpeed) {
        if (this.boosting || wasOffroad) vf = maxSpeed;
        else vf -= Math.min(vf - maxSpeed, (vf - maxSpeed) * 5 * dt + 24 * dt);
      }
      if (vf < -this.baseMax * 0.32) vf = -this.baseMax * 0.32;

      // Drag & rolling resistance
      let drag = 0.16 + (throttle === 0 && brake === 0 ? 0.34 : 0);
      if (wasOffroad) drag += 1.55;
      if (handbrake) drag += 0.42;
      vf -= vf * drag * dt;
      // gentle coasting stop
      if (throttle === 0 && brake === 0 && Math.abs(vf) < 6) vf = 0;

      // ---- Steering / yaw ----
      this.steer = U.damp(this.steer, steerInput, 11, dt);
      const speedAbs = Math.abs(vf);
      const lowGrip = U.clamp(speedAbs / 85, 0, 1);
      const highTame = 1 - 0.34 * U.clamp(speedAbs / (this.baseMax * 1.25), 0, 1);
      let yawFactor = 1;
      if (handbrake) yawFactor = 1.34;
      if (wasOffroad) yawFactor *= 0.84;
      if (this.boosting) yawFactor *= 0.9;
      const dir = vf >= 0 ? 1 : -1;
      const omega = this.steer * this.baseSteer * lowGrip * highTame * yawFactor * dir;
      this.yawRate = omega;
      if (speedAbs > 8) this.angle += omega * dt;

      // ---- Lateral grip / drift ----
      const slipBefore = Math.abs(vl);
      let gripRate = this.baseGrip;
      if (handbrake) gripRate = 1.28;
      if (wasOffroad) gripRate *= 0.72;
      if (this.boosting) gripRate *= 0.9;
      vl *= Math.exp(-gripRate * dt);
      // Cap extreme lateral velocity
      const latCap = 430;
      if (vl > latCap) vl = latCap; else if (vl < -latCap) vl = -latCap;

      // Recompose world velocity in the pre-rotation basis. Velocity stays put while the
      // chassis yaws; next frame's lateral grip pulls it back in line (or lets it slide on handbrake).
      this.vx = fx * vf + rx * vl;
      this.vy = fy * vf + ry * vl;

      // Integrate position
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      // ---- Track boundary & progress ----
      near = Track.nearest(this.x, this.y, this.hintIdx);
      this.hintIdx = near.i;
      this.lateral = near.lateral;
      this.trackS = near.s;

      const over = Math.abs(near.lateral) - WALL_LIMIT;
      if (over > 0) {
        const sm = near.sample;
        const sign = Math.sign(near.lateral) || 1;
        // push back onto the limit
        this.x -= sm.nx * over * sign;
        this.y -= sm.ny * over * sign;
        // velocity in track frame
        const vn = (this.vx * sm.nx + this.vy * sm.ny) * sign; // outward normal speed
        const vt = this.vx * sm.tx + this.vy * sm.ty;
        if (vn > 0) {
          const newVn = -vn * 0.24;
          const newVt = vt * 0.86;
          this.vx = sm.tx * newVt + sm.nx * (newVn * sign);
          this.vy = sm.ty * newVt + sm.ny * (newVn * sign);
          this.wallHit = { strength: U.clamp(vn / 320, 0.12, 1), vn, x: this.x + sm.nx * sign * 12, y: this.y + sm.ny * sign * 12, nx: sm.nx * sign, ny: sm.ny * sign };
        } else {
          // scrub a little anyway
          this.vx *= 0.96; this.vy *= 0.96;
        }
        this.lateral = sign * WALL_LIMIT;
      }

      // Refresh body-frame speeds after collisions
      const c2 = Math.cos(this.angle), s2 = Math.sin(this.angle);
      this.vf = this.vx * c2 + this.vy * s2;
      this.vl = this.vx * -s2 + this.vy * c2;
      this.offroad = Math.abs(this.lateral) > ROAD_HALF + 4;
      this.braking = brake > 0.15 && this.vf > 10;

      // ---- Drift state, nitro recharge, scoring ----
      const rawSlip = Math.max(slipBefore, Math.abs(this.vl));
      const driftNow = this.offroad ? 0 : U.clamp((rawSlip - 24) / 88, 0, 1);
      this.driftAmount = U.damp(this.driftAmount, driftNow, 10, dt);
      this.drifting = this.driftAmount > 0.16 && Math.abs(this.vf) > 95;
      // Passive trickle + drift charging
      this.nitro = Math.min(100, this.nitro + (0.9 + (this.drifting ? 21 * this.driftAmount : 0)) * dt);
      if (this.drifting) this.driftScore += Math.abs(this.vl) * dt * 0.42;
      this.topSpeedKmh = Math.max(this.topSpeedKmh, Math.abs(this.vf) * KMH);

      // Offroad chunks for FX
      if (this.offroad && Math.abs(this.vf) > 40) this.dustTimer += dt * (4 + Math.abs(this.vf) / 90);
      else this.dustTimer = Math.min(this.dustTimer, 1);

      // ---- Progress & laps ----
      if (race && race.active) {
        let ds = near.s - this.prevS;
        if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
        this.prevS = near.s;
        this.totalDist += ds;

        if (!this.finished) {
          while (this.lapsDone < race.totalLaps && this.totalDist >= (this.lapsDone + 1) * L) {
            this.lapsDone++;
            const lapTime = Math.max(0.01, race.time - this.lapStartTime);
            this.lapStartTime = race.time;
            this.lapTimes.push(lapTime);
            const isBest = this.bestLap === null || lapTime < this.bestLap;
            if (isBest) this.bestLap = lapTime;
            if (this.lapsDone >= race.totalLaps) {
              this.finished = true;
              this.finishTime = race.time;
              this.finishOrder = race.nextFinishOrder++;
              race.events.push({ type: 'finish', car: this, lapTime, isBest });
            } else {
              race.events.push({ type: 'lap', car: this, lap: this.lapsDone, lapTime, isBest });
            }
          }
        }
      }

      // Wrong way detection
      const smp = near.sample;
      const along = this.vx * smp.tx + this.vy * smp.ty;
      if (race && race.active && along < -35 && !this.finished) this.wrongWayTime += dt;
      else this.wrongWayTime = Math.max(0, this.wrongWayTime - dt * 2.5);
    }

    /* ---------------------------------------------------------------
       AI driver: pure-pursuit steering + curvature-based braking
       --------------------------------------------------------------- */
    computeAI(dt, cars, race) {
      const Track = window.Racer.Track;
      const L = Track.length;
      const input = this.aiInput;
      input.throttle = 0; input.brake = 0; input.steer = 0; input.handbrake = false; input.boost = false;
      if (!race || !race.active) return input;

      const s = this.trackS;
      const speed = Math.max(0, this.vf);
      const prof = this.aiProfile || { laneBias: 0 };
      const cfg = race.difficultyCfg || DIFFICULTY.pro;

      // If we already finished, cruise calmly
      if (this.finished) {
        input.throttle = 0.42;
        input.steer = U.clamp(U.angleDiff(this.angle, this._aiTargetAngle(s, 90, 0)), -1, 1) * 1.5;
        return input;
      }

      // 1. Corner speed planning
      const maxBase = this.baseMax * Math.max(1, this.rubberAheadShown || 1);
      const cornerGrip = this.baseSteer * 245 * this.aiCornerMul * cfg.corner;
      let limit = maxBase * 1.02;
      const scanEnd = 200 + speed * 0.55;
      let minCurvAhead = 0;
      for (let d = 12; d <= scanEnd; d += 24) {
        const ss = U.mod(s + d, L);
        const sm = Track.samples[Math.floor(ss / Track.spacing) % Track.N];
        const k = Math.abs(sm.curvature);
        if (d < 300) minCurvAhead = Math.max(minCurvAhead, k);
        if (k < 0.0002) continue;
        let vC = Math.sqrt(cornerGrip / k);
        // Slow slightly more if the corner is tight and very close
        vC *= 0.94;
        const allowed = Math.sqrt(vC * vC + 2 * this.baseBrake * 0.78 * Math.max(0, d - 14));
        if (allowed < limit) limit = allowed;
      }
      if (this.offroad) limit = Math.min(limit, this.baseMax * 0.48);

      // 2. Target lateral position on the racing line + traffic avoidance
      const look = 62 + speed * 0.31 + (prof.lookBias || 0);
      let targetLat = Track.posAt(s + look, 0).raceOffset + (prof.laneBias || 0);
      targetLat = U.clamp(targetLat, -(Track.ROAD_HALF - 24), Track.ROAD_HALF - 24);

      if (!this.recover) {
        const horizon = 120 + speed * 0.28;
        for (const other of cars) {
          if (other === this) continue;
          const ds = other.totalDist - this.totalDist;
          if (ds > 4 && ds < horizon) {
            const olat = other.lateral || 0;
            if (Math.abs(olat - targetLat) < 35) {
              let side = olat >= 0 ? -1 : 1;
              if (Math.abs(olat) < 10) side = (this.lateral <= olat) ? -1 : 1;
              const cand = U.clamp(olat + side * 47, -(Track.ROAD_HALF - 24), Track.ROAD_HALF - 24);
              if (Math.abs(cand - targetLat) < 40) targetLat = cand;
            }
          }
        }
      }
      if (this.offroad || this.recover > 0) targetLat *= 0.35;
      this.aiLat = U.damp(this.aiLat, targetLat, 4.4, dt);

      // 3. Pure pursuit steering
      const target = Track.posAt(s + look, this.aiLat);
      const desired = Math.atan2(target.y - this.y, target.x - this.x);
      const diff = U.angleDiff(this.angle, desired);
      let steer = U.clamp(diff * 2.35 - this.yawRate * 0.06, -1, 1);

      // 4. Throttle / brake
      let throttle = 0, brake = 0, boost = false;
      if (speed > limit * 1.035) {
        brake = 1; throttle = 0;
      } else if (speed > limit * 0.965) {
        throttle = 0.25; brake = 0;
      } else {
        throttle = 1;
        if (speed > limit * 0.9) throttle = 0.65;
      }
      if (Math.abs(diff) > 0.95 && speed > 170) {
        throttle = 0; brake = Math.max(brake, 0.45);
      }
      // Avoid steering-induced understeer off-road
      if (this.offroad) throttle = Math.min(throttle, 0.7);

      // 5. Nitro on straights
      if (this.nitro > 42 && minCurvAhead < 0.0011 && speed > this.baseMax * 0.72 && !this.offroad && !this.recover && Math.abs(diff) < 0.25) {
        boost = true;
      }

      // 6. Stuck / recovery routine
      const absSpeed = Math.abs(this.vf);
      if (this.recover > 0) {
        this.recover -= dt;
        input.throttle = 0; input.brake = 1; input.steer = -U.clamp(diff * 2.2, -1, 1);
        input.boost = false; input.handbrake = false;
        this.aiLat = U.damp(this.aiLat, 0, 8, dt);
        return input;
      }
      if (absSpeed < 24 && throttle > 0.4) this.stuckTimer += dt;
      else this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.8);
      if (this.stuckTimer > 0.95) {
        this.stuckTimer = 0;
        this.recover = 1.0;
        input.throttle = 0; input.brake = 1; input.steer = -U.clamp(diff * 2.2, -1, 1);
        return input;
      }

      input.throttle = throttle;
      input.brake = brake;
      input.steer = steer;
      input.boost = boost;
      return input;
    }

    _aiTargetAngle(s, look, lat) {
      const p = window.Racer.Track.posAt(s + look, lat);
      return Math.atan2(p.y - this.y, p.x - this.x);
    }
  }

  /* ---------------------------------------------------------------
     Top-down car renderer — drawn in local space, facing +X
     --------------------------------------------------------------- */
  function bodyPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(-21, -11.4);
    ctx.lineTo(10, -11.4);
    ctx.quadraticCurveTo(21, -11.2, 23.8, -5.2);
    ctx.quadraticCurveTo(25, 0, 23.8, 5.2);
    ctx.quadraticCurveTo(21, 11.2, 10, 11.4);
    ctx.lineTo(-21, 11.4);
    ctx.quadraticCurveTo(-23.6, 11.4, -23.6, 8.2);
    ctx.lineTo(-23.6, -8.2);
    ctx.quadraticCurveTo(-23.6, -11.4, -21, -11.4);
    ctx.closePath();
  }

  function drawWheel(ctx, x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle || 0);
    ctx.fillStyle = '#0d121a';
    U.roundRect(ctx, -4.6, -2.9, 9.2, 5.8, 2.3);
    ctx.fill();
    ctx.fillStyle = 'rgba(190, 200, 215, 0.28)';
    U.roundRect(ctx, -1.6, -2.1, 3.2, 4.2, 1.2);
    ctx.fill();
    ctx.restore();
  }

  function drawCarSprite(ctx, car, opts) {
    const body = car.body || '#ff5b3b';
    const accent = car.accent || '#f7edd9';
    const steerAngle = (opts && opts.steer != null) ? opts.steer : (car.steer || 0);
    const braking = !!(opts && opts.braking);
    const boosting = !!(opts && opts.boosting);
    const t = (opts && opts.time) || 0;

    // Boost glow + twin exhaust flames
    if (boosting) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const halo = ctx.createRadialGradient(-30, 0, 2, -30, 0, 30);
      halo.addColorStop(0, 'rgba(120, 235, 255, 0.42)');
      halo.addColorStop(0.45, 'rgba(255, 150, 60, 0.22)');
      halo.addColorStop(1, 'rgba(255, 110, 40, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.ellipse(-26, 0, 32, 18, 0, 0, U.TAU); ctx.fill();
      for (let side = -1; side <= 1; side += 2) {
        const y = side * 4.9;
        const flick = 0.72 + 0.28 * Math.sin(t * 53 + side * 2.1);
        const len = (20 + 14 * flick);
        // outer flame (cyan-white)
        let g = ctx.createLinearGradient(-24, y, -24 - len, y);
        g.addColorStop(0, 'rgba(180, 248, 255, 0.95)');
        g.addColorStop(0.4, 'rgba(102, 220, 255, 0.72)');
        g.addColorStop(1, 'rgba(70, 150, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-24, y - 3.4);
        ctx.quadraticCurveTo(-24 - len * 0.55, y - 3.8, -24 - len, y + flick * 1.2);
        ctx.quadraticCurveTo(-24 - len * 0.5, y + 3.8, -24, y + 3.4);
        ctx.closePath(); ctx.fill();
        // hot core
        g = ctx.createLinearGradient(-24, y, -24 - len * 0.65, y);
        g.addColorStop(0, 'rgba(255, 250, 220, 1)');
        g.addColorStop(0.5, 'rgba(255, 190, 90, 0.85)');
        g.addColorStop(1, 'rgba(255, 110, 50, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-24, y - 1.7);
        ctx.lineTo(-24 - len * 0.62, y);
        ctx.lineTo(-24, y + 1.7);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }

    // Tyres
    drawWheel(ctx, 14, -12.05, -steerAngle * 0.46);
    drawWheel(ctx, 14, 12.05, -steerAngle * 0.46);
    drawWheel(ctx, -14.8, -12.25, 0);
    drawWheel(ctx, -14.8, 12.25, 0);

    // Body shell
    const g = ctx.createLinearGradient(0, -12, 0, 12);
    g.addColorStop(0, U.shade(body, 0.23));
    g.addColorStop(0.42, body);
    g.addColorStop(1, U.shade(body, -0.28));
    ctx.fillStyle = g;
    bodyPath(ctx);
    ctx.fill();
    ctx.strokeStyle = 'rgba(7, 12, 20, 0.62)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Racing stripes + panel details clipped to the body
    ctx.save();
    bodyPath(ctx);
    ctx.clip();
    ctx.fillStyle = accent;
    ctx.fillRect(-26, -3.8, 54, 2.2);
    ctx.fillRect(-26, 1.6, 54, 2.2);
    // Top sun glint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(-22, -11.2, 34, 1.4);
    // Bottom side shading
    ctx.fillStyle = 'rgba(4, 8, 16, 0.26)';
    ctx.fillRect(-24, 8.7, 49, 4);
    // Hood vents
    ctx.strokeStyle = 'rgba(7, 12, 20, 0.45)';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(15.5, -7.6); ctx.lineTo(19.8, -6.2); ctx.moveTo(15.5, -5.4); ctx.lineTo(19.2, -4.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15.5, 7.6); ctx.lineTo(19.8, 6.2); ctx.moveTo(15.5, 5.4); ctx.lineTo(19.2, 4.2); ctx.stroke();
    ctx.restore();

    // Front splitter & rear wing
    ctx.fillStyle = '#131a26';
    U.roundRect(ctx, 22.4, -11.2, 3.0, 22.4, 1.5); ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(23.0, -9.6, 1.0, 19.2);
    // Rear wing
    ctx.fillStyle = 'rgba(7, 12, 20, 0.45)';
    U.roundRect(ctx, -25.6, -12.4, 3.2, 24.8, 2.2); ctx.fill();
    ctx.fillStyle = '#1a2130';
    U.roundRect(ctx, -26.4, -12.8, 3.4, 25.6, 2.2); ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-26.4, -12.8, 1.2, 3.6);
    ctx.fillRect(-26.4, 9.2, 1.2, 3.6);

    // Cabin: rear glass
    let glass = ctx.createLinearGradient(-15, 0, -8, 0);
    glass.addColorStop(0, '#162434');
    glass.addColorStop(1, '#2b4661');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(-14.4, -6.4); ctx.lineTo(-8.6, -8.1); ctx.lineTo(-8.6, 8.1); ctx.lineTo(-14.4, 6.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(7, 12, 20, 0.5)'; ctx.lineWidth = 1; ctx.stroke();

    // Roof panel
    const roofG = ctx.createLinearGradient(0, -8.5, 0, 8.5);
    roofG.addColorStop(0, U.shade(body, 0.08));
    roofG.addColorStop(1, U.shade(body, -0.2));
    ctx.fillStyle = roofG;
    U.roundRect(ctx, -9.2, -8.4, 15.4, 16.8, 3.2); ctx.fill();
    ctx.strokeStyle = 'rgba(7, 12, 20, 0.42)'; ctx.lineWidth = 1; ctx.stroke();

    // Front windshield
    glass = ctx.createLinearGradient(6, -8, 14, 8);
    glass.addColorStop(0, '#40678f');
    glass.addColorStop(0.45, '#223b56');
    glass.addColorStop(1, '#16273a');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(6.4, -8.1); ctx.lineTo(13.6, -6.3); ctx.lineTo(14.1, -2.4); ctx.lineTo(14.1, 2.4); ctx.lineTo(13.6, 6.3); ctx.lineTo(6.4, 8.1);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(7, 12, 20, 0.55)'; ctx.lineWidth = 1; ctx.stroke();
    // Windshield sun glint
    ctx.strokeStyle = 'rgba(190, 230, 255, 0.5)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(8.4, -5.8); ctx.lineTo(11.8, -4.8); ctx.stroke();

    // Side mirrors
    ctx.fillStyle = accent;
    U.roundRect(ctx, 7.0, -12.4, 3.2, 2.4, 1); ctx.fill();
    U.roundRect(ctx, 7.0, 10.0, 3.2, 2.4, 1); ctx.fill();

    // Roof roundel + number
    ctx.fillStyle = '#f7edd9';
    ctx.beginPath(); ctx.arc(-1.4, 0, 5.3, 0, U.TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(10, 16, 26, 0.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#132033';
    ctx.font = `italic 900 ${String(car.number || '').length > 1 ? 7.2 : 8.6}px Bahnschrift, "Arial Black", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number || '0'), -1.4, 0.5);

    // Headlights
    ctx.save();
    ctx.shadowColor = 'rgba(255, 236, 170, 0.9)'; ctx.shadowBlur = 6;
    ctx.fillStyle = '#fff4c9';
    U.roundRect(ctx, 20.3, -9.0, 3.1, 3.7, 1.2); ctx.fill();
    U.roundRect(ctx, 20.3, 5.3, 3.1, 3.7, 1.2); ctx.fill();
    ctx.restore();

    // Taillights
    ctx.save();
    if (braking) {
      ctx.shadowColor = 'rgba(255, 60, 45, 0.95)'; ctx.shadowBlur = 10;
      ctx.fillStyle = '#ff4a3a';
    } else {
      ctx.fillStyle = '#a82e26';
    }
    U.roundRect(ctx, -24.1, -9.3, 2.4, 3.9, 1.1); ctx.fill();
    U.roundRect(ctx, -24.1, 5.4, 2.4, 3.9, 1.1); ctx.fill();
    ctx.restore();
    if (braking) {
      ctx.fillStyle = 'rgba(255, 210, 190, 0.85)';
      U.roundRect(ctx, -23.8, -8.6, 1.1, 2.4, 0.5); ctx.fill();
      U.roundRect(ctx, -23.8, 6.2, 1.1, 2.4, 0.5); ctx.fill();
    }

    // Exhaust tips
    ctx.fillStyle = '#0a0d14';
    ctx.beginPath(); ctx.arc(-24.2, -4.9, 1.7, 0, U.TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(-24.2, 4.9, 1.7, 0, U.TAU); ctx.fill();
  }

  function drawCarWorld(ctx, car, time) {
    // Soft directional shadow
    ctx.save();
    ctx.translate(car.x + 7.5, car.y + 9);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(4, 10, 14, 0.36)';
    ctx.beginPath(); ctx.ellipse(0, 0, 27, 14.5, 0, 0, U.TAU); ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    drawCarSprite(ctx, car, { steer: car.steer, braking: car.braking, boosting: car.boosting, time });
    ctx.restore();
  }

  function drawPreview(canvas, option) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    // soft spotlight ring behind car
    const bg = ctx.createRadialGradient(w * 0.52, h * 0.5, 4, w * 0.52, h * 0.5, w * 0.46);
    bg.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    bg.addColorStop(0.55, U.rgba(option.body, 0.10));
    bg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.53, h * 0.52);
    ctx.rotate(-0.46);
    ctx.scale(2.26, 2.26);
    // layered shadow
    ctx.fillStyle = 'rgba(3, 8, 12, 0.25)';
    ctx.beginPath(); ctx.ellipse(5, 6, 29, 16, 0, 0, U.TAU); ctx.fill();
    ctx.fillStyle = 'rgba(3, 8, 12, 0.35)';
    ctx.beginPath(); ctx.ellipse(3, 4, 26, 14, 0, 0, U.TAU); ctx.fill();
    drawCarSprite(ctx, option, { steer: -0.35, braking: false, boosting: false, time: 0 });
    ctx.restore();
  }

  Car.draw = drawCarWorld;
  Car.drawSprite = drawCarSprite;
  Car.drawPreview = drawPreview;

  window.Racer = window.Racer || {};
  window.Racer.Car = Car;
  window.Racer.CAR_OPTIONS = CAR_OPTIONS;
  window.Racer.AI_DRIVERS = AI_DRIVERS;
  window.Racer.DIFFICULTY = DIFFICULTY;
  window.Racer.AI_BASE = AI_BASE;
  window.Racer.KMH = KMH;
  window.Racer.SPEEDO_MAX = SPEEDO_MAX;
})();
