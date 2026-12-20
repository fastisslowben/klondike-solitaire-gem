/**
 * 100% IAA Pure Ad State Machine & 7-Dimension Anti-Force-Kill Telemetry Controller.
 * Strictly aligned with bot-2 Design Spec Section 2.4, 7.2 & 8.2:
 *  - ZERO IAP, ZERO Coin Store, ZERO Remove-Ads Paywall, ZERO Subscriptions
 *  - Delayed Prefetch State Machine: Banner 10s delay, Interstitial 120s delay
 *  - Dual-Tier Banner Isolation: Small 70px / Large 140px / 0px when unprefetched or hidden
 *  - Interstitial Cooldown 4-Tuple: [newbieGraceGames, transitionGames, transitionCooldownSec, steadyCooldownSec]
 *  - 7-Dimension Persistent Counters including Anti-Force-Kill lifecycle sentinels:
 *      (newGames, wins, losses, replays, rewardedShown, forceKillAfterWin, forceKillDuringAd)
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG.IAA;

  class IaaAdController {
    constructor(storage) {
      this.storage = storage;
      this.sessionStartMonoMs = performance.now();
      this.monoOffsetMs = 0; // Supports deterministic fast-forward simulation for prefetch/cooldown QA
      this.cooldownUntilMonoMs = 0;
      this.bannerVisiblePrefetched = false;
      this.interstitialPrefetched = false;
      this.decisionLog = [];
      this.listeners = [];

      // On cold boot, inspect persistent force-kill sentinels from previous session!
      this.checkPreviousSessionForceKills();
    }

    nowMonoMs() {
      return performance.now() + this.monoOffsetMs;
    }

    getSessionElapsedSec() {
      return Math.max(0, (this.nowMonoMs() - this.sessionStartMonoMs) / 1000);
    }

    onChange(fn) {
      this.listeners.push(fn);
    }

    _emit() {
      const snap = this.getSnapshot();
      this.listeners.forEach((fn) => fn(snap));
    }

    _log(category, placement, allowed, reason) {
      const entry = {
        time: new Date().toLocaleTimeString(),
        category,
        placement,
        allowed,
        reason,
      };
      this.decisionLog.unshift(entry);
      if (this.decisionLog.length > 30) this.decisionLog.pop();
      this._emit();
      return entry;
    }

    // ==================== ANTI-FORCE-KILL LIFECYCLE SENTINELS ====================
    checkPreviousSessionForceKills() {
      const iaa = this.storage.state.iaa;
      let detected = false;
      if (iaa.pendingWinAd) {
        iaa.counters7D.forceKillAfterWin += 1;
        iaa.pendingWinAd = false;
        detected = true;
        this._log('anti_kill', 'forceKillAfterWin', false, '检测到上次【赢后强杀规避广告】，计数 +1');
      }
      if (iaa.pendingAdPlaying) {
        iaa.counters7D.forceKillDuringAd += 1;
        iaa.pendingAdPlaying = false;
        detected = true;
        this._log('anti_kill', 'forceKillDuringAd', false, '检测到上次【广告期强杀】，计数 +1');
      }
      if (detected) {
        this.storage.save();
      }
      return detected;
    }

    markPendingWinAd(pending) {
      this.storage.state.iaa.pendingWinAd = !!pending;
      this.storage.save();
      this._emit();
    }

    markPendingAdPlaying(pending) {
      this.storage.state.iaa.pendingAdPlaying = !!pending;
      this.storage.save();
      this._emit();
    }

    recordBehavior(metric) {
      const c = this.storage.state.iaa.counters7D;
      if (metric in c) {
        c[metric] += 1;
        this.storage.save();
        this._emit();
      }
    }

    // ==================== DELAYED PREFETCH STATE MACHINE (10s / 120s) ====================
    tickPrefetch() {
      const elapsed = this.getSessionElapsedSec();
      let changed = false;
      if (!this.bannerVisiblePrefetched && elapsed >= CFG.BANNER_PREFETCH_DELAY_SEC) {
        this.bannerVisiblePrefetched = true;
        changed = true;
        this._log('prefetch', 'banner_10s', true, '冷启满 10s：Banner 延迟预取完成，激活物理隔离槽');
      }
      if (!this.interstitialPrefetched && elapsed >= CFG.INTERSTITIAL_PREFETCH_DELAY_SEC) {
        this.interstitialPrefetched = true;
        changed = true;
        this._log('prefetch', 'interstitial_120s', true, '冷启满 120s：局间插屏延迟预取就绪');
      }
      if (changed) this._emit();
    }

    getBannerPrefetchRemainingSec() {
      if (this.bannerVisiblePrefetched) return 0;
      return Math.max(0, Math.ceil(CFG.BANNER_PREFETCH_DELAY_SEC - this.getSessionElapsedSec()));
    }

    getInterstitialPrefetchRemainingSec() {
      if (this.interstitialPrefetched) return 0;
      return Math.max(0, Math.ceil(CFG.INTERSTITIAL_PREFETCH_DELAY_SEC - this.getSessionElapsedSec()));
    }

    /**
     * Dual-Tier Banner Isolation Evaluator (Spec 2.4):
     *  - Unprefetched (< 10s) or manually hidden => 0 px
     *  - Small Banner (screen < 5.5" / phone portrait) => 70 px design baseline
     *  - Large Banner (screen >= 5.5" / tablet / wide viewport) => 140 px design baseline
     */
    evaluateBanner(viewportWidth = window.innerWidth) {
      this.tickPrefetch();
      const override = this.storage.state.settings.bannerTierOverride || 'auto';
      if (override === 'none' || !this.bannerVisiblePrefetched) {
        return {
          tier: 'none',
          designPx: 0,
          visible: false,
          reason: override === 'none'
            ? '已手动切换为无广告态 (0px)，释放全屏牌桌'
            : `冷启 10s 延迟预取中 (剩余 ${this.getBannerPrefetchRemainingSec()}s)，当前 0px 防首屏跳动`,
        };
      }
      const isLarge = override === 'large' || (override === 'auto' && viewportWidth >= 700);
      return {
        tier: isLarge ? 'large' : 'small',
        designPx: isLarge ? CFG.BANNER_LARGE_DESIGN_PX : CFG.BANNER_SMALL_DESIGN_PX,
        visible: true,
        reason: isLarge
          ? '大屏/平板档大号 Banner 隔离槽 (140px 基准)'
          : '手机竖屏小号 Banner 隔离槽 (70px 基准)',
      };
    }

    // ==================== COOLDOWN 4-TUPLE INTERSTITIAL GATE ====================
    getCooldownRemainingSec() {
      const rem = (this.cooldownUntilMonoMs - this.nowMonoMs()) / 1000;
      return rem > 0 ? Math.ceil(rem) : 0;
    }

    getCurrentPhaseAndCooldown() {
      const tuple = this.storage.state.iaa.cooldownTuple;
      const games = this.storage.state.iaa.counters7D.newGames;
      if (games < tuple.newbieGraceGames) {
        return { phase: 'newbie_grace', label: '新手免广告期', cooldownSec: 0, allowInterstitial: false };
      }
      if (games < tuple.newbieGraceGames + tuple.transitionGames) {
        return { phase: 'transition', label: '过渡期', cooldownSec: tuple.transitionCooldownSec, allowInterstitial: true };
      }
      return { phase: 'steady', label: '稳态期', cooldownSec: tuple.steadyCooldownSec, allowInterstitial: true };
    }

    evaluateInterstitial(placement) {
      this.tickPrefetch();
      const phaseInfo = this.getCurrentPhaseAndCooldown();
      if (!this.interstitialPrefetched) {
        return {
          allowed: false,
          phaseInfo,
          reason: `插屏 120s 延迟预取尚未完成 (剩余 ${this.getInterstitialPrefetchRemainingSec()}s)`,
        };
      }
      if (!phaseInfo.allowInterstitial) {
        const tuple = this.storage.state.iaa.cooldownTuple;
        const games = this.storage.state.iaa.counters7D.newGames;
        return {
          allowed: false,
          phaseInfo,
          reason: `新手免广告期拦截 (${games}/${tuple.newbieGraceGames} 局)`,
        };
      }
      const cd = this.getCooldownRemainingSec();
      if (cd > 0) {
        return {
          allowed: false,
          phaseInfo,
          reason: `${phaseInfo.label}冷却拦截 (剩余 ${cd}s / 规则 ${phaseInfo.cooldownSec}s)`,
        };
      }
      return {
        allowed: true,
        phaseInfo,
        reason: `${phaseInfo.label}校验通过，可展示插屏 [${placement}]`,
      };
    }

    tryInterstitial(placement) {
      const evalRes = this.evaluateInterstitial(placement);
      if (!evalRes.allowed) {
        return this._log('interstitial', placement, false, evalRes.reason);
      }
      this.cooldownUntilMonoMs = this.nowMonoMs() + evalRes.phaseInfo.cooldownSec * 1000;
      return this._log('interstitial', placement, true, `展示局间插屏 [${placement}] 并启动 ${evalRes.phaseInfo.cooldownSec}s 冷却`);
    }

    completeRewardedVideo(placement) {
      this.recordBehavior('rewardedShown');
      this.markPendingAdPlaying(false);
      // Watching RV also refreshes steady cooldown to respect player rhythm
      const steady = this.storage.state.iaa.cooldownTuple.steadyCooldownSec || 60;
      this.cooldownUntilMonoMs = this.nowMonoMs() + steady * 1000;
      return this._log('rewarded', placement, true, `激励视频 [${placement}] 完播发奖，并给予 ${steady}s 免插屏缓冲`);
    }

    // ==================== SIMULATOR / QA CONTROLS ====================
    fastForwardSeconds(sec) {
      this.monoOffsetMs += sec * 1000;
      this.tickPrefetch();
      return this._log('sim', 'fast_forward', true, `单调时钟快进 +${sec}s (已运行 ${Math.floor(this.getSessionElapsedSec())}s)`);
    }

    updateCooldownTuple(partial) {
      Object.assign(this.storage.state.iaa.cooldownTuple, partial);
      this.storage.save();
      this._log('config', 'cooldown_4tuple', true, `更新冷却 4 元组: ${JSON.stringify(this.storage.state.iaa.cooldownTuple)}`);
    }

    simulateForceKillReload(kind) {
      // Simulates process kill while pending sentinel is persisted on disk, then re-runs cold boot check
      if (kind === 'after_win') {
        this.markPendingWinAd(true);
      } else {
        this.markPendingAdPlaying(true);
      }
      this.checkPreviousSessionForceKills();
      this._emit();
    }

    getSnapshot() {
      this.tickPrefetch();
      const iaa = this.storage.state.iaa;
      const phaseInfo = this.getCurrentPhaseAndCooldown();
      return {
        model: '100% IAA Pure Ad (Zero IAP)',
        hasIap: false,
        sessionElapsedSec: Math.floor(this.getSessionElapsedSec()),
        bannerPrefetched: this.bannerVisiblePrefetched,
        bannerPrefetchRemSec: this.getBannerPrefetchRemainingSec(),
        interstitialPrefetched: this.interstitialPrefetched,
        interstitialPrefetchRemSec: this.getInterstitialPrefetchRemainingSec(),
        bannerState: this.evaluateBanner(),
        cooldownTuple: { ...iaa.cooldownTuple },
        phaseInfo,
        cooldownRemainingSec: this.getCooldownRemainingSec(),
        counters7D: { ...iaa.counters7D },
        pendingWinAd: iaa.pendingWinAd,
        pendingAdPlaying: iaa.pendingAdPlaying,
        interstitialPlacements: CFG.INTERSTITIAL_PLACEMENTS,
        rewardedPlacements: CFG.REWARDED_PLACEMENTS,
        log: this.decisionLog,
      };
    }
  }

  window.SolitaireApp.monetization = new IaaAdController(window.SolitaireApp.storage);
})();
