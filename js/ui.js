/**
 * Table-First UI Controller, Dual-Reference Portrait/Landscape Layout Engine,
 * Linear Dynamic Stack Compression, Velocity-Tilt Drag Physics, All-Table Nearest Snap,
 * T1-T4 Choreographies (Deal, 3D Flip, 4-Stage Hint, 4-Stage Boost Shuffle, Quickplay, Cascade),
 * and 100% IAA Modals Manager.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;
  const DEALS = window.SolitaireApp.DEALS;
  const sound = window.SolitaireApp.sound;
  const haptics = window.SolitaireApp.haptics;
  const storage = window.SolitaireApp.storage;
  const iaa = window.SolitaireApp.monetization;
  const VFX = window.SolitaireApp.VFX;

  const $ = (id) => document.getElementById(id);

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  class SolitaireUI {
    constructor(engine) {
      this.engine = engine;
      this.root = $('app-root');
      this.boardStage = $('board-stage');
      this.slotsLayer = $('slots-layer');
      this.cardsLayer = $('cards-layer');
      this.fxLayer = $('fx-layer');
      this.dragLayer = $('drag-layer');

      this.baize = new VFX.ClubBaizeRenderer($('table-bg-canvas'));
      this.particles = new VFX.LocalParticleEmitter($('particle-canvas'));
      this.cascade = new VFX.VictoryCascadeRenderer($('cascade-canvas'), $('cascade-skip-hint'));

      this.layout = {
        isLandscape: false,
        cardW: 50,
        cardH: 71.25,
        gapH: 4,
        marginH: 6,
        topY: 10,
        tableauY: 96,
      };
      this.slotRects = { foundations: [], tableau: [], stock: null, waste: null };

      // Single-pointer lock + Velocity-Tilt drag state
      this.activePointerId = null;
      this.dragState = null;
      this.lastDragTiltDeg = 0;
      this.maxObservedDragTiltDeg = 0;
      this.lastNearestSnapTarget = null;
      this.lastHintResult = null;
      this.lastPraiseShown = false;

      // Locks & timers
      this.boardLocked = false;
      this.isAutoCompleting = false;
      this.isShuffling = false;
      this.hintTimers = [];
      this.deadlockCheckedMoves = -1;
      this.deadlockTimer = null;
      this.quickplayFastTestMode = false;

      // Modal states
      this.themeTab = 'bg';
      this.statsMode = 1;
      this.puzzleViewAct = 1;
      this.calYear = new Date().getFullYear();
      this.calMonth = new Date().getMonth();
      this.calSelectedDate = todayIso();
      this._pendingConfirmCb = null;
      this._pendingRvCb = null;
      this._rvTimerId = null;
      this._victoryXpDoubled = false;
      this._lastVictoryBaseXp = 100;
    }

    init() {
      this._installDialogClosedByFallback();
      this._bindEvents();
      this._applyThemeAndSettings();

      haptics.onChange((st) => {
        const el = $('set-haptic-telemetry');
        if (el) {
          el.textContent = `9级触觉引擎 (${st.levelCount}档)：${st.enabled ? '开启' : '待机'} · 已触发 ${st.totalFired} 次${st.lastLevel ? ` · 最近 ${st.lastLevel} (${st.lastEvent})` : ''}`;
        }
      });

      iaa.onChange(() => {
        this.updateBannerLayout();
        if ($('dlg-iaa').open) this.renderIaaModal();
      });

      window.addEventListener('resize', () => {
        this.updateBannerLayout();
        this._renderBaizeBg();
        this.renderBoard();
      });

      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this._saveSnapshot();
      });

      // TABLE-FIRST ENTRY: Cold launch goes DIRECTLY to the playable card table!
      const saved = storage.loadSnapshot();
      if (saved && !saved.won && saved.codes && saved.codes.length === 52) {
        this.engine.restoreSnapshot(saved);
        this._syncDailyDarken();
        this.updateBannerLayout();
        this._renderBaizeBg();
        this.renderBoard();
      } else {
        this.startNewGame('auto', { skipDealAnim: true });
      }

      this._startMainTick();
    }

    _installDialogClosedByFallback() {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      const outside = (e, dlg) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      document.querySelectorAll('dialog[closedby="any"]').forEach((dlg) => {
        let out = false;
        dlg.addEventListener('pointerdown', (e) => { out = outside(e, dlg); });
        dlg.addEventListener('pointerup', (e) => { if (out && outside(e, dlg)) this.closeDialog(dlg.id); });
      });
    }

    openDialog(id) {
      const dlg = $(id);
      if (!dlg || dlg.open) return;
      sound.play('popup_open');
      dlg.showModal();
    }

    closeDialog(id) {
      const dlg = $(id);
      if (!dlg || !dlg.open) return;
      sound.play('popup_close');
      dlg.close();
    }

    showToast(msg, dur = 2200) {
      const host = $('toast-host');
      if (!host) return;
      const item = document.createElement('div');
      item.className = 'toast-item';
      item.textContent = msg;
      host.appendChild(item);
      setTimeout(() => {
        item.style.opacity = '0';
        item.style.transition = 'opacity 180ms';
        setTimeout(() => item.remove(), 200);
      }, dur);
    }

    showPraiseToast(text) {
      const el = $('praise-toast');
      $('praise-toast-text').textContent = text;
      el.hidden = false;
      if (typeof el.showPopover === 'function') {
        try { el.showPopover(); } catch (_) {}
      }
      this.lastPraiseShown = true;
      setTimeout(() => {
        if (typeof el.hidePopover === 'function') {
          try { el.hidePopover(); } catch (_) {}
        }
        el.hidden = true;
      }, 3800);
    }

    askConfirm(title, message, confirmLabel, onConfirm) {
      $('dlg-confirm-title').textContent = title;
      $('dlg-confirm-msg').textContent = message;
      const btn = $('dlg-confirm').querySelector('button[value="confirm"]');
      if (btn) btn.textContent = confirmLabel || '确认';
      this._pendingConfirmCb = onConfirm;
      this.openDialog('dlg-confirm');
    }

    /**
     * 100% IAA Simulated Rewarded Video Player (sets anti-force-kill pendingAdPlaying sentinel!)
     */
    playRewardedVideo(placementId, titleText, onComplete) {
      $('dlg-rv-title').textContent = titleText || '激励视频播放中';
      $('rv-desc').textContent = `广告位 [${placementId}] · 完整观看自动发奖（已挂载广告期强杀监测标记）`;
      const fill = $('rv-progress-fill');
      const timerEl = $('rv-countdown');
      const claimBtn = $('btn-rv-claim');
      fill.style.width = '0%';
      claimBtn.disabled = true;
      timerEl.textContent = '1.8s';

      iaa.markPendingAdPlaying(true);
      this._pendingRvCb = () => {
        iaa.completeRewardedVideo(placementId);
        if (typeof onComplete === 'function') onComplete();
      };

      this.openDialog('dlg-rv');
      const totalMs = 1600;
      const start = performance.now();
      clearInterval(this._rvTimerId);
      this._rvTimerId = setInterval(() => {
        const el = performance.now() - start;
        const pct = Math.min(100, (el / totalMs) * 100);
        fill.style.width = `${pct.toFixed(1)}%`;
        timerEl.textContent = el >= totalMs ? '已完成 ✓' : `${Math.max(0, (totalMs - el) / 1000).toFixed(1)}s`;
        if (el >= totalMs) {
          clearInterval(this._rvTimerId);
          claimBtn.disabled = false;
        }
      }, 60);
    }

    _bindEvents() {
      const unlockAudio = () => {
        sound.init();
        window.removeEventListener('pointerdown', unlockAudio);
      };
      window.addEventListener('pointerdown', unlockAudio);

      document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptics.trigger('Selection', 'ui_close');
          this.closeDialog(btn.dataset.closeDialog);
        });
      });

      const confirmDlg = $('dlg-confirm');
      confirmDlg.addEventListener('close', () => {
        const val = confirmDlg.returnValue;
        confirmDlg.returnValue = '';
        if (val === 'confirm' && typeof this._pendingConfirmCb === 'function') {
          this._pendingConfirmCb();
        }
        this._pendingConfirmCb = null;
      });

      $('btn-rv-abort').addEventListener('click', () => {
        clearInterval(this._rvTimerId);
        this._pendingRvCb = null;
        iaa.markPendingAdPlaying(false);
        this.closeDialog('dlg-rv');
        this.showToast('未完整观看激励视频，未发放奖励');
      });
      $('btn-rv-claim').addEventListener('click', () => {
        clearInterval(this._rvTimerId);
        const cb = this._pendingRvCb;
        this._pendingRvCb = null;
        this.closeDialog('dlg-rv');
        if (cb) cb();
      });

      // Top HUD & Assist Dock & Portrait 5-Key Bottom Nav
      $('btn-open-profile').addEventListener('click', () => { this.renderThemesModal(); this.openDialog('dlg-themes'); });
      $('btn-open-iaa').addEventListener('click', () => { this.renderIaaModal(); this.openDialog('dlg-iaa'); });

      $('nav-settings').addEventListener('click', () => this._runAction('settings'));
      $('nav-daily').addEventListener('click', () => this._runAction('daily'));
      $('nav-newgame').addEventListener('click', () => this._runAction('newgame'));
      $('nav-hint').addEventListener('click', () => this._runAction('hint'));
      $('nav-undo').addEventListener('click', () => this._runAction('undo'));

      $('btn-board-wand').addEventListener('click', () => this._runAction('wand'));
      $('btn-board-shuffle').addEventListener('click', () => this._runAction('shuffle'));
      $('btn-board-themes').addEventListener('click', () => this._runAction('themes'));
      $('btn-board-puzzle').addEventListener('click', () => this._runAction('puzzle'));
      $('btn-autocomplete').addEventListener('click', () => this.runAutoComplete());

      // Landscape Side Rail Buttons
      document.querySelectorAll('.rail-btn[data-action]').forEach((btn) => {
        btn.addEventListener('click', () => this._runAction(btn.dataset.action));
      });

      // New Game Modal
      $('btn-deal-winning').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        iaa.tryInterstitial('game_new');
        this.startNewGame('winning');
      });
      $('btn-deal-replay').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        iaa.tryInterstitial('game_replay');
        this.replayCurrentGame();
      });
      $('btn-deal-random').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        iaa.tryInterstitial('game_new');
        this.startNewGame('random');
      });
      $('btn-deal-icebreaker').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.startNewGame('icebreaker');
      });
      $('btn-deal-deadlock').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.startNewGame('deadlock_demo', { skipDealAnim: true });
      });
      $('btn-newgame-stats').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.renderStatsModal();
        this.openDialog('dlg-stats');
      });
      $('btn-newgame-themes').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.renderThemesModal();
        this.openDialog('dlg-themes');
      });

      // Deadlock Modal (Priority: Wand RV Gold -> Shuffle -> Undo -> Replay)
      $('btn-deadlock-wand').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        this.triggerMagicWand();
      });
      $('btn-deadlock-shuffle').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        this.triggerBoostShuffle();
      });
      $('btn-deadlock-undo').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        this.triggerUndo();
      });
      $('btn-deadlock-replay').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        if (this.engine.moves > 0 && !this.engine.won) {
          storage.recordGameLoss({ drawCount: this.engine.drawCount, scoreMode: this.engine.scoreMode, score: this.engine.score });
          iaa.recordBehavior('losses');
        }
        iaa.tryInterstitial('game_replay');
        this.replayCurrentGame();
      });

      // Victory Modal
      $('btn-vic-rv-xp').addEventListener('click', () => {
        if (this._victoryXpDoubled) return;
        this.closeDialog('dlg-victory');
        this.playRewardedVideo('rv_xp_booster', `XP 翻倍加速 (+${this._lastVictoryBaseXp} XP)`, () => {
          this._victoryXpDoubled = true;
          const res = storage.addXp(this._lastVictoryBaseXp);
          sound.play(res.leveledUp ? 'level_reveal' : 'xp_coin_loop');
          haptics.trigger(res.leveledUp ? 'Success' : 'ImpactLight', 'xp_collect');
          this.updateHUD();
          this._refreshVictoryXpDisplay(res);
          this.openDialog('dlg-victory');
          this.showToast(`⚡ 已额外领取 +${this._lastVictoryBaseXp} XP！`);
        });
      });
      $('btn-vic-replay').addEventListener('click', () => {
        this.closeDialog('dlg-victory');
        this.replayCurrentGame();
      });
      $('btn-vic-next').addEventListener('click', () => {
        this.closeDialog('dlg-victory');
        iaa.tryInterstitial('game_new');
        this.startNewGame('winning');
      });

      // Daily Challenge Calendar
      $('btn-cal-prev').addEventListener('click', () => {
        this.calMonth -= 1;
        if (this.calMonth < 0) { this.calMonth = 11; this.calYear -= 1; }
        this.renderDailyModal();
      });
      $('btn-cal-next').addEventListener('click', () => {
        this.calMonth += 1;
        if (this.calMonth > 11) { this.calMonth = 0; this.calYear += 1; }
        this.renderDailyModal();
      });
      $('btn-daily-play').addEventListener('click', () => {
        this.closeDialog('dlg-daily');
        this.startDailyChallenge(this.calSelectedDate);
      });
      $('btn-daily-makeup').addEventListener('click', () => {
        const dStr = this.calSelectedDate;
        if (storage.state.daily.completedDates[dStr]) {
          this.showToast('该日期已获得皇冠奖牌 👑');
          return;
        }
        this.closeDialog('dlg-daily');
        this.playRewardedVideo('rv_daily_makeup', `每日挑战补签 (${dStr})`, () => {
          storage.state.daily.completedDates[dStr] = { score: 6200, timeSec: 92, moves: 78, makeup: true };
          const res = storage.checkDailyTrophies(dStr.slice(0, 7));
          storage.save();
          sound.play('daily_medal');
          haptics.trigger('Success', 'daily_medal_fly');
          this.updateHUD();
          this.renderDailyModal();
          this.openDialog('dlg-daily');
          this.showToast(`👑 已补签 ${dStr}！本月累计 ${res.winsInMonth} 天`);
        });
      });

      // 3-Act Puzzle Modal
      document.querySelectorAll('[data-puzzle-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.puzzleViewAct = parseInt(btn.dataset.puzzleAct, 10);
          this.renderPuzzleModal();
        });
      });
      $('btn-puzzle-rv-double').addEventListener('click', () => {
        this.closeDialog('dlg-puzzle');
        this.playRewardedVideo('rv_puzzle_double', '激励视频领取 2 块拼图碎片', () => {
          const r1 = storage.unlockNextPuzzlePiece(this.puzzleViewAct);
          const r2 = storage.unlockNextPuzzlePiece(this.puzzleViewAct);
          sound.play('xp_coin_loop');
          haptics.trigger('Success', 'puzzle_snap');
          this.updateHUD();
          this.renderPuzzleModal();
          this.openDialog('dlg-puzzle');
          if ((r1 && r1.actCompleted) || (r2 && r2.actCompleted)) {
            this.showToast('🎉 恭喜集齐本幕拼图！');
          } else {
            this.showToast('🧩 成功放入 2 块拼图碎片！');
          }
        });
      });

      // Appearance / Themes Modal
      document.querySelectorAll('[data-theme-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.themeTab = btn.dataset.themeTab;
          this.renderThemesModal();
        });
      });

      // 17-Metric Stats Modal
      document.querySelectorAll('[data-stats-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.statsMode = parseInt(btn.dataset.statsMode, 10);
          this.renderStatsModal();
        });
      });
      $('btn-stats-reset').addEventListener('click', () => {
        const modeTxt = this.statsMode === 3 ? '抽 3 张 (Draw 3)' : '抽 1 张 (Draw 1)';
        this.askConfirm(
          '确认重置统计？',
          `将永久清空【${modeTxt}】的全部 17 项统计数据，无法撤销。`,
          '确认重置',
          () => {
            storage.resetStats(this.statsMode);
            this.renderStatsModal();
            this.showToast(`已重置 ${modeTxt} 统计`);
          }
        );
      });

      // Settings Controls
      this._bindSettingsEvents();

      // IAA Simulator Controls
      this._bindIaaSimEvents();

      // Board Pointer Interaction (Single-Pointer Lock + 4.42% Deadzone + ±40° Velocity Tilt)
      this.boardStage.addEventListener('pointerdown', (e) => this._onPointerDown(e));
      window.addEventListener('pointermove', (e) => this._onPointerMove(e));
      window.addEventListener('pointerup', (e) => this._onPointerUp(e));
      window.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    }

    _runAction(action) {
      haptics.trigger('Selection', `action_${action}`);
      sound.play('ui_click');
      switch (action) {
        case 'settings': this.renderSettingsModal(); this.openDialog('dlg-settings'); break;
        case 'daily': this.renderDailyModal(); this.openDialog('dlg-daily'); break;
        case 'newgame': this.openDialog('dlg-newgame'); break;
        case 'hint': this.triggerHint(); break;
        case 'undo': this.triggerUndo(); break;
        case 'wand': this.triggerMagicWand(); break;
        case 'shuffle': this.triggerBoostShuffle(); break;
        case 'themes': this.renderThemesModal(); this.openDialog('dlg-themes'); break;
        case 'puzzle': this.renderPuzzleModal(); this.openDialog('dlg-puzzle'); break;
        case 'stats': this.renderStatsModal(); this.openDialog('dlg-stats'); break;
        case 'iaa': this.renderIaaModal(); this.openDialog('dlg-iaa'); break;
      }
    }

    _bindSettingsEvents() {
      const s = () => storage.state.settings;

      $('set-draw3').addEventListener('change', (e) => {
        s().drawCount = e.target.checked ? 3 : 1;
        storage.save();
        if (this.engine.moves > 0) this.showToast('抽牌张数将在下一局生效');
        else this.replayCurrentGame({ skipDealAnim: true });
      });

      $('set-d1-show3').addEventListener('change', (e) => {
        s().draw1Show3Waste = e.target.checked;
        storage.save();
        this.renderBoard();
      });

      document.querySelectorAll('[data-scoremode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          s().scoreMode = btn.dataset.scoremode;
          storage.save();
          this.renderSettingsModal();
          if (this.engine.moves > 0) this.showToast('新计分模式将在下一局生效');
          else this.replayCurrentGame({ skipDealAnim: true });
        });
      });

      $('btn-reset-vegas-cum').addEventListener('click', () => {
        this.askConfirm('重置维加斯累计分？', '确定将维加斯累计余额清零至 $0 吗？', '确认重置', () => {
          storage.resetVegasCumulative();
          this.renderSettingsModal();
          this.showToast('维加斯累计分已清零');
        });
      });

      $('set-xlarge').addEventListener('change', (e) => {
        s().cardFace = e.target.checked ? 'xlarge' : 'standard';
        storage.save();
        this._applyThemeAndSettings();
        this.renderBoard();
      });

      $('set-lefthand').addEventListener('change', (e) => {
        s().leftHand = e.target.checked;
        storage.save();
        this._applyThemeAndSettings();
        this.renderBoard();
      });

      $('set-quickplay').addEventListener('change', (e) => { s().quickPlay = e.target.checked; storage.save(); this._checkAutoCompleteButton(); });
      $('set-showtimer').addEventListener('change', (e) => { s().showTimer = e.target.checked; storage.save(); this._applyThemeAndSettings(); });
      $('set-victoryanim').addEventListener('change', (e) => { s().victoryAnim = e.target.checked; storage.save(); });
      $('set-sound').addEventListener('change', (e) => { s().sound = e.target.checked; sound.setEnabled(s().sound); storage.save(); });
      $('set-haptics').addEventListener('change', (e) => {
        s().haptics = e.target.checked;
        haptics.setEnabled(s().haptics);
        storage.save();
        if (s().haptics) haptics.trigger('ImpactMedium', 'settings_haptics_on');
      });

      $('btn-set-themes').addEventListener('click', () => { this.closeDialog('dlg-settings'); this.renderThemesModal(); this.openDialog('dlg-themes'); });
      $('btn-set-stats').addEventListener('click', () => { this.closeDialog('dlg-settings'); this.renderStatsModal(); this.openDialog('dlg-stats'); });
      $('btn-set-iaa').addEventListener('click', () => { this.closeDialog('dlg-settings'); this.renderIaaModal(); this.openDialog('dlg-iaa'); });
    }

    _bindIaaSimEvents() {
      document.querySelectorAll('[data-banner-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          storage.state.settings.bannerTierOverride = btn.dataset.bannerMode;
          storage.save();
          if (btn.dataset.bannerMode === 'small' || btn.dataset.bannerMode === 'large') {
            if (!iaa.bannerVisiblePrefetched) iaa.fastForwardSeconds(12);
          }
          this.updateBannerLayout();
          this.renderBoard();
          this.renderIaaModal();
        });
      });

      $('btn-iaa-ff10').addEventListener('click', () => {
        iaa.fastForwardSeconds(15);
        this.updateBannerLayout();
        this.renderBoard();
        this.renderIaaModal();
      });
      $('btn-iaa-ff120').addEventListener('click', () => {
        iaa.fastForwardSeconds(120);
        this.updateBannerLayout();
        this.renderBoard();
        this.renderIaaModal();
      });
      $('btn-iaa-test-inter').addEventListener('click', () => {
        const res = iaa.tryInterstitial('game_new');
        this.showToast(`${res.allowed ? '✅ 展示插屏' : '⛔ 拦截'}：${res.reason}`);
        this.renderIaaModal();
      });
      $('btn-iaa-test-rv').addEventListener('click', () => {
        this.closeDialog('dlg-iaa');
        this.playRewardedVideo('rv_magic_wand', '激励视频模拟 (+1 魔棒)', () => {
          storage.grantWandFromRV(1);
          this.updateHUD();
          this.renderIaaModal();
          this.openDialog('dlg-iaa');
        });
      });
      $('btn-iaa-sim-kill-win').addEventListener('click', () => {
        iaa.simulateForceKillReload('after_win');
        this.showToast('⚡ 已触发【赢后强杀规避广告】持久化计数 +1');
        this.renderIaaModal();
      });
      $('btn-iaa-sim-kill-ad').addEventListener('click', () => {
        iaa.simulateForceKillReload('during_ad');
        this.showToast('⚡ 已触发【广告期强杀】持久化计数 +1');
        this.renderIaaModal();
      });
    }

    _startMainTick() {
      setInterval(() => {
        const anyModalOpen = !!document.querySelector('dialog[open]');
        if (!document.hidden) {
          storage.state.totalPlaySeconds += 1;
          iaa.tickPrefetch();
        }
        if (!anyModalOpen && !document.hidden && this.engine.timerStarted && !this.engine.won) {
          const decayed = this.engine.tickSecond();
          $('hud-time').textContent = fmtTime(this.engine.elapsedSec);
          if (decayed) {
            // Silent Standard -2 score decay every 10s (VFX Spec 6.1)
            this.updateHUD(false);
            this._saveSnapshot();
          }
        }
        if ($('dlg-iaa').open) {
          this.renderIaaModal();
        }
      }, 1000);
    }

    _applyThemeAndSettings() {
      const s = storage.state.settings;
      sound.setEnabled(s.sound);
      haptics.setEnabled(s.haptics);

      this.root.dataset.face = s.cardFace;
      this.root.dataset.lefthand = String(!!s.leftHand);
      $('hud-time-wrap').style.display = s.showTimer ? '' : 'none';

      const theme = CFG.TABLE_THEMES.find((t) => t.id === s.themeId) || CFG.TABLE_THEMES[0];
      this.root.dataset.polarity = theme.polarityFlip ? 'flip' : 'normal';
      this.root.style.setProperty('--daily-overlay-color', theme.dailyOverlay || 'rgba(0, 0, 0, 0.25)');
      this._renderBaizeBg();
    }

    _renderBaizeBg() {
      const s = storage.state.settings;
      const theme = CFG.TABLE_THEMES.find((t) => t.id === s.themeId) || CFG.TABLE_THEMES[0];
      const photoEl = $('custom-photo-img');
      if (theme.id === 'light_paper_custom' && storage.state.customPhotoDataUrl) {
        photoEl.src = storage.state.customPhotoDataUrl;
        photoEl.hidden = false;
      } else {
        photoEl.hidden = true;
      }
      this.baize.render(theme);
    }

    _syncDailyDarken() {
      this.root.dataset.daily = this.engine.dealType === 'daily' ? 'true' : 'false';
    }

    updateBannerLayout() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isLandscape = vw >= 900 && vw > vh;
      this.root.dataset.layout = isLandscape ? 'landscape' : 'portrait';

      const bState = iaa.evaluateBanner(vw);
      this.root.dataset.bannerTier = bState.tier;
      this.root.dataset.bannerDesignPx = String(bState.designPx);

      // Compute exact proportional CSS height (exact 70px / 140px at 1080px+ reference; 0px when hidden/unprefetched)
      let cssPx = 0;
      if (bState.tier === 'small') {
        cssPx = vw >= 1080 ? 70 : Math.max(46, Math.round(70 * (vw / 1080)));
      } else if (bState.tier === 'large') {
        cssPx = vw >= 1080 ? 140 : Math.max(82, Math.round(140 * (vw / 1080)));
      }
      this.root.style.setProperty('--banner-h', `${cssPx}px`);
      $('banner-tier-tag').textContent = `IAA BANNER · ${bState.designPx}px`;
      $('banner-status-text').textContent = bState.reason;
    }

    // ==================== GAME START / DEAL CHOREOGRAPHY ====================
    startNewGame(kind = 'auto', opts = {}) {
      this._clearHintVisuals();
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.isShuffling = false;
      this.boardLocked = false;
      this.deadlockCheckedMoves = -1;
      clearTimeout(this.deadlockTimer);

      const s = storage.state.settings;
      let deal;
      let dealType = kind;
      if (kind === 'icebreaker' || (kind === 'auto' && !storage.state.firstDealPlayed)) {
        deal = DEALS.getIcebreakerDeal();
        dealType = 'icebreaker';
      } else if (kind === 'random') {
        deal = DEALS.createRandomDeal();
      } else if (kind === 'deadlock_demo') {
        deal = DEALS.getDeadlockDemoDeal();
      } else {
        storage.state.dealCursor += 1;
        storage.save();
        deal = DEALS.getWinningDeal(storage.state.dealCursor);
        dealType = 'winning';
      }

      this.engine.startDeal({
        deal,
        drawCount: s.drawCount,
        scoreMode: s.scoreMode,
        dealType,
        isReplay: false,
      });

      iaa.recordBehavior('newGames');
      this._syncDailyDarken();
      this._saveSnapshot();
      this.updateBannerLayout();
      this._renderBaizeBg();

      if (opts.skipDealAnim) {
        this.renderBoard();
      } else {
        this._playDealChoreography();
      }

      if (dealType === 'icebreaker') {
        this.showToast('⚡ 破冰牌局：轻点第 2 列 A♣ 即可秒收！');
      } else if (dealType === 'deadlock_demo') {
        setTimeout(() => this._scheduleDeadlockCheck(true), 220);
      }
    }

    startDailyChallenge(dateStr) {
      this._clearHintVisuals();
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockCheckedMoves = -1;

      const s = storage.state.settings;
      const deal = DEALS.getDailyChallengeDeal(dateStr);
      this.engine.startDeal({
        deal,
        drawCount: s.drawCount,
        scoreMode: 'standard',
        dealType: 'daily',
        dailyDate: dateStr,
        isReplay: false,
      });
      iaa.recordBehavior('newGames');
      this._syncDailyDarken();
      this._saveSnapshot();
      this.renderBoard();
      this.showToast(`📅 每日挑战 ${dateStr} · 已启用桌面 #00000040 仪式感压暗`);
    }

    replayCurrentGame(opts = {}) {
      if (!this.engine.codes || this.engine.codes.length !== 52) {
        this.startNewGame('winning', opts);
        return;
      }
      this._clearHintVisuals();
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockCheckedMoves = -1;
      const s = storage.state.settings;
      this.engine.startDeal({
        deal: { dealId: this.engine.dealId, codes: [...this.engine.codes] },
        drawCount: s.drawCount,
        scoreMode: s.scoreMode,
        dealType: this.engine.dealType,
        dailyDate: this.engine.dailyDate,
        isReplay: true,
      });
      iaa.recordBehavior('replays');
      this._syncDailyDarken();
      this._saveSnapshot();
      if (opts.skipDealAnim) this.renderBoard();
      else this._playDealChoreography();
    }

    /**
     * VFX Spec Section 1.2 & 2: Opening Deal Choreography
     * 300ms lead -> 28 cards fly (250ms, 7.5ms stagger) -> 500ms -> 7 top cards 3D Y-flip (250ms, 90ms stagger)
     */
    _playDealChoreography() {
      this.boardLocked = true;
      sound.play('card_deal');
      haptics.trigger('Long', 'deal_cards');
      this.renderBoard();

      const stockPt = this.slotRects.stock;
      const tabEls = Array.from(this.cardsLayer.querySelectorAll('.playing-card[data-zone="tableau"]'));
      tabEls.forEach((el, idx) => {
        const targetLeft = el.style.left;
        const targetTop = el.style.top;
        el.style.transition = 'none';
        el.style.left = `${stockPt.x}px`;
        el.style.top = `${stockPt.y}px`;
        el.style.opacity = '0.9';
        const delay = CFG.DEAL_LEAD_DELAY_MS + idx * CFG.DEAL_STAGGER_MS;
        setTimeout(() => {
          el.style.transition = `left ${CFG.DEAL_FLIGHT_MS}ms cubic-bezier(0.22, 1, 0.36, 1), top ${CFG.DEAL_FLIGHT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          el.style.left = targetLeft;
          el.style.top = targetTop;
          el.style.opacity = '1';
        }, delay);
      });

      // Top 7 cards 3D Y-axis flip stagger (500ms after deal starts)
      setTimeout(() => {
        for (let c = 0; c < 7; c++) {
          const topIdx = this.engine.tableau[c].length - 1;
          const topEl = this.cardsLayer.querySelector(`.playing-card[data-zone="tableau"][data-index="${c}"][data-card-index="${topIdx}"]`);
          if (topEl) {
            setTimeout(() => {
              topEl.classList.add('is-flipping-3d');
              sound.play('card_flip');
              haptics.trigger('Selection', 'deal_top_flip');
            }, c * CFG.DEAL_TOP_FLIP_STAGGER_MS);
          }
        }
      }, CFG.DEAL_TOP_FLIP_DELAY_MS);

      setTimeout(() => {
        this.boardLocked = false;
      }, CFG.DEAL_TOP_FLIP_DELAY_MS + 6 * CFG.DEAL_TOP_FLIP_STAGGER_MS + CFG.FLIP_3D_DURATION_MS);
    }

    _saveSnapshot() {
      if (this.engine.codes && this.engine.codes.length === 52) {
        storage.saveSnapshot(this.engine.exportSnapshot());
      }
    }

    // ==================== DUAL-REFERENCE BOARD GEOMETRY & LINEAR COMPRESSION ====================
    computeLayout() {
      const stageW = this.boardStage.clientWidth || 375;
      const stageH = this.boardStage.clientHeight || 600;
      const isLandscape = this.root.dataset.layout === 'landscape';

      // Spec 2.1: Portrait 1080x1920 (side 20px, top 15px); Landscape 2560x1440 (side rails already outside boardStage, top 15px)
      const marginH = isLandscape
        ? Math.max(10, Math.round(stageW * 0.02))
        : Math.max(6, Math.round(stageW * (20 / 1080)));
      const gapH = Math.max(4, Math.round(stageW * (isLandscape ? 0.018 : 0.013)));

      // Strict 160 : 228 (1 : 1.425) aspect ratio, also capped so 7 columns + top row fit tall/wide viewports cleanly
      const maxCardWByWidth = Math.floor((stageW - 2 * marginH - 6 * gapH) / 7);
      const maxCardHByHeight = Math.floor((stageH - 48) / (isLandscape ? 3.55 : 4.2));
      const maxCardWByHeight = Math.floor(maxCardHByHeight / CFG.CARD_ASPECT);
      const cardW = Math.max(36, Math.min(maxCardWByWidth, maxCardWByHeight));
      const cardH = Math.round(cardW * CFG.CARD_ASPECT); // Exact 1 : 1.425!
      const radius = Math.max(3, Math.round(cardW * CFG.CARD_RADIUS_RATIO)); // Exact 5% (8px at 160px)

      // Center the 7-column grid horizontally inside boardStage
      const gridTotalW = 7 * cardW + 6 * gapH;
      const startX = Math.floor((stageW - gridTotalW) / 2);
      const topY = Math.max(8, Math.round(stageH * (15 / (isLandscape ? 1440 : 1920))));
      const tableauY = topY + cardH + Math.max(12, Math.round(cardH * (isLandscape ? 0.16 : 0.22)));

      this.layout = { isLandscape, stageW, stageH, marginH: startX, gapH, cardW, cardH, radius, topY, tableauY };
      this.root.style.setProperty('--card-w', `${cardW}px`);
      this.root.style.setProperty('--card-h', `${cardH}px`);
      this.root.style.setProperty('--card-radius', `${radius}px`);
      this.root.style.setProperty('--shake-amp', `${(cardW * CFG.SHAKE_AMPLITUDE_RATIO).toFixed(2)}px`);

      const colX = (c) => startX + c * (cardW + gapH);
      const isLeft = !!storage.state.settings.leftHand;

      // Spec 4.2 & 5.1: Left-Hand Mode mirrors top row ONLY (never flips card faces/text!)
      const fCols = isLeft ? [3, 4, 5, 6] : [0, 1, 2, 3];
      const stockCol = isLeft ? 0 : 6;
      const wasteCol = isLeft ? 1 : 5;

      this.slotRects = {
        foundations: fCols.map((c) => ({ x: colX(c), y: topY, col: c })),
        stock: { x: colX(stockCol), y: topY, col: stockCol },
        waste: { x: colX(wasteCol), y: topY, col: wasteCol },
        tableau: Array.from({ length: 7 }, (_, c) => ({ x: colX(c), y: tableauY, col: c })),
      };
    }

    /**
     * Exact Spec Section 5.1 Linear Dynamic Stack Compression Formula:
     *  - Face-down fixed: 5.70% of cardH (0.13 / 2.28)
     *  - Face-up linear over Count ∈ [0, 18]: t = clamp01(1 - Count / 18)
     *      Portrait:  13.16% -> 8.77% of cardH
     *      Landscape:  8.77% -> 6.58% of cardH
     */
    computeTableauColumnYs(colIdx) {
      const col = this.engine.tableau[colIdx];
      const { cardH, stageH, tableauY, isLandscape } = this.layout;
      const count = col.length;
      const t = Math.max(0, Math.min(1, 1 - count / CFG.COMPRESSION_MAX_COUNT));

      const downOffset = cardH * CFG.FACE_DOWN_OFFSET_RATIO; // Exact 5.70%
      const minUpRatio = isLandscape ? CFG.LANDSCAPE_UP_MIN_RATIO : CFG.PORTRAIT_UP_MIN_RATIO;
      const maxUpRatio = isLandscape ? CFG.LANDSCAPE_UP_MAX_RATIO : CFG.PORTRAIT_UP_MAX_RATIO;
      let upOffset = cardH * (minUpRatio + (maxUpRatio - minUpRatio) * t);

      // Gentle overflow safety clamp ONLY if column bottom would clip past bottom assist dock
      const reserveBot = isLandscape ? 16 : 44;
      const availH = stageH - tableauY - reserveBot;
      let downCount = 0;
      let upCount = 0;
      for (let i = 0; i < count - 1; i++) {
        if (col[i].faceUp) upCount++; else downCount++;
      }
      const totalH = downCount * downOffset + upCount * upOffset + cardH;
      if (totalH > availH && upCount > 0) {
        const safeUp = (availH - cardH - downCount * downOffset) / upCount;
        upOffset = Math.max(cardH * 0.062, Math.min(upOffset, safeUp));
      }

      const ys = [];
      let y = tableauY;
      for (let i = 0; i < count; i++) {
        ys.push(y);
        y += col[i].faceUp ? upOffset : downOffset;
      }
      return { ys, upOffset, downOffset, upRatio: upOffset / cardH, downRatio: downOffset / cardH };
    }

    _getBackSrc() {
      const back = CFG.CARD_BACKS.find((b) => b.id === storage.state.settings.backId) || CFG.CARD_BACKS[0];
      return back.src;
    }

    _createCardEl(card, opts = {}) {
      const el = document.createElement('div');
      el.className = `playing-card${opts.extremeCompressed ? ' is-compressed-extreme' : ''}`;
      el.dataset.cardId = card.id;
      if (opts.zone) el.dataset.zone = opts.zone;
      if (opts.index !== undefined) el.dataset.index = String(opts.index);
      if (opts.cardIndex !== undefined) el.dataset.cardIndex = String(opts.cardIndex);
      if (opts.interactive) el.dataset.interactive = 'true';

      if (!card.faceUp) {
        const backDiv = document.createElement('div');
        backDiv.className = 'card-face-down';
        const img = document.createElement('img');
        img.src = this._getBackSrc();
        img.alt = '纸牌背面';
        img.width = 320;
        img.height = 456;
        img.draggable = false;
        backDiv.appendChild(img);
        el.appendChild(backDiv);
      } else {
        const face = document.createElement('div');
        face.className = `card-face-up ${card.color}${card.wandExtracted ? ' wand-blessed' : ''}`;

        const topBar = document.createElement('div');
        topBar.className = 'card-top-bar';
        topBar.innerHTML = `<span class="card-rank">${card.label}</span><span class="card-suit-sm">${card.symbol}</span>`;
        face.appendChild(topBar);

        const center = document.createElement('div');
        center.className = 'card-center-art';
        if (card.rank >= 11) {
          const img = document.createElement('img');
          img.className = 'card-court-img';
          img.src = CFG.COURT_ART[`${card.color}_${card.rank}`];
          img.alt = `${card.label}${card.symbol}`;
          img.width = 200;
          img.height = 260;
          img.draggable = false;
          center.appendChild(img);
        } else {
          const pip = document.createElement('span');
          pip.className = 'card-center-pip';
          pip.textContent = card.symbol;
          center.appendChild(pip);
        }
        face.appendChild(center);

        if (card.hasPuzzleToken) {
          const tok = document.createElement('span');
          tok.className = 'card-puzzle-token';
          tok.textContent = '🧩';
          face.appendChild(tok);
        }
        el.appendChild(face);
      }
      return el;
    }

    renderBoard(flippedColIdx = -1) {
      this.computeLayout();
      this.updateHUD();

      // 1. Base Recessed Slots (Z=10)
      this.slotsLayer.innerHTML = '';
      const suitIcons = ['♠', '♥', '♣', '♦'];
      this.slotRects.foundations.forEach((r, idx) => {
        const slot = document.createElement('div');
        slot.className = 'board-slot slot-foundation';
        slot.dataset.zone = 'foundation';
        slot.dataset.index = String(idx);
        slot.style.left = `${r.x}px`;
        slot.style.top = `${r.y}px`;
        slot.textContent = suitIcons[idx];
        this.slotsLayer.appendChild(slot);
      });

      const wSlot = document.createElement('div');
      wSlot.className = 'board-slot slot-waste';
      wSlot.style.left = `${this.slotRects.waste.x}px`;
      wSlot.style.top = `${this.slotRects.waste.y}px`;
      this.slotsLayer.appendChild(wSlot);

      const vegasBlocked = this.engine.stock.length === 0 && this.engine.waste.length > 0 && !this.engine.canRecycleStock();
      const sSlot = document.createElement('div');
      sSlot.className = `board-slot slot-stock${vegasBlocked ? ' is-blocked' : ''}`;
      sSlot.dataset.zone = 'stock';
      sSlot.style.left = `${this.slotRects.stock.x}px`;
      sSlot.style.top = `${this.slotRects.stock.y}px`;
      sSlot.innerHTML = vegasBlocked ? '🚫' : (this.engine.stock.length === 0 ? '↻' : '');
      sSlot.addEventListener('click', () => this.handleStockClick());
      this.slotsLayer.appendChild(sSlot);

      this.slotRects.tableau.forEach((r, idx) => {
        const slot = document.createElement('div');
        slot.className = 'board-slot slot-tableau';
        slot.dataset.zone = 'tableau';
        slot.dataset.index = String(idx);
        slot.style.left = `${r.x}px`;
        slot.style.top = `${r.y}px`;
        slot.textContent = 'K';
        this.slotsLayer.appendChild(slot);
      });

      // 2. Cards Layer (Z=20)
      this.cardsLayer.innerHTML = '';

      // Stock card + crisp top-right remaining count badge
      if (this.engine.stock.length > 0) {
        const cardEl = this._createCardEl({ ...this.engine.stock[0], faceUp: false }, { zone: 'stock', index: 0 });
        cardEl.style.left = `${this.slotRects.stock.x}px`;
        cardEl.style.top = `${this.slotRects.stock.y}px`;
        cardEl.style.cursor = 'pointer';
        cardEl.addEventListener('click', () => this.handleStockClick());
        this.cardsLayer.appendChild(cardEl);
      }
      const remPasses = this.engine.getRemainingStockPasses();
      const badge = document.createElement('span');
      badge.className = 'stock-count-badge tabular-num';
      badge.style.left = `${this.slotRects.stock.x + this.layout.cardW - 15}px`;
      badge.style.top = `${this.slotRects.stock.y - 6}px`;
      badge.style.zIndex = '60';
      badge.textContent = this.engine.stock.length > 0
        ? String(this.engine.stock.length)
        : (remPasses === Infinity ? '∞' : (vegasBlocked ? '0轮' : `余${remPasses}轮`));
      this.cardsLayer.appendChild(badge);

      // Waste Fan (Draw 3 OR Draw 1 with draw1Show3Waste ON -> exact 18.75% cardW step; ONLY top card interactive!)
      if (this.engine.waste.length > 0) {
        const show3Fan = this.engine.drawCount === 3 || !!storage.state.settings.draw1Show3Waste;
        const visibleCount = show3Fan
          ? Math.min(3, Math.max(1, this.engine.drawCount === 3 ? this.engine.wasteFanCount : 3), this.engine.waste.length)
          : 1;
        const startIdx = this.engine.waste.length - visibleCount;
        const isLeft = !!storage.state.settings.leftHand;
        const fanStep = this.layout.cardW * CFG.WASTE_FAN_STEP_RATIO; // Exact 18.75% of cardW!

        for (let i = startIdx; i < this.engine.waste.length; i++) {
          const offsetIdx = i - startIdx;
          const isTop = i === this.engine.waste.length - 1;
          const el = this._createCardEl(this.engine.waste[i], {
            zone: 'waste',
            index: 0,
            cardIndex: i,
            interactive: isTop,
          });
          const fanShift = show3Fan
            ? (isLeft ? offsetIdx * fanStep : -(visibleCount - 1 - offsetIdx) * fanStep)
            : 0;
          el.style.left = `${(this.slotRects.waste.x + fanShift).toFixed(2)}px`;
          el.style.top = `${this.slotRects.waste.y}px`;
          el.style.zIndex = String(10 + offsetIdx);
          if (!isTop) el.style.pointerEvents = 'none';
          this.cardsLayer.appendChild(el);
        }
      }

      // Foundations
      this.engine.foundations.forEach((pile, fIdx) => {
        if (!pile.length) return;
        const r = this.slotRects.foundations[fIdx];
        const start = Math.max(0, pile.length - 2);
        for (let i = start; i < pile.length; i++) {
          const isTop = i === pile.length - 1;
          const el = this._createCardEl(pile[i], {
            zone: 'foundation',
            index: fIdx,
            cardIndex: i,
            interactive: isTop,
          });
          el.style.left = `${r.x}px`;
          el.style.top = `${r.y}px`;
          el.style.zIndex = String(10 + i);
          this.cardsLayer.appendChild(el);
        }
      });

      // 7 Tableau Columns with Exact Linear Compression & XLarge Extreme Compression Guard
      this.engine.tableau.forEach((col, cIdx) => {
        const r = this.slotRects.tableau[cIdx];
        const { ys, upRatio } = this.computeTableauColumnYs(cIdx);
        const extreme = upRatio <= 0.105; // Active when compressed near 13..18 cards (8.77% portrait / 6.58% landscape)
        col.forEach((card, cardIdx) => {
          const isTopCard = cardIdx === col.length - 1;
          const el = this._createCardEl(card, {
            zone: 'tableau',
            index: cIdx,
            cardIndex: cardIdx,
            interactive: card.faceUp,
            extremeCompressed: extreme && !isTopCard,
          });
          el.style.left = `${r.x}px`;
          el.style.top = `${ys[cardIdx].toFixed(2)}px`;
          el.style.zIndex = String(20 + cardIdx);
          if (cIdx === flippedColIdx && isTopCard) {
            el.classList.add('is-flipping-3d');
          }
          this.cardsLayer.appendChild(el);
        });
      });

      this._checkAutoCompleteButton();
    }

    updateHUD(popScore = false) {
      const scoreEl = $('hud-score');
      if (this.engine.scoreMode === 'standard') {
        $('hud-score-label').textContent = '得分';
        scoreEl.textContent = String(this.engine.score);
      } else {
        $('hud-score-label').textContent = this.engine.scoreMode === 'vegas_cumulative' ? '累计' : '维加斯';
        scoreEl.textContent = this.engine.score < 0 ? `-$${Math.abs(this.engine.score)}` : `$${this.engine.score}`;
      }
      if (popScore) {
        scoreEl.classList.remove('is-pop');
        void scoreEl.offsetWidth;
        scoreEl.classList.add('is-pop');
        setTimeout(() => scoreEl.classList.remove('is-pop'), 160);
      }

      $('hud-time').textContent = fmtTime(this.engine.elapsedSec);
      $('hud-moves').textContent = String(this.engine.moves);
      $('hud-level-val').textContent = `Lv.${storage.state.level}`;

      const wands = storage.getTotalWands();
      $('wand-badge').textContent = String(wands);
      $('rail-wand-cnt').textContent = String(wands);

      const undoDisabled = this.engine.undoStack.length === 0 || this.isAutoCompleting;
      $('nav-undo').disabled = undoDisabled;
      const railUndo = document.querySelector('.rail-btn[data-action="undo"]');
      if (railUndo) railUndo.disabled = undoDisabled;

      const modeLabel = `${this.engine.drawCount === 3 ? '抽3' : '抽1'} · ${
        this.engine.scoreMode === 'standard' ? '标准' :
        this.engine.scoreMode === 'vegas' ? '维加斯' : '维加斯累计'
      }${this.engine.dailyDate ? ` · 日挑` : ''}`;
      $('board-mode-pill').textContent = modeLabel;
    }

    // ==================== INTERACTION: 4.42% DEADZONE, ±40° TILT, ALL-TABLE NEAREST SNAP ====================
    handleStockClick() {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling) return;
      this._clearHintVisuals();
      const res = this.engine.drawFromStock();
      if (!res.ok) {
        if (res.reason === 'vegas_limit_reached') {
          sound.play('card_no_moves');
          haptics.trigger('Warning', 'vegas_pass_blocked');
          this.showToast(`🚫 ${res.message}`);
          this._scheduleDeadlockCheck(false);
        }
        return;
      }
      if (res.action === 'recycle') {
        sound.playShuffleSlice();
        haptics.trigger('ImpactLight', 'stock_recycle');
      } else {
        sound.play('card_flip');
        haptics.trigger('Selection', 'stock_draw');
      }
      this._saveSnapshot();
      this.renderBoard();
      this._scheduleDeadlockCheck(false);
    }

    _onPointerDown(e) {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling) return;
      if (this.activePointerId !== null) return;

      const cardEl = e.target.closest('.playing-card[data-interactive="true"]');
      if (!cardEl) return;

      // Immediately cancel active hint ghost on any touch (VFX Spec 3)
      this._clearHintVisuals();

      const zone = cardEl.dataset.zone;
      const index = parseInt(cardEl.dataset.index, 10);
      const cardIndex = parseInt(cardEl.dataset.cardIndex, 10);
      const src = { zone, index, cardIndex };
      const moving = this.engine.getMovableCards(src);
      if (!moving || !moving.length) return;

      this.activePointerId = e.pointerId;
      const stageRect = this.boardStage.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();

      const stackEls = [];
      if (zone === 'tableau') {
        this.cardsLayer.querySelectorAll(`.playing-card[data-zone="tableau"][data-index="${index}"]`).forEach((el) => {
          if (parseInt(el.dataset.cardIndex, 10) >= cardIndex) stackEls.push(el);
        });
      } else {
        stackEls.push(cardEl);
      }

      this.dragState = {
        src,
        moving,
        stackEls,
        startX: e.clientX,
        startY: e.clientY,
        prevX: e.clientX,
        prevTs: performance.now(),
        anchorX: e.clientX - cardRect.left,
        anchorY: e.clientY - cardRect.top,
        originLeft: cardRect.left - stageRect.left,
        originTop: cardRect.top - stageRect.top,
        stageLeft: stageRect.left,
        stageTop: stageRect.top,
        isDragging: false,
        clones: [],
        cloneOffsetsY: [],
        tiltDeg: 0,
      };
      this.maxObservedDragTiltDeg = 0;
    }

    _onPointerMove(e) {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId || !this.dragState) return;
      const st = this.dragState;
      const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
      const deadzonePx = this.layout.cardW * CFG.DRAG_DEADZONE_RATIO; // Exact 4.42% of cardW!

      if (!st.isDragging && dist > deadzonePx) {
        st.isDragging = true;
        this._beginDragVisuals(st);
      }

      if (st.isDragging) {
        const now = performance.now();
        const dt = Math.max(8, now - st.prevTs);
        const vx = (e.clientX - st.prevX) / dt; // px/ms
        st.prevX = e.clientX;
        st.prevTs = now;

        // Horizontal velocity dynamic tilt clamped strictly to [-40°, +40°] (Spec 5.2)
        const targetTilt = Math.max(-CFG.MAX_DRAG_TILT_DEG, Math.min(CFG.MAX_DRAG_TILT_DEG, vx * 22));
        st.tiltDeg = st.tiltDeg * 0.55 + targetTilt * 0.45;
        this.lastDragTiltDeg = st.tiltDeg;
        if (Math.abs(st.tiltDeg) > this.maxObservedDragTiltDeg) {
          this.maxObservedDragTiltDeg = Math.abs(st.tiltDeg);
        }

        const x = e.clientX - st.stageLeft - st.anchorX;
        const y = e.clientY - st.stageTop - st.anchorY;
        st.curX = x;
        st.curY = y;
        st.clones.forEach((cl, i) => {
          cl.style.left = `${x}px`;
          cl.style.top = `${y + st.cloneOffsetsY[i]}px`;
          cl.style.transform = `rotate(${st.tiltDeg.toFixed(2)}deg)`;
        });
      }
    }

    _beginDragVisuals(st) {
      this.dragLayer.innerHTML = '';
      const baseTop = parseFloat(st.stackEls[0].style.top) || st.originTop;
      st.stackEls.forEach((orig, idx) => {
        const offY = (parseFloat(orig.style.top) || baseTop) - baseTop;
        st.cloneOffsetsY.push(offY);
        const clone = orig.cloneNode(true);
        clone.classList.add('is-dragging');
        clone.style.zIndex = String(100 + idx);
        clone.style.left = `${st.originLeft}px`;
        clone.style.top = `${st.originTop + offY}px`;
        this.dragLayer.appendChild(clone);
        st.clones.push(clone);
        orig.style.opacity = '0.01';
      });
    }

    _onPointerUp(e) {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId || !this.dragState) return;
      const st = this.dragState;
      this.activePointerId = null;
      this.dragState = null;

      if (!st.isDragging) {
        // Below 4.42% deadzone -> Tap-to-Move!
        this._handleTapToMove(st);
        return;
      }

      // Spec 5.2: All-table 2D squared center distance -> pick SINGLE nearest candidate pile -> validate rules!
      const nearest = this._findSingleNearestPile(st);
      this.lastNearestSnapTarget = nearest;
      const lead = st.moving[0];
      let isLegal = false;
      if (nearest) {
        if (nearest.zone === 'foundation') {
          isLegal = st.moving.length === 1 && this.engine.canPlaceOnFoundation(lead, nearest.index);
        } else if (nearest.zone === 'tableau') {
          isLegal = this.engine.canPlaceOnTableau(lead, nearest.index);
        }
      }

      if (isLegal) {
        const dstPt = this._getDestinationPoint(nearest);
        // 125ms magnetic snap with tilt settling cleanly to 0°
        st.clones.forEach((cl, i) => {
          cl.classList.remove('is-dragging');
          cl.classList.add('is-snap-anim');
          cl.style.left = `${dstPt.x}px`;
          cl.style.top = `${dstPt.y + st.cloneOffsetsY[i]}px`;
          cl.style.transform = 'rotate(0deg)';
        });
        setTimeout(() => {
          this.dragLayer.innerHTML = '';
          this._commitMoveWithFeedback(st.src, nearest);
        }, CFG.SNAP_DURATION_MS);
      } else {
        // 125ms smooth elastic spring-back to original pile
        st.clones.forEach((cl, i) => {
          cl.classList.remove('is-dragging');
          cl.classList.add('is-snap-anim');
          cl.style.left = `${st.originLeft}px`;
          cl.style.top = `${st.originTop + st.cloneOffsetsY[i]}px`;
          cl.style.transform = 'rotate(0deg)';
        });
        sound.play('card_no_moves');
        haptics.trigger('Failure', 'illegal_drop_return');
        setTimeout(() => {
          this.dragLayer.innerHTML = '';
          st.stackEls.forEach((orig) => { orig.style.opacity = ''; });
        }, CFG.SNAP_DURATION_MS);
      }
    }

    /**
     * Spec Section 5.2: All-table 2D squared center distance (dx^2 + dy^2) -> single nearest stack!
     */
    _findSingleNearestPile(st) {
      const cx = (st.curX !== undefined ? st.curX : st.originLeft) + this.layout.cardW / 2;
      const cy = (st.curY !== undefined ? st.curY : st.originTop) + this.layout.cardH / 2;
      let best = null;
      let bestDistSq = Infinity;

      // Scan all 4 Foundations
      this.slotRects.foundations.forEach((r, fIdx) => {
        if (st.src.zone === 'foundation' && st.src.index === fIdx) return;
        const dx = cx - (r.x + this.layout.cardW / 2);
        const dy = cy - (r.y + this.layout.cardH / 2);
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { zone: 'foundation', index: fIdx, distSq: dSq };
        }
      });

      // Scan all 7 Tableaus
      this.slotRects.tableau.forEach((r, cIdx) => {
        if (st.src.zone === 'tableau' && st.src.index === cIdx) return;
        const { ys } = this.computeTableauColumnYs(cIdx);
        const tailY = ys.length > 0 ? ys[ys.length - 1] : r.y;
        const dx = cx - (r.x + this.layout.cardW / 2);
        const dy = cy - (tailY + this.layout.cardH / 2);
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { zone: 'tableau', index: cIdx, distSq: dSq };
        }
      });

      return best;
    }

    _handleTapToMove(st) {
      const dst = this.engine.findSmartTapDestination(st.src);
      if (!dst) {
        // Spec 2.1 & VFX 2: 200ms in-place 3-cycle X-axis micro-shake (5.5% cardW), ZERO screen shake!
        st.stackEls.forEach((el) => {
          el.classList.remove('is-shaking');
          void el.offsetWidth;
          el.classList.add('is-shaking');
          setTimeout(() => el.classList.remove('is-shaking'), CFG.SHAKE_DURATION_MS + 20);
        });
        sound.play('card_no_moves');
        haptics.trigger('Warning', 'invalid_tap_shake');
        return;
      }

      // 125ms crisp snap flight to target
      const dstPt = this._getDestinationPoint(dst);
      this.fxLayer.innerHTML = '';
      const clones = st.moving.map((card, i) => {
        const cl = this._createCardEl(card);
        cl.classList.add('is-snap-anim');
        cl.style.left = `${st.originLeft}px`;
        cl.style.top = `${st.originTop + i * Math.round(this.layout.cardH * 0.12)}px`;
        cl.style.zIndex = String(80 + i);
        this.fxLayer.appendChild(cl);
        return cl;
      });
      requestAnimationFrame(() => {
        clones.forEach((cl, i) => {
          cl.style.left = `${dstPt.x}px`;
          cl.style.top = `${dstPt.y + i * Math.round(this.layout.cardH * 0.12)}px`;
        });
      });
      setTimeout(() => {
        this.fxLayer.innerHTML = '';
        this._commitMoveWithFeedback(st.src, dst);
      }, CFG.SNAP_DURATION_MS);
    }

    _getDestinationPoint(dst) {
      if (dst.zone === 'foundation') {
        const r = this.slotRects.foundations[dst.index];
        return { x: r.x, y: r.y };
      }
      const r = this.slotRects.tableau[dst.index];
      const { ys, upOffset } = this.computeTableauColumnYs(dst.index);
      if (!ys.length) return { x: r.x, y: r.y };
      return { x: r.x, y: ys[ys.length - 1] + upOffset };
    }

    _commitMoveWithFeedback(src, dst) {
      const res = this.engine.moveCards(src, dst);
      if (!res.ok) {
        this.renderBoard();
        return;
      }

      if (dst.zone === 'foundation') {
        // 8-Step Ascending Harmony (foundation_streak_1..8, fixed pitch=1.0, Aux channel)
        sound.playFoundationHarmony(res.foundationStreak);
        haptics.trigger('ImpactLight', 'foundation_land');
        const fRect = this.slotRects.foundations[dst.index];
        this.particles.burst(fRect.x + this.layout.cardW / 2, fRect.y + this.layout.cardH / 2, {
          count: res.cards[0].rank === 13 ? 14 : 10,
          scale: res.cards[0].rank === 13 ? 1.3 : 1.0,
        });
      } else {
        sound.play('card_flip');
        haptics.trigger('Selection', 'tableau_snap');
      }

      if (res.collectedToken) {
        const pRes = storage.unlockNextPuzzlePiece();
        if (pRes) {
          haptics.trigger('ImpactLight', 'puzzle_piece_collect');
          this.showToast(`🧩 收集拼图碎片！第 ${pRes.act} 幕 (${pRes.totalUnlocked}/${pRes.totalPieces})`);
        }
      }

      this._saveSnapshot();
      this.renderBoard(res.flippedCol);
      this.updateHUD(res.scoreDelta !== 0);

      if (res.isWin) {
        this._handleVictory(res.timeBonus);
      } else {
        this._scheduleDeadlockCheck(false);
      }
    }

    // ==================== UNDO, 4-STAGE HINT, MAGIC WAND, 4-STAGE BOOST SHUFFLE ====================
    triggerUndo() {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling) return;
      this._clearHintVisuals();
      const res = this.engine.undo();
      if (!res.ok) {
        sound.play('card_no_moves');
        return;
      }
      sound.play('card_undo');
      haptics.trigger('Selection', 'undo');
      this._saveSnapshot();
      this.renderBoard();
      this.updateHUD(false);
    }

    /**
     * 18-Level Smart Hint + 4-Stage Ghost Choreography (VFX Spec 3):
     *   Stage 1: Lift (1,000ms) -> Stage 2: Fly (900ms) -> Stage 3: Pause (20ms) -> Stage 4: Return (300ms)
     */
    triggerHint() {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling) return;
      this._clearHintVisuals();
      const hint = this.engine.findBestHint();
      this.lastHintResult = hint;
      if (!hint) {
        sound.play('card_no_moves');
        this.openDeadlockModal();
        return;
      }
      sound.play('card_hint');
      haptics.trigger('Selection', 'hint_trigger');
      this.showToast(`💡 ${hint.reason}`, 2200);

      if (hint.type === 'draw' || hint.type === 'recycle') {
        const ring = document.createElement('div');
        ring.className = 'hint-ring';
        ring.style.left = `${this.slotRects.stock.x - 3}px`;
        ring.style.top = `${this.slotRects.stock.y - 3}px`;
        ring.style.width = `${this.layout.cardW + 6}px`;
        ring.style.height = `${this.layout.cardH + 6}px`;
        this.fxLayer.appendChild(ring);
        this.hintTimers.push(setTimeout(() => this._clearHintVisuals(), 2200));
        return;
      }

      let fromPt;
      if (hint.src.zone === 'waste') {
        fromPt = { x: this.slotRects.waste.x, y: this.slotRects.waste.y };
      } else if (hint.src.zone === 'foundation') {
        fromPt = { x: this.slotRects.foundations[hint.src.index].x, y: this.slotRects.foundations[hint.src.index].y };
      } else {
        const { ys } = this.computeTableauColumnYs(hint.src.index);
        fromPt = { x: this.slotRects.tableau[hint.src.index].x, y: ys[hint.src.cardIndex] };
      }
      const toPt = this._getDestinationPoint(hint.dst);

      const dstRing = document.createElement('div');
      dstRing.className = 'hint-ring';
      dstRing.style.left = `${toPt.x - 3}px`;
      dstRing.style.top = `${toPt.y - 3}px`;
      dstRing.style.width = `${this.layout.cardW + 6}px`;
      dstRing.style.height = `${this.layout.cardH + 6}px`;
      this.fxLayer.appendChild(dstRing);

      const ghost = this._createCardEl(hint.card);
      ghost.classList.add('is-hint-ghost');
      ghost.style.left = `${fromPt.x}px`;
      ghost.style.top = `${fromPt.y}px`;
      ghost.style.zIndex = '90';
      this.fxLayer.appendChild(ghost);

      // Stage 1: Lift 1,000ms
      requestAnimationFrame(() => {
        ghost.style.transition = `transform ${CFG.HINT_LIFT_MS}ms ease-out`;
        ghost.style.transform = `translateY(${-Math.round(this.layout.cardH * 0.24)}px) scale(1.06)`;
      });

      // Stage 2: Fly to target 900ms
      this.hintTimers.push(setTimeout(() => {
        ghost.style.transition = `left ${CFG.HINT_FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1), top ${CFG.HINT_FLY_MS}ms cubic-bezier(0.22, 1, 0.36, 1), transform ${CFG.HINT_FLY_MS}ms ease`;
        ghost.style.left = `${toPt.x}px`;
        ghost.style.top = `${toPt.y}px`;
        ghost.style.transform = 'translateY(0px) scale(1.04)';
      }, CFG.HINT_LIFT_MS));

      // Stage 3 (20ms pause) -> Stage 4: Return 300ms
      this.hintTimers.push(setTimeout(() => {
        ghost.style.transition = `left ${CFG.HINT_RETURN_MS}ms ease-in-out, top ${CFG.HINT_RETURN_MS}ms ease-in-out, transform ${CFG.HINT_RETURN_MS}ms ease`;
        ghost.style.left = `${fromPt.x}px`;
        ghost.style.top = `${fromPt.y}px`;
        ghost.style.transform = 'scale(1)';
      }, CFG.HINT_LIFT_MS + CFG.HINT_FLY_MS + CFG.HINT_PAUSE_MS));

      this.hintTimers.push(setTimeout(() => {
        this._clearHintVisuals();
      }, CFG.HINT_LIFT_MS + CFG.HINT_FLY_MS + CFG.HINT_PAUSE_MS + CFG.HINT_RETURN_MS + 60));
    }

    _clearHintVisuals() {
      this.hintTimers.forEach((t) => clearTimeout(t));
      this.hintTimers = [];
      this.fxLayer.innerHTML = '';
    }

    /**
     * Magic Wand (Daily Free 1 + RV +1, Face-Down Priority Extraction)
     */
    triggerMagicWand() {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling || this.engine.won) return;
      this._clearHintVisuals();

      if (storage.getTotalWands() <= 0) {
        this.playRewardedVideo('rv_magic_wand', '看激励视频免费获得 1 次魔棒', () => {
          storage.grantWandFromRV(1);
          this.updateHUD();
          this._executeMagicWandNow();
        });
        return;
      }
      this._executeMagicWandNow();
    }

    _executeMagicWandNow() {
      const res = this.engine.applyMagicWand();
      if (!res.ok) {
        this.showToast('当前牌局已无需魔棒');
        return;
      }
      storage.consumeOneWand();
      sound.play('powerup_magic_wand');
      haptics.trigger('Custom', 'magic_wand');

      const pt = this._getDestinationPoint(res.dst);
      this.particles.burst(pt.x + this.layout.cardW / 2, pt.y + this.layout.cardH / 2, {
        count: 18,
        scale: 1.35,
        colors: ['#FFDE63', '#FFB33B', '#A3D85F', '#FFFFFF'],
      });
      this._saveSnapshot();
      this.renderBoard();
      this.updateHUD(true);
      this.showToast(`🪄 魔棒暗牌优先抽出：${res.card.label}${res.card.symbol} 已飞入合法位！`);

      if (res.isWin) this._handleVictory(res.timeBonus);
    }

    /**
     * 33% Smart Boost Shuffle + Exact 4-Stage Choreography (550 + 450 + 250 + 450 = 1,700ms)
     */
    triggerBoostShuffle(forceBoost = null, fastMode = false) {
      if (this.boardLocked || this.isAutoCompleting || this.isShuffling || this.engine.won) return;
      this._clearHintVisuals();
      if (this.engine.getShufflePoolSize() < 2) {
        sound.play('card_no_moves');
        this.showToast('🚫 当前无暗牌/牌库可洗（无牌可洗）');
        this.openDeadlockModal('no_shuffle');
        return;
      }

      this.isShuffling = true;
      this.boardLocked = true;
      const scale = fastMode ? 0.15 : 1.0;
      const [s1, s2, s3, s4] = CFG.SHUFFLE_STAGES_MS.map((ms) => Math.round(ms * scale));

      const cx = (this.layout.stageW - this.layout.cardW) / 2;
      const cy = (this.layout.stageH - this.layout.cardH) / 2;

      // Collect animatable face-down & stock cards
      const animCards = Array.from(this.cardsLayer.querySelectorAll('.playing-card')).filter((el) => {
        return el.dataset.zone === 'stock' || el.dataset.zone === 'waste' || !!el.querySelector('.card-face-down');
      });

      // Stage 1: Gather to center (550ms)
      animCards.forEach((el, i) => {
        el.style.transition = `left ${s1}ms ease-in-out, top ${s1}ms ease-in-out`;
        el.style.left = `${cx + (i % 2 === 0 ? -10 : 10)}px`;
        el.style.top = `${cy + (i % 5) * 1.5}px`;
      });
      haptics.trigger('ImpactMedium', 'shuffle_start');

      // Stage 2: Riffle merge (450ms) with 5 micro-shuffle slices
      setTimeout(() => {
        for (let k = 0; k < 5; k++) {
          setTimeout(() => sound.playShuffleSlice(), Math.round((k * s2) / 5));
        }
        animCards.forEach((el) => {
          el.style.transition = `left ${s2}ms ease-in-out, transform ${s2}ms ease-in-out`;
          el.style.left = `${cx}px`;
          el.style.transform = 'scale(1.04)';
        });
      }, s1);

      // Stage 3: Fast split (250ms)
      setTimeout(() => {
        animCards.forEach((el, i) => {
          el.style.transition = `left ${s3}ms ease-out, transform ${s3}ms ease-out`;
          el.style.left = `${cx + (i % 2 === 0 ? -24 : 24)}px`;
          el.style.transform = 'scale(1)';
        });
      }, s1 + s2);

      // Stage 4: Commit 33% Boosted Shuffle & Deal Back (450ms)
      setTimeout(() => {
        const res = this.engine.applyBoostedShuffle(forceBoost);
        this._saveSnapshot();
        this.renderBoard();
        this.isShuffling = false;
        this.boardLocked = false;
        haptics.trigger('ImpactLight', 'shuffle_done');
        this.showToast(res.boostTriggered
          ? `🔀 洗牌完成（触发 33% 智能助推，已置入关键好牌）`
          : `🔀 洗牌完成，已重新编排 ${res.poolSize} 张牌序`);
      }, s1 + s2 + s3 + s4);
    }

    // ==================== AUTO-COMPLETE / QUICKPLAY (300ms flight / 350ms stagger) ====================
    _checkAutoCompleteButton() {
      const btn = $('btn-autocomplete');
      const ok = this.engine.canAutoComplete() && !this.isAutoCompleting;
      btn.hidden = !ok;
    }

    runAutoComplete() {
      if (this.isAutoCompleting || this.engine.won) return;
      this.isAutoCompleting = true;
      this.boardLocked = true;
      $('btn-autocomplete').hidden = true;
      haptics.trigger('ImpactLight', 'auto_complete_start');

      const intervalMs = this.quickplayFastTestMode ? 55 : (storage.state.settings.quickPlay ? CFG.QUICKPLAY_INTERVAL_MS : 225);

      const step = () => {
        const res = this.engine.stepAutoComplete();
        if (!res || !res.ok) {
          this.isAutoCompleting = false;
          this.boardLocked = false;
          this.renderBoard();
          return;
        }
        sound.playFoundationHarmony(res.foundationStreak);
        haptics.trigger('Selection', 'quickplay_card');
        const fRect = this.slotRects.foundations[res.dst.index];
        this.particles.burst(fRect.x + this.layout.cardW / 2, fRect.y + this.layout.cardH / 2, { count: 8 });
        this.renderBoard();
        this.updateHUD(true);

        if (res.isWin) {
          this.isAutoCompleting = false;
          this.boardLocked = false;
          this._handleVictory(res.timeBonus);
        } else {
          setTimeout(step, intervalMs);
        }
      };
      step();
    }

    // ==================== DUAL-STATE DEADLOCK MODAL ('无步可走' vs '无牌可洗') ====================
    _scheduleDeadlockCheck(immediate) {
      clearTimeout(this.deadlockTimer);
      if (this.engine.won || this.isAutoCompleting) return;
      if (!immediate && this.deadlockCheckedMoves === this.engine.moves) return;
      const delay = immediate ? 120 : 480; // Gentle anti-disturb buffer per VFX Spec 8
      this.deadlockTimer = setTimeout(() => {
        const dState = this.engine.getDeadlockState();
        if (dState !== 'none') {
          this.deadlockCheckedMoves = this.engine.moves;
          this.openDeadlockModal(dState);
        }
      }, delay);
    }

    openDeadlockModal(forcedState) {
      const state = forcedState || this.engine.getDeadlockState();
      const isNoShuffle = state === 'no_shuffle';
      const wands = storage.getTotalWands();

      $('dlg-deadlock-title').textContent = isNoShuffle ? '无牌可洗' : '无步可走';
      $('deadlock-state-badge').textContent = isNoShuffle
        ? '死局状态：无牌可洗 · 牌库与暗牌已无洗牌池'
        : '死局状态：无步可走 · 可用魔棒破局或 33% 助推洗牌';
      $('deadlock-desc').textContent = isNoShuffle
        ? '场上已无剩余暗牌与牌库可重洗，建议优先使用【魔棒】破局、撤回或重开本局。'
        : '当前所有明牌与牌库均暂无推进步，优先使用【魔棒】暗牌抽出，或尝试【33% 助推洗牌】。';

      $('btn-deadlock-wand').textContent = wands > 0
        ? `🪄 使用魔棒破局 (余 ${wands} 次)`
        : '🎬 看激励视频领魔棒破局 (+1)';
      $('btn-deadlock-shuffle').disabled = isNoShuffle;
      this.openDialog('dlg-deadlock');
    }

    // ==================== VICTORY (250ms DELAY -> WATERFALL -> IAA ANTI-FORCE-KILL -> XP & PRAISE TOAST) ====================
    _handleVictory(timeBonus) {
      storage.clearSnapshot();
      iaa.recordBehavior('wins');
      // Mark persistent pendingWinAd sentinel BEFORE settlement interstitial completes (Spec 7.2 Anti-Force-Kill!)
      iaa.markPendingWinAd(true);

      const winRes = storage.recordGameWin({
        drawCount: this.engine.drawCount,
        scoreMode: this.engine.scoreMode,
        score: this.engine.score,
        timeSec: this.engine.elapsedSec,
        moves: this.engine.moves,
        usedUndo: this.engine.usedUndo,
        isReplay: this.engine.isReplay,
        dailyDate: this.engine.dailyDate,
      });

      sound.play('win_trumpet');
      haptics.trigger('Success', 'victory_win');
      this.updateHUD();

      // Performance Praise Capsule Toast check (Spec 4.3: t <= 136s && moves <= 128 && Std score >= 5600, 75% prob)
      this._maybeShowPraiseToast();

      const finishToModal = () => {
        iaa.tryInterstitial('victory_settlement');
        iaa.markPendingWinAd(false); // Normal completion clears pendingWinAd sentinel!
        this._openVictoryModal(winRes, timeBonus);
      };

      // Spec 2.3 & VFX 4.3: 250ms victory start delay before waterfall cascade
      setTimeout(() => {
        if (storage.state.settings.victoryAnim) {
          this.cascade.start(
            this.slotRects.foundations,
            this.engine.foundations,
            this.layout.cardW,
            this.layout.cardH,
            finishToModal
          );
        } else {
          finishToModal();
        }
      }, CFG.VICTORY_START_DELAY_MS);
    }

    _maybeShowPraiseToast(forceProb = false) {
      const P = CFG.PRAISE;
      const qualifies =
        this.engine.scoreMode === 'standard' &&
        this.engine.elapsedSec <= P.MAX_TIME_SEC &&
        this.engine.moves <= P.MAX_MOVES &&
        this.engine.score >= P.MIN_STD_SCORE;
      if (qualifies && (forceProb || Math.random() < P.PROBABILITY)) {
        const msg = P.MESSAGES[Math.floor(Math.random() * P.MESSAGES.length)];
        this.showPraiseToast(msg);
        return true;
      }
      return false;
    }

    _openVictoryModal(winRes, timeBonus) {
      this._victoryXpDoubled = false;
      this._lastVictoryBaseXp = winRes.xpEarned;
      sound.play(winRes.isNewBestScore ? 'new_best_alltime' : 'win_counter_increase');

      $('vic-score').textContent = this.engine.scoreMode === 'standard'
        ? String(this.engine.score)
        : (this.engine.score < 0 ? `-$${Math.abs(this.engine.score)}` : `$${this.engine.score}`);
      $('vic-time').textContent = fmtTime(this.engine.elapsedSec);
      $('vic-moves').textContent = String(this.engine.moves);
      $('vic-best-score').hidden = !winRes.isNewBestScore;
      $('vic-best-time').hidden = !winRes.isNewBestTime;
      $('vic-best-moves').hidden = !winRes.isNewBestMoves;
      $('vic-bonus-note').textContent = timeBonus > 0
        ? `胜利时间加成 +${timeBonus} 分 (公式 700,000 / max(t, 25)，上限 28,000)`
        : '';

      $('vic-flag-pill').textContent = winRes.flag.label;
      $('vic-xp-gain').textContent = `+${winRes.xpEarned} XP`;
      this._refreshVictoryXpDisplay(winRes.xpInfo);

      const chips = $('vic-unlock-chips');
      chips.innerHTML = '';
      if (winRes.xpInfo.unlockedByLevel.length) {
        winRes.xpInfo.unlockedByLevel.forEach((name) => {
          const sp = document.createElement('span');
          sp.className = 'vic-chip';
          sp.textContent = `🎉 升级解锁：${name}`;
          chips.appendChild(sp);
        });
      }
      if (winRes.puzzlePiece) {
        const sp = document.createElement('span');
        sp.className = 'vic-chip';
        sp.textContent = `🧩 第 ${winRes.puzzlePiece.act} 幕拼图 +1 (${winRes.puzzlePiece.totalUnlocked}/${winRes.puzzlePiece.totalPieces})`;
        chips.appendChild(sp);
      }
      if (winRes.dailyResult) {
        sound.play('daily_medal');
        const sp = document.createElement('span');
        sp.className = 'vic-chip';
        sp.textContent = `👑 每日挑战达成 · 本月 ${winRes.dailyResult.winsInMonth} 天`;
        chips.appendChild(sp);
      }

      const rvBtn = $('btn-vic-rv-xp');
      rvBtn.disabled = false;
      rvBtn.textContent = `🎬 看激励视频 XP 翻倍 (+${winRes.xpEarned} XP)`;
      this.openDialog('dlg-victory');
      // Re-promote Praise Capsule Toast above Victory modal top-layer if active
      const praiseEl = $('praise-toast');
      if (praiseEl && !praiseEl.hidden && typeof praiseEl.showPopover === 'function') {
        try { praiseEl.hidePopover(); praiseEl.showPopover(); } catch (_) {}
      }
    }

    _refreshVictoryXpDisplay(xpInfo) {
      const prog = storage.getXpProgress();
      $('vic-level-pill').textContent = xpInfo && xpInfo.leveledUp ? `UP! Lv.${prog.level}` : `Lv.${prog.level}`;
      $('vic-xp-fill').style.width = `${prog.pct}%`;
      $('vic-xp-detail').textContent = `${prog.xp} / ${prog.xpReq} XP · 升至 Lv.${prog.level + 1} 免费解锁俱乐部主题`;
    }

    // ==================== MODALS RENDERING (DAILY, PUZZLE, THEMES, STATS, SETTINGS, IAA) ====================
    renderDailyModal() {
      const y = this.calYear;
      const m = this.calMonth;
      const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
      $('daily-month-label').textContent = `${y}年${m + 1}月`;
      $('cal-cur-ym').textContent = ym;

      const completed = storage.state.daily.completedDates;
      const monthWins = Object.keys(completed).filter((d) => d.startsWith(ym + '-')).length;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      $('daily-month-progress').textContent = `本月已胜 ${monthWins} / ${daysInMonth} 天`;
      $('daily-trophy-bar').style.width = `${Math.min(100, Math.round((monthWins / daysInMonth) * 100))}%`;

      const row = $('daily-trophy-row');
      row.innerHTML = '';
      CFG.DAILY_TROPHIES.forEach((t) => {
        const req = t.tier === 4 ? daysInMonth : t.days;
        const earned = monthWins >= req;
        const div = document.createElement('div');
        div.className = `daily-trophy-item${earned ? ' is-earned' : ''}`;
        div.innerHTML = `
          <img src="${t.icon}" alt="${t.name}" width="40" height="40">
          <strong>${t.name}</strong>
          <span>${req}天 · +${t.xpBonus}XP</span>
        `;
        row.appendChild(div);
      });

      const grid = $('cal-grid');
      grid.innerHTML = '';
      const firstDay = new Date(y, m, 1).getDay();
      const todayStr = todayIso();
      for (let i = 0; i < firstDay; i++) {
        const e = document.createElement('div');
        e.className = 'cal-cell is-empty';
        grid.appendChild(e);
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const dStr = `${ym}-${String(day).padStart(2, '0')}`;
        const isFuture = dStr > todayStr;
        const isDone = !!completed[dStr];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cal-cell${isFuture ? ' is-future' : ''}${isDone ? ' is-done' : ''}${dStr === todayStr ? ' is-today' : ''}${dStr === this.calSelectedDate ? ' is-selected' : ''}`;
        btn.textContent = String(day);
        btn.disabled = isFuture;
        if (!isFuture) {
          btn.addEventListener('click', () => {
            this.calSelectedDate = dStr;
            this.renderDailyModal();
          });
        }
        grid.appendChild(btn);
      }

      const selDone = !!completed[this.calSelectedDate];
      $('daily-selected-info').textContent = selDone
        ? `${this.calSelectedDate} · 已完成每日挑战 👑`
        : `${this.calSelectedDate} · 点击开始挑战或观看激励视频补签`;
    }

    renderPuzzleModal() {
      const actCfg = CFG.PUZZLE_ACTS.find((a) => a.act === this.puzzleViewAct) || CFG.PUZZLE_ACTS[0];
      document.querySelectorAll('[data-puzzle-act]').forEach((b) => {
        b.classList.toggle('is-active', parseInt(b.dataset.puzzleAct, 10) === actCfg.act);
      });
      const unlocked = storage.state.puzzle.unlocked[actCfg.act] || [];
      const done = unlocked.length >= actCfg.totalPieces;
      $('puzzle-act-name').textContent = `${actCfg.title} (${actCfg.grid}×${actCfg.grid})`;
      $('puzzle-act-progress').textContent = `已收集 ${unlocked.length} / ${actCfg.totalPieces} 块 · 奖励：${actCfg.rewardLabel}`;
      $('puzzle-act-badge').textContent = done ? '已完工 🎉' : `余 ${actCfg.totalPieces - unlocked.length} 块`;

      const gridEl = $('puzzle-grid');
      gridEl.dataset.grid = String(actCfg.grid);
      gridEl.style.gridTemplateColumns = `repeat(${actCfg.grid}, 1fr)`;
      gridEl.style.gridTemplateRows = `repeat(${actCfg.grid}, 1fr)`;
      gridEl.innerHTML = '';

      const n = actCfg.grid;
      for (let i = 0; i < actCfg.totalPieces; i++) {
        const row = Math.floor(i / n);
        const col = i % n;
        const isUnlocked = unlocked.includes(i);
        const cell = document.createElement('div');
        cell.className = `puzzle-cell ${isUnlocked ? 'is-unlocked' : 'is-locked'}`;
        cell.style.backgroundImage = `url('${isUnlocked ? actCfg.art : actCfg.mosaic}')`;
        cell.style.backgroundSize = `${n * 100}% ${n * 100}%`;
        cell.style.backgroundPosition = `${n > 1 ? (col / (n - 1)) * 100 : 0}% ${n > 1 ? (row / (n - 1)) * 100 : 0}%`;
        gridEl.appendChild(cell);
      }
      $('btn-puzzle-rv-double').disabled = done;
    }

    renderThemesModal() {
      const st = storage.state;
      const prog = storage.getXpProgress();
      $('theme-xp-lvl').textContent = `Lv.${prog.level}`;
      $('theme-xp-desc').textContent = `${prog.xp}/${prog.xpReq} XP · 100% IAA 零内购，升级或激励视频免费解锁`;

      document.querySelectorAll('[data-theme-tab]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.themeTab === this.themeTab);
      });

      const grid = $('theme-grid');
      grid.innerHTML = '';

      if (this.themeTab === 'bg') {
        CFG.TABLE_THEMES.forEach((t) => {
          const unlocked = st.unlockedThemes.includes(t.id) || t.unlockType === 'free' || (t.unlockLevel && st.level >= t.unlockLevel);
          const equipped = st.settings.themeId === t.id;
          const swatchBg = t.mode === 'solid'
            ? t.solidHex
            : (t.mode === 'light_custom'
              ? 'linear-gradient(180deg, rgba(0,0,0,0.36), #D8CEBC 25%, #D8CEBC 75%, rgba(0,0,0,0.36))'
              : `radial-gradient(circle, rgb(${t.centerTargetRgb.join(',')}) 15%, rgb(${t.edgeTargetRgb.join(',')}) 100%)`);

          const item = document.createElement('div');
          item.className = `theme-item${equipped ? ' is-equipped' : ''}`;
          item.dataset.themeId = t.id;
          item.innerHTML = `
            <div class="theme-swatch" style="background: ${swatchBg};"></div>
            <div class="theme-name">${t.name}</div>
            <div class="theme-sub">${t.subtitle}</div>
            <div class="theme-badge">${equipped ? '✓ 使用中' : (unlocked ? '点击装备' : (t.unlockType === 'rv' ? '🎬 激励解锁' : `Lv.${t.unlockLevel} 或 🎬 解锁`))}</div>
          `;
          item.addEventListener('click', () => this._selectTheme('bg', t, unlocked));
          grid.appendChild(item);
        });
      } else if (this.themeTab === 'back') {
        CFG.CARD_BACKS.forEach((bk) => {
          const unlocked = st.unlockedBacks.includes(bk.id) || bk.unlockType === 'free' || (bk.unlockLevel && st.level >= bk.unlockLevel);
          const equipped = st.settings.backId === bk.id;
          const item = document.createElement('div');
          item.className = `theme-item${equipped ? ' is-equipped' : ''}`;
          item.innerHTML = `
            <img class="theme-back-img" src="${bk.src}" alt="${bk.name}" width="66" height="94">
            <div class="theme-name">${bk.name}</div>
            <div class="theme-sub">${bk.subtitle}</div>
            <div class="theme-badge">${equipped ? '✓ 使用中' : (unlocked ? '点击装备' : '🎬 激励解锁')}</div>
          `;
          item.addEventListener('click', () => this._selectTheme('back', bk, unlocked));
          grid.appendChild(item);
        });
      } else {
        CFG.CARD_FACES.forEach((fc) => {
          const equipped = st.settings.cardFace === fc.id;
          const isX = fc.id === 'xlarge';
          const item = document.createElement('div');
          item.className = `theme-item${equipped ? ' is-equipped' : ''}`;
          item.innerHTML = `
            <div class="theme-face-preview">
              <div class="mini-card${isX ? ' is-xlarge' : ''}" style="color: #C20005;">
                <div class="mini-card-top"><span>Q</span><span>♥</span></div>
                <img src="${CFG.COURT_ART.red_12}" alt="红桃Q" width="50" height="52">
              </div>
              <div class="mini-card${isX ? ' is-xlarge' : ''}" style="color: #262324;">
                <div class="mini-card-top"><span>K</span><span>♠</span></div>
                <img src="${CFG.COURT_ART.black_13}" alt="黑桃K" width="50" height="52">
              </div>
            </div>
            <div class="theme-name">${fc.name}</div>
            <div class="theme-sub">${fc.subtitle}</div>
            <div class="theme-badge">${equipped ? '✓ 使用中' : '一键免费切换'}</div>
          `;
          item.addEventListener('click', () => {
            st.settings.cardFace = fc.id;
            storage.save();
            this._applyThemeAndSettings();
            this.renderBoard();
            this.renderThemesModal();
            this.showToast(`已切换为【${fc.name}】`);
          });
          grid.appendChild(item);
        });
      }
    }

    _selectTheme(kind, obj, unlocked) {
      const st = storage.state;
      const list = kind === 'bg' ? st.unlockedThemes : st.unlockedBacks;
      const key = kind === 'bg' ? 'themeId' : 'backId';
      if (unlocked) {
        if (!list.includes(obj.id)) list.push(obj.id);
        st.settings[key] = obj.id;
        storage.save();
        this._applyThemeAndSettings();
        this.renderBoard();
        this.renderThemesModal();
        this.showToast(`已装备【${obj.name}】`);
        return;
      }
      this.closeDialog('dlg-themes');
      this.playRewardedVideo('rv_theme_unlock', `免费解锁【${obj.name}】`, () => {
        if (!list.includes(obj.id)) list.push(obj.id);
        st.settings[key] = obj.id;
        storage.save();
        this._applyThemeAndSettings();
        this.renderBoard();
        this.renderThemesModal();
        this.openDialog('dlg-themes');
        this.showToast(`🎉 已通过激励视频免费解锁并装备【${obj.name}】`);
      });
    }

    renderStatsModal() {
      document.querySelectorAll('[data-stats-mode]').forEach((b) => {
        b.classList.toggle('is-active', parseInt(b.dataset.statsMode, 10) === this.statsMode);
      });
      const rows = storage.getFormattedStats(this.statsMode);
      const list = $('stats-list');
      list.innerHTML = '';
      rows.forEach((r) => {
        const div = document.createElement('div');
        div.className = 'stat-row';
        div.innerHTML = `<dt>${r.label}</dt><dd>${r.value}</dd>`;
        list.appendChild(div);
      });
    }

    renderSettingsModal() {
      const s = storage.state.settings;
      $('set-draw3').checked = s.drawCount === 3;
      $('set-d1-show3').checked = !!s.draw1Show3Waste;
      document.querySelectorAll('[data-scoremode]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.scoremode === s.scoreMode);
      });
      $('set-vegas-cum-bar').hidden = s.scoreMode !== 'vegas_cumulative';
      const cumVal = storage.getStatBucket(s.drawCount).vegasCumCurrent;
      $('set-vegas-cum-val').textContent = cumVal < 0 ? `-$${Math.abs(cumVal)}` : `$${cumVal}`;

      $('set-xlarge').checked = s.cardFace === 'xlarge';
      $('set-lefthand').checked = !!s.leftHand;
      $('set-quickplay').checked = !!s.quickPlay;
      $('set-showtimer').checked = !!s.showTimer;
      $('set-victoryanim').checked = !!s.victoryAnim;
      $('set-sound').checked = !!s.sound;
      $('set-haptics').checked = !!s.haptics;

      const hst = haptics.getStatus();
      $('set-haptic-telemetry').textContent = `9级触觉引擎 (${hst.levelCount}档)：${hst.enabled ? '开启' : '待机'} · 已触发 ${hst.totalFired} 次`;
    }

    renderIaaModal() {
      const snap = iaa.getSnapshot();
      $('iaa-banner-prefetch').textContent = snap.bannerPrefetched
        ? '✅ 已就绪 (≥10s)'
        : `⏳ 倒计时 ${snap.bannerPrefetchRemSec}s / 10s`;
      $('iaa-inter-prefetch').textContent = snap.interstitialPrefetched
        ? '✅ 已就绪 (≥120s)'
        : `⏳ 倒计时 ${snap.interstitialPrefetchRemSec}s / 120s`;
      $('iaa-banner-tier').textContent = `${snap.bannerState.designPx} px (${snap.bannerState.tier})`;

      const curOverride = storage.state.settings.bannerTierOverride || 'auto';
      document.querySelectorAll('[data-banner-mode]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.bannerMode === curOverride);
      });

      const t = snap.cooldownTuple;
      $('iaa-tuple-summary').textContent = `冷却4元组：新手免期 ${t.newbieGraceGames}局 · 过渡 ${t.transitionGames}局(${t.transitionCooldownSec}s) · 稳态 ${t.steadyCooldownSec}s`;
      $('iaa-phase-status').textContent = `当前阶段：${snap.phaseInfo.label} · 剩余冷却 ${snap.cooldownRemainingSec}s · 已运行 ${snap.sessionElapsedSec}s`;

      const c = snap.counters7D;
      const items7D = [
        ['1. 新局数', c.newGames],
        ['2. 胜局数', c.wins],
        ['3. 负局数', c.losses],
        ['4. 重开数', c.replays],
        ['5. 激励展示数', c.rewardedShown],
        ['6. 赢后强杀规避广告', c.forceKillAfterWin],
        ['7. 广告期强杀', c.forceKillDuringAd],
      ];
      const grid7 = $('iaa-7d-grid');
      grid7.innerHTML = '';
      items7D.forEach(([lbl, val]) => {
        const div = document.createElement('div');
        div.className = 'iaa-stat';
        div.innerHTML = `<span>${lbl}</span><strong class="tabular-num">${val}</strong>`;
        grid7.appendChild(div);
      });

      const logEl = $('iaa-log-list');
      logEl.innerHTML = '';
      if (!snap.log.length) {
        const li = document.createElement('li');
        li.textContent = '暂无门控日志，点击上方按钮实时验证 10s/120s 预取、4元组冷却与反强杀标记。';
        logEl.appendChild(li);
      } else {
        snap.log.slice(0, 12).forEach((entry) => {
          const li = document.createElement('li');
          li.textContent = `[${entry.time}] ${entry.allowed ? '✅' : '⛔'} (${entry.placement}) ${entry.reason}`;
          logEl.appendChild(li);
        });
      }
    }
  }

  window.SolitaireApp.SolitaireUI = SolitaireUI;
})();
