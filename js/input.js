/* Keyboard, touch and gamepad input */
(function () {
  'use strict';

  class InputManager {
    constructor() {
      this.keys = new Set();
      this.touch = { left: 0, right: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0 };
      this.touchCounts = {};
      this.pad = { steer: 0, throttle: 0, brake: 0, handbrake: 0, boost: 0, connected: false };
      this.isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
      this._bindKeyboard();
      this._bindTouch();
    }

    _bindKeyboard() {
      const block = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
      window.addEventListener('keydown', (e) => {
        if (block.has(e.code)) {
          // Don't swallow keys while typing in inputs (none in this game, but safe)
          const tag = (e.target && e.target.tagName) || '';
          if (tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
        }
        this.keys.add(e.code);
      });
      window.addEventListener('keyup', (e) => {
        this.keys.delete(e.code);
      });
      window.addEventListener('blur', () => this.clear());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
    }

    _bindTouch() {
      const buttons = document.querySelectorAll('[data-control]');
      buttons.forEach((btn) => {
        const ctrl = btn.getAttribute('data-control');
        const down = (e) => {
          e.preventDefault();
          if (e.pointerId !== undefined && btn.setPointerCapture) {
            try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
          }
          this.touchCounts[ctrl] = (this.touchCounts[ctrl] || 0) + 1;
          this.touch[ctrl] = 1;
          btn.classList.add('pressed');
          this.isTouch = true;
        };
        const up = (e) => {
          if (e) e.preventDefault();
          const cur = Math.max(0, (this.touchCounts[ctrl] || 1) - 1);
          this.touchCounts[ctrl] = cur;
          if (cur === 0) {
            this.touch[ctrl] = 0;
            btn.classList.remove('pressed');
          }
        };
        btn.addEventListener('pointerdown', down);
        btn.addEventListener('pointerup', up);
        btn.addEventListener('pointercancel', up);
        btn.addEventListener('lostpointercapture', up);
        btn.addEventListener('contextmenu', (e) => e.preventDefault());
      });
      // Any touch anywhere marks the device as touch-capable
      window.addEventListener('touchstart', () => {
        if (!this.isTouch) this.isTouch = true;
      }, { passive: true });
    }

    clear() {
      this.keys.clear();
      for (const k in this.touch) this.touch[k] = 0;
      this.touchCounts = {};
      document.querySelectorAll('.touch-btn.pressed').forEach(b => b.classList.remove('pressed'));
    }

    _pollGamepad() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let gp = null;
      for (const p of pads) { if (p && p.connected) { gp = p; break; } }
      if (!gp) {
        this.pad.connected = false;
        this.pad.steer = this.pad.throttle = this.pad.brake = this.pad.handbrake = this.pad.boost = 0;
        return;
      }
      this.pad.connected = true;
      const ax = gp.axes[0] || 0;
      this.pad.steer = Math.abs(ax) < 0.14 ? 0 : (ax - Math.sign(ax) * 0.14) / 0.86;
      const b = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
      this.pad.throttle = b(7);
      this.pad.brake = b(6);
      this.pad.handbrake = (b(0) > 0.5 || b(1) > 0.5) ? 1 : 0;
      this.pad.boost = (b(2) > 0.5 || b(5) > 0.5) ? 1 : 0;
    }

    getState() {
      this._pollGamepad();
      const k = this.keys;
      const left = (k.has('ArrowLeft') || k.has('KeyA')) ? 1 : 0;
      const right = (k.has('ArrowRight') || k.has('KeyD')) ? 1 : 0;
      const up = (k.has('ArrowUp') || k.has('KeyW')) ? 1 : 0;
      const down = (k.has('ArrowDown') || k.has('KeyS')) ? 1 : 0;
      const pad = this.pad;
      let steer = (right - left) + this.touch.right - this.touch.left;
      if (Math.abs(pad.steer) > Math.abs(steer)) steer = pad.steer;
      const throttle = Math.max(up, this.touch.throttle, pad.throttle);
      const brake = Math.max(down, this.touch.brake, pad.brake);
      const handbrake = !!(k.has('Space') || this.touch.handbrake || pad.handbrake);
      const boost = !!(k.has('ShiftLeft') || k.has('ShiftRight') || this.touch.boost || pad.boost);
      return {
        throttle: throttle > 0 ? 1 : 0,
        brake: brake > 0 ? 1 : 0,
        steer: Math.max(-1, Math.min(1, steer)),
        handbrake,
        boost,
      };
    }
  }

  window.Racer = window.Racer || {};
  window.Racer.Input = new InputManager();
})();
