/* Shared utilities and constants for APEX CIRCUIT */
(function () {
  'use strict';

  const U = {
    TAU: Math.PI * 2,

    clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; },
    lerp(a, b, t) { return a + (b - a) * t; },
    invLerp(a, b, v) { return (v - a) / (b - a); },
    smoothstep(t) { t = U.clamp(t, 0, 1); return t * t * (3 - 2 * t); },
    damp(a, b, lambda, dt) { return U.lerp(a, b, 1 - Math.exp(-lambda * dt)); },

    // Wrap an angle to [-PI, PI]
    wrapAngle(a) {
      a = (a + Math.PI) % U.TAU;
      if (a < 0) a += U.TAU;
      return a - Math.PI;
    },
    // Difference b - a wrapped to [-PI, PI]
    angleDiff(a, b) { return U.wrapAngle(b - a); },
    angleLerp(a, b, t) { return a + U.angleDiff(a, b) * t; },

    dist(x1, y1, x2, y2) { return Math.hypot(x2 - x1, y2 - y1); },
    dist2(x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; },

    mod(n, m) { return ((n % m) + m) % m; },

    formatTime(sec) {
      if (sec == null || !isFinite(sec) || sec < 0) return '--:--.--';
      const total = Math.floor(sec * 100 + 0.0001);
      const cs = total % 100;
      const s = Math.floor(total / 100) % 60;
      const m = Math.floor(total / 6000);
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
    },
    formatGap(sec) {
      if (sec == null || !isFinite(sec)) return '--';
      if (sec <= 0) return '—';
      return '+' + sec.toFixed(1) + 's';
    },
    ordinal(n) {
      const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
      return n + (s[(v - 20) % 10] || s[v] || s[0]);
    },

    // Deterministic RNG (mulberry32)
    rng(seed) {
      let a = seed >>> 0;
      return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },

    // Rounded rectangle path on a 2D context
    roundRect(ctx, x, y, w, h, r) {
      const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    },

    hexToRgb(hex) {
      const h = hex.replace('#', '');
      const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
      const num = parseInt(v, 16);
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    },
    rgba(hex, a) {
      const c = U.hexToRgb(hex);
      return `rgba(${c.r},${c.g},${c.b},${a})`;
    },
    shade(hex, amt) { // amt -1..1
      const c = U.hexToRgb(hex);
      const f = amt < 0 ? 0 : 255, p = Math.abs(amt);
      const r = Math.round(U.lerp(c.r, f, p)), g = Math.round(U.lerp(c.g, f, p)), b = Math.round(U.lerp(c.b, f, p));
      return `rgb(${r},${g},${b})`;
    },
    mix(hexA, hexB, t) {
      const a = U.hexToRgb(hexA), b = U.hexToRgb(hexB);
      return `rgb(${Math.round(U.lerp(a.r, b.r, t))},${Math.round(U.lerp(a.g, b.g, t))},${Math.round(U.lerp(a.b, b.b, t))})`;
    },
    hexMix(hexA, hexB, t) {
      const a = U.hexToRgb(hexA), b = U.hexToRgb(hexB);
      const h = v => Math.round(v).toString(16).padStart(2, '0');
      return '#' + h(U.lerp(a.r, b.r, t)) + h(U.lerp(a.g, b.g, t)) + h(U.lerp(a.b, b.b, t));
    },
  };

  window.Racer = window.Racer || {};
  window.Racer.U = U;
})();
