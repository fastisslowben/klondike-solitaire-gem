/**
 * UI Controller, Board Geometry Engine, Single-Pointer Interaction System,
 * and Peripheral Systems Manager for Classic Klondike Solitaire.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;
  const DEALS = window.SolitaireApp.DEALS;
  const sound = window.SolitaireApp.sound;
  const haptics = window.SolitaireApp.haptics;
  const storage = window.SolitaireApp.storage;
  const monetization = window.SolitaireApp.monetization;
  const VFX = window.SolitaireApp.VFX;

  const $ = (id) => document.getElementById(id);

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  class SolitaireUI {
    constructor(engine) {
      this.engine = engine;
      this.shell = $('app-shell');
      this.viewHome = $('view-home');
      this.viewGame = $('view-game');
      this.boardStage = $('board-stage');
      this.slotsLayer = $('slots-layer');
      this.cardsLayer = $('cards-layer');
      this.fxLayer = $('fx-layer');
      this.dragLayer = $('drag-layer');

      this.particles = new VFX.SharedParticleEmitter($('particle-canvas'));
      this.cascade = new VFX.ParabolicCardBatchRenderer($('cascade-canvas'), $('cascade-skip-hint'));
      this.wheel = new VFX.MultiplierWheelController($('wheel-pointer'), $('wheel-btn-label'));

      // Layout & Auto-Shrink state
      this.layout = { cardW: 48, cardH: 72, gapH: 4, marginH: 6, topY: 10, tableauY: 100 };
      this.colShrunk = [false, false, false, false, false, false, false];
      this.reboundTimers = [null, null, null, null, null, null, null];
      this.slotRects = { foundations: [], tableau: [], stock: null, waste: null };

      // Single-pointer lock & interaction state
      this.activePointerId = null;
      this.dragState = null;
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockPromptShownForMoves = -1;
      this.autoHintTimer = null;
      this.gameTimerInterval = null;
      this.monetizationTickInterval = null;

      // Modal sub-states
      this.shopTab = 'bg';
      this.statsMode = 1;
      this.puzzleViewAct = 1;
      this.giftSelectedTier = 1;
      this.calYear = new Date().getFullYear();
      this.calMonth = new Date().getMonth(); // 0..11
      this.calSelectedDate = todayIso();
      this.victoryClaimed = false;
      this.victoryBaseCoins = 15;
      this._pendingConfirmCb = null;
      this._pendingAdCb = null;
      this._adTimerId = null;
    }

    init() {
      this._installDialogClosedByFallback();
      this._bindGlobalEvents();
      this._applyAllSettingsToDOM();
      this.renderHome();
      this._startTimers();

      // Update Haptics telemetry live
      haptics.onChange((st) => {
        const el = $('set-haptic-telemetry');
        if (el) {
          el.textContent = `触觉节流器：${st.throttleMs}ms 最小间隔 · 已触发 ${st.totalFired} 次 / 节流拦截 ${st.totalThrottled} 次`;
        }
      });

      // Update Monetization UI live
      monetization.onChange(() => {
        this.updateBannerVisibility();
        if ($('dlg-monetization').open) this.renderMonetizationModal();
      });

      // Resize observer for crisp multi-viewport card geometry
      window.addEventListener('resize', () => {
        if (!this.viewGame.hidden) {
          this.renderBoard();
        }
      });

      // Pause timer on tab hide (Spec 5.2)
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && !this.viewGame.hidden) {
          this._saveCurrentSnapshot();
        }
      });
    }

    // Modern Web Guidance fallback for browsers without native dialog closedby="any"
    _installDialogClosedByFallback() {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      const outside = (e, dlg) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      document.querySelectorAll('dialog[closedby="any"]').forEach((dlg) => {
        let pressedOut = false;
        dlg.addEventListener('pointerdown', (e) => { pressedOut = outside(e, dlg); });
        dlg.addEventListener('pointerup', (e) => {
          if (pressedOut && outside(e, dlg)) this.closeDialog(dlg.id);
        });
      });
    }

    openDialog(id) {
      const dlg = $(id);
      if (!dlg || dlg.open) return;
      sound.play('audio_popup_enter');
      dlg.showModal();
    }

    closeDialog(id) {
      const dlg = $(id);
      if (!dlg || !dlg.open) return;
      sound.play('audio_popup_exit');
      dlg.close();
    }

    showToast(msg, duration = 2200) {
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
      }, duration);
    }

    askConfirm(title, message, confirmLabel, onConfirm) {
      $('dlg-confirm-title').textContent = title;
      $('dlg-confirm-msg').textContent = message;
      const confirmBtn = $('dlg-confirm').querySelector('button[value="confirm"]');
      if (confirmBtn) confirmBtn.textContent = confirmLabel || '确认';
      this._pendingConfirmCb = onConfirm;
      this.openDialog('dlg-confirm');
    }

    // Simulated Rewarded Video Player (decouples impression vs full-completion reward!)
    playRewardedVideo(placementId, titleText, onRewardComplete) {
      const dlg = $('dlg-ad');
      $('ad-type-badge').textContent = '激励视频模拟';
      $('dlg-ad-title').textContent = titleText || '观看激励视频领取奖励';
      $('ad-desc').textContent = '完整观看结束后自动解锁奖励，并刷新 60 秒全屏共享免插屏冷却。';
      const fill = $('ad-progress-fill');
      const timerEl = $('ad-countdown');
      const claimBtn = $('btn-ad-claim');
      fill.style.width = '0%';
      claimBtn.disabled = true;
      timerEl.textContent = '2.0s';

      this._pendingAdCb = () => {
        monetization.completeRewardedVideo(placementId);
        if (typeof onRewardComplete === 'function') onRewardComplete();
      };

      this.openDialog('dlg-ad');
      const totalMs = 1800;
      const start = performance.now();
      clearInterval(this._adTimerId);
      this._adTimerId = setInterval(() => {
        const elapsed = performance.now() - start;
        const pct = Math.min(100, (elapsed / totalMs) * 100);
        fill.style.width = `${pct.toFixed(1)}%`;
        const rem = Math.max(0, (totalMs - elapsed) / 1000);
        timerEl.textContent = `${rem.toFixed(1)}s`;
        if (elapsed >= totalMs) {
          clearInterval(this._adTimerId);
          timerEl.textContent = '已完成 ✓';
          claimBtn.disabled = false;
        }
      }, 60);
    }

    _bindGlobalEvents() {
      // Unlock Web Audio on first user interaction
      const unlockAudio = () => {
        sound.init();
        window.removeEventListener('pointerdown', unlockAudio);
      };
      window.addEventListener('pointerdown', unlockAudio);

      // Close dialog buttons
      document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptics.trigger('selection', 'ui_close');
          this.closeDialog(btn.dataset.closeDialog);
        });
      });

      // Confirm dialog returnValue handling (Modern Web Guidance!)
      const confirmDlg = $('dlg-confirm');
      confirmDlg.addEventListener('close', () => {
        const val = confirmDlg.returnValue;
        confirmDlg.returnValue = '';
        if (val === 'confirm' && typeof this._pendingConfirmCb === 'function') {
          this._pendingConfirmCb();
        }
        this._pendingConfirmCb = null;
      });

      // Simulated Ad Player controls
      $('btn-ad-skip-early').addEventListener('click', () => {
        clearInterval(this._adTimerId);
        this._pendingAdCb = null;
        this.closeDialog('dlg-ad');
        this.showToast('未完整观看视频，未发放奖励');
      });
      $('btn-ad-claim').addEventListener('click', () => {
        clearInterval(this._adTimerId);
        const cb = this._pendingAdCb;
        this._pendingAdCb = null;
        this.closeDialog('dlg-ad');
        if (cb) cb();
      });

      // ---- Home Screen Buttons ----
      $('btn-home-play').addEventListener('click', () => {
        haptics.trigger('selection', 'home_play');
        const snap = storage.loadSnapshot();
        if (snap && !snap.won) {
          this.engine.restoreSnapshot(snap);
          this.showGameView();
          this.renderBoard();
          this.showToast('已无缝恢复上次对局进度');
        } else {
          this.startNewGame('auto');
        }
      });
      $('btn-home-newmenu').addEventListener('click', () => this.openDialog('dlg-newgame'));
      $('btn-home-shop').addEventListener('click', () => { this.renderShop(); this.openDialog('dlg-shop'); });
      $('btn-home-coins').addEventListener('click', () => { this.renderShop(); this.openDialog('dlg-shop'); });
      $('btn-home-jokers').addEventListener('click', () => { this.openDialog('dlg-newgame'); });
      $('btn-home-stats').addEventListener('click', () => { this.renderStats(); this.openDialog('dlg-stats'); });
      $('btn-home-settings').addEventListener('click', () => { this.renderSettings(); this.openDialog('dlg-settings'); });
      $('btn-home-monetization').addEventListener('click', () => { this.renderMonetizationModal(); this.openDialog('dlg-monetization'); });
      $('btn-open-daily').addEventListener('click', () => { this.renderDailyModal(); this.openDialog('dlg-daily'); });
      $('btn-open-puzzle').addEventListener('click', () => { this.renderPuzzleModal(); this.openDialog('dlg-puzzle'); });
      $('btn-open-gifts').addEventListener('click', () => { this.renderGiftModal(); this.openDialog('dlg-gift'); });

      // ---- In-Game HUD & 5-Key Bottom Nav ----
      $('btn-back-home').addEventListener('click', () => {
        haptics.trigger('selection', 'back_home');
        this._saveCurrentSnapshot();
        monetization.tryInterstitial('game_gohome');
        this.showHomeView();
      });
      $('btn-game-joker').addEventListener('click', () => this.handleBoardJokerClick());
      $('btn-game-monetization').addEventListener('click', () => { this.renderMonetizationModal(); this.openDialog('dlg-monetization'); });
      $('btn-banner-remove').addEventListener('click', () => { this.renderMonetizationModal(); this.openDialog('dlg-monetization'); });

      $('nav-settings').addEventListener('click', () => { haptics.trigger('selection', 'nav'); this.renderSettings(); this.openDialog('dlg-settings'); });
      $('nav-shop').addEventListener('click', () => { haptics.trigger('selection', 'nav'); this.renderShop(); this.openDialog('dlg-shop'); });
      $('nav-newgame').addEventListener('click', () => { haptics.trigger('selection', 'nav'); this.openDialog('dlg-newgame'); });
      $('nav-hint').addEventListener('click', () => { haptics.trigger('selection', 'nav'); this.triggerHint(); });
      $('nav-undo').addEventListener('click', () => { haptics.trigger('selection', 'nav'); this.triggerUndo(); });
      $('btn-autocomplete').addEventListener('click', () => this.runAutoComplete());

      // ---- New Game Modal ----
      $('btn-deal-winning').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        monetization.tryInterstitial('game_new');
        this.startNewGame('winning');
      });
      $('btn-deal-replay').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        monetization.tryInterstitial('game_replay');
        this.replayCurrentGame();
      });
      $('btn-deal-random').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        monetization.tryInterstitial('game_new');
        this.startNewGame('random');
      });
      $('btn-deal-icebreaker').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.startNewGame('icebreaker');
      });
      $('btn-deal-deadlock-demo').addEventListener('click', () => {
        this.closeDialog('dlg-newgame');
        this.startNewGame('deadlock_demo');
      });

      // ---- Deadlock & Joker Modal ----
      $('btn-deadlock-use-joker').addEventListener('click', () => this.executeJokerFromModal());
      $('btn-deadlock-ad-joker').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        this.playRewardedVideo('joker_rescue', '领取免费紫金霓虹万能卡', () => {
          storage.state.jokers += 1;
          storage.save();
          this.updateHUD();
          this.renderHome();
          this.showToast('🎉 获得 1 张紫金霓虹万能卡，正在为您破局！');
          this.executeJokerRescue();
        });
      });
      $('btn-deadlock-undo').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        this.triggerUndo();
      });
      $('btn-deadlock-replay').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        monetization.tryInterstitial('game_losereplay');
        this.replayCurrentGame();
      });
      $('btn-deadlock-new').addEventListener('click', () => {
        this.closeDialog('dlg-deadlock');
        if (this.engine.moves > 0 && !this.engine.won) {
          storage.recordGameLoss({
            drawCount: this.engine.drawCount,
            scoreMode: this.engine.scoreMode,
            score: this.engine.score,
          });
        }
        monetization.tryInterstitial('game_lose');
        this.startNewGame('winning');
      });

      // ---- Victory Settlement & Multiplier Wheel ----
      $('btn-vic-wheel-ad').addEventListener('click', () => {
        if (this.victoryClaimed) return;
        const frozen = this.wheel.freeze();
        this.playRewardedVideo('wheel_multiplier', `锁定 ×${frozen.mult} 倍率 (+${frozen.coins} 金币)`, () => {
          this.victoryClaimed = true;
          storage.state.coins += frozen.coins;
          storage.save();
          sound.play('audio_collect_coins');
          $('btn-vic-wheel-ad').disabled = true;
          $('wheel-btn-label').textContent = `已领取 ×${frozen.mult} (+${frozen.coins} 金币) ✓`;
          this.renderHome();
          this.showToast(`🪙 获得 ${frozen.coins} 金币 (×${frozen.mult})！`);
        });
      });
      $('btn-vic-next').addEventListener('click', () => {
        this._claimBaseVictoryCoinsIfNeeded();
        this.wheel.stop();
        this.closeDialog('dlg-victory');
        // Victory Gate 2 fallback (silently skipped if Gate 1 or Wheel Rewarded Video refreshed 60s lock!)
        monetization.triggerVictoryGate2('game_nextdeal');
        this.startNewGame('winning');
      });
      $('btn-vic-home').addEventListener('click', () => {
        this._claimBaseVictoryCoinsIfNeeded();
        this.wheel.stop();
        this.closeDialog('dlg-victory');
        monetization.triggerVictoryGate2('game_gohome');
        this.showHomeView();
      });

      // ---- 7-Color 3D Gift Box Modal ----
      $('btn-gift-open-action').addEventListener('click', () => this.openSelectedGiftBox());
      $('btn-protect-streak').addEventListener('click', () => {
        this.closeDialog('dlg-gift');
        this.playRewardedVideo('streak_protect', '保护 7 色连胜进度', () => {
          if (storage.restoreBrokenStreak()) {
            this.showToast('🛡️ 连胜进度已成功恢复！');
            this.renderHome();
            this.renderGiftModal();
            this.openDialog('dlg-gift');
          }
        });
      });

      // ---- Daily Challenge Modal ----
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
      $('btn-daily-quick-makeup').addEventListener('click', () => {
        const dStr = this.calSelectedDate;
        if (storage.state.daily.completedDates[dStr]) {
          this.showToast('该日期已完成挑战 👑');
          return;
        }
        this.closeDialog('dlg-daily');
        this.playRewardedVideo('daily_makeup', `补签每日挑战 (${dStr})`, () => {
          storage.state.daily.completedDates[dStr] = { score: 850, timeSec: 95, moves: 78, makeup: true };
          const ym = dStr.slice(0, 7);
          const res = storage.checkDailyTrophies(ym);
          storage.save();
          sound.play('daily_crown');
          this.showToast(`👑 已补签 ${dStr}！本月累计 ${res.winsInMonth} 天`);
          this.renderHome();
          this.renderDailyModal();
          this.openDialog('dlg-daily');
        });
      });

      // ---- 3-Act Jigsaw Puzzle Modal ----
      document.querySelectorAll('[data-puzzle-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.puzzleViewAct = parseInt(btn.dataset.puzzleAct, 10);
          this.renderPuzzleModal();
        });
      });
      $('btn-puzzle-reveal-one').addEventListener('click', () => {
        const cost = 20;
        if (storage.state.coins < cost) {
          this.showToast('金币不足 20，可通过牌局胜利或商店免费视频获取');
          return;
        }
        const actCfg = CFG.PUZZLE_ACTS.find((a) => a.act === this.puzzleViewAct);
        const curUnlocked = storage.state.puzzle.unlocked[this.puzzleViewAct] || [];
        if (curUnlocked.length >= actCfg.totalPieces) {
          this.showToast('当前幕拼图已全部集齐！');
          return;
        }
        storage.state.coins -= cost;
        const res = storage.unlockNextPuzzlePiece(this.puzzleViewAct);
        sound.play('finish7');
        this.renderPuzzleModal();
        this.renderHome();
        if (res && res.actCompleted) {
          sound.play('won');
          this.showToast(`🎉 恭喜集齐第 ${res.act} 幕拼图！奖励 +${actCfg.rewardCoins}金币 +${actCfg.rewardJokers}万能卡`);
        }
      });
      $('btn-puzzle-play').addEventListener('click', () => {
        this.closeDialog('dlg-puzzle');
        if (this.viewGame.hidden) {
          this.startNewGame('auto');
        }
      });

      // ---- Theme Shop Modal ----
      document.querySelectorAll('[data-shop-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.shopTab = btn.dataset.shopTab;
          this.renderShop();
        });
      });
      $('btn-shop-free-coins').addEventListener('click', () => {
        this.closeDialog('dlg-shop');
        this.playRewardedVideo('shop_free_coins', '商店免费领取 +40 金币', () => {
          storage.state.coins += CFG.MONETIZATION.REWARD_COINS_AMOUNT;
          storage.save();
          sound.play('audio_collect_coins');
          this.renderHome();
          this.renderShop();
          this.openDialog('dlg-shop');
          this.showToast('🪙 已领取 +40 金币！');
        });
      });

      // ---- 17-Metric Stats Modal ----
      document.querySelectorAll('[data-stats-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.statsMode = parseInt(btn.dataset.statsMode, 10);
          this.renderStats();
        });
      });
      $('btn-stats-reset').addEventListener('click', () => {
        const modeName = this.statsMode === 3 ? '翻 3 张 (Draw 3)' : '翻 1 张 (Draw 1)';
        this.askConfirm(
          '确认重置统计数据？',
          `将永久清空【${modeName}】的全部 17 项战绩记录，且无法撤销。`,
          '确认清空',
          () => {
            storage.resetStats(this.statsMode);
            this.renderStats();
            this.showToast(`已重置 ${modeName} 统计数据`);
          }
        );
      });

      // ---- Settings Modal ----
      this._bindSettingsControls();

      // ---- Monetization Simulator Modal ----
      this._bindMonetizationSimControls();

      // ---- Board Pointer Interaction (Single-Pointer Lock) ----
      this.boardStage.addEventListener('pointerdown', (e) => this._onBoardPointerDown(e));
      window.addEventListener('pointermove', (e) => this._onBoardPointerMove(e));
      window.addEventListener('pointerup', (e) => this._onBoardPointerUp(e));
      window.addEventListener('pointercancel', (e) => this._onBoardPointerUp(e));
    }

    _bindSettingsControls() {
      const s = () => storage.state.settings;

      $('set-draw3').addEventListener('change', (e) => {
        s().drawCount = e.target.checked ? 3 : 1;
        storage.save();
        if (!this.viewGame.hidden && this.engine.moves > 0) {
          this.showToast('翻牌张数设置将在下一局生效');
        } else if (!this.viewGame.hidden) {
          this.replayCurrentGame();
        }
      });

      document.querySelectorAll('[data-scoremode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.scoremode;
          s().scoreMode = mode;
          storage.save();
          this.renderSettings();
          if (!this.viewGame.hidden && this.engine.moves > 0) {
            this.showToast('新计分模式将在下一局生效');
          } else if (!this.viewGame.hidden) {
            this.replayCurrentGame();
          }
        });
      });

      $('btn-reset-vegas-cum').addEventListener('click', () => {
        this.askConfirm(
          '重置维加斯累计分？',
          '此操作将把您的维加斯累计余额清零重置为 $0，无法撤销。',
          '确认重置',
          () => {
            storage.resetVegasCumulative();
            this.renderSettings();
            this.showToast('维加斯累计余额已重置为 $0');
          }
        );
      });

      $('set-bigfont').addEventListener('change', (e) => {
        s().cardFace = e.target.checked ? 'bigfont' : 'classic';
        storage.save();
        this._applyAllSettingsToDOM();
        if (!this.viewGame.hidden) this.renderBoard();
      });

      $('set-lefthand').addEventListener('change', (e) => {
        s().leftHand = e.target.checked;
        storage.save();
        this._applyAllSettingsToDOM();
        if (!this.viewGame.hidden) this.renderBoard();
      });

      $('set-quickplay').addEventListener('change', (e) => { s().quickPlay = e.target.checked; storage.save(); });
      $('set-autocollect').addEventListener('change', (e) => {
        s().autoCollect = e.target.checked ? 'auto' : 'manual';
        storage.save();
        this._checkAutoCompleteBanner();
      });
      $('set-autoshrink').addEventListener('change', (e) => {
        s().autoShrink = e.target.checked;
        storage.save();
        if (!this.viewGame.hidden) this.renderBoard();
      });
      $('set-autohints').addEventListener('change', (e) => { s().autoHints = e.target.checked; storage.save(); this._resetAutoHintTimer(); });
      $('set-jokerbtn').addEventListener('change', (e) => {
        s().showJokerBtn = e.target.checked;
        storage.save();
        this._applyAllSettingsToDOM();
      });
      $('set-showtimer').addEventListener('change', (e) => {
        s().showTimer = e.target.checked;
        storage.save();
        this._applyAllSettingsToDOM();
      });
      $('set-sound').addEventListener('change', (e) => {
        s().sound = e.target.checked;
        sound.setEnabled(s().sound);
        storage.save();
      });
      $('set-haptics').addEventListener('change', (e) => {
        s().haptics = e.target.checked;
        haptics.setEnabled(s().haptics);
        storage.save();
        if (s().haptics) haptics.trigger('light', 'settings_toggle');
      });

      $('btn-open-monetization-from-settings').addEventListener('click', () => {
        this.closeDialog('dlg-settings');
        this.renderMonetizationModal();
        this.openDialog('dlg-monetization');
      });
    }

    _bindMonetizationSimControls() {
      $('btn-mon-toggle-noads').addEventListener('click', () => {
        const next = !storage.state.monetization.removeAds;
        monetization.setRemoveAds(next);
        this.updateBannerVisibility();
        this.renderMonetizationModal();
        this.renderHome();
      });
      $('btn-mon-add-progress').addEventListener('click', () => {
        monetization.simulateAddProgress(3, 600);
        this.updateBannerVisibility();
        this.renderMonetizationModal();
      });
      $('btn-mon-try-inter').addEventListener('click', () => {
        const g1 = monetization.triggerVictoryGate1();
        const g2 = monetization.triggerVictoryGate2('game_nextdeal');
        this.showToast(`Gate1: ${g1.allowed ? '播放' : '拦截'} | Gate2: ${g2.allowed ? '补展' : '冷却放行'}`);
        this.renderMonetizationModal();
      });
      $('btn-mon-try-reward').addEventListener('click', () => {
        this.closeDialog('dlg-monetization');
        this.playRewardedVideo('sim_reward_test', '测试激励视频 (验证刷新 60s 冷却)', () => {
          this.renderMonetizationModal();
          this.openDialog('dlg-monetization');
        });
      });
      $('btn-mon-coin-iap').addEventListener('click', () => {
        monetization.simulateCoinIap();
        this.renderHome();
        this.renderMonetizationModal();
      });
      $('btn-mon-bg60').addEventListener('click', () => {
        monetization.simulateBackgroundElapsed(65);
        this.renderMonetizationModal();
      });
      $('btn-mon-cold').addEventListener('click', () => {
        monetization.simulateColdStart();
        this.renderMonetizationModal();
      });
      $('btn-mon-midnight').addEventListener('click', () => {
        monetization.simulateMidnightRollover();
        this.renderMonetizationModal();
      });
    }

    _startTimers() {
      // 1-second gameplay timer + totalPlaySeconds tracker
      this.gameTimerInterval = setInterval(() => {
        const anyModalOpen = !!document.querySelector('dialog[open]');
        if (!document.hidden) {
          storage.state.totalPlaySeconds += 1;
        }
        if (!this.viewGame.hidden && !anyModalOpen && !document.hidden && this.engine.timerStarted && !this.engine.won) {
          this.engine.elapsedSec += 1;
          $('hud-time').textContent = fmtTime(this.engine.elapsedSec);
        }
        if ($('dlg-monetization').open) {
          $('mon-cooldown-val').textContent = `${monetization.getCooldownRemainingSec()}s`;
        }
      }, 1000);
    }

    _applyAllSettingsToDOM() {
      const s = storage.state.settings;
      sound.setEnabled(s.sound);
      haptics.setEnabled(s.haptics);

      this.shell.dataset.face = s.cardFace;
      this.shell.dataset.lefthand = String(!!s.leftHand);

      const bg = CFG.BACKGROUNDS.find((b) => b.id === s.bgId) || CFG.BACKGROUNDS[0];
      $('table-bg-img').src = bg.src;
      document.documentElement.style.setProperty('--table-primary', bg.centerColor);
      document.documentElement.style.setProperty('--hud-header', bg.topColor);
      document.documentElement.style.setProperty('--bottom-bar', bg.bottomColor);

      // Ambient sakura petals for animated theme
      const sakuraLayer = $('sakura-layer');
      sakuraLayer.innerHTML = '';
      if (bg.animatedPetals) {
        for (let i = 0; i < 8; i++) {
          const p = document.createElement('span');
          p.className = 'sakura-petal';
          p.style.left = `${(i % 2 === 0 ? 4 + i * 3 : 82 + (i % 4) * 4)}%`;
          p.style.animationDelay = `${(i * 0.95).toFixed(2)}s`;
          sakuraLayer.appendChild(p);
        }
      }

      $('hud-time-wrap').style.display = s.showTimer ? '' : 'none';
      $('btn-game-joker').style.display = s.showJokerBtn ? '' : 'none';
      this.updateBannerVisibility();
    }

    updateBannerVisibility() {
      const evalRes = monetization.evaluateBanner();
      if (storage.state.monetization.removeAds) {
        this.shell.dataset.banner = 'removed';
        $('home-noads-tag').textContent = '已去广告';
      } else if (evalRes.visible) {
        this.shell.dataset.banner = 'active';
        $('banner-status-text').textContent = 'Banner 激活中 · 50dp 底部安全隔离';
        $('home-noads-tag').textContent = 'AD门控';
      } else {
        this.shell.dataset.banner = 'protected';
        $('banner-status-text').textContent = `新手保护中 (${storage.state.totalWins}/1胜 · ${Math.floor(storage.state.totalPlaySeconds)}/300s)`;
        $('home-noads-tag').textContent = 'AD门控';
      }
      if (!this.viewGame.hidden) {
        requestAnimationFrame(() => this.renderBoard());
      }
    }

    // ==================== VIEWS SWITCHING ====================
    showHomeView() {
      this.cascade.stop(false);
      this.viewGame.hidden = true;
      this.viewHome.hidden = false;
      this.shell.dataset.view = 'home';
      this.renderHome();
    }

    showGameView() {
      this.viewHome.hidden = true;
      this.viewGame.hidden = false;
      this.shell.dataset.view = 'game';
      this.renderBoard();
    }

    // ==================== HOME LOBBY RENDERING ====================
    renderHome() {
      const st = storage.state;
      $('home-coins-val').textContent = String(st.coins);
      $('home-jokers-val').textContent = String(st.jokers);
      $('home-level-badge').textContent = `Lv.${st.level}`;

      const snap = storage.loadSnapshot();
      $('btn-home-play').textContent = (snap && !snap.won)
        ? `继续当前牌局 (${snap.moves || 0} 步)`
        : (st.firstDealPlayed ? '开始新活局 (Winning Deal)' : '⚡ 开始破冰首局 (3秒收 A♣)');

      // Daily Challenge summary
      const today = todayIso();
      const ym = today.slice(0, 7);
      const monthWins = Object.keys(st.daily.completedDates).filter((d) => d.startsWith(ym + '-')).length;
      $('home-daily-date').textContent = today;
      $('home-daily-count').textContent = String(monthWins);
      document.querySelectorAll('.trophy-mini').forEach((el) => {
        const tier = parseInt(el.dataset.tier, 10);
        const key = `${ym}:${tier}`;
        el.classList.toggle('is-earned', !!st.daily.claimedTrophies[key]);
      });

      // 3-Act Puzzle summary
      const activeAct = CFG.PUZZLE_ACTS.find((a) => a.act === st.puzzle.activeAct) || CFG.PUZZLE_ACTS[0];
      const unlockedLen = (st.puzzle.unlocked[activeAct.act] || []).length;
      $('home-puzzle-thumb').src = activeAct.art;
      $('home-puzzle-title').textContent = `${activeAct.title} (${activeAct.grid}×${activeAct.grid})`;
      $('home-puzzle-sub').textContent = `已揭晓 ${unlockedLen} / ${activeAct.totalPieces} 块 · 集齐领 +${activeAct.rewardCoins}币`;
      $('home-puzzle-bar').style.width = `${Math.round((unlockedLen / activeAct.totalPieces) * 100)}%`;

      // 7-Color Streak Gift Box Ladder strip
      const sb = st.streakBox;
      $('home-streak-sub').textContent = sb.unclaimedTiers.length > 0
        ? `当前连胜 ${sb.streakCount}/7 · 有 ${sb.unclaimedTiers.length} 个礼盒待弹盖开启！`
        : `当前连胜 ${sb.streakCount} / 7 · 每胜 1 局解锁对应 3D 礼盒`;
      const strip = $('home-streak-boxes');
      strip.innerHTML = '';
      CFG.STREAK_BOXES.forEach((box) => {
        const isReady = sb.unclaimedTiers.includes(box.tier);
        const isClaimed = sb.claimedTiers.includes(box.tier);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `streak-mini-item${isReady ? ' is-ready' : ''}${isClaimed ? ' is-claimed' : ''}`;
        btn.innerHTML = `
          <div class="streak-mini-stack">
            <img class="sm-base" src="${box.base}" alt="" width="30" height="30">
            <img class="sm-lid" src="${box.lid}" alt="" width="28" height="28">
          </div>
          <span>${isClaimed ? '✓' : (isReady ? '开!' : `${box.tier}胜`)}</span>
        `;
        btn.addEventListener('click', () => {
          this.giftSelectedTier = box.tier;
          this.renderGiftModal();
          this.openDialog('dlg-gift');
        });
        strip.appendChild(btn);
      });
    }

    // ==================== GAME START / REPLAY ====================
    startNewGame(kind = 'auto') {
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockPromptShownForMoves = -1;
      this.colShrunk = [false, false, false, false, false, false, false];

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
      });

      sound.play('shuffle');
      haptics.trigger('light', 'deal_cards');
      this._saveCurrentSnapshot();
      this.showGameView();
      this._resetAutoHintTimer();

      if (dealType === 'icebreaker') {
        this.showToast('⚡ 破冰首局：轻点第 2 列 A♣ 即可秒收！', 2800);
      } else if (dealType === 'deadlock_demo') {
        setTimeout(() => this._checkDeadlockAndPrompt(true), 450);
      }
    }

    startDailyChallenge(dateStr) {
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockPromptShownForMoves = -1;
      const s = storage.state.settings;
      const deal = DEALS.getDailyChallengeDeal(dateStr);
      this.engine.startDeal({
        deal,
        drawCount: s.drawCount,
        scoreMode: 'standard',
        dealType: 'daily',
        dailyDate: dateStr,
      });
      sound.play('shuffle');
      haptics.trigger('light', 'deal_cards');
      this._saveCurrentSnapshot();
      this.showGameView();
      this.showToast(`📅 每日挑战 ${dateStr} 牌局已发牌`);
    }

    replayCurrentGame() {
      if (!this.engine.codes || this.engine.codes.length !== 52) {
        this.startNewGame('winning');
        return;
      }
      this.cascade.stop(false);
      this.isAutoCompleting = false;
      this.boardLocked = false;
      this.deadlockPromptShownForMoves = -1;
      const s = storage.state.settings;
      this.engine.startDeal({
        deal: { dealId: this.engine.dealId, codes: [...this.engine.codes] },
        drawCount: s.drawCount,
        scoreMode: s.scoreMode,
        dealType: this.engine.dealType,
        dailyDate: this.engine.dailyDate,
      });
      sound.play('shuffle');
      this._saveCurrentSnapshot();
      this.renderBoard();
      this.showToast('🔁 已重新发牌本局');
    }

    _saveCurrentSnapshot() {
      if (this.engine.codes && this.engine.codes.length === 52) {
        storage.saveSnapshot(this.engine.exportSnapshot());
      }
    }

    // ==================== BOARD LAYOUT & RENDERING ====================
    computeLayout() {
      const stageW = this.boardStage.clientWidth || 375;
      const stageH = this.boardStage.clientHeight || 600;
      const marginH = Math.max(5, Math.round(stageW * 0.014));
      const gapH = Math.max(4, Math.round(stageW * 0.011));
      const cardW = Math.floor((stageW - 2 * marginH - 6 * gapH) / 7);
      const cardH = Math.round(cardW * 1.50); // Strict 2:3 ratio (Spec 5.1)
      const radius = Math.max(4, Math.round(cardW * 0.0625));
      const topY = 10;
      const tableauY = topY + cardH + Math.max(14, Math.round(cardH * 0.28));

      this.layout = { stageW, stageH, marginH, gapH, cardW, cardH, radius, topY, tableauY };
      this.shell.style.setProperty('--card-w', `${cardW}px`);
      this.shell.style.setProperty('--card-h', `${cardH}px`);
      this.shell.style.setProperty('--card-radius', `${radius}px`);

      const colX = (c) => marginH + c * (cardW + gapH);
      const isLeft = !!storage.state.settings.leftHand;

      // Spec 5.1: Left-Hand Mode mirrors Top Row ONLY (Stock+Waste left, 4xFoundation right)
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

    _getBackSrc() {
      const back = CFG.CARD_BACKS.find((b) => b.id === storage.state.settings.backId) || CFG.CARD_BACKS[0];
      return back.src;
    }

    _createCardElement(card, opts = {}) {
      const el = document.createElement('div');
      el.className = 'playing-card';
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
        img.width = 240;
        img.height = 360;
        img.draggable = false;
        backDiv.appendChild(img);
        el.appendChild(backDiv);
      } else {
        const face = document.createElement('div');
        face.className = `card-face-up ${card.color}${card.jokerRescued ? ' joker-blessed' : ''}`;

        const topBar = document.createElement('div');
        topBar.className = 'card-top-bar';
        topBar.innerHTML = `<span class="card-rank">${card.label}</span><span class="card-suit-sm">${card.symbol}</span>`;
        face.appendChild(topBar);

        const center = document.createElement('div');
        center.className = 'card-center-art';
        if (card.rank >= 11) {
          const artKey = `${card.color}_${card.rank}`;
          const img = document.createElement('img');
          img.className = 'card-court-img';
          img.src = CFG.COURT_ART[artKey];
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

    _computeTableauCardYs(colIdx) {
      const col = this.engine.tableau[colIdx];
      const { cardH, stageH, tableauY } = this.layout;
      const baseDown = Math.max(8, Math.round(cardH * 0.149));
      const baseUp = Math.max(18, Math.round(cardH * 0.34));
      const availH = stageH - tableauY - 12;

      let downCount = 0;
      let upCount = 0;
      for (let i = 0; i < col.length - 1; i++) {
        if (col[i].faceUp) upCount++; else downCount++;
      }
      const unshrunkH = downCount * baseDown + upCount * baseUp + cardH;

      const autoShrink = !!storage.state.settings.autoShrink;
      if (autoShrink && unshrunkH > availH) {
        if (this.reboundTimers[colIdx]) {
          clearTimeout(this.reboundTimers[colIdx]);
          this.reboundTimers[colIdx] = null;
        }
        this.colShrunk[colIdx] = true;
      } else if (this.colShrunk[colIdx] && unshrunkH + 2 * baseUp <= availH) {
        // Spec 5.1 & VFX 2.2: 260ms delayed smooth rebound after 2 spacing units of headroom freed
        if (!this.reboundTimers[colIdx]) {
          this.reboundTimers[colIdx] = setTimeout(() => {
            this.colShrunk[colIdx] = false;
            this.reboundTimers[colIdx] = null;
            if (!this.viewGame.hidden) this.renderBoard();
          }, CFG.SHRINK_REBOUND_DELAY_MS);
        }
      } else if (!autoShrink) {
        this.colShrunk[colIdx] = false;
      }

      let curDown = baseDown;
      let curUp = baseUp;
      if (this.colShrunk[colIdx]) {
        curDown = Math.max(6, Math.round(baseDown * CFG.SHRINK_RATIO));
        curUp = Math.max(13, Math.round(baseUp * CFG.SHRINK_RATIO));
        // Secondary clamp if extreme 13+ card stack still exceeds stage bottom
        const shrunkH = downCount * curDown + upCount * curUp + cardH;
        if (shrunkH > availH && upCount > 0) {
          const maxUpTotal = Math.max(upCount * 11, availH - cardH - downCount * curDown);
          curUp = Math.max(11, Math.floor(maxUpTotal / upCount));
        }
      }

      const ys = [];
      let y = tableauY;
      for (let i = 0; i < col.length; i++) {
        ys.push(y);
        y += col[i].faceUp ? curUp : curDown;
      }
      return ys;
    }

    renderBoard() {
      this.computeLayout();
      this.updateHUD();

      // 1. Render Base Slots (Z=10)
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

      // Waste base slot
      const wSlot = document.createElement('div');
      wSlot.className = 'board-slot slot-waste';
      wSlot.style.left = `${this.slotRects.waste.x}px`;
      wSlot.style.top = `${this.slotRects.waste.y}px`;
      this.slotsLayer.appendChild(wSlot);

      // Stock base slot (clickable for draw/recycle, shows Vegas block if pass limit reached)
      const sSlot = document.createElement('div');
      const vegasBlocked = this.engine.stock.length === 0 && this.engine.waste.length > 0 && !this.engine.canRecycleStock();
      sSlot.className = `board-slot slot-stock${vegasBlocked ? ' is-blocked' : ''}`;
      sSlot.dataset.zone = 'stock';
      sSlot.style.left = `${this.slotRects.stock.x}px`;
      sSlot.style.top = `${this.slotRects.stock.y}px`;
      sSlot.innerHTML = vegasBlocked ? '🚫' : (this.engine.stock.length === 0 ? '↻' : '');
      sSlot.addEventListener('click', () => this.handleStockClick());
      this.slotsLayer.appendChild(sSlot);

      // 7 Tableau empty base slots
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

      // 2. Render Static Cards (Z=20)
      this.cardsLayer.innerHTML = '';

      // Stock top back card + crisp top-right remaining count badge above card layer
      if (this.engine.stock.length > 0) {
        const topStock = this.engine.stock[0];
        const cardEl = this._createCardElement({ ...topStock, faceUp: false }, { zone: 'stock', index: 0 });
        cardEl.style.left = `${this.slotRects.stock.x}px`;
        cardEl.style.top = `${this.slotRects.stock.y}px`;
        cardEl.style.cursor = 'pointer';
        cardEl.addEventListener('click', () => this.handleStockClick());
        this.cardsLayer.appendChild(cardEl);
      }
      const remPasses = this.engine.getRemainingStockPasses();
      const stockBadge = document.createElement('span');
      stockBadge.className = 'stock-count-badge tabular-num';
      stockBadge.style.left = `${this.slotRects.stock.x + this.layout.cardW - 14}px`;
      stockBadge.style.top = `${this.slotRects.stock.y - 6}px`;
      stockBadge.style.right = 'auto';
      stockBadge.style.zIndex = '60';
      stockBadge.textContent = this.engine.stock.length > 0
        ? String(this.engine.stock.length)
        : (remPasses === Infinity ? '∞' : (vegasBlocked ? '0轮' : `余${remPasses}轮`));
      this.cardsLayer.appendChild(stockBadge);

      // Waste cards (fanned up to 3 in Draw 3 mode; ONLY top card is interactive!)
      if (this.engine.waste.length > 0) {
        const fanVisible = this.engine.drawCount === 3
          ? Math.min(3, Math.max(1, this.engine.wasteFanCount), this.engine.waste.length)
          : 1;
        const startIdx = this.engine.waste.length - fanVisible;
        const isLeft = !!storage.state.settings.leftHand;
        const fanStep = Math.round(this.layout.cardW * 0.28);

        for (let i = startIdx; i < this.engine.waste.length; i++) {
          const offsetIdx = i - startIdx;
          const isTop = i === this.engine.waste.length - 1;
          const card = this.engine.waste[i];
          const el = this._createCardElement(card, {
            zone: 'waste',
            index: 0,
            cardIndex: i,
            interactive: isTop,
          });
          // Right-hand: fan leftward from Waste slot; Left-hand: fan rightward
          const fanShift = this.engine.drawCount === 3
            ? (isLeft ? offsetIdx * fanStep : -(fanVisible - 1 - offsetIdx) * fanStep)
            : 0;
          el.style.left = `${this.slotRects.waste.x + fanShift}px`;
          el.style.top = `${this.slotRects.waste.y}px`;
          el.style.zIndex = String(10 + offsetIdx);
          if (!isTop) el.style.pointerEvents = 'none';
          this.cardsLayer.appendChild(el);
        }
      }

      // Foundations (top card + previous card for clean depth)
      this.engine.foundations.forEach((pile, fIdx) => {
        if (!pile.length) return;
        const r = this.slotRects.foundations[fIdx];
        const start = Math.max(0, pile.length - 2);
        for (let i = start; i < pile.length; i++) {
          const isTop = i === pile.length - 1;
          const el = this._createCardElement(pile[i], {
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

      // 7 Tableau columns
      this.engine.tableau.forEach((col, cIdx) => {
        const r = this.slotRects.tableau[cIdx];
        const ys = this._computeTableauCardYs(cIdx);
        col.forEach((card, cardIdx) => {
          const el = this._createCardElement(card, {
            zone: 'tableau',
            index: cIdx,
            cardIndex: cardIdx,
            interactive: card.faceUp,
          });
          el.style.left = `${r.x}px`;
          el.style.top = `${ys[cardIdx]}px`;
          el.style.zIndex = String(20 + cardIdx);
          this.cardsLayer.appendChild(el);
        });
      });

      this._checkAutoCompleteBanner();
    }

    updateHUD(popScore = false) {
      const scoreEl = $('hud-score');
      if (this.engine.scoreMode === 'standard') {
        $('hud-score-label').textContent = '分数';
        scoreEl.textContent = String(this.engine.score);
      } else {
        $('hud-score-label').textContent = this.engine.scoreMode === 'vegas_cumulative' ? '累计维加斯' : '维加斯';
        const val = this.engine.score;
        scoreEl.textContent = val < 0 ? `-$${Math.abs(val)}` : `$${val}`;
      }
      if (popScore) {
        scoreEl.classList.remove('is-pop');
        void scoreEl.offsetWidth;
        scoreEl.classList.add('is-pop');
        setTimeout(() => scoreEl.classList.remove('is-pop'), 180);
      }

      $('hud-time').textContent = fmtTime(this.engine.elapsedSec);
      $('hud-moves').textContent = String(this.engine.moves);
      $('hud-joker-count').textContent = String(storage.state.jokers);
      $('btn-game-joker').classList.toggle('is-pulsing', !!this.engine.showJokerHint);

      const undoBtn = $('nav-undo');
      undoBtn.disabled = this.engine.undoStack.length === 0 || this.isAutoCompleting;
      undoBtn.classList.toggle('is-guided', !!this.engine.showUndoGuide);

      const modeTxt = `${this.engine.drawCount === 3 ? '翻3张' : '翻1张'} · ${
        this.engine.scoreMode === 'standard' ? '标准' :
        this.engine.scoreMode === 'vegas' ? '维加斯' : '维加斯累计'
      }${this.engine.dailyDate ? ` · 日挑 ${this.engine.dailyDate}` : ''}`;
      $('board-mode-badge').textContent = modeTxt;
    }

    // ==================== INTERACTION: STOCK, SINGLE-POINTER TAP & 64px MAGNETIC DRAG ====================
    handleStockClick() {
      if (this.boardLocked || this.isAutoCompleting) return;
      this._clearHintVisuals();
      const res = this.engine.drawFromStock();
      if (!res.ok) {
        if (res.reason === 'vegas_limit_reached') {
          sound.play('no_move');
          haptics.trigger('heavy', 'card_not_move');
          this.showToast(`🚫 ${res.message}`);
          this._checkDeadlockAndPrompt(false);
        }
        return;
      }
      sound.play(res.action === 'recycle' ? 'shuffle' : 'card_flip');
      haptics.trigger('selection', 'stock_draw');
      this._saveCurrentSnapshot();
      this.renderBoard();
      this._resetAutoHintTimer();
      this._checkDeadlockAndPrompt(false);
    }

    _onBoardPointerDown(e) {
      if (this.boardLocked || this.isAutoCompleting) return;
      // Strict Single-Pointer Lock (Spec 5.3)
      if (this.activePointerId !== null) return;

      const cardEl = e.target.closest('.playing-card[data-interactive="true"]');
      if (!cardEl) return;

      const zone = cardEl.dataset.zone;
      const index = parseInt(cardEl.dataset.index, 10);
      const cardIndex = parseInt(cardEl.dataset.cardIndex, 10);
      const src = { zone, index, cardIndex };
      const moving = this.engine.getMovableCards(src);
      if (!moving || !moving.length) return;

      this._clearHintVisuals();
      this.activePointerId = e.pointerId;
      const stageRect = this.boardStage.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();

      // Collect all DOM elements belonging to this card stack (for multi-card tableau drag)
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
        startTime: performance.now(),
        anchorX: e.clientX - cardRect.left,
        anchorY: e.clientY - cardRect.top,
        originLeft: cardRect.left - stageRect.left,
        originTop: cardRect.top - stageRect.top,
        stageLeft: stageRect.left,
        stageTop: stageRect.top,
        isDragging: false,
        clones: [],
        cloneOffsetsY: [],
      };
      haptics.trigger('selection', 'card_pick');
    }

    _onBoardPointerMove(e) {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId || !this.dragState) return;
      const st = this.dragState;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const dist = Math.hypot(dx, dy);

      if (!st.isDragging && dist > CFG.TAP_MAX_DIST_PX) {
        st.isDragging = true;
        this._beginDragVisuals(st);
      }

      if (st.isDragging) {
        const x = e.clientX - st.stageLeft - st.anchorX;
        const y = e.clientY - st.stageTop - st.anchorY;
        st.curX = x;
        st.curY = y;
        st.clones.forEach((cl, i) => {
          cl.style.left = `${x}px`;
          cl.style.top = `${y + st.cloneOffsetsY[i]}px`;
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

    _onBoardPointerUp(e) {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId || !this.dragState) return;
      const st = this.dragState;
      this.activePointerId = null;
      this.dragState = null;

      const dist = Math.hypot(e.clientX - st.startX, e.clientY - st.startY);
      const dt = performance.now() - st.startTime;

      // Spec 5.3: <=3px AND <=350ms => Smart Tap!
      if (!st.isDragging && dist <= CFG.TAP_MAX_DIST_PX && dt <= CFG.TAP_MAX_TIME_MS && storage.state.settings.quickPlay) {
        this._handleSmartTap(st);
        return;
      }

      if (st.isDragging) {
        const bestDst = this._findMagneticDropTarget(st);
        if (bestDst) {
          this.dragLayer.innerHTML = '';
          this._commitMoveWithFeedback(st.src, bestDst, false);
        } else {
          // 180ms smooth spring return to origin
          st.clones.forEach((cl, i) => {
            cl.classList.remove('is-dragging');
            cl.classList.add('is-flying');
            cl.style.left = `${st.originLeft}px`;
            cl.style.top = `${st.originTop + st.cloneOffsetsY[i]}px`;
          });
          sound.play('no_move');
          setTimeout(() => {
            this.dragLayer.innerHTML = '';
            st.stackEls.forEach((orig) => { orig.style.opacity = ''; });
          }, CFG.FLIGHT_DURATION_MS);
        }
      } else {
        // Released slightly past 350ms without dragging -> treat as Smart Tap fallback if quickPlay
        if (storage.state.settings.quickPlay) {
          this._handleSmartTap(st);
        }
      }
    }

    _findMagneticDropTarget(st) {
      const lead = st.moving[0];
      const cx = (st.curX !== undefined ? st.curX : st.originLeft) + this.layout.cardW / 2;
      const cy = (st.curY !== undefined ? st.curY : st.originTop) + this.layout.cardH / 2;
      const radius = CFG.MAGNETIC_SNAP_RADIUS_PX; // 64 px (Spec 5.3)
      const candidates = [];

      // Check Foundations (single card only)
      if (st.moving.length === 1) {
        this.slotRects.foundations.forEach((r, fIdx) => {
          if (!this.engine.canPlaceOnFoundation(lead, fIdx)) return;
          const tx = r.x + this.layout.cardW / 2;
          const ty = r.y + this.layout.cardH / 2;
          const d = Math.hypot(cx - tx, cy - ty);
          if (d <= radius) candidates.push({ dst: { zone: 'foundation', index: fIdx }, dist: d });
        });
      }

      // Check all 7 Tableau column tails
      this.slotRects.tableau.forEach((r, cIdx) => {
        if (st.src.zone === 'tableau' && st.src.index === cIdx) return;
        if (!this.engine.canPlaceOnTableau(lead, cIdx)) return;
        const ys = this._computeTableauCardYs(cIdx);
        const tailY = ys.length > 0 ? ys[ys.length - 1] : r.y;
        const tx = r.x + this.layout.cardW / 2;
        const ty = tailY + this.layout.cardH / 2;
        const d = Math.hypot(cx - tx, cy - ty);
        // Accept within 64px magnetic snap radius OR bounding overlap
        const overlapX = Math.abs(cx - tx) < this.layout.cardW * 0.72;
        const overlapY = Math.abs(cy - ty) < this.layout.cardH * 0.72;
        if (d <= radius || (overlapX && overlapY)) {
          candidates.push({ dst: { zone: 'tableau', index: cIdx }, dist: d });
        }
      });

      if (!candidates.length) return null;
      candidates.sort((a, b) => a.dist - b.dist);
      return candidates[0].dst;
    }

    _handleSmartTap(st) {
      const dst = this.engine.findSmartTapDestination(st.src);
      if (!dst) {
        // Spec 5.3 & VFX 2.2: Exact 6π / 8px horizontal damped sine shake + no_move + Heavy haptics
        st.stackEls.forEach((el) => {
          el.classList.remove('is-shaking');
          void el.offsetWidth;
          el.classList.add('is-shaking');
          setTimeout(() => el.classList.remove('is-shaking'), CFG.SHAKE_DURATION_MS + 20);
        });
        sound.play('no_move');
        haptics.trigger('heavy', 'card_not_move');
        return;
      }

      // Smooth 180ms flight animation with gold glow
      this._animateMoveFlight(st.src, dst, st.moving, st.originLeft, st.originTop, () => {
        this._commitMoveWithFeedback(st.src, dst, true);
      });
    }

    _getDestinationPoint(dst) {
      if (dst.zone === 'foundation') {
        const r = this.slotRects.foundations[dst.index];
        return { x: r.x, y: r.y };
      }
      const r = this.slotRects.tableau[dst.index];
      const ys = this._computeTableauCardYs(dst.index);
      const col = this.engine.tableau[dst.index];
      if (!col.length) return { x: r.x, y: r.y };
      const lastY = ys[ys.length - 1];
      const step = Math.round(this.layout.cardH * (this.colShrunk[dst.index] ? 0.28 : 0.34));
      return { x: r.x, y: lastY + step };
    }

    _animateMoveFlight(src, dst, movingCards, fromX, fromY, onDone) {
      const toPt = this._getDestinationPoint(dst);
      this.fxLayer.innerHTML = '';
      const clones = movingCards.map((card, i) => {
        const cl = this._createCardElement(card);
        cl.classList.add('is-flying');
        cl.style.left = `${fromX}px`;
        cl.style.top = `${fromY + i * Math.round(this.layout.cardH * 0.30)}px`;
        cl.style.zIndex = String(80 + i);
        this.fxLayer.appendChild(cl);
        return cl;
      });
      requestAnimationFrame(() => {
        clones.forEach((cl, i) => {
          cl.style.left = `${toPt.x}px`;
          cl.style.top = `${toPt.y + i * Math.round(this.layout.cardH * 0.30)}px`;
        });
      });
      setTimeout(() => {
        this.fxLayer.innerHTML = '';
        onDone();
      }, CFG.FLIGHT_ARC_MS);
    }

    _commitMoveWithFeedback(src, dst, wasTap) {
      const res = this.engine.moveCards(src, dst);
      if (!res.ok) {
        this.renderBoard();
        return;
      }

      if (dst.zone === 'foundation') {
        sound.playFoundationScale(res.comboStep);
        const lead = res.cards[0];
        const isMilestone = lead.rank === 1 || lead.rank === 13;
        haptics.trigger('light', isMilestone ? (lead.rank === 1 ? 'card_A_foundation' : 'card_K_foundation') : 'card_foundation');
        const fRect = this.slotRects.foundations[dst.index];
        const colors = lead.color === 'red'
          ? ['#FFD54F', '#F43F5E', '#FFF3B0', '#FFFFFF']
          : ['#FFD54F', '#38BDF8', '#E2E8F0', '#FFFFFF'];
        this.particles.burst(fRect.x + this.layout.cardW / 2, fRect.y + this.layout.cardH / 2, { isMilestone, colors });
      } else {
        sound.play('card_move');
        haptics.trigger('selection', 'tableau_drop');
      }

      if (res.collectedToken) {
        const pieceRes = storage.unlockNextPuzzlePiece();
        if (pieceRes) {
          this.showToast(`🧩 收集拼图碎片！第 ${pieceRes.act} 幕 (${pieceRes.totalUnlocked}/${pieceRes.totalPieces})`);
        }
      }

      this._saveCurrentSnapshot();
      this.renderBoard();
      this.updateHUD(res.scoreDelta !== 0);
      this._resetAutoHintTimer();

      if (res.isWin) {
        this._handleVictory(res.timeBonus);
      } else {
        this._checkDeadlockAndPrompt(false);
      }
    }

    // ==================== UNDO, HINT, AUTO-COMPLETE, DEADLOCK & JOKER ====================
    triggerUndo() {
      if (this.boardLocked || this.isAutoCompleting) return;
      this._clearHintVisuals();
      const res = this.engine.undo();
      if (!res.ok) {
        sound.play('no_move');
        return;
      }
      sound.play('undo');
      haptics.trigger('selection', 'undo');
      this._saveCurrentSnapshot();
      this.renderBoard();
      if (this.engine.showUndoGuide) {
        this.showToast('💡 连续撤销提示：试试点击【提示】查看更优路线！');
      }
    }

    triggerHint() {
      if (this.boardLocked || this.isAutoCompleting) return;
      this._clearHintVisuals();
      const hint = this.engine.findBestHint();
      if (!hint) {
        sound.play('no_move');
        this._checkDeadlockAndPrompt(true);
        return;
      }
      sound.play('hint');
      haptics.trigger('selection', 'hint');

      if (hint.type === 'draw' || hint.type === 'recycle') {
        const ring = document.createElement('div');
        ring.className = 'hint-ring';
        ring.style.left = `${this.slotRects.stock.x - 2}px`;
        ring.style.top = `${this.slotRects.stock.y - 2}px`;
        ring.style.width = `${this.layout.cardW + 4}px`;
        ring.style.height = `${this.layout.cardH + 4}px`;
        this.fxLayer.appendChild(ring);
        setTimeout(() => this._clearHintVisuals(), 1800);
        return;
      }

      // Render glowing ghost card flying from src to dst + target highlight ring
      let fromPt;
      if (hint.src.zone === 'waste') {
        fromPt = { x: this.slotRects.waste.x, y: this.slotRects.waste.y };
      } else {
        const ys = this._computeTableauCardYs(hint.src.index);
        fromPt = { x: this.slotRects.tableau[hint.src.index].x, y: ys[hint.src.cardIndex] };
      }
      const toPt = this._getDestinationPoint(hint.dst);

      const srcRing = document.createElement('div');
      srcRing.className = 'hint-ring';
      srcRing.style.left = `${fromPt.x - 2}px`;
      srcRing.style.top = `${fromPt.y - 2}px`;
      srcRing.style.width = `${this.layout.cardW + 4}px`;
      srcRing.style.height = `${this.layout.cardH + 4}px`;
      this.fxLayer.appendChild(srcRing);

      const dstRing = document.createElement('div');
      dstRing.className = 'hint-ring';
      dstRing.style.left = `${toPt.x - 2}px`;
      dstRing.style.top = `${toPt.y - 2}px`;
      dstRing.style.width = `${this.layout.cardW + 4}px`;
      dstRing.style.height = `${this.layout.cardH + 4}px`;
      this.fxLayer.appendChild(dstRing);

      const ghost = this._createCardElement(hint.card);
      ghost.classList.add('is-hint-ghost');
      ghost.style.transition = 'left 680ms cubic-bezier(0.22, 1, 0.36, 1), top 680ms cubic-bezier(0.22, 1, 0.36, 1)';
      ghost.style.left = `${fromPt.x}px`;
      ghost.style.top = `${fromPt.y}px`;
      this.fxLayer.appendChild(ghost);
      requestAnimationFrame(() => {
        ghost.style.left = `${toPt.x}px`;
        ghost.style.top = `${toPt.y}px`;
      });

      setTimeout(() => this._clearHintVisuals(), 1900);
    }

    _clearHintVisuals() {
      this.fxLayer.innerHTML = '';
    }

    _resetAutoHintTimer() {
      clearTimeout(this.autoHintTimer);
      if (!storage.state.settings.autoHints || this.viewGame.hidden || this.engine.won) return;
      this.autoHintTimer = setTimeout(() => {
        if (!this.viewGame.hidden && !this.engine.won && !document.querySelector('dialog[open]')) {
          this.triggerHint();
        }
      }, 9000);
    }

    _checkAutoCompleteBanner() {
      const btn = $('btn-autocomplete');
      const eligible = this.engine.canAutoComplete() && !this.isAutoCompleting;
      if (eligible && storage.state.settings.autoCollect === 'auto') {
        btn.hidden = true;
        setTimeout(() => {
          if (this.engine.canAutoComplete() && !this.isAutoCompleting) {
            this.runAutoComplete();
          }
        }, 280);
      } else {
        btn.hidden = !eligible;
      }
    }

    runAutoComplete() {
      if (this.isAutoCompleting || this.engine.won) return;
      this.isAutoCompleting = true;
      this.boardLocked = true;
      $('btn-autocomplete').hidden = true;
      sound.play('auto_complete');
      haptics.trigger('light', 'solitaire_auto');

      const step = () => {
        const res = this.engine.stepAutoComplete();
        if (!res || !res.ok) {
          this.isAutoCompleting = false;
          this.boardLocked = false;
          this.renderBoard();
          return;
        }
        sound.playFoundationScale(res.comboStep);
        haptics.trigger('light', 'auto_collect_card');
        const fRect = this.slotRects.foundations[res.dst.index];
        this.particles.burst(fRect.x + this.layout.cardW / 2, fRect.y + this.layout.cardH / 2, {
          count: 8,
          isMilestone: res.cards[0].rank === 13,
        });
        this.renderBoard();
        this.updateHUD(true);

        if (res.isWin) {
          this.isAutoCompleting = false;
          this.boardLocked = false;
          this._handleVictory(res.timeBonus);
        } else {
          setTimeout(step, 70); // VFX Spec 4.2: 60-90ms staggered cadence
        }
      };
      step();
    }

    _checkDeadlockAndPrompt(forceShow) {
      if (this.engine.won || this.isAutoCompleting) return;
      if (!forceShow && this.deadlockPromptShownForMoves === this.engine.moves) return;
      if (this.engine.isDeadlocked()) {
        this.deadlockPromptShownForMoves = this.engine.moves;
        this.openDeadlockModal();
      }
    }

    openDeadlockModal() {
      $('deadlock-joker-stock').textContent = String(storage.state.jokers);
      const useBtn = $('btn-deadlock-use-joker');
      if (storage.state.jokers > 0) {
        useBtn.textContent = `🃏 使用紫金万能卡破局 (余 ${storage.state.jokers} 张)`;
      } else {
        useBtn.textContent = `🪙 花费 ${CFG.JOKER_COIN_PRICE} 金币购买并破局`;
      }
      this.openDialog('dlg-deadlock');
    }

    handleBoardJokerClick() {
      if (this.boardLocked || this.isAutoCompleting || this.engine.won) return;
      this.openDeadlockModal();
    }

    executeJokerFromModal() {
      if (storage.state.jokers > 0) {
        storage.state.jokers -= 1;
        storage.save();
        this.closeDialog('dlg-deadlock');
        this.executeJokerRescue();
      } else if (storage.state.coins >= CFG.JOKER_COIN_PRICE) {
        storage.state.coins -= CFG.JOKER_COIN_PRICE;
        storage.save();
        this.closeDialog('dlg-deadlock');
        this.executeJokerRescue();
      } else {
        this.showToast(`金币不足 ${CFG.JOKER_COIN_PRICE}，可点击下方免费看视频领取！`);
      }
    }

    executeJokerRescue() {
      const res = this.engine.applyJokerRescue();
      if (!res.ok) {
        this.showToast('当前牌局已无需万能卡');
        return;
      }
      sound.play('joker_cast');
      haptics.trigger('heavy', 'joker_cast');

      // Dazzling Purple-Gold Neon burst on target Foundation
      const fRect = this.slotRects.foundations[res.fIdx];
      this.particles.burst(fRect.x + this.layout.cardW / 2, fRect.y + this.layout.cardH / 2, {
        count: 18,
        isMilestone: true,
        colors: ['#FFD54F', '#C026D3', '#A855F7', '#FFFFFF'],
      });
      this._saveCurrentSnapshot();
      this.renderBoard();
      this.updateHUD(true);
      this.renderHome();
      this.showToast(`✨ 紫金霓虹万能卡破局成功！已将 ${res.card.label}${res.card.symbol} 收入槽位`);

      if (res.isWin) {
        this._handleVictory(0);
      }
    }

    // ==================== VICTORY CASCADE -> SETTLEMENT & WHEEL ====================
    _handleVictory(timeBonus) {
      storage.clearSnapshot();
      const winRes = storage.recordGameWin({
        drawCount: this.engine.drawCount,
        scoreMode: this.engine.scoreMode,
        score: this.engine.score,
        timeSec: this.engine.elapsedSec,
        moves: this.engine.moves,
        usedUndo: this.engine.usedUndo,
        dailyDate: this.engine.dailyDate,
      });

      sound.play('won');
      haptics.trigger('heavy', 'check_out');
      this.updateBannerVisibility();
      this.renderHome();

      // Launch Classic Parabolic Waterfall Cascade (150ms interval, e=0.75, tap anywhere to skip!)
      this.cascade.start(
        this.slotRects.foundations,
        this.engine.foundations,
        this.layout.cardW,
        this.layout.cardH,
        () => {
          // Victory Funnel Gate 1 (Spec 7.1.1)
          monetization.triggerVictoryGate1();
          this._openVictoryModal(winRes, timeBonus);
        }
      );
    }

    _openVictoryModal(winRes, timeBonus) {
      this.victoryClaimed = false;
      this.victoryBaseCoins = winRes.levelUpInfo.leveledUp ? winRes.levelUpInfo.baseCoins : 15;

      sound.play(winRes.levelUpInfo.leveledUp ? 'audio_levelup' : 'audio_complete_page');

      $('vic-score').textContent = this.engine.scoreMode === 'standard'
        ? String(this.engine.score)
        : (this.engine.score < 0 ? `-$${Math.abs(this.engine.score)}` : `$${this.engine.score}`);
      $('vic-time').textContent = fmtTime(this.engine.elapsedSec);
      $('vic-moves').textContent = String(this.engine.moves);
      $('vic-best-score').hidden = !winRes.isNewBestScore;
      $('vic-best-time').hidden = !winRes.isNewBestTime;
      $('vic-best-moves').hidden = !winRes.isNewBestMoves;
      $('vic-bonus-note').textContent = timeBonus > 0 ? `含速通时间奖励 +${timeBonus} 分` : '';

      const lvl = storage.getLevelProgress();
      $('vic-level-pill').textContent = winRes.levelUpInfo.leveledUp ? `UP! Lv.${lvl.level}` : `Lv.${lvl.level}`;
      $('vic-xp-text').textContent = `经验 +${winRes.starsEarned} ★ (${lvl.stars}/${lvl.starsReq})`;
      $('vic-xp-fill').style.width = `${lvl.pct}%`;
      $('vic-base-coins-lbl').textContent = `基础奖励 +${this.victoryBaseCoins} 金币`;

      const badgesHost = $('vic-event-badges');
      badgesHost.innerHTML = '';
      if (winRes.newBoxTier) {
        const chip = document.createElement('span');
        chip.className = 'vic-event-chip';
        chip.textContent = `🎁 解锁第 ${winRes.newBoxTier} 色连胜 3D 礼盒！`;
        badgesHost.appendChild(chip);
      }
      if (winRes.puzzleUnlockedPiece) {
        const chip = document.createElement('span');
        chip.className = 'vic-event-chip';
        chip.textContent = `🧩 第 ${winRes.puzzleUnlockedPiece.act} 幕拼图 +1 (${winRes.puzzleUnlockedPiece.totalUnlocked}/${winRes.puzzleUnlockedPiece.totalPieces})`;
        badgesHost.appendChild(chip);
      }
      if (winRes.dailyResult) {
        sound.play('daily_crown');
        const chip = document.createElement('span');
        chip.className = 'vic-event-chip';
        chip.textContent = `👑 每日挑战达成！本月已胜 ${winRes.dailyResult.winsInMonth} 天`;
        badgesHost.appendChild(chip);
      }

      $('btn-vic-wheel-ad').disabled = false;
      this.openDialog('dlg-victory');
      this.wheel.start(this.victoryBaseCoins);
    }

    _claimBaseVictoryCoinsIfNeeded() {
      if (this.victoryClaimed) return;
      this.victoryClaimed = true;
      storage.state.coins += this.victoryBaseCoins;
      storage.save();
      sound.play('audio_collect_coins');
      this.renderHome();
    }

    // ==================== 7-COLOR 3D STREAK GIFT BOXES ====================
    renderGiftModal() {
      const sb = storage.state.streakBox;
      const protectBanner = $('streak-protect-banner');
      protectBanner.hidden = !(sb.lastLostStreak > 0);
      if (sb.lastLostStreak > 0) {
        $('lost-streak-num').textContent = String(sb.lastLostStreak);
      }

      // Default select first ready box if any
      if (sb.unclaimedTiers.length > 0 && !sb.unclaimedTiers.includes(this.giftSelectedTier)) {
        this.giftSelectedTier = sb.unclaimedTiers[0];
      }

      const activeBox = CFG.STREAK_BOXES.find((b) => b.tier === this.giftSelectedTier) || CFG.STREAK_BOXES[0];
      const actor = $('gift-actor');
      actor.classList.remove('is-charging', 'is-opened');
      $('gift-stage-base').src = activeBox.base;
      $('gift-stage-lid').src = activeBox.lid;
      $('gift-reward-popup').hidden = true;

      const grid = $('gift-ladder-grid');
      grid.innerHTML = '';
      CFG.STREAK_BOXES.forEach((box) => {
        const isReady = sb.unclaimedTiers.includes(box.tier);
        const isClaimed = sb.claimedTiers.includes(box.tier);
        const isSel = box.tier === this.giftSelectedTier;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `gift-tier-card${isSel ? ' is-selected' : ''}${isReady ? ' is-ready' : ''}${isClaimed ? ' is-claimed' : ''}`;
        card.innerHTML = `
          <div class="streak-mini-stack">
            <img class="sm-base" src="${box.base}" alt="" width="30" height="30">
            <img class="sm-lid" src="${box.lid}" alt="" width="28" height="28">
          </div>
          <span>${box.tier}胜</span>
        `;
        card.addEventListener('click', () => {
          this.giftSelectedTier = box.tier;
          this.renderGiftModal();
        });
        grid.appendChild(card);
      });

      const openBtn = $('btn-gift-open-action');
      const ready = sb.unclaimedTiers.includes(activeBox.tier);
      const claimed = sb.claimedTiers.includes(activeBox.tier);
      if (ready) {
        openBtn.disabled = false;
        openBtn.textContent = `🎁 弹盖开启【${activeBox.name}】(+${activeBox.coins}币${activeBox.jokers ? ` +${activeBox.jokers}万能卡` : ''})`;
      } else if (claimed) {
        openBtn.disabled = true;
        openBtn.textContent = `✓ 【${activeBox.name}】已开启`;
      } else {
        openBtn.disabled = false;
        openBtn.textContent = `✨ 预览【${activeBox.name}】开箱动画 (需 ${activeBox.tier} 连胜解锁)`;
      }
    }

    openSelectedGiftBox() {
      const sb = storage.state.streakBox;
      const box = CFG.STREAK_BOXES.find((b) => b.tier === this.giftSelectedTier) || CFG.STREAK_BOXES[0];
      const isReady = sb.unclaimedTiers.includes(box.tier);

      const actor = $('gift-actor');
      actor.classList.remove('is-charging', 'is-opened');
      void actor.offsetWidth;
      actor.classList.add('is-charging');
      sound.play('gift_open');
      haptics.trigger('light', 'gift_open');

      setTimeout(() => {
        actor.classList.remove('is-charging');
        actor.classList.add('is-opened');
        const pop = $('gift-reward-popup');
        if (isReady) {
          storage.claimStreakBox(box.tier);
          sound.play('audio_collect_coins');
          pop.textContent = `🪙 +${box.coins} 金币${box.jokers ? ` · 🃏 +${box.jokers} 万能卡` : ''}`;
          pop.hidden = false;
          this.renderHome();
          setTimeout(() => this.renderGiftModal(), 950);
        } else {
          pop.textContent = `预览：+${box.coins} 金币${box.jokers ? ` · +${box.jokers} 万能卡` : ''}`;
          pop.hidden = false;
        }
      }, 240);
    }

    // ==================== DAILY CHALLENGE CALENDAR & 4 TROPHIES ====================
    renderDailyModal() {
      const y = this.calYear;
      const m = this.calMonth; // 0..11
      const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
      $('daily-month-label').textContent = `${y}年${m + 1}月`;
      $('cal-cur-ym').textContent = ym;

      const completed = storage.state.daily.completedDates;
      const monthWins = Object.keys(completed).filter((d) => d.startsWith(ym + '-')).length;
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      $('daily-month-progress').textContent = `本月已胜 ${monthWins} / ${daysInMonth} 天`;
      $('daily-trophy-bar').style.width = `${Math.min(100, Math.round((monthWins / daysInMonth) * 100))}%`;

      // Render 4-Tier Monthly Crown Trophies (3 / 10 / 20 / 31)
      const tRow = $('daily-trophy-row');
      tRow.innerHTML = '';
      CFG.DAILY_TROPHIES.forEach((t) => {
        const reqDays = t.tier === 4 ? daysInMonth : t.days;
        const earned = monthWins >= reqDays;
        const div = document.createElement('div');
        div.className = `daily-trophy-item${earned ? ' is-earned' : ''}`;
        div.innerHTML = `
          <img src="${t.icon}" alt="${t.name}" width="42" height="42">
          <strong>${t.name}</strong>
          <span>${reqDays}天 · +${t.coins}币</span>
        `;
        tRow.appendChild(div);
      });

      // Render Calendar Grid
      const grid = $('cal-grid');
      grid.innerHTML = '';
      const firstDay = new Date(y, m, 1).getDay();
      const todayStr = todayIso();

      for (let i = 0; i < firstDay; i++) {
        const empty = document.createElement('div');
        empty.className = 'cal-cell is-empty';
        grid.appendChild(empty);
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const dStr = `${ym}-${String(day).padStart(2, '0')}`;
        const isFuture = dStr > todayStr;
        const isDone = !!completed[dStr];
        const isToday = dStr === todayStr;
        const isSel = dStr === this.calSelectedDate;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cal-cell${isFuture ? ' is-future' : ''}${isDone ? ' is-done' : ''}${isToday ? ' is-today' : ''}${isSel ? ' is-selected' : ''}`;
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
      const isPast = this.calSelectedDate < todayStr;
      $('daily-selected-info').textContent = selDone
        ? `${this.calSelectedDate} · 已获得每日皇冠 👑 (可重玩)`
        : (isPast ? `${this.calSelectedDate} · 历史日期，支持免费重打或视频补签` : `${this.calSelectedDate} · 今日专属确定性活局`);
      $('btn-daily-play').textContent = isPast && !selDone ? '补打该日牌局' : '开始挑战';
    }

    // ==================== 3-ACT JIGSAW PUZZLE (3x3 / 6x6 / 8x8) ====================
    renderPuzzleModal() {
      const actCfg = CFG.PUZZLE_ACTS.find((a) => a.act === this.puzzleViewAct) || CFG.PUZZLE_ACTS[0];
      document.querySelectorAll('[data-puzzle-act]').forEach((btn) => {
        btn.classList.toggle('is-active', parseInt(btn.dataset.puzzleAct, 10) === actCfg.act);
      });

      const unlocked = storage.state.puzzle.unlocked[actCfg.act] || [];
      const done = unlocked.length >= actCfg.totalPieces;
      $('puzzle-act-name').textContent = `${actCfg.title} (${actCfg.grid}×${actCfg.grid})`;
      $('puzzle-act-progress').textContent = `已收集 ${unlocked.length} / ${actCfg.totalPieces} 块 · 通关奖 +${actCfg.rewardCoins}金币 +${actCfg.rewardJokers}万能卡`;
      $('puzzle-act-badge').textContent = done ? '已集齐 🎉' : `剩余 ${actCfg.totalPieces - unlocked.length} 块`;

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
        // Unlocked uses crisp 768x768 HD artwork; Locked uses authentic 13x13 pixelated mosaic (Spec 4.4)
        cell.style.backgroundImage = `url('${isUnlocked ? actCfg.art : actCfg.mosaic}')`;
        cell.style.backgroundSize = `${n * 100}% ${n * 100}%`;
        const posX = n > 1 ? (col / (n - 1)) * 100 : 0;
        const posY = n > 1 ? (row / (n - 1)) * 100 : 0;
        cell.style.backgroundPosition = `${posX}% ${posY}%`;
        gridEl.appendChild(cell);
      }

      $('btn-puzzle-reveal-one').disabled = done;
      $('btn-puzzle-reveal-one').textContent = done ? '✓ 本幕拼图已完成' : '🧩 放入 1 块拼图 (20金币)';
    }

    // ==================== APPEARANCE THEME SHOP ====================
    renderShop() {
      const st = storage.state;
      $('shop-coins-val').textContent = String(st.coins);
      document.querySelectorAll('[data-shop-tab]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.shopTab === this.shopTab);
      });

      const grid = $('shop-grid');
      grid.innerHTML = '';

      if (this.shopTab === 'bg') {
        CFG.BACKGROUNDS.forEach((bg) => {
          const unlocked = st.unlockedBgs.includes(bg.id);
          const equipped = st.settings.bgId === bg.id;
          const card = document.createElement('div');
          card.className = `shop-item${equipped ? ' is-equipped' : ''}`;
          card.innerHTML = `
            <img class="shop-preview-bg" src="${bg.src}" alt="${bg.name}" width="160" height="106">
            <div class="shop-item-name">${bg.name}</div>
            <div class="shop-item-sub">${bg.subtitle}</div>
            <button type="button" class="shop-item-btn">${
              equipped ? '✓ 使用中' : (unlocked ? '点击装备' : (bg.unlockType === 'ad' ? '🎬 视频解锁' : `🪙 ${bg.cost} 解锁`))
            }</button>
          `;
          card.addEventListener('click', () => this._handleShopSelect('bg', bg, unlocked));
          grid.appendChild(card);
        });
      } else if (this.shopTab === 'back') {
        CFG.CARD_BACKS.forEach((bk) => {
          const unlocked = st.unlockedBacks.includes(bk.id);
          const equipped = st.settings.backId === bk.id;
          const card = document.createElement('div');
          card.className = `shop-item${equipped ? ' is-equipped' : ''}`;
          card.innerHTML = `
            <img class="shop-preview-back" src="${bk.src}" alt="${bk.name}" width="72" height="108">
            <div class="shop-item-name">${bk.name}</div>
            <div class="shop-item-sub">${bk.subtitle}</div>
            <button type="button" class="shop-item-btn">${
              equipped ? '✓ 使用中' : (unlocked ? '点击装备' : (bk.unlockType === 'ad' ? '🎬 视频解锁' : `🪙 ${bk.cost} 解锁`))
            }</button>
          `;
          card.addEventListener('click', () => this._handleShopSelect('back', bk, unlocked));
          grid.appendChild(card);
        });
      } else {
        CFG.CARD_FACES.forEach((fc) => {
          const equipped = st.settings.cardFace === fc.id;
          const isBig = fc.id === 'bigfont';
          const card = document.createElement('div');
          card.className = `shop-item${equipped ? ' is-equipped' : ''}`;
          card.innerHTML = `
            <div class="shop-face-preview">
              <div class="mini-demo-card${isBig ? ' is-big' : ''}" style="color: ${isBig ? '#ED0012' : '#D70C17'};">
                <div class="mdc-top"><span>Q</span><span>♥</span></div>
                <img src="${CFG.COURT_ART.red_12}" alt="红桃Q" width="52" height="54">
              </div>
              <div class="mini-demo-card${isBig ? ' is-big' : ''}" style="color: ${isBig ? '#191919' : '#0A0A0A'};">
                <div class="mdc-top"><span>K</span><span>♠</span></div>
                <img src="${CFG.COURT_ART.black_13}" alt="黑桃K" width="52" height="54">
              </div>
            </div>
            <div class="shop-item-name">${fc.name}</div>
            <div class="shop-item-sub">${fc.subtitle}</div>
            <button type="button" class="shop-item-btn">${equipped ? '✓ 使用中' : '一键切换'}</button>
          `;
          card.addEventListener('click', () => {
            st.settings.cardFace = fc.id;
            storage.save();
            this._applyAllSettingsToDOM();
            if (!this.viewGame.hidden) this.renderBoard();
            this.renderShop();
            this.showToast(`已切换为【${fc.name}】`);
          });
          grid.appendChild(card);
        });
      }
    }

    _handleShopSelect(type, item, unlocked) {
      const st = storage.state;
      const unlockList = type === 'bg' ? st.unlockedBgs : st.unlockedBacks;
      const equipKey = type === 'bg' ? 'bgId' : 'backId';

      if (unlocked) {
        st.settings[equipKey] = item.id;
        storage.save();
        this._applyAllSettingsToDOM();
        if (!this.viewGame.hidden) this.renderBoard();
        this.renderShop();
        this.showToast(`已装备【${item.name}】`);
        return;
      }

      if (item.unlockType === 'ad') {
        this.closeDialog('dlg-shop');
        this.playRewardedVideo('theme_unlock', `解锁主题【${item.name}】`, () => {
          if (!unlockList.includes(item.id)) unlockList.push(item.id);
          st.settings[equipKey] = item.id;
          storage.save();
          this._applyAllSettingsToDOM();
          if (!this.viewGame.hidden) this.renderBoard();
          this.renderShop();
          this.openDialog('dlg-shop');
          this.showToast(`🎉 已解锁并装备【${item.name}】！`);
        });
      } else {
        if (st.coins < item.cost) {
          this.showToast(`金币不足 ${item.cost}，可点击右上角免费领币！`);
          return;
        }
        st.coins -= item.cost;
        unlockList.push(item.id);
        st.settings[equipKey] = item.id;
        storage.save();
        sound.play('audio_collect_coins');
        this._applyAllSettingsToDOM();
        if (!this.viewGame.hidden) this.renderBoard();
        this.renderHome();
        this.renderShop();
        this.showToast(`🎉 购买并装备【${item.name}】！`);
      }
    }

    // ==================== 17-METRIC STATS & SETTINGS & MONETIZATION ====================
    renderStats() {
      document.querySelectorAll('[data-stats-mode]').forEach((btn) => {
        btn.classList.toggle('is-active', parseInt(btn.dataset.statsMode, 10) === this.statsMode);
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

    renderSettings() {
      const s = storage.state.settings;
      $('set-draw3').checked = s.drawCount === 3;
      document.querySelectorAll('[data-scoremode]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.scoremode === s.scoreMode);
      });
      const cumBar = $('set-vegas-cum-bar');
      cumBar.hidden = s.scoreMode !== 'vegas_cumulative';
      const cumVal = storage.getStatBucket(s.drawCount).vegasCumCurrent;
      $('set-vegas-cum-val').textContent = cumVal < 0 ? `-$${Math.abs(cumVal)}` : `$${cumVal}`;

      $('set-bigfont').checked = s.cardFace === 'bigfont';
      $('set-lefthand').checked = !!s.leftHand;
      $('set-quickplay').checked = !!s.quickPlay;
      $('set-autocollect').checked = s.autoCollect === 'auto';
      $('set-autoshrink').checked = !!s.autoShrink;
      $('set-autohints').checked = !!s.autoHints;
      $('set-jokerbtn').checked = !!s.showJokerBtn;
      $('set-showtimer').checked = !!s.showTimer;
      $('set-sound').checked = !!s.sound;
      $('set-haptics').checked = !!s.haptics;

      const hst = haptics.getStatus();
      $('set-haptic-telemetry').textContent = `触觉节流器：${hst.throttleMs}ms 最小间隔 · 已触发 ${hst.totalFired} 次 / 节流拦截 ${hst.totalThrottled} 次`;
    }

    renderMonetizationModal() {
      const snap = monetization.getSnapshot();
      $('mon-dual-lock').textContent = snap.interstitialUnlocked ? '🔓 已解锁' : '🔒 新手保护中';
      $('mon-dual-detail').textContent = `胜 ${snap.totalWins}/3 AND 时长 ${snap.totalPlaySeconds}/600s`;

      $('mon-banner-lock').textContent = snap.removeAds
        ? '🚫 已移除 (去广告)'
        : (snap.bannerState.visible ? '✅ 50dp 激活' : '🔒 新手保护中');
      $('mon-banner-detail').textContent = snap.bannerState.reason;

      $('mon-cooldown-val').textContent = `${snap.cooldownRemainingSec}s`;
      $('mon-removeads-val').textContent = snap.removeAds ? '✅ 永久去广告' : '未购买';
      $('mon-iap-note').textContent = snap.hasPaidOtherIap
        ? '已购金币包 (不免被动广告) · 激励视频完整保留'
        : '激励视频零锁，去广告后仍完整保留';

      $('btn-mon-toggle-noads').textContent = snap.removeAds
        ? '🔄 恢复广告态 (模拟器调试)'
        : '💎 模拟购买永久去广告 ($6.99)';

      const rList = $('mon-rewarded-list');
      rList.innerHTML = '';
      snap.rewardedPlacements.forEach((p) => {
        const li = document.createElement('li');
        li.innerHTML = `<span>${p.name}</span><span>✅ 始终可用</span>`;
        rList.appendChild(li);
      });

      const logList = $('mon-log-list');
      logList.innerHTML = '';
      if (!snap.log.length) {
        const li = document.createElement('li');
        li.textContent = '暂无门控事件，点击上方按钮实时验证双锁 / 60s 冷却 / 去广告状态机。';
        logList.appendChild(li);
      } else {
        snap.log.slice(0, 12).forEach((entry) => {
          const li = document.createElement('li');
          li.textContent = `[${entry.time}] ${entry.allowed ? '✅' : '⛔'} (${entry.placement}) ${entry.reason}`;
          logList.appendChild(li);
        });
      }
    }
  }

  window.SolitaireApp.SolitaireUI = SolitaireUI;
})();
