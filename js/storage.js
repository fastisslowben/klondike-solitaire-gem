/**
 * 100% IAA Local Persistence Layer (Zero Coins, Zero IAP, Zero Remove-Ads Paywall).
 * Stores every-move snapshots, Draw 1 / Draw 3 independent 17-metric stats,
 * User XP & First-Try Streak progression, Daily Free Magic Wand quota,
 * Daily Challenge calendar & 4-tier medals, 3-Act Puzzle progress,
 * 8-theme & 7-back free/XP/RV unlocks, and 7-dimension IAA Anti-Force-Kill counters.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function createEmptyStatBucket() {
    return {
      wins: 0,
      losses: 0,
      winsWithoutUndo: 0,
      stdBest: null,
      stdMin: null,
      stdTotal: 0,
      stdCount: 0,
      vegasBest: null,
      vegasMin: null,
      vegasTotal: 0,
      vegasCount: 0,
      vegasCumCurrent: 0,
      vegasCumBest: null,
      vegasCumHighest: 0,
      bestTime: null,
      longestTime: null,
      totalWinTime: 0,
      minMoves: null,
      maxMoves: null,
      totalWinMoves: 0,
      currentStreak: 0,
      bestStreak: 0,
    };
  }

  function createDefaultState() {
    return {
      version: 2,
      installedAt: Date.now(),
      firstDealPlayed: false,
      dealCursor: 0,
      totalWins: 0,
      totalGamesStarted: 0,
      totalPlaySeconds: 0,

      // User XP & First-Try Streak (Spec 4.3)
      xp: 0,
      level: 1,
      firstTryStreak: 0,
      bestFirstTryStreak: 0,

      // Magic Wand Daily Free (1/day) + RV Bonus Stock (Spec 6.3)
      wand: {
        dailyFreeDate: todayIso(),
        dailyFreeRemaining: 1,
        bonusStock: 0,
      },

      settings: {
        drawCount: 1,              // 1 or 3 (default 1)
        scoreMode: 'standard',     // 'standard' | 'vegas' | 'vegas_cumulative'
        leftHand: false,           // Default OFF
        quickPlay: true,           // Quickplay / Auto-Complete (default ON)
        showTimer: true,           // Default ON
        victoryAnim: true,         // Victory waterfall animation (default ON)
        draw1Show3Waste: false,    // Spec 4.3: Show last 3 waste cards in Draw-1 (default OFF)
        sound: true,               // Zero BGM, SFX ON
        haptics: false,            // Optional 9-level haptics (default OFF)
        cardFace: 'standard',      // 'standard' | 'xlarge'
        themeId: 'club_green',     // 1 of 8 built-in baize/pure themes + custom light
        backId: 'club_blue',       // Default Standard Club Blue #6489A7
        bannerTierOverride: 'auto',// 'auto' | 'small' (70px) | 'large' (140px) | 'none' (0px)
      },

      unlockedThemes: ['club_green', 'pure_green_a', 'pure_green_b'],
      unlockedBacks: ['club_blue', 'deep_navy', 'royal_emerald'],
      customPhotoDataUrl: null,

      stats: {
        draw1: createEmptyStatBucket(),
        draw3: createEmptyStatBucket(),
      },

      daily: {
        completedDates: {},
        claimedTrophies: {},
      },

      puzzle: {
        activeAct: 1,
        unlocked: { 1: [], 2: [], 3: [] },
        claimedActs: [],
      },

      // 100% IAA Cooldown 4-Tuple & 7-Dimension Anti-Force-Kill Persistent Counters (Spec 7.2)
      iaa: {
        cooldownTuple: { ...CFG.IAA.DEFAULT_COOLDOWN_TUPLE },
        counters7D: {
          newGames: 0,
          wins: 0,
          losses: 0,
          replays: 0,
          rewardedShown: 0,
          forceKillAfterWin: 0,
          forceKillDuringAd: 0,
        },
        // Crash/Force-kill lifecycle sentinels persisted on disk
        pendingWinAd: false,
        pendingAdPlaying: false,
      },
    };
  }

  class StorageManager {
    constructor() {
      this.state = this._load();
      this._refreshDailyWandQuota();
    }

    _load() {
      const def = createDefaultState();
      try {
        const raw = localStorage.getItem(CFG.STORAGE_KEY);
        if (!raw) return def;
        return this._deepMerge(def, JSON.parse(raw));
      } catch (_) {
        return def;
      }
    }

    _deepMerge(target, src) {
      if (!src || typeof src !== 'object') return target;
      const out = Array.isArray(target) ? [...target] : { ...target };
      for (const k of Object.keys(src)) {
        if (src[k] !== null && typeof src[k] === 'object' && !Array.isArray(src[k]) &&
            target[k] !== null && typeof target[k] === 'object' && !Array.isArray(target[k])) {
          out[k] = this._deepMerge(target[k], src[k]);
        } else {
          out[k] = src[k];
        }
      }
      return out;
    }

    save() {
      try {
        localStorage.setItem(CFG.STORAGE_KEY, JSON.stringify(this.state));
      } catch (_) {
        // Ignore quota errors
      }
    }

    saveSnapshot(snap) {
      try {
        localStorage.setItem(CFG.SNAPSHOT_KEY, JSON.stringify(snap));
      } catch (_) {}
    }

    loadSnapshot() {
      try {
        const raw = localStorage.getItem(CFG.SNAPSHOT_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    clearSnapshot() {
      try {
        localStorage.removeItem(CFG.SNAPSHOT_KEY);
      } catch (_) {}
    }

    _refreshDailyWandQuota() {
      const t = todayIso();
      if (this.state.wand.dailyFreeDate !== t) {
        this.state.wand.dailyFreeDate = t;
        this.state.wand.dailyFreeRemaining = 1;
        this.save();
      }
    }

    getTotalWands() {
      this._refreshDailyWandQuota();
      return (this.state.wand.dailyFreeRemaining || 0) + (this.state.wand.bonusStock || 0);
    }

    consumeOneWand() {
      this._refreshDailyWandQuota();
      if (this.state.wand.dailyFreeRemaining > 0) {
        this.state.wand.dailyFreeRemaining -= 1;
        this.save();
        return 'daily_free';
      }
      if (this.state.wand.bonusStock > 0) {
        this.state.wand.bonusStock -= 1;
        this.save();
        return 'rv_bonus';
      }
      return null;
    }

    grantWandFromRV(count = 1) {
      this.state.wand.bonusStock = (this.state.wand.bonusStock || 0) + count;
      this.save();
    }

    getStatBucket(drawCount) {
      return drawCount === 3 ? this.state.stats.draw3 : this.state.stats.draw1;
    }

    getFirstTryFlag() {
      const s = Math.max(1, this.state.firstTryStreak);
      let flag = CFG.XP.FIRST_TRY_FLAGS[0];
      for (const f of CFG.XP.FIRST_TRY_FLAGS) {
        if (s >= f.minStreak) flag = f;
      }
      return flag;
    }

    addXp(amount) {
      this.state.xp += amount;
      let leveledUp = false;
      const unlockedByLevel = [];
      let req = CFG.XP.getXpRequiredForNextLevel(this.state.level);
      while (this.state.xp >= req) {
        this.state.xp -= req;
        this.state.level += 1;
        leveledUp = true;
        // Auto-unlock any themes/backs matching new XP level
        for (const t of CFG.TABLE_THEMES) {
          if (t.unlockType === 'level_or_rv' && t.unlockLevel <= this.state.level && !this.state.unlockedThemes.includes(t.id)) {
            this.state.unlockedThemes.push(t.id);
            unlockedByLevel.push(`桌面「${t.name}」`);
          }
        }
        for (const b of CFG.CARD_BACKS) {
          if (b.unlockType === 'level_or_rv' && b.unlockLevel <= this.state.level && !this.state.unlockedBacks.includes(b.id)) {
            this.state.unlockedBacks.push(b.id);
            unlockedByLevel.push(`牌背「${b.name}」`);
          }
        }
        req = CFG.XP.getXpRequiredForNextLevel(this.state.level);
      }
      this.save();
      return {
        leveledUp,
        level: this.state.level,
        xp: this.state.xp,
        xpReq: req,
        unlockedByLevel,
      };
    }

    getXpProgress() {
      const req = CFG.XP.getXpRequiredForNextLevel(this.state.level);
      return {
        level: this.state.level,
        xp: this.state.xp,
        xpReq: req,
        pct: Math.min(100, Math.round((this.state.xp / req) * 100)),
      };
    }

    recordGameWin({ drawCount, scoreMode, score, timeSec, moves, usedUndo, isReplay, dailyDate }) {
      const b = this.getStatBucket(drawCount);
      b.wins += 1;
      if (!usedUndo) b.winsWithoutUndo += 1;
      b.currentStreak += 1;
      if (b.currentStreak > b.bestStreak) b.bestStreak = b.currentStreak;

      if (scoreMode === 'standard') {
        b.stdCount += 1;
        b.stdTotal += score;
        if (b.stdBest === null || score > b.stdBest) b.stdBest = score;
        if (b.stdMin === null || score < b.stdMin) b.stdMin = score;
      } else {
        b.vegasCount += 1;
        b.vegasTotal += score;
        if (b.vegasBest === null || score > b.vegasBest) b.vegasBest = score;
        if (b.vegasMin === null || score < b.vegasMin) b.vegasMin = score;
        if (scoreMode === 'vegas_cumulative') {
          b.vegasCumCurrent += score;
          if (b.vegasCumBest === null || b.vegasCumCurrent > b.vegasCumBest) b.vegasCumBest = b.vegasCumCurrent;
          if (b.vegasCumCurrent > b.vegasCumHighest) b.vegasCumHighest = b.vegasCumCurrent;
        }
      }

      const safeTime = Math.max(1, Math.round(timeSec));
      const safeMoves = Math.max(1, moves);
      b.totalWinTime += safeTime;
      if (b.bestTime === null || safeTime < b.bestTime) b.bestTime = safeTime;
      if (b.longestTime === null || safeTime > b.longestTime) b.longestTime = safeTime;

      b.totalWinMoves += safeMoves;
      if (b.minMoves === null || safeMoves < b.minMoves) b.minMoves = safeMoves;
      if (b.maxMoves === null || safeMoves > b.maxMoves) b.maxMoves = safeMoves;

      // Global & First-Try Streak XP calculation (Spec 4.3)
      this.state.totalWins += 1;
      this.state.firstDealPlayed = true;
      if (!isReplay) {
        this.state.firstTryStreak += 1;
        if (this.state.firstTryStreak > this.state.bestFirstTryStreak) {
          this.state.bestFirstTryStreak = this.state.firstTryStreak;
        }
      } else {
        this.state.firstTryStreak = 0;
      }

      const flag = this.getFirstTryFlag();
      const xpEarned = Math.round(CFG.XP.BASE_WIN_XP * flag.mult);
      const xpInfo = this.addXp(xpEarned);

      // Daily Challenge completion & medal check
      let dailyResult = null;
      if (dailyDate) {
        this.state.daily.completedDates[dailyDate] = { score, timeSec: safeTime, moves: safeMoves };
        dailyResult = this.checkDailyTrophies(dailyDate.slice(0, 7));
      }

      // Puzzle fragment progress
      const puzzlePiece = this.unlockNextPuzzlePiece();

      this.save();
      return {
        xpEarned,
        flag,
        xpInfo,
        dailyResult,
        puzzlePiece,
        isNewBestScore: scoreMode === 'standard' && b.stdBest === score && b.stdCount > 1,
        isNewBestTime: b.bestTime === safeTime && b.wins > 1,
        isNewBestMoves: b.minMoves === safeMoves && b.wins > 1,
      };
    }

    recordGameLoss({ drawCount, scoreMode, score }) {
      const b = this.getStatBucket(drawCount);
      b.losses += 1;
      b.currentStreak = 0;
      this.state.firstTryStreak = 0;
      if (scoreMode === 'vegas_cumulative') {
        b.vegasCumCurrent += score;
      }
      this.save();
    }

    checkDailyTrophies(ym) {
      const winsInMonth = Object.keys(this.state.daily.completedDates)
        .filter((d) => d.startsWith(ym + '-')).length;
      const [y, m] = ym.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const newlyEarned = [];
      for (const t of CFG.DAILY_TROPHIES) {
        const reqDays = t.tier === 4 ? daysInMonth : t.days;
        const key = `${ym}:${t.tier}`;
        if (winsInMonth >= reqDays && !this.state.daily.claimedTrophies[key]) {
          this.state.daily.claimedTrophies[key] = true;
          this.grantWandFromRV(t.wandBonus);
          this.addXp(t.xpBonus);
          if (!this.state.unlockedBacks.includes('starry_royal')) {
            this.state.unlockedBacks.push('starry_royal');
          }
          newlyEarned.push(t);
        }
      }
      this.save();
      return { winsInMonth, newlyEarned };
    }

    unlockNextPuzzlePiece(targetAct) {
      const p = this.state.puzzle;
      const actNum = targetAct || p.activeAct;
      const actCfg = CFG.PUZZLE_ACTS.find((a) => a.act === actNum);
      if (!actCfg) return null;
      const unlocked = p.unlocked[actNum] || [];
      if (unlocked.length >= actCfg.totalPieces) return null;

      const remaining = [];
      for (let i = 0; i < actCfg.totalPieces; i++) {
        if (!unlocked.includes(i)) remaining.push(i);
      }
      if (!remaining.length) return null;
      const pick = remaining[(unlocked.length * 7 + actNum * 3) % remaining.length];
      unlocked.push(pick);
      p.unlocked[actNum] = unlocked;

      let actCompleted = false;
      if (unlocked.length >= actCfg.totalPieces && !p.claimedActs.includes(actNum)) {
        p.claimedActs.push(actNum);
        this.addXp(actNum === 1 ? 300 : actNum === 2 ? 600 : 1200);
        this.grantWandFromRV(actNum === 1 ? 1 : actNum === 2 ? 2 : 4);
        actCompleted = true;
        if (actNum < 3) p.activeAct = actNum + 1;
      }
      this.save();
      return { act: actNum, pieceIndex: pick, totalUnlocked: unlocked.length, totalPieces: actCfg.totalPieces, actCompleted };
    }

    resetStats(drawCount) {
      if (drawCount === 3) this.state.stats.draw3 = createEmptyStatBucket();
      else if (drawCount === 1) this.state.stats.draw1 = createEmptyStatBucket();
      else {
        this.state.stats.draw1 = createEmptyStatBucket();
        this.state.stats.draw3 = createEmptyStatBucket();
      }
      this.save();
    }

    resetVegasCumulative() {
      this.state.stats.draw1.vegasCumCurrent = 0;
      this.state.stats.draw3.vegasCumCurrent = 0;
      this.save();
    }

    getFormattedStats(drawCount) {
      const b = this.getStatBucket(drawCount);
      const totalGames = b.wins + b.losses;
      const winRate = totalGames > 0 ? Math.round((b.wins / totalGames) * 100) + '%' : '0%';
      const fmtScore = (v) => (v === null ? '—' : String(v));
      const fmtVegas = (v) => (v === null ? '—' : (v < 0 ? `-$${Math.abs(v)}` : `$${v}`));
      const fmtTime = (sec) => {
        if (sec === null) return '—';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      };
      const avgStd = b.stdCount > 0 ? Math.round(b.stdTotal / b.stdCount) : null;
      const avgVegas = b.vegasCount > 0 ? Math.round(b.vegasTotal / b.vegasCount) : null;
      const avgTime = b.wins > 0 ? Math.round(b.totalWinTime / b.wins) : null;
      const avgMoves = b.wins > 0 ? Math.round(b.totalWinMoves / b.wins) : null;

      return [
        { key: 'wins', label: '胜场数 (Wins)', value: String(b.wins) },
        { key: 'losses', label: '负场数 (Losses)', value: String(b.losses) },
        { key: 'winRate', label: '胜率 (Win Rate)', value: winRate },
        { key: 'winsNoUndo', label: '无撤回胜场', value: String(b.winsWithoutUndo) },
        { key: 'stdBest', label: '标准最高分', value: fmtScore(b.stdBest) },
        { key: 'stdAvg', label: '标准平均分', value: fmtScore(avgStd) },
        { key: 'stdMin', label: '标准最低分', value: fmtScore(b.stdMin) },
        { key: 'vegasBest', label: '维加斯最高分', value: fmtVegas(b.vegasBest) },
        { key: 'vegasAvg', label: '维加斯平均分', value: fmtVegas(avgVegas) },
        { key: 'vegasMin', label: '维加斯最低分', value: fmtVegas(b.vegasMin) },
        { key: 'vegasCumBest', label: '维加斯累计最佳', value: fmtVegas(b.vegasCumBest) },
        { key: 'vegasCumHigh', label: '维加斯历史最高累计', value: fmtVegas(b.vegasCumHighest) },
        { key: 'bestTime', label: '最快通关用时', value: fmtTime(b.bestTime) },
        { key: 'avgTime', label: '平均通关用时', value: fmtTime(avgTime) },
        { key: 'longestTime', label: '最长通关用时', value: fmtTime(b.longestTime) },
        { key: 'movesSummary', label: '步数 (最少/均/最多)', value: b.wins > 0 ? `${b.minMoves} / ${avgMoves} / ${b.maxMoves}` : '—' },
        { key: 'streakSummary', label: '连胜 (当前 / 历史最长)', value: `${b.currentStreak} / ${b.bestStreak}` },
      ];
    }
  }

  window.SolitaireApp.storage = new StorageManager();
})();
