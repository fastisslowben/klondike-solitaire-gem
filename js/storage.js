/**
 * Local persistence layer (localStorage) for Classic Klondike Solitaire.
 * Stores every-move snapshots, Draw 1 / Draw 3 independent 17-metric stats,
 * progression (XP/Level/Coins/Jokers), Daily Challenge calendar & trophy snapshots,
 * 3-Act Jigsaw Puzzle state, 7-Color Streak Gift Boxes, Theme unlocks, and Settings.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const CFG = window.SolitaireApp.CONFIG;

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
      version: 1,
      installedAt: Date.now(),
      firstDealPlayed: false,
      dealCursor: 0,
      totalWins: 0,
      totalPlaySeconds: 0,
      coins: 120,
      jokers: 1, // Spec 5.4: 1 free Joker initially
      stars: 0,
      level: 1,

      settings: {
        drawCount: 1,            // 1 or 3
        scoreMode: 'standard',   // 'standard' | 'vegas' | 'vegas_cumulative'
        quickPlay: true,         // Smart Tap <=3px / <=350ms
        autoCollect: 'manual',   // 'manual' (pulse capsule) | 'auto'
        autoHints: false,
        showJokerBtn: true,
        leftHand: false,
        autoShrink: true,        // 0.85 Auto Pile Shrink + 260ms rebound
        showTimer: true,
        sound: true,
        haptics: false,          // Default OFF per spec; 80ms throttle when ON
        cardFace: 'classic',     // 'classic' | 'bigfont'
        bgId: 'classic_green',
        backId: 'crimson_classic',
      },

      unlockedBgs: ['classic_green', 'midnight_indigo'],
      unlockedBacks: ['crimson_classic'],
      unlockedFaces: ['classic', 'bigfont'],

      stats: {
        draw1: createEmptyStatBucket(),
        draw3: createEmptyStatBucket(),
      },

      // Daily Challenge calendar & frozen monthly trophy rules
      daily: {
        completedDates: {},        // { 'YYYY-MM-DD': { score, timeSec, moves } }
        trophyRuleSnapshots: {},   // { 'YYYY-MM': [{ tier, days, jokers, coins }] }
        claimedTrophies: {},       // { 'YYYY-MM:1': true }
      },

      // Limited-Time 3-Act Jigsaw Puzzle Event (3x3, 6x6, 8x8)
      puzzle: {
        activeAct: 1,
        unlocked: { 1: [], 2: [], 3: [] }, // array of revealed cell indices
        claimedActs: [],
        pendingPieces: 0,
      },

      // 7-Color 3D Streak Gift Box Ladder (1..7)
      streakBox: {
        streakCount: 0,         // 0..7 in current ladder
        claimedTiers: [],       // tiers claimed in current ladder (1..7)
        unclaimedTiers: [],     // ready-to-open tiers
        cyclesCompleted: 0,
        lastLostStreak: 0,      // non-zero when streak break protection can be offered
      },

      // Monetization persistent fields
      monetization: {
        removeAds: false,        // Permanent buyout anti-downgrade lock
        hasPaidOtherIap: false,  // Buying coins/jokers NEVER disables passive ads
        dailyInterstitialCount: 0,
        dailyCapDate: new Date().toISOString().slice(0, 10),
        shopCoinsClaimCount: 0,
        shopCoinsWindowStart: Date.now(),
      },
    };
  }

  class StorageManager {
    constructor() {
      this.state = this._load();
    }

    _load() {
      const def = createDefaultState();
      try {
        const raw = localStorage.getItem(CFG.STORAGE_KEY);
        if (!raw) return def;
        const parsed = JSON.parse(raw);
        return this._deepMerge(def, parsed);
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
        // Ignore storage quota errors
      }
    }

    saveSnapshot(snapshotObj) {
      try {
        localStorage.setItem(CFG.SNAPSHOT_KEY, JSON.stringify(snapshotObj));
      } catch (_) {
        // Ignore
      }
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
      } catch (_) {
        // Ignore
      }
    }

    getStatBucket(drawCount) {
      return drawCount === 3 ? this.state.stats.draw3 : this.state.stats.draw1;
    }

    recordGameWin({ drawCount, scoreMode, score, timeSec, moves, usedUndo, dailyDate }) {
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
          if (b.vegasCumBest === null || b.vegasCumCurrent > b.vegasCumBest) {
            b.vegasCumBest = b.vegasCumCurrent;
          }
          if (b.vegasCumCurrent > b.vegasCumHighest) {
            b.vegasCumHighest = b.vegasCumCurrent;
          }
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

      // Global progression
      this.state.totalWins += 1;
      this.state.firstDealPlayed = true;

      // Award XP Stars & check Level Up
      const starsEarned = 10;
      const levelUpInfo = this._addStars(starsEarned);

      // Update 7-Color Streak Gift Box Ladder (1..7)
      const sb = this.state.streakBox;
      sb.lastLostStreak = 0;
      if (sb.streakCount < 7) {
        sb.streakCount += 1;
        if (!sb.claimedTiers.includes(sb.streakCount) && !sb.unclaimedTiers.includes(sb.streakCount)) {
          sb.unclaimedTiers.push(sb.streakCount);
        }
      }

      // Daily Challenge completion & monthly rule snapshot lock
      let dailyResult = null;
      if (dailyDate) {
        this.state.daily.completedDates[dailyDate] = { score, timeSec: safeTime, moves: safeMoves };
        const ym = dailyDate.slice(0, 7);
        if (!this.state.daily.trophyRuleSnapshots[ym]) {
          this.state.daily.trophyRuleSnapshots[ym] = CFG.DAILY_TROPHIES.map((t) => ({
            tier: t.tier, days: t.days, jokers: t.jokers, coins: t.coins,
          }));
        }
        dailyResult = this.checkDailyTrophies(ym);
      }

      // Unlock 1 piece in active 3-Act Jigsaw Puzzle
      const puzzleUnlockedPiece = this.unlockNextPuzzlePiece();

      this.save();
      return {
        starsEarned,
        levelUpInfo,
        newBoxTier: sb.unclaimedTiers.length ? sb.unclaimedTiers[sb.unclaimedTiers.length - 1] : null,
        dailyResult,
        puzzleUnlockedPiece,
        isNewBestScore: scoreMode === 'standard' && b.stdBest === score && b.stdCount > 1,
        isNewBestTime: b.bestTime === safeTime && b.wins > 1,
        isNewBestMoves: b.minMoves === safeMoves && b.wins > 1,
      };
    }

    recordGameLoss({ drawCount, scoreMode, score }) {
      const b = this.getStatBucket(drawCount);
      b.losses += 1;
      b.currentStreak = 0;
      if (scoreMode === 'vegas_cumulative') {
        b.vegasCumCurrent += score;
      }
      const sb = this.state.streakBox;
      if (sb.streakCount > 0) {
        sb.lastLostStreak = sb.streakCount;
        sb.streakCount = 0;
        sb.claimedTiers = [];
        sb.unclaimedTiers = [];
      }
      this.save();
    }

    restoreBrokenStreak() {
      const sb = this.state.streakBox;
      if (sb.lastLostStreak > 0) {
        sb.streakCount = sb.lastLostStreak;
        sb.lastLostStreak = 0;
        this.save();
        return true;
      }
      return false;
    }

    _getLevelReq(lvl) {
      const curve = CFG.LEVEL_CURVE;
      for (const row of curve) {
        if (row.level === lvl) return row;
      }
      return { level: lvl, starsReq: 750 + Math.max(0, lvl - 20) * 50, baseCoins: 30 };
    }

    _addStars(amount) {
      this.state.stars += amount;
      let leveledUp = false;
      let baseCoins = 10;
      let nextReq = this._getLevelReq(this.state.level);
      while (this.state.stars >= nextReq.starsReq) {
        this.state.stars -= nextReq.starsReq;
        this.state.level += 1;
        leveledUp = true;
        baseCoins = nextReq.baseCoins || 10;
        nextReq = this._getLevelReq(this.state.level);
      }
      return {
        leveledUp,
        level: this.state.level,
        stars: this.state.stars,
        starsReq: nextReq.starsReq,
        baseCoins,
      };
    }

    getLevelProgress() {
      const req = this._getLevelReq(this.state.level);
      return {
        level: this.state.level,
        stars: this.state.stars,
        starsReq: req.starsReq,
        baseCoins: req.baseCoins,
        pct: Math.min(100, Math.round((this.state.stars / req.starsReq) * 100)),
      };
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
          this.state.coins += t.coins;
          this.state.jokers += t.jokers;
          newlyEarned.push(t);
        }
      }
      return { winsInMonth, newlyEarned };
    }

    unlockNextPuzzlePiece(targetAct) {
      const p = this.state.puzzle;
      const actNum = targetAct || p.activeAct;
      const actCfg = CFG.PUZZLE_ACTS.find((a) => a.act === actNum);
      if (!actCfg) return null;
      const unlocked = p.unlocked[actNum] || [];
      if (unlocked.length >= actCfg.totalPieces) return null;

      // Pick deterministic scenic order (spiral/pseudo-random)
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
        this.state.coins += actCfg.rewardCoins;
        this.state.jokers += actCfg.rewardJokers;
        actCompleted = true;
        if (actNum < 3) {
          p.activeAct = actNum + 1;
        }
      }
      this.save();
      return { act: actNum, pieceIndex: pick, totalUnlocked: unlocked.length, totalPieces: actCfg.totalPieces, actCompleted };
    }

    claimStreakBox(tier) {
      const sb = this.state.streakBox;
      const box = CFG.STREAK_BOXES.find((b) => b.tier === tier);
      if (!box) return null;
      if (!sb.unclaimedTiers.includes(tier)) return null;
      sb.unclaimedTiers = sb.unclaimedTiers.filter((t) => t !== tier);
      if (!sb.claimedTiers.includes(tier)) sb.claimedTiers.push(tier);
      this.state.coins += box.coins;
      this.state.jokers += box.jokers;

      // Cycle reset once all 7 boxes opened
      if (sb.claimedTiers.length >= 7) {
        sb.cyclesCompleted += 1;
        sb.streakCount = 0;
        sb.claimedTiers = [];
        sb.unclaimedTiers = [];
      }
      this.save();
      return box;
    }

    resetStats(drawCount) {
      if (drawCount === 3) {
        this.state.stats.draw3 = createEmptyStatBucket();
      } else if (drawCount === 1) {
        this.state.stats.draw1 = createEmptyStatBucket();
      } else {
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

      // All 17+ Spec Section 4.5 Metrics explicitly enumerated
      return [
        { key: 'wins', label: '胜场数 (Wins)', value: String(b.wins) },
        { key: 'losses', label: '负场数 (Losses)', value: String(b.losses) },
        { key: 'winRate', label: '胜率 (Win Rate)', value: winRate },
        { key: 'winsNoUndo', label: '无撤销胜场', value: String(b.winsWithoutUndo) },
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
