/**
 * Zero-BGM 3-Channel Polyphonic Web Audio Synthesizer & 9-Level Haptics Engine.
 * Strictly aligned with bot-2 VFX & Multi-Sensory Feedback Spec:
 *  - ZERO background music (0 BGM) & ZERO global screen shake
 *  - 3 logical audio channels: Primary SFX, Aux SFX (non-truncating), Deal Loop SFX
 *  - 8-Step Ascending Foundation Harmony (foundation_streak_1..8, fixed pitch 1.0, never dynamic pitch-bent!)
 *  - 5 micro-shuffle slices & card_flip with random micro-pitch [0.65, 1.60]
 *  - Optional 9-Level Haptics System across 18 trigger events (including waterfall floor bounce!)
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  // 8-Step Pre-Composed Ascending Musical Chords (distinct rich triads/intervals, fixed pitch=1.0)
  const FOUNDATION_HARMONIES = [
    [523.25, 659.25],           // Step 1: C5 + E5
    [587.33, 739.99],           // Step 2: D5 + F#5
    [659.25, 783.99],           // Step 3: E5 + G5
    [698.46, 880.00],           // Step 4: F5 + A5
    [783.99, 987.77],           // Step 5: G5 + B5
    [880.00, 1046.50],          // Step 6: A5 + C6
    [987.77, 1174.66],          // Step 7: B5 + D6
    [1046.50, 1318.51, 1567.98],// Step 8: C6 Major Radiant Triad!
  ];

  const HAPTIC_LEVELS = {
    Selection:    { pattern: 8,                  desc: '微选轻触' },
    ImpactLight:  { pattern: 15,                 desc: '轻触脉冲' },
    ImpactMedium: { pattern: 24,                 desc: '中触脉冲' },
    ImpactHeavy:  { pattern: 38,                 desc: '重触冲击' },
    Success:      { pattern: [18, 26, 30],       desc: '成功双振' },
    Warning:      { pattern: [22, 30, 22],       desc: '警示脉冲' },
    Failure:      { pattern: [30, 22, 30, 22],   desc: '失败提示' },
    Long:         { pattern: 100,                desc: '100ms 发牌长振' },
    Custom:       { pattern: [12, 18, 28, 18],   desc: '自定义波形' },
  };

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.channels = { primary: null, aux: null, dealLoop: null };
      this.enabled = true;
      this.hasBgm = false; // Hard invariant: 0 BGM
      this.playLog = [];
      this.lastShufflePitch = 1.0;
      this._noiseBuf = null;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return this.ctx;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.ratio.value = 5;
        comp.connect(this.ctx.destination);

        this.channels.primary = this.ctx.createGain();
        this.channels.primary.gain.value = 0.72;
        this.channels.primary.connect(comp);

        this.channels.aux = this.ctx.createGain();
        this.channels.aux.gain.value = 0.78;
        this.channels.aux.connect(comp);

        this.channels.dealLoop = this.ctx.createGain();
        this.channels.dealLoop.gain.value = 0.65;
        this.channels.dealLoop.connect(comp);

        const len = Math.floor(this.ctx.sampleRate * 0.5);
        this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this._noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch (_) {
        this.ctx = null;
      }
      return this.ctx;
    }

    setEnabled(v) {
      this.enabled = !!v;
    }

    _record(name, channel, pitch = 1.0) {
      this.playLog.push({ name, channel, pitch: Number(pitch.toFixed(2)), ts: performance.now() });
      if (this.playLog.length > 100) this.playLog.shift();
    }

    _randMicroPitch() {
      // Spec VFX 9.2: random micro-pitch in [0.65, 1.60] around 1.0
      return 0.65 + Math.random() * (1.60 - 0.65);
    }

    _tone(ch, freq, offset, dur, type, vol, freqEnd) {
      if (!this.ctx || !this.channels[ch]) return;
      const t = this.ctx.currentTime + offset;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g);
      g.connect(this.channels[ch]);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }

    _noise(ch, offset, dur, freq, q, vol, pitchMult = 1.0) {
      if (!this.ctx || !this.channels[ch] || !this._noiseBuf) return;
      const t = this.ctx.currentTime + offset;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noiseBuf;
      src.playbackRate.value = Math.max(0.5, Math.min(2.0, pitchMult));
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(Math.min(8000, freq * pitchMult), t);
      filt.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.channels[ch]);
      src.start(t);
      src.stop(t + dur + 0.02);
    }

    /**
     * 8-Step Ascending Foundation Harmony (foundation_streak_1..8, fixed pitch=1.0, Aux channel)
     */
    playFoundationHarmony(streakIndex) {
      const step = Math.max(1, Math.min(8, ((Math.max(1, streakIndex) - 1) % 8) + 1));
      const cueName = `foundation_streak_${step}`;
      this._record(cueName, 'aux', 1.0);
      if (!this.enabled || !this.init()) return cueName;

      const chord = FOUNDATION_HARMONIES[step - 1];
      chord.forEach((f, idx) => {
        this._tone('aux', f, idx * 0.018, 1.75, 'triangle', 0.19 / Math.sqrt(chord.length));
        this._tone('aux', f * 2, idx * 0.018, 0.85, 'sine', 0.055);
      });
      this._noise('aux', 0, 0.03, 2400 + step * 160, 2.0, 0.04, 1.0);
      return cueName;
    }

    /**
     * 5 Micro-Shuffle Slices (21-39ms) with Random Micro-Pitch [0.65, 1.60]
     */
    playShuffleSlice() {
      const sliceIdx = 1 + Math.floor(Math.random() * 5);
      const pitch = this._randMicroPitch();
      this.lastShufflePitch = pitch;
      this._record(`card_shuffle_${sliceIdx}`, 'dealLoop', pitch);
      if (!this.enabled || !this.init()) return;
      const dur = 0.021 + sliceIdx * 0.0036;
      this._noise('dealLoop', 0, dur, 1750 + sliceIdx * 120, 1.6, 0.16, pitch);
    }

    play(name) {
      const ch = name === 'card_deal' ? 'dealLoop'
        : (name.startsWith('powerup_') || name === 'card_hint' || name.startsWith('new_best') ? 'aux' : 'primary');

      let pitch = 1.0;
      if (name === 'card_flip') {
        pitch = this._randMicroPitch();
      }
      this._record(name, ch, pitch);
      if (!this.enabled || !this.init()) return;

      switch (name) {
        case 'card_deal':
          for (let i = 0; i < 16; i++) {
            this._noise('dealLoop', i * 0.085, 0.035, 1850, 1.7, 0.13, 0.85 + (i % 4) * 0.12);
          }
          break;
        case 'card_flip':
          this._noise('primary', 0, 0.06, 2200, 1.5, 0.15, pitch);
          this._tone('primary', 320 * Math.min(1.3, Math.max(0.8, pitch)), 0, 0.065, 'triangle', 0.06, 200);
          break;
        case 'card_no_moves':
          // Soft 0.24s polite rejection tap
          this._tone('primary', 175, 0, 0.11, 'triangle', 0.18, 120);
          this._tone('primary', 145, 0.11, 0.13, 'triangle', 0.15, 100);
          break;
        case 'card_hint':
          this._tone('aux', 783.99, 0, 0.42, 'sine', 0.14);
          this._tone('aux', 1174.66, 0.12, 0.58, 'triangle', 0.16);
          break;
        case 'powerup_magic_wand':
          [659.25, 880, 1046.5, 1318.5, 1760, 2093].forEach((f, i) => {
            this._tone('aux', f, i * 0.075, 0.72, 'sine', 0.14);
          });
          break;
        case 'card_undo':
          this._noise('primary', 0, 0.10, 1500, 1.6, 0.12, 0.9);
          this._tone('primary', 420, 0, 0.14, 'sine', 0.11, 270);
          break;
        case 'win_card_whoosh':
          this._noise('aux', 0, 0.28, 1400, 1.2, 0.12, 1.1);
          break;
        case 'win_trumpet':
          [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
            this._tone('aux', f, i * 0.11, 1.4, 'triangle', 0.20);
            this._tone('aux', f * 0.5, i * 0.11, 1.3, 'sine', 0.09);
          });
          break;
        case 'win_counter_increase':
          for (let i = 0; i < 8; i++) {
            this._tone('aux', 580 + i * 75, i * 0.08, 0.18, 'sine', 0.10);
          }
          break;
        case 'new_best_alltime':
          [523.25, 783.99, 1046.5, 1318.51, 1567.98, 2093].forEach((f, i) => {
            this._tone('aux', f, i * 0.09, 1.1, 'triangle', 0.18);
          });
          break;
        case 'xp_coin_loop':
          for (let i = 0; i < 5; i++) {
            this._tone('aux', 1240 + i * 140, i * 0.065, 0.24, 'sine', 0.14);
          }
          break;
        case 'level_reveal':
          [440, 554.37, 659.25, 880, 1108.73, 1318.5].forEach((f, i) => {
            this._tone('aux', f, i * 0.085, 0.95, 'triangle', 0.19);
          });
          break;
        case 'daily_medal':
          this._tone('aux', 220, 0, 0.14, 'triangle', 0.18, 110);
          [783.99, 987.77, 1318.51, 1567.98].forEach((f, i) => {
            this._tone('aux', f, 0.08 + i * 0.075, 0.75, 'triangle', 0.17);
          });
          break;
        case 'ui_click':
          this._tone('primary', 520, 0, 0.055, 'sine', 0.08, 660);
          break;
        case 'popup_open':
          this._tone('primary', 360, 0, 0.10, 'sine', 0.10, 540);
          break;
        case 'popup_close':
          this._tone('primary', 480, 0, 0.10, 'sine', 0.09, 300);
          break;
        default:
          this._tone('primary', 480, 0, 0.07, 'sine', 0.08);
      }
    }
  }

  /**
   * Optional 9-Level Haptics Motor Engine (VFX Spec 7.2)
   * Levels: Selection, ImpactLight, ImpactMedium, ImpactHeavy, Success, Warning, Failure, Long, Custom
   */
  class HapticsController {
    constructor() {
      this.enabled = false; // Default OFF per Spec 8.2
      this.levels = Object.keys(HAPTIC_LEVELS);
      this.history = [];
      this.totalFired = 0;
      this.lastLevel = null;
      this.lastEvent = null;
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
      const st = this.getStatus();
      this.listeners.forEach((fn) => fn(st));
    }

    trigger(level = 'Selection', eventName = 'ui_click') {
      const spec = HAPTIC_LEVELS[level] || HAPTIC_LEVELS.Selection;
      if (!this.enabled) return false;
      this.totalFired++;
      this.lastLevel = level;
      this.lastEvent = eventName;
      this.history.unshift({ level, eventName, ts: performance.now() });
      if (this.history.length > 30) this.history.pop();

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(spec.pattern);
        } catch (_) {
          // Ignore browser restrictions
        }
      }
      this._notify();
      return true;
    }

    getStatus() {
      return {
        enabled: this.enabled,
        levelCount: this.levels.length,
        levels: this.levels,
        totalFired: this.totalFired,
        lastLevel: this.lastLevel,
        lastEvent: this.lastEvent,
      };
    }
  }

  window.SolitaireApp.sound = new SoundEngine();
  window.SolitaireApp.haptics = new HapticsController();
})();
