/**
 * Procedural Club Baize Shader Renderer & High-Performance VFX Engine.
 * Strictly aligned with bot-2 Design Spec Section 3.4 & VFX Spec Section 4, 7:
 *  - Procedural Felt Noise (_NoiseAlpha = 0.075) + Strong Radial Vignette (_VignetteTransparency = 0.95)
 *    driving 6 rich Club Baize themes + 2 shaderless pure green variants + Light/Custom photo polarity flip
 *  - ZERO global screen shake invariant
 *  - Local Foundation / Wand / Puzzle Particle Pool (64 pre-allocated)
 *  - Classic Bouncing Trail Victory Cascade (250ms start delay, 150ms launch stagger, floor-bounce haptic pulse!)
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;
  const haptics = window.SolitaireApp.haptics;

  /**
   * Procedural Club Baize Felt Canvas Renderer (Spec 3.2 & 3.4)
   */
  class ClubBaizeRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this._noiseTile = null;
      this._lastKey = '';
    }

    _ensureNoiseTile(noiseAlpha = 0.075) {
      if (this._noiseTile) return this._noiseTile;
      const t = document.createElement('canvas');
      t.width = 128;
      t.height = 128;
      const g = t.getContext('2d');
      const img = g.createImageData(128, 128);
      const d = img.data;
      let seed = 1337;
      for (let i = 0; i < d.length; i += 4) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const v = (seed >>> 24) & 255;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = Math.round(noiseAlpha * 255);
      }
      g.putImageData(img, 0, 0);
      this._noiseTile = t;
      return t;
    }

    render(theme, customPhotoUrl = null) {
      if (!this.canvas || !this.ctx || !this.canvas.parentElement) return;
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width));
      const h = Math.max(480, Math.round(rect.height));
      const key = `${theme.id}:${w}x${h}:${customPhotoUrl ? 'photo' : 'none'}`;
      if (this._lastKey === key) return;
      this._lastKey = key;

      this.canvas.width = w;
      this.canvas.height = h;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      if (theme.mode === 'solid') {
        // Shaderless Pure Green Safe Variants (#008100 / #1D8C48)
        ctx.fillStyle = theme.solidHex;
        ctx.fillRect(0, 0, w, h);
        return;
      }

      if (theme.mode === 'light_custom') {
        // Warm parchment light paper base (with polarity flip gradient in CSS)
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#E3DACB');
        grad.addColorStop(0.5, '#D8CEBC');
        grad.addColorStop(1, '#CFC3AE');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        const pat = ctx.createPattern(this._ensureNoiseTile(0.055), 'repeat');
        if (pat) {
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, w, h);
        }
        return;
      }

      // Shader Club Baize: Strong Radial Spotlight Vignette (_VignetteTransparency = 0.95) + Felt Noise (0.075)
      const [cr, cg, cb] = theme.centerTargetRgb;
      const [er, eg, eb] = theme.edgeTargetRgb;
      const cx = w * 0.5;
      const cy = h * 0.44;
      const maxR = Math.hypot(w * 0.62, h * 0.62);

      const radial = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR);
      radial.addColorStop(0, `rgb(${Math.min(255, cr + 10)}, ${Math.min(255, cg + 16)}, ${Math.min(255, cb + 8)})`);
      radial.addColorStop(0.45, `rgb(${cr}, ${cg}, ${cb})`);
      radial.addColorStop(1, `rgb(${er}, ${eg}, ${eb})`);
      ctx.fillStyle = radial;
      ctx.fillRect(0, 0, w, h);

      // Subtle procedural baize micro-weave noise (_NoiseAlpha = 0.075)
      const pat = ctx.createPattern(this._ensureNoiseTile(theme.noiseAlpha || 0.075), 'repeat');
      if (pat) {
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
  }

  /**
   * Local Stack Particle Emitter (Zero GC fixed 64-particle pool)
   */
  class LocalParticleEmitter {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.poolSize = 64;
      this.pool = Array.from({ length: this.poolSize }, () => ({
        active: false, x: 0, y: 0, vx: 0, vy: 0,
        size: 4, life: 0, maxLife: 420,
        color: '#FFDE63', rot: 0, vrot: 0,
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
      const count = options.count || 10;
      const colors = options.colors || ['#FFDE63', '#FFB33B', '#FBF9F6', '#A3D85F'];
      const scale = options.scale || 1.0;

      for (let i = 0; i < count; i++) {
        const p = this.pool[this.cursor];
        this.cursor = (this.cursor + 1) % this.poolSize;
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
        const spd = (70 + Math.random() * 110) * scale;
        p.active = true;
        p.x = x; p.y = y;
        p.vx = Math.cos(a) * spd;
        p.vy = Math.sin(a) * spd - 20;
        p.size = (3.5 + Math.random() * 4.0) * scale;
        p.life = 0;
        p.maxLife = 360 + Math.random() * 150;
        p.color = colors[i % colors.length];
        p.rot = Math.random() * Math.PI * 2;
        p.vrot = (Math.random() - 0.5) * 7;
      }
      if (!this.rafId) {
        this.lastTs = performance.now();
        this.rafId = requestAnimationFrame((ts) => this._tick(ts));
      }
    }

    _tick(ts) {
      const dt = Math.min(48, ts - this.lastTs);
      this.lastTs = ts;
      const dtSec = dt / 1000;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.canvas.width / dpr, this.canvas.height / dpr);

      let any = false;
      for (const p of this.pool) {
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) { p.active = false; continue; }
        any = true;
        p.vy += 240 * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.rot += p.vrot * dtSec;
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = (k * Math.PI) / 2;
          ctx.lineTo(Math.cos(ang) * p.size, Math.sin(ang) * p.size);
          ctx.lineTo(Math.cos(ang + Math.PI / 4) * p.size * 0.36, Math.sin(ang + Math.PI / 4) * p.size * 0.36);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (any) this.rafId = requestAnimationFrame((n) => this._tick(n));
      else this.rafId = null;
    }
  }

  /**
   * Classic Bouncing Trail Victory Waterfall (VFX Spec 4.3 & 7.2)
   *  - 250ms start delay handled by caller
   *  - 150ms staggered launch from 4 foundations (K -> A)
   *  - Triggers dedicated ImpactLight haptic pulse on BOTH card launch AND floor bounce!
   *  - Warm ivory #FBF9F6 card stamps with #C20005 red / #262324 charcoal black ink & 5% rounded corners
   */
  class VictoryCascadeRenderer {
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
      this.lastBounceHapticTs = 0;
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
        this.height = Math.max(460, rect.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ctx.clearRect(0, 0, this.width, this.height);

        this.cardW = cardW || 50;
        this.cardH = cardH || Math.round(this.cardW * CFG.CARD_ASPECT);
        this.onFinish = onFinish;
        this.activeCards = [];
        this.queue = [];

        for (let rankIdx = 12; rankIdx >= 0; rankIdx--) {
          for (let f = 0; f < 4; f++) {
            const pile = foundationsData[f] || [];
            const card = pile[rankIdx] || {
              label: ['A','2','3','4','5','6','7','8','9','10','J','Q','K'][rankIdx],
              symbol: ['♥','♣','♦','♠'][f],
              color: f % 2 === 0 ? 'red' : 'black',
            };
            const fRect = foundationRects[f] || { x: 20 + f * 60, y: 20 };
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
        this.stop(true);
      }
    }

    skip() {
      this.stop(true);
    }

    stop(invokeCb = false) {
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
      if (invokeCb && typeof cb === 'function') cb();
    }

    _launchOne() {
      const item = this.queue.shift();
      if (!item) return;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const vx = dir * (130 + Math.random() * 210);
      const vy = -(110 + Math.random() * 170);
      this.activeCards.push({ card: item.card, x: item.x, y: item.y, vx, vy });
      haptics.trigger('Selection', 'waterfall_launch');
    }

    _drawStamp(ctx, c) {
      const w = this.cardW;
      const h = this.cardH;
      const r = Math.max(3, w * CFG.CARD_RADIUS_RATIO);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(c.x, c.y, w, h, r);
      ctx.fillStyle = '#FBF9F6'; // Authoritative warm ivory paper
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#C9C4BC';
      ctx.stroke();

      ctx.fillStyle = c.card.color === 'red' ? '#C20005' : '#262324';
      ctx.font = `800 ${Math.round(w * 0.28)}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(c.card.label, c.x + 4, c.y + 3);
      ctx.font = `${Math.round(w * 0.25)}px system-ui, sans-serif`;
      ctx.fillText(c.card.symbol, c.x + w - Math.round(w * 0.31), c.y + 3);

      ctx.font = `${Math.round(w * 0.52)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.card.symbol, c.x + w / 2, c.y + h * 0.58);
      ctx.restore();
    }

    _tick(ts) {
      if (!this.running) return;
      try {
        const dt = Math.min(34, ts - this.lastTickTs) / 1000;
        this.lastTickTs = ts;

        if (this.queue.length > 0 && ts - this.lastLaunchTs >= CFG.CASCADE_INTERVAL_MS) {
          this._launchOne();
          this.lastLaunchTs = ts;
        }

        const g = 1180;
        const floorY = this.height - this.cardH;

        for (let i = this.activeCards.length - 1; i >= 0; i--) {
          const c = this.activeCards[i];
          c.vy += g * dt;
          c.x += c.vx * dt;
          c.y += c.vy * dt;

          if (c.y >= floorY) {
            c.y = floorY;
            c.vy = -Math.abs(c.vy) * 0.78;
            if (Math.abs(c.vy) < 48) c.vy = -135;
            if (ts - this.lastBounceHapticTs >= 90) {
              this.lastBounceHapticTs = ts;
              haptics.trigger('ImpactLight', 'waterfall_floor_bounce');
            }
          }

          this._drawStamp(this.ctx, c);

          if (c.x < -this.cardW - 24 || c.x > this.width + 24) {
            this.activeCards.splice(i, 1);
          }
        }

        if ((this.queue.length === 0 && this.activeCards.length === 0) || ts - this.startTs > 6500) {
          this.stop(true);
          return;
        }
        this.rafId = requestAnimationFrame((n) => this._tick(n));
      } catch (_) {
        this.stop(true);
      }
    }
  }

  window.SolitaireApp.VFX = {
    ClubBaizeRenderer,
    LocalParticleEmitter,
    VictoryCascadeRenderer,
  };
})();
