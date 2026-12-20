/**
 * Observable Monetization Gate Simulator & Ad Policy State Machine.
 * Implements Spec Section 7.1 & 7.2 verbatim:
 *  - Newbie Dual-AND Protection:
 *      Interstitial & App Open: totalWins >= 3 AND totalPlaySeconds >= 600s (10 min)
 *      Banner (50dp slot):      totalWins >= 1 AND totalPlaySeconds >= 300s (5 min)
 *  - Shared 60s Monotonic Cooldown across Interstitial, App Open, and Rewarded Video
 *  - Victory Gate 1 -> Gate 2 Funnel (never back-to-back ads)
 *  - Remove Ads ($6.99) removes Banner + Interstitial/App Open, PRESERVES ALL Rewarded Videos
 *  - Non-RemoveAds IAP (Coins/Jokers) NEVER removes passive ads
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG.MONETIZATION;

  class MonetizationController {
    constructor(storage) {
      this.storage = storage;
      this.monoOffsetMs = 0;         // Allows simulating background elapsed time deterministically
      this.cooldownUntilMonoMs = 0;  // In-memory only (Cold Start resets to 0 per Spec 7.1.1!)
      this.decisionLog = [];
      this.listeners = [];
    }

    nowMonoMs() {
      return performance.now() + this.monoOffsetMs;
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    _emit() {
      this.listeners.forEach((fn) => fn(this.getSnapshot()));
    }

    _log(type, placement, allowed, reason) {
      const entry = {
        time: new Date().toLocaleTimeString(),
        type,
        placement,
        allowed,
        reason,
      };
      this.decisionLog.unshift(entry);
      if (this.decisionLog.length > 25) this.decisionLog.pop();
      this._emit();
      return entry;
    }

    _checkDailyDateRollover() {
      const today = new Date().toISOString().slice(0, 10);
      const m = this.storage.state.monetization;
      if (m.dailyCapDate !== today) {
        m.dailyCapDate = today;
        m.dailyInterstitialCount = 0;
        this.storage.save();
      }
    }

    getCooldownRemainingSec() {
      const rem = (this.cooldownUntilMonoMs - this.nowMonoMs()) / 1000;
      return rem > 0 ? Math.ceil(rem) : 0;
    }

    refreshCooldown(sourceLabel) {
      this.cooldownUntilMonoMs = this.nowMonoMs() + CFG.COOLDOWN_SEC * 1000;
      this._log('cooldown', sourceLabel, true, `刷新 60s 全屏共享冷却锁`);
    }

    isBannerUnlocked() {
      const s = this.storage.state;
      if (s.monetization.removeAds) return false;
      return s.totalWins >= CFG.BANNER_MIN_WINS && s.totalPlaySeconds >= CFG.BANNER_MIN_PLAY_SEC;
    }

    isInterstitialUnlocked() {
      const s = this.storage.state;
      return s.totalWins >= CFG.INTERSTITIAL_MIN_WINS && s.totalPlaySeconds >= CFG.INTERSTITIAL_MIN_PLAY_SEC;
    }

    evaluateBanner() {
      const s = this.storage.state;
      if (s.monetization.removeAds) {
        return { visible: false, reason: '已购去广告 (Remove Ads)，50dp Banner 已物理收起' };
      }
      const wOk = s.totalWins >= CFG.BANNER_MIN_WINS;
      const tOk = s.totalPlaySeconds >= CFG.BANNER_MIN_PLAY_SEC;
      if (!wOk || !tOk) {
        return {
          visible: false,
          reason: `新手保护中 (需 ≥${CFG.BANNER_MIN_WINS}胜 AND ≥${CFG.BANNER_MIN_PLAY_SEC}s，当前 ${s.totalWins}胜 / ${Math.floor(s.totalPlaySeconds)}s)`,
        };
      }
      return { visible: true, reason: '满足双锁，50dp 底部 Banner 隔离槽激活' };
    }

    tryInterstitial(placement) {
      this._checkDailyDateRollover();
      const s = this.storage.state;
      if (s.monetization.removeAds) {
        return this._log('interstitial', placement, false, '去广告权益生效：已跳过强制插屏');
      }
      if (!this.isInterstitialUnlocked()) {
        return this._log(
          'interstitial',
          placement,
          false,
          `新手双锁拦截：需 ≥${CFG.INTERSTITIAL_MIN_WINS}胜 AND ≥${CFG.INTERSTITIAL_MIN_PLAY_SEC}s (当前 ${s.totalWins}胜 / ${Math.floor(s.totalPlaySeconds)}s)`
        );
      }
      const cd = this.getCooldownRemainingSec();
      if (cd > 0) {
        return this._log('interstitial', placement, false, `60s 共享冷却拦截 (剩余 ${cd}s)`);
      }
      s.monetization.dailyInterstitialCount += 1;
      this.storage.save();
      this.cooldownUntilMonoMs = this.nowMonoMs() + CFG.COOLDOWN_SEC * 1000;
      return this._log('interstitial', placement, true, `播放插屏 [${placement}] 并开启 60s 冷却锁`);
    }

    // Victory Funnel Gate 1 (Pre-settlement) & Gate 2 (Post-settlement exit fallback)
    triggerVictoryGate1() {
      return this.tryInterstitial('game_win');
    }

    triggerVictoryGate2(placement = 'game_nextdeal') {
      return this.tryInterstitial(placement);
    }

    // Rewarded Video: ZERO newbie lock, ALWAYS preserved even after Remove Ads!
    canShowRewarded(placement) {
      return {
        available: true,
        placement,
        reason: this.storage.state.monetization.removeAds
          ? '去广告状态下完整保留主动激励视频权益'
          : '零新手保护锁，可随时主动观看',
      };
    }

    completeRewardedVideo(placement) {
      // Closing Rewarded Video refreshes the 60s shared cooldown (prevents back-to-back interstitial!)
      this.cooldownUntilMonoMs = this.nowMonoMs() + CFG.COOLDOWN_SEC * 1000;
      return this._log('rewarded', placement, true, `激励视频 [${placement}] 完播发奖，并重置 60s 免插屏保护`);
    }

    // --- Simulator Controls for Testing & QA Verification ---
    setRemoveAds(enabled) {
      this.storage.state.monetization.removeAds = !!enabled;
      this.storage.save();
      this._log(
        'entitlement',
        'remove_ads',
        true,
        enabled
          ? '已开启永久去广告：隐藏 50dp Banner 与插屏，完整保留激励视频'
          : '已恢复标准广告态 (仅模拟器调试)'
      );
    }

    simulateCoinIap() {
      this.storage.state.monetization.hasPaidOtherIap = true;
      this.storage.state.coins += 200;
      this.storage.save();
      this._log('iap', 'coins_200', true, '购买 200 金币 (历史付费标记=true，绝不免除被动广告)');
    }

    simulateAddProgress(addWins, addSec) {
      this.storage.state.totalWins += addWins;
      this.storage.state.totalPlaySeconds += addSec;
      this.storage.save();
      this._log('sim', 'progress', true, `模拟增加 +${addWins}胜 / +${addSec}s 游玩时长`);
    }

    simulateBackgroundElapsed(sec = 65) {
      // Spec 7.1.1 Boundary 1: Background time counts toward 60s monotonic cooldown
      this.monoOffsetMs += sec * 1000;
      const appOpen = this.tryInterstitial('app_open_resume');
      return this._log('boundary', 'background_60s', true, `模拟切后台 ${sec}s 计入冷却 -> 热启开屏判定: ${appOpen.allowed ? '触发' : '拦截'}`);
    }

    simulateColdStart() {
      // Spec 7.1.1 Boundary 2: Cold start clears in-memory cooldown to 0
      this.cooldownUntilMonoMs = 0;
      return this._log('boundary', 'cold_start', true, '模拟冷启动：内存 60s 冷却归 0');
    }

    simulateMidnightRollover() {
      // Spec 7.1.1 Boundary 3: Midnight resets daily cap, DOES NOT reset 60s monotonic cooldown
      this.storage.state.monetization.dailyInterstitialCount = 0;
      this.storage.save();
      const cd = this.getCooldownRemainingSec();
      return this._log('boundary', 'midnight_00', true, `模拟跨午夜 00:00：日计数归 0，60s 冷却连续保留 (剩余 ${cd}s)`);
    }

    getSnapshot() {
      const s = this.storage.state;
      return {
        totalWins: s.totalWins,
        totalPlaySeconds: Math.floor(s.totalPlaySeconds),
        interstitialUnlocked: this.isInterstitialUnlocked(),
        bannerState: this.evaluateBanner(),
        cooldownRemainingSec: this.getCooldownRemainingSec(),
        removeAds: s.monetization.removeAds,
        hasPaidOtherIap: s.monetization.hasPaidOtherIap,
        dailyInterstitialCount: s.monetization.dailyInterstitialCount,
        rewardedPlacements: CFG.REWARDED_PLACEMENTS,
        log: this.decisionLog,
      };
    }
  }

  window.SolitaireApp.monetization = new MonetizationController(window.SolitaireApp.storage);
})();
