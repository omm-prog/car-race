/* Procedural WebAudio: engine, tyres, nitro and UI sounds (no audio files needed) */
(function () {
  'use strict';

  class AudioManager {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.engine = null;
      this.noise = null;
      this.muted = false;
      this.ready = false;
      this._lastGear = -1;
      try { this.muted = localStorage.getItem('apex.muted') === '1'; } catch (e) { /* ignore */ }
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.85;
        this.master.connect(this.ctx.destination);
        this._buildEngine();
        this._buildNoise();
        this.ready = true;
        this.setMuted(this.muted);
      } catch (e) {
        this.ctx = null;
      }
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    setMuted(m) {
      this.muted = !!m;
      try { localStorage.setItem('apex.muted', this.muted ? '1' : '0'); } catch (e) { /* ignore */ }
      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, now, 0.03);
      }
    }

    _buildEngine() {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = 0.0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;
      filter.Q.value = 1.1;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 70;
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 105;
      osc2.detune.value = 9;
      const osc3 = ctx.createOscillator();
      osc3.type = 'square';
      osc3.frequency.value = 35;

      const g1 = ctx.createGain(); g1.gain.value = 0.5;
      const g2 = ctx.createGain(); g2.gain.value = 0.34;
      const g3 = ctx.createGain(); g3.gain.value = 0.14;
      osc1.connect(g1); osc2.connect(g2); osc3.connect(g3);
      g1.connect(filter); g2.connect(filter); g3.connect(filter);
      filter.connect(out); out.connect(this.master);

      osc1.start(); osc2.start(); osc3.start();
      this.engine = { osc1, osc2, osc3, filter, gain: out, last: { ratio: 0, throttle: 0, loader: 0 } };
    }

    _makeNoiseBuffer(seconds) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    }

    _buildNoise() {
      const ctx = this.ctx;
      const buf = this._makeNoiseBuffer(2.0);
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;

      const tireBand = ctx.createBiquadFilter();
      tireBand.type = 'bandpass'; tireBand.frequency.value = 1250; tireBand.Q.value = 0.9;
      const tireGain = ctx.createGain(); tireGain.gain.value = 0;
      src.connect(tireBand); tireBand.connect(tireGain); tireGain.connect(this.master);

      const gravelBand = ctx.createBiquadFilter();
      gravelBand.type = 'bandpass'; gravelBand.frequency.value = 330; gravelBand.Q.value = 0.7;
      const gravelGain = ctx.createGain(); gravelGain.gain.value = 0;
      src.connect(gravelBand); gravelBand.connect(gravelGain); gravelGain.connect(this.master);

      const windBand = ctx.createBiquadFilter();
      windBand.type = 'highpass'; windBand.frequency.value = 1400;
      const windGain = ctx.createGain(); windGain.gain.value = 0;
      src.connect(windBand); windBand.connect(windGain); windGain.connect(this.master);

      src.start();
      this.noise = { tireGain, gravelGain, windGain, tireBand, gravelBand };
    }

    /* Called every frame with the player's car state */
    updateEngine(state) {
      if (!this.ready || !this.engine) return;
      const ctx = this.ctx, now = ctx.currentTime, en = this.engine;
      const active = state.active;
      const ratio = Math.max(0, Math.min(1.08, state.ratio || 0));
      const throttle = state.throttle ? 1 : 0;
      const boost = !!state.boost;
      const drift = Math.max(0, Math.min(1, state.drift || 0));
      const offroad = state.offroad ? 1 : 0;
      const speed = ratio;

      // Simulated gearbox for a raspy, rising/falling engine note
      const bounds = [0, 0.19, 0.37, 0.55, 0.73, 1.0];
      let gear = 0;
      for (let i = 0; i < bounds.length - 1; i++) {
        if (ratio >= bounds[i]) gear = i;
      }
      const lo = bounds[gear], hi = bounds[Math.min(gear + 1, bounds.length - 1)];
      const load = Math.max(0, Math.min(1, (ratio - lo) / (hi - lo || 1)));
      const freq = 52 + gear * 12 + load * 96 + throttle * 14 + (boost ? 26 : 0);
      en.osc1.frequency.setTargetAtTime(freq, now, 0.045);
      en.osc2.frequency.setTargetAtTime(freq * 1.5, now, 0.045);
      en.osc3.frequency.setTargetAtTime(freq * 0.5, now, 0.06);
      en.filter.frequency.setTargetAtTime(360 + throttle * 720 + load * 700 + speed * 500 + (boost ? 600 : 0), now, 0.06);
      const vol = active ? (0.022 + 0.05 * throttle + 0.024 * speed + (boost ? 0.02 : 0)) : 0.0;
      en.gain.gain.setTargetAtTime(vol, now, 0.07);

      const n = this.noise;
      const tireVol = active ? Math.min(0.11, drift * 0.095 + (boost ? 0.02 : 0)) : 0;
      n.tireGain.gain.setTargetAtTime(tireVol, now, 0.06);
      n.tireBand.frequency.setTargetAtTime(1100 + drift * 700, now, 0.1);
      n.gravelGain.gain.setTargetAtTime(active ? offroad * (0.035 + 0.04 * speed) : 0, now, 0.05);
      n.windGain.gain.setTargetAtTime(active ? (speed * 0.014 + (boost ? 0.05 : 0)) : 0, now, 0.09);
    }

    stopEngine() {
      if (!this.ready) return;
      const now = this.ctx.currentTime;
      this.engine.gain.gain.setTargetAtTime(0, now, 0.05);
      this.noise.tireGain.gain.setTargetAtTime(0, now, 0.05);
      this.noise.gravelGain.gain.setTargetAtTime(0, now, 0.05);
      this.noise.windGain.gain.setTargetAtTime(0, now, 0.05);
    }

    tone(freq, dur, type = 'sine', vol = 0.12, when = 0, slideTo = null) {
      if (!this.ready) return;
      const ctx = this.ctx, t = ctx.currentTime + when;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + dur + 0.03);
    }

    click() { this.tone(620, 0.05, 'triangle', 0.06); }
    hover() { this.tone(880, 0.03, 'sine', 0.025); }

    countdown(isGo) {
      if (isGo) {
        this.tone(880, 0.42, 'square', 0.1);
        this.tone(1320, 0.5, 'triangle', 0.11);
      } else {
        this.tone(440, 0.17, 'square', 0.09);
      }
    }

    lap(fastest) {
      this.tone(660, 0.12, 'triangle', 0.09);
      this.tone(fastest ? 990 : 880, 0.2, 'triangle', 0.1, 0.11);
      if (fastest) this.tone(1320, 0.25, 'sine', 0.08, 0.22);
    }

    nitro() {
      if (!this.ready) return;
      this.tone(180, 0.45, 'sawtooth', 0.07, 0, 640);
      this.tone(90, 0.5, 'sine', 0.1, 0, 160);
    }

    collision(strength) {
      if (!this.ready) return;
      const s = Math.max(0.25, Math.min(1, strength));
      const ctx = this.ctx, t = ctx.currentTime;
      // Thump
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.16);
      g.gain.setValueAtTime(0.22 * s, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + 0.25);
      // Noise crunch
      const src = ctx.createBufferSource(); src.buffer = this._makeNoiseBuffer(0.25);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.2 * s, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      src.connect(f); f.connect(ng); ng.connect(this.master);
      src.start(t); src.stop(t + 0.24);
    }

    offroadThud(strength) {
      this.collision(strength * 0.45);
    }

    finish(win) {
      if (!this.ready) return;
      const notes = win ? [523, 659, 784, 1047, 1319] : [392, 494, 587, 784];
      notes.forEach((f, i) => this.tone(f, 0.32, i === notes.length - 1 ? 'sine' : 'triangle', 0.11, i * 0.12));
      if (win) {
        notes.forEach((f, i) => this.tone(f * 2, 0.28, 'sine', 0.04, 0.5 + i * 0.12));
      }
    }
  }

  window.Racer = window.Racer || {};
  window.Racer.Audio = new AudioManager();
})();
