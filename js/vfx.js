/**
 * High-Performance VFX Engine for Classic Klondike Solitaire.
 * Implements klondike_solitaire_ingame_vfx_feedback_spec.md:
 *  - SharedEmitter (64-particle pre-allocated pool, 1.35x burst on A & K)
 *  - ParabolicCardBatchRenderer (150ms launch interval, e=0.75 bounce, tap-anywhere skip, error fallback)
 *  - Oscillating ×2 / ×3 / ×5 Pendulum Multiplier Wheel
 *  - Ambient Sakura Petals (low-overhead animated theme overlay)
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;

  class SharedParticleEmitter {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.poolSize = 64;
      this.pool = Array.from({ length: this.poolSize }, () => ({
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        size: 4, life: 0, maxLife: 420,
        color: '#FFD54F', shape: 'star', rot: 0, vrot: 0,
      }));
      this.cursor = 0;
      this.rafId = null;
      this.lastTs = 0;
    }

    resize() {
      if (!this.canvas || !this.canvas.parentElement) return;
      const r = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(1, Math.round(r.width * dpr));
      this.canvas.height = Math.max(1, Math.round(r.height * dpr));
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    burst(x, y, options = {}) {
      if (!this.ctx) return;
      this.resize();
      const isMilestone = !!options.isMilestone; // A or K gets 1.35x scale
      const count = options.count || (isMilestone ? 14 : 10);
      const colors = options.colors || ['#FFD54F', '#FFF3B0', '#FFFFFF', '#34D399'];
      const scale = isMilestone ? 1.35 : 1.0;

      for (let i = 0; i < count; i++) {
        const p = this.pool[this.cursor];
        this.cursor = (this.cursor + 1) % this.poolSize;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const speed = (75 + Math.random() * 115) * scale;
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 24;
        p.size = (3.5 + Math.random() * 4.5) * scale;
        p.life = 0;
        p.maxLife = 360 + Math.random() * 160;
        p.color = colors[i % colors.length];
        p.shape = i % 2 === 0 ? 'star' : 'circle';
        p.rot = Math.random() * Math.PI * 2;
        p.vrot = (Math.random() - 0.5) * 8;
      }
      if (!this.rafId) {
        this.lastTs = performance.now();
        this.rafId = requestAnimationFrame((ts) => this._tick(ts));
      }
    }

    _drawStar(ctx, x, y, r, rot) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.lineTo(Math.cos(a + Math.PI / 4) * r * 0.38, Math.sin(a + Math.PI / 4) * r * 0.38);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _tick(ts) {
      const dt = Math.min(48, ts - this.lastTs);
      this.lastTs = ts;
      const dtSec = dt / 1000;
      const ctx = this.ctx;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.clearRect(0, 0, this.canvas.width / dpr, this.canvas.height / dpr);

      let anyActive = false;
      for (const p of this.pool) {
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }
        anyActive = true;
        p.vy += 260 * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.rot += p.vrot * dtSec;

        const alpha = 1 - p.life / p.maxLife;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = p.color;
        if (p.shape === 'star') {
          this._drawStar(ctx, p.x, p.y, p.size, p.rot);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      if (anyActive) {
        this.rafId = requestAnimationFrame((nextTs) => this._tick(nextTs));
      } else {
        this.rafId = null;
      }
    }
  }

  /**
   * Classic Klondike Parabolic Cascade Waterfall Renderer (VFX Spec 5.1)
   *  - 150ms staggered card launch (K -> A alternating 4 foundations)
   *  - e = 0.75 bottom bounce restitution with persistent card trail stamps
   *  - Click/tap anywhere skips cleanly into Victory Settlement
   *  - Built-in error fallback (_skipAnimationOnError)
   */
  class ParabolicCardBatchRenderer {
    constructor(canvas, skipHintEl) {
      this.canvas = canvas;
      this.skipHintEl = skipHintEl;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.running = false;
      this.rafId = null;
      this.onFinish = null;
      this.queue = [];
      this.activeCards = [];
      this.lastLaunchTs = 0;
      this.lastTickTs = 0;
      this.startTs = 0;
      this.cardW = 54;
      this.cardH = 81;
      this.width = 375;
      this.height = 812;
      this._boundSkip = () => this.skip();
    }

    start(foundationRects, foundationsData, cardW, cardH, onFinish) {
      if (!this.canvas || !this.ctx) {
        if (onFinish) onFinish();
        return;
      }
      try {
        const host = this.canvas.parentElement;
        const rect = host.getBoundingClientRect();
        this.width = Math.max(300, rect.width);
        this.height = Math.max(500, rect.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ctx.clearRect(0, 0, this.width, this.height);

        this.cardW = cardW || 48;
        this.cardH = cardH || 72;
        this.onFinish = onFinish;
        this.activeCards = [];
        this.queue = [];

        // Build launch queue K -> A alternating across the 4 foundation slots
        for (let rankIdx = 12; rankIdx >= 0; rankIdx--) {
          for (let f = 0; f < 4; f++) {
            const pile = foundationsData[f] || [];
            const card = pile[rankIdx] || {
              label: ['A','2','3','4','5','6','7','8','9','10','J','Q','K'][rankIdx],
              symbol: ['♥','♣','♦','♠'][f],
              color: f % 2 === 0 ? 'red' : 'black',
            };
            const fRect = foundationRects[f] || { x: 20 + f * 60, y: 70 };
            this.queue.push({ card, x: fRect.x, y: fRect.y });
          }
        }

        this.running = true;
        this.canvas.classList.add('is-active');
        if (this.skipHintEl) this.skipHintEl.classList.add('is-visible');
        this.canvas.addEventListener('pointerdown', this._boundSkip, { once: true });

        const now = performance.now();
        this.startTs = now;
        this.lastLaunchTs = now - CFG.CASCADE_INTERVAL_MS;
        this.lastTickTs = now;
        this.rafId = requestAnimationFrame((ts) => this._tick(ts));
      } catch (_) {
        this._skipAnimationOnError();
      }
    }

    _skipAnimationOnError() {
      this.stop(true);
    }

    skip() {
      this.stop(true);
    }

    stop(invokeCallback = false) {
      const cb = this.onFinish;
      this.running = false;
      this.onFinish = null;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.canvas) {
        this.canvas.removeEventListener('pointerdown', this._boundSkip);
        this.canvas.classList.remove('is-active');
      }
      if (this.skipHintEl) this.skipHintEl.classList.remove('is-visible');
      if (invokeCallback && typeof cb === 'function') {
        cb();
      }
    }

    _launchOne() {
      const item = this.queue.shift();
      if (!item) return;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const vx = dir * (135 + Math.random() * 185);
      const vy = -(95 + Math.random() * 175);
      this.activeCards.push({
        card: item.card,
        x: item.x,
        y: item.y,
        vx,
        vy,
      });
    }

    _drawCardStamp(ctx, c) {
      const x = c.x;
      const y = c.y;
      const w = this.cardW;
      const h = this.cardH;
      const r = Math.max(4, w * 0.0625);

      ctx.save();
      // Rounded card body (#EDEDED anti-glare paper)
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = '#EDEDED';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#B9B9B9';
      ctx.stroke();

      const ink = c.card.color === 'red' ? '#D70C17' : '#0A0A0A';
      ctx.fillStyle = ink;
      ctx.font = `700 ${Math.round(w * 0.28)}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(c.card.label, x + 4, y + 3);
      ctx.font = `${Math.round(w * 0.24)}px system-ui, sans-serif`;
      ctx.fillText(c.card.symbol, x + w - Math.round(w * 0.30), y + 4);

      ctx.font = `${Math.round(w * 0.52)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.card.symbol, x + w / 2, y + h * 0.58);
      ctx.restore();
    }

    _tick(ts) {
      if (!this.running) return;
      try {
        const dt = Math.min(34, ts - this.lastTickTs) / 1000;
        this.lastTickTs = ts;

        // 150ms launch cadence (VFX Spec 5.1)
        if (this.queue.length > 0 && ts - this.lastLaunchTs >= CFG.CASCADE_INTERVAL_MS) {
          this._launchOne();
          this.lastLaunchTs = ts;
        }

        const g = 1150;
        const floorY = this.height - this.cardH;
        const rest = CFG.CASCADE_RESTITUTION; // 0.75

        for (let i = this.activeCards.length - 1; i >= 0; i--) {
          const c = this.activeCards[i];
          c.vy += g * dt;
          c.x += c.vx * dt;
          c.y += c.vy * dt;

          if (c.y >= floorY) {
            c.y = floorY;
            c.vy = -Math.abs(c.vy) * rest;
            if (Math.abs(c.vy) < 40) c.vy = -120;
          }

          this._drawCardStamp(this.ctx, c);

          if (c.x < -this.cardW - 20 || c.x > this.width + 20) {
            this.activeCards.splice(i, 1);
          }
        }

        // Auto-finish after all cards exit or 7.5s max showcase
        if ((this.queue.length === 0 && this.activeCards.length === 0) || ts - this.startTs > 7500) {
          this.stop(true);
          return;
        }

        this.rafId = requestAnimationFrame((nextTs) => this._tick(nextTs));
      } catch (_) {
        this._skipAnimationOnError();
      }
    }
  }

  /**
   * Oscillating Pendulum Multiplier Wheel (×2 / ×3 / ×5)
   * Spec Section 4.4 & VFX 5.2: slide_speed = 1 smooth sinusoidal oscillation
   */
  class MultiplierWheelController {
    constructor(pointerEl, labelEl) {
      this.pointerEl = pointerEl;
      this.labelEl = labelEl;
      this.running = false;
      this.rafId = null;
      this.startTs = 0;
      this.pos = 0.5;
      this.currentMult = 5;
      this.baseCoins = 10;
    }

    start(baseCoins) {
      this.baseCoins = baseCoins || 10;
      this.running = true;
      this.startTs = performance.now();
      const tick = (ts) => {
        if (!this.running) return;
        const t = (ts - this.startTs) / 1000;
        // Smooth pendulum oscillation (slide_speed = 1 -> ~2.4 rad/s)
        this.pos = 0.5 + 0.48 * Math.sin(t * 2.45);
        this.currentMult = this._zoneFor(this.pos).mult;
        if (this.pointerEl) {
          this.pointerEl.style.left = `${(this.pos * 100).toFixed(2)}%`;
        }
        if (this.labelEl) {
          this.labelEl.textContent = `看视频 ×${this.currentMult} 领取 (+${this.baseCoins * this.currentMult} 金币)`;
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    _zoneFor(p) {
      for (const z of CFG.WHEEL_ZONES) {
        if (p >= z.min && p <= z.max) return z;
      }
      return CFG.WHEEL_ZONES[2];
    }

    freeze() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      return {
        mult: this.currentMult,
        coins: this.baseCoins * this.currentMult,
        pos: this.pos,
      };
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }
  }

  window.SolitaireApp.VFX = {
    SharedParticleEmitter,
    ParabolicCardBatchRenderer,
    MultiplierWheelController,
  };
})();
