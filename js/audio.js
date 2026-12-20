/**
 * Zero-BGM 27-Track Polyphonic Web Audio Synthesizer & 80ms Haptics Throttler.
 * Strictly follows klondike_solitaire_ingame_vfx_feedback_spec.md:
 *  - ZERO background music (0 BGM)
 *  - True multi-track concurrency (finish1..finish13 never truncate prior tails)
 *  - 80 ms hardware haptics anti-fatigue throttle with observable telemetry
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const FINISH_FREQS = [
    523.25, // finish1: C5
    587.33, // finish2: D5
    659.25, // finish3: E5
    698.46, // finish4: F5
    783.99, // finish5: G5
    880.00, // finish6: A5
    987.77, // finish7: B5
    1046.50, // finish8: C6
    1174.66, // finish9: D6
    1318.51, // finish10: E6
    1396.91, // finish11: F6
    1567.98, // finish12: G6
    1760.00, // finish13: A6
  ];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.enabled = true;
      this.hasBgm = false; // Hard invariant: ZERO BGM
      this.activeVoices = 0;
      this.playLog = [];
      this._noiseBuf = null;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.72;
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.16;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
        this._noiseBuf = this._createNoiseBuffer(0.6);
      } catch (_) {
        this.ctx = null;
      }
      return this.ctx;
    }

    _createNoiseBuffer(seconds) {
      if (!this.ctx) return null;
      const len = Math.floor(this.ctx.sampleRate * seconds);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buf;
    }

    setEnabled(val) {
      this.enabled = !!val;
    }

    _record(name) {
      this.playLog.push({ name, ts: performance.now() });
      if (this.playLog.length > 80) this.playLog.shift();
    }

    _trackVoice(durSec) {
      this.activeVoices++;
      setTimeout(() => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      }, Math.ceil(durSec * 1000));
    }

    _playTone(freq, startOffset, dur, type, vol, freqEnd) {
      if (!this.ctx || !this.master) return;
      const t = this.ctx.currentTime + startOffset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
      }
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
      this._trackVoice(startOffset + dur);
    }

    _playFilteredNoise(startOffset, dur, filterFreq, q, vol, filterType = 'bandpass') {
      if (!this.ctx || !this.master || !this._noiseBuf) return;
      const t = this.ctx.currentTime + startOffset;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.setValueAtTime(filterFreq, t);
      filt.Q.value = q;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filt);
      filt.connect(gain);
      gain.connect(this.master);
      src.start(t);
      src.stop(t + dur + 0.02);
      this._trackVoice(startOffset + dur);
    }

    play(name) {
      this._record(name);
      if (!this.enabled) return;
      if (!this.init()) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }

      // 13-Step Ascending Scale: finish1 .. finish13 (polyphonic, never truncated!)
      if (name.startsWith('finish')) {
        const idx = Math.max(1, Math.min(13, parseInt(name.slice(6), 10) || 1)) - 1;
        const f = FINISH_FREQS[idx];
        // Warm harp + marimba resonant harmonic stack (natural ~2.0s decay)
        const tail = 1.85 + (idx % 3) * 0.22;
        this._playTone(f, 0, tail, 'triangle', 0.26);
        this._playTone(f * 2, 0, tail * 0.55, 'sine', 0.11);
        this._playTone(f * 3, 0, 0.22, 'sine', 0.045);
        this._playFilteredNoise(0, 0.035, 2400 + idx * 140, 2.2, 0.06);
        return;
      }

      switch (name) {
        case 'shuffle':
          // 1175ms layered tactile card riffle
          for (let i = 0; i < 14; i++) {
            const off = i * 0.068 + (i % 2) * 0.012;
            this._playFilteredNoise(off, 0.055, 1600 + (i % 4) * 320, 1.8, 0.14);
          }
          break;
        case 'card_move':
          // Crisp paper slide & snap (80% priority)
          this._playFilteredNoise(0, 0.085, 1950, 1.5, 0.18);
          this._playTone(260, 0, 0.07, 'triangle', 0.07, 130);
          break;
        case 'card_flip':
          this._playFilteredNoise(0, 0.06, 2600, 1.4, 0.15);
          this._playTone(420, 0, 0.06, 'sine', 0.06, 620);
          break;
        case 'no_move':
          // Low damped thud synced with 6pi/8px sine shake
          this._playTone(155, 0, 0.13, 'triangle', 0.22, 92);
          this._playTone(135, 0.12, 0.15, 'triangle', 0.18, 82);
          break;
        case 'undo':
          // Reverse swoosh back-snap
          this._playFilteredNoise(0, 0.14, 1500, 1.6, 0.14);
          this._playTone(460, 0, 0.16, 'sine', 0.12, 260);
          break;
        case 'hint':
          // Crisp dual crystal chime
          this._playTone(880, 0, 0.45, 'sine', 0.16);
          this._playTone(1318.5, 0.11, 0.65, 'triangle', 0.18);
          break;
        case 'auto_complete':
          // Uplifting arpeggio sweep on capsule press
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
            this._playTone(f, i * 0.065, 0.75, 'triangle', 0.18);
          });
          break;
        case 'won':
          // Grand celebratory major 9th victory fanfare
          [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51, 1567.98].forEach((f, i) => {
            this._playTone(f, i * 0.09, 1.6, 'triangle', 0.22);
            this._playTone(f * 0.5, i * 0.09, 1.4, 'sine', 0.10);
          });
          break;
        case 'audio_complete_page':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
            this._playTone(f, i * 0.07, 0.9, 'triangle', 0.18);
          });
          break;
        case 'audio_levelup':
          [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
            this._playTone(f, i * 0.08, 0.85, 'triangle', 0.22);
          });
          break;
        case 'audio_collect_coins':
          for (let i = 0; i < 6; i++) {
            this._playTone(1480 + i * 160, i * 0.075, 0.28, 'sine', 0.16);
            this._playTone(2960 + i * 160, i * 0.075, 0.14, 'sine', 0.07);
          }
          break;
        case 'audio_progress':
          this._playTone(392, 0, 0.35, 'sine', 0.14, 587.33);
          break;
        case 'daily_crown':
          // Royal stamp + bright crown chime
          this._playTone(180, 0, 0.16, 'triangle', 0.24, 90);
          [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
            this._playTone(f, 0.08 + i * 0.07, 0.8, 'triangle', 0.20);
          });
          break;
        case 'gift_open':
          this._playTone(240, 0, 0.14, 'sine', 0.20, 520);
          [659.25, 880, 1046.5, 1318.5, 1760].forEach((f, i) => {
            this._playTone(f, 0.12 + i * 0.06, 0.75, 'triangle', 0.20);
          });
          break;
        case 'joker_cast':
          [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
            this._playTone(f, i * 0.055, 0.65, 'sine', 0.20);
          });
          break;
        case 'audio_popup_enter':
          // 120ms soft open cue
          this._playTone(340, 0, 0.12, 'sine', 0.12, 540);
          break;
        case 'audio_popup_exit':
          // 120ms crisp close cue
          this._playTone(480, 0, 0.12, 'sine', 0.11, 290);
          break;
        default:
          this._playTone(520, 0, 0.08, 'sine', 0.09);
      }
    }

    playFoundationScale(comboIndex) {
      // 1..13 cyclic ascending scale
      const step = ((Math.max(1, comboIndex) - 1) % 13) + 1;
      this.play(`finish${step}`);
      return `finish${step}`;
    }
  }

  class HapticsController {
    constructor() {
      this.enabled = false; // Default OFF per Spec 4.6 & VFX Spec 7.1
      this.throttleMs = window.SolitaireApp.CONFIG.HAPTIC_THROTTLE_MS || 80;
      this.lastTriggeredAt = 0;
      this.totalFired = 0;
      this.totalThrottled = 0;
      this.lastTier = null;
      this.lastScenario = null;
      this.listeners = [];
    }

    setEnabled(val) {
      this.enabled = !!val;
      this._notify();
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    _notify() {
      this.listeners.forEach((fn) => fn(this.getStatus()));
    }

    trigger(tier = 'selection', scenario = 'ui_tap') {
      if (!this.enabled) return false;
      const now = performance.now();
      if (this.lastTriggeredAt > 0 && now - this.lastTriggeredAt < this.throttleMs) {
        this.totalThrottled++;
        this._notify();
        return false;
      }
      this.lastTriggeredAt = now;
      this.totalFired++;
      this.lastTier = tier;
      this.lastScenario = scenario;

      const pattern = tier === 'heavy' ? [30, 22, 30] : tier === 'light' ? 18 : 10;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(pattern);
        } catch (_) {
          // Ignore unsupported browser permissions
        }
      }
      this._notify();
      return true;
    }

    getStatus() {
      return {
        enabled: this.enabled,
        throttleMs: this.throttleMs,
        totalFired: this.totalFired,
        totalThrottled: this.totalThrottled,
        lastTier: this.lastTier,
        lastScenario: this.lastScenario,
      };
    }
  }

  window.SolitaireApp.sound = new SoundEngine();
  window.SolitaireApp.haptics = new HapticsController();
})();
