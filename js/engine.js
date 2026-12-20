/**
 * Core Klondike Solitaire Rules Engine (bot-2 Authoritative Spec Compliant).
 * Implements:
 *  - Draw 1 / Draw 3 rules & Draw 1 Show-Last-3-Waste support
 *  - Exact Dual Scoring:
 *      Standard: +10 foundation, +5 waste->tab, +5 flip down, -15 found->tab,
 *                -100 D1 recycle, -20 D3 recycle, -2 undo, -2 every 10s, 0 hint,
 *                Victory time bonus floor(700000 / max(t, 25)) capped at 28,000, clamped >= 0
 *      Vegas / Vegas Cumulative: -$52 start, +$5 foundation, -$5 found->tab,
 *                D1 strict 1 pass (no recycle), D3 strict 3 passes (max 2 recycles), allows negative
 *  - P1–P18 Deterministic 18-Level Smart Hint Decision Tree
 *  - Magic Wand (Face-Down Priority Extraction, fully reversible via Undo!)
 *  - Shuffle with 33% Smart Boost (places immediately playable card into accessible slot)
 *  - Dual-State Deadlock Detector ('no_moves' vs 'no_shuffle')
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const DEALS = window.SolitaireApp.DEALS;
  const CFG = window.SolitaireApp.CONFIG;
  const SC = CFG.SCORING;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  class SolitaireEngine {
    constructor() {
      this.resetEmpty();
    }

    resetEmpty() {
      this.dealId = '';
      this.dealType = 'winning'; // 'icebreaker' | 'winning' | 'random' | 'daily' | 'deadlock_demo'
      this.dailyDate = null;
      this.isReplay = false;
      this.codes = [];
      this.drawCount = 1;
      this.scoreMode = 'standard'; // 'standard' | 'vegas' | 'vegas_cumulative'
      this.tableau = [[], [], [], [], [], [], []];
      this.foundations = [[], [], [], []];
      this.stock = [];
      this.waste = [];
      this.wasteFanCount = 0;
      this.score = 0;
      this.moves = 0;
      this.elapsedSec = 0;
      this.lastDecayDecade = 0; // Tracks floor(elapsedSec / 10) for Standard -2 per 10s decay
      this.timerStarted = false;
      this.stockPassesUsed = 0;
      this.maxStockPasses = Infinity;
      this.foundationStreak = 0; // 1..8 ascending harmony streak
      this.usedUndo = false;
      this.undoCount = 0;
      this.hintCount = 0;
      this.wandsUsed = 0;
      this.shufflesUsed = 0;
      this.undoStack = [];
      this.won = false;
      this.puzzleTokensCollected = 0;
    }

    startDeal({ deal, drawCount = 1, scoreMode = 'standard', dealType = 'winning', dailyDate = null, isReplay = false }) {
      this.resetEmpty();
      this.dealId = deal.dealId;
      this.dealType = dealType;
      this.dailyDate = dailyDate;
      this.isReplay = !!isReplay;
      this.codes = [...deal.codes];
      this.drawCount = drawCount === 3 ? 3 : 1;
      this.scoreMode = scoreMode;

      if (this.scoreMode === 'vegas' || this.scoreMode === 'vegas_cumulative') {
        this.score = SC.VEGAS_INIT; // -$52
        this.maxStockPasses = this.drawCount === 3 ? SC.VEGAS_D3_PASSES : SC.VEGAS_D1_PASSES;
      } else {
        this.score = 0;
        this.maxStockPasses = Infinity;
      }

      let idx = 0;
      for (let c = 0; c < 7; c++) {
        const col = [];
        for (let r = 0; r <= c; r++) {
          const card = DEALS.decodeCardValue(this.codes[idx++]);
          card.faceUp = r === c;
          if ((c === 3 && r === 2) || (c === 5 && r === 4)) {
            card.hasPuzzleToken = true;
          }
          col.push(card);
        }
        this.tableau[c] = col;
      }
      this.stock = this.codes.slice(28).map((v) => {
        const card = DEALS.decodeCardValue(v);
        card.faceUp = false;
        return card;
      });
      this.waste = [];
      this.wasteFanCount = 0;
      return this.exportSnapshot();
    }

    exportSnapshot() {
      return {
        dealId: this.dealId,
        dealType: this.dealType,
        dailyDate: this.dailyDate,
        isReplay: this.isReplay,
        codes: [...this.codes],
        drawCount: this.drawCount,
        scoreMode: this.scoreMode,
        tableau: deepClone(this.tableau),
        foundations: deepClone(this.foundations),
        stock: deepClone(this.stock),
        waste: deepClone(this.waste),
        wasteFanCount: this.wasteFanCount,
        score: this.score,
        moves: this.moves,
        elapsedSec: this.elapsedSec,
        lastDecayDecade: this.lastDecayDecade,
        timerStarted: this.timerStarted,
        stockPassesUsed: this.stockPassesUsed,
        maxStockPasses: this.maxStockPasses === Infinity ? null : this.maxStockPasses,
        foundationStreak: this.foundationStreak,
        usedUndo: this.usedUndo,
        undoCount: this.undoCount,
        hintCount: this.hintCount,
        wandsUsed: this.wandsUsed,
        shufflesUsed: this.shufflesUsed,
        won: this.won,
        puzzleTokensCollected: this.puzzleTokensCollected,
        undoStack: deepClone(this.undoStack.slice(-60)),
      };
    }

    restoreSnapshot(snap) {
      if (!snap || !Array.isArray(snap.tableau) || snap.tableau.length !== 7) return false;
      this.resetEmpty();
      this.dealId = snap.dealId || 'RESTORED';
      this.dealType = snap.dealType || 'winning';
      this.dailyDate = snap.dailyDate || null;
      this.isReplay = !!snap.isReplay;
      this.codes = snap.codes || [];
      this.drawCount = snap.drawCount === 3 ? 3 : 1;
      this.scoreMode = snap.scoreMode || 'standard';
      this.tableau = deepClone(snap.tableau);
      this.foundations = deepClone(snap.foundations);
      this.stock = deepClone(snap.stock);
      this.waste = deepClone(snap.waste);
      this.wasteFanCount = snap.wasteFanCount || Math.min(3, this.waste.length);
      this.score = snap.score || 0;
      this.moves = snap.moves || 0;
      this.elapsedSec = snap.elapsedSec || 0;
      this.lastDecayDecade = snap.lastDecayDecade || Math.floor(this.elapsedSec / SC.STD_TIME_DECAY_EVERY_SEC);
      this.timerStarted = !!snap.timerStarted;
      this.stockPassesUsed = snap.stockPassesUsed || 0;
      this.maxStockPasses = snap.maxStockPasses === null || snap.maxStockPasses === undefined ? Infinity : snap.maxStockPasses;
      this.foundationStreak = snap.foundationStreak || 0;
      this.usedUndo = !!snap.usedUndo;
      this.undoCount = snap.undoCount || 0;
      this.hintCount = snap.hintCount || 0;
      this.wandsUsed = snap.wandsUsed || 0;
      this.shufflesUsed = snap.shufflesUsed || 0;
      this.won = !!snap.won;
      this.puzzleTokensCollected = snap.puzzleTokensCollected || 0;
      this.undoStack = deepClone(snap.undoStack || []);
      return true;
    }

    _pushUndoFrame() {
      this.undoStack.push({
        tableau: deepClone(this.tableau),
        foundations: deepClone(this.foundations),
        stock: deepClone(this.stock),
        waste: deepClone(this.waste),
        wasteFanCount: this.wasteFanCount,
        score: this.score,
        moves: this.moves,
        stockPassesUsed: this.stockPassesUsed,
        foundationStreak: this.foundationStreak,
        puzzleTokensCollected: this.puzzleTokensCollected,
      });
      if (this.undoStack.length > 150) this.undoStack.shift();
    }

    _addScore(delta) {
      this.score += delta;
      // Standard mode strictly clamped >= 0 (Spec 6.2); Vegas allows negative
      if (this.scoreMode === 'standard' && this.score < 0) {
        this.score = 0;
      }
    }

    /**
     * Spec 6.2 & VFX 6.1: Standard time decay (-2 every 10 seconds, silently, clamped >= 0)
     */
    tickSecond() {
      if (!this.timerStarted || this.won) return false;
      this.elapsedSec += 1;
      if (this.scoreMode === 'standard') {
        const decade = Math.floor(this.elapsedSec / SC.STD_TIME_DECAY_EVERY_SEC);
        if (decade > this.lastDecayDecade) {
          const steps = decade - this.lastDecayDecade;
          this.lastDecayDecade = decade;
          this._addScore(steps * SC.STD_TIME_DECAY_PTS); // -2 per 10s
          return true;
        }
      }
      return false;
    }

    computeVictoryTimeBonus(sec = this.elapsedSec) {
      if (this.scoreMode !== 'standard') return 0;
      const denom = Math.max(Math.floor(sec), SC.STD_TIME_BONUS_MIN_SEC); // max(t, 25) -> max 28,000
      return Math.floor(SC.STD_TIME_BONUS_NUM / denom);
    }

    canPlaceOnFoundation(card, fIdx) {
      if (!card || !card.faceUp) return false;
      const pile = this.foundations[fIdx];
      if (!pile) return false;
      if (pile.length === 0) return card.rank === 1;
      const top = pile[pile.length - 1];
      return top.suit === card.suit && card.rank === top.rank + 1;
    }

    canPlaceOnTableau(card, colIdx) {
      if (!card || !card.faceUp) return false;
      const col = this.tableau[colIdx];
      if (!col) return false;
      if (col.length === 0) return card.rank === 13;
      const top = col[col.length - 1];
      if (!top.faceUp) return false;
      return top.color !== card.color && card.rank === top.rank - 1;
    }

    canRecycleStock() {
      if (this.stock.length > 0 || this.waste.length === 0) return false;
      return this.stockPassesUsed < this.maxStockPasses;
    }

    getRemainingStockPasses() {
      if (this.maxStockPasses === Infinity) return Infinity;
      return Math.max(0, this.maxStockPasses - this.stockPassesUsed);
    }

    drawFromStock() {
      if (this.won) return { ok: false, reason: 'already_won' };

      if (this.stock.length > 0) {
        this._pushUndoFrame();
        this.timerStarted = true;
        const count = Math.min(this.drawCount, this.stock.length);
        const drawn = [];
        for (let i = 0; i < count; i++) {
          const card = this.stock.shift();
          card.faceUp = true;
          this.waste.push(card);
          drawn.push(card);
        }
        this.wasteFanCount = this.drawCount === 3 ? count : Math.min(3, this.waste.length);
        this.moves += 1;
        this.foundationStreak = 0;

        if (this.stock.length === 0) {
          this.stockPassesUsed += 1;
        }
        return { ok: true, action: 'draw', cards: drawn };
      }

      if (this.waste.length === 0) return { ok: false, reason: 'empty' };
      if (!this.canRecycleStock()) {
        return {
          ok: false,
          reason: 'vegas_limit_reached',
          message: this.drawCount === 1
            ? '维加斯抽 1 模式严格限翻牌库 1 轮（禁止重翻）'
            : '维加斯抽 3 模式严格限翻牌库 3 轮（最多重翻 2 次）',
        };
      }

      this._pushUndoFrame();
      this.timerStarted = true;
      this.stock = this.waste.map((c) => ({ ...c, faceUp: false }));
      this.waste = [];
      this.wasteFanCount = 0;
      this.moves += 1;
      this.foundationStreak = 0;
      if (this.scoreMode === 'standard') {
        // Spec 6.2: Draw-1 recycle = -100, Draw-3 recycle = -20
        this._addScore(this.drawCount === 3 ? SC.STD_RECYCLE_D3 : SC.STD_RECYCLE_D1);
      }
      return { ok: true, action: 'recycle' };
    }

    moveCards(src, dst) {
      if (this.won) return { ok: false, reason: 'already_won' };
      const moving = this.getMovableCards(src);
      if (!moving || !moving.length) return { ok: false, reason: 'invalid_source' };
      const lead = moving[0];

      if (dst.zone === 'foundation') {
        if (moving.length !== 1) return { ok: false, reason: 'single_only_foundation' };
        if (!this.canPlaceOnFoundation(lead, dst.index)) return { ok: false, reason: 'illegal_foundation' };
      } else if (dst.zone === 'tableau') {
        if (!this.canPlaceOnTableau(lead, dst.index)) return { ok: false, reason: 'illegal_tableau' };
      } else {
        return { ok: false, reason: 'invalid_dst' };
      }

      if (src.zone === dst.zone && src.index === dst.index) return { ok: false, reason: 'same_pile' };

      this._pushUndoFrame();
      this.timerStarted = true;

      let flippedCard = null;
      if (src.zone === 'waste') {
        this.waste.pop();
        this.wasteFanCount = this.waste.length === 0 ? 0 : Math.max(1, Math.min(3, this.wasteFanCount - 1, this.waste.length));
      } else if (src.zone === 'foundation') {
        this.foundations[src.index].pop();
      } else if (src.zone === 'tableau') {
        const col = this.tableau[src.index];
        col.splice(src.cardIndex, moving.length);
        if (col.length > 0 && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
          flippedCard = col[col.length - 1];
        }
      }

      let collectedToken = false;
      for (const c of moving) {
        if (c.hasPuzzleToken) {
          c.hasPuzzleToken = false;
          this.puzzleTokensCollected += 1;
          collectedToken = true;
        }
      }
      if (flippedCard && flippedCard.hasPuzzleToken) {
        flippedCard.hasPuzzleToken = false;
        this.puzzleTokensCollected += 1;
        collectedToken = true;
      }

      if (dst.zone === 'foundation') {
        this.foundations[dst.index].push(lead);
        this.foundationStreak = Math.min(8, this.foundationStreak + 1);
      } else {
        this.tableau[dst.index].push(...moving);
        this.foundationStreak = 0;
      }

      // Exact Dual Scoring Rules (Spec 6.2)
      let scoreDelta = 0;
      if (this.scoreMode === 'standard') {
        if (src.zone === 'waste' && dst.zone === 'tableau') scoreDelta += SC.STD_WASTE_TO_TAB;
        if (dst.zone === 'foundation' && src.zone !== 'foundation') scoreDelta += SC.STD_TO_FOUNDATION;
        if (src.zone === 'foundation' && dst.zone === 'tableau') scoreDelta += SC.STD_FOUND_TO_TAB;
        if (flippedCard) scoreDelta += SC.STD_FLIP_DOWN;
      } else {
        if (dst.zone === 'foundation' && src.zone !== 'foundation') scoreDelta += SC.VEGAS_TO_FOUNDATION;
        if (src.zone === 'foundation' && dst.zone === 'tableau') scoreDelta += SC.VEGAS_FOUND_TO_TAB;
      }
      this._addScore(scoreDelta);
      this.moves += 1;

      const isWin = this.checkVictory();
      let timeBonus = 0;
      if (isWin && this.scoreMode === 'standard') {
        timeBonus = this.computeVictoryTimeBonus(this.elapsedSec);
        this._addScore(timeBonus);
      }

      return {
        ok: true,
        cards: moving,
        src,
        dst,
        flippedCard,
        flippedCol: flippedCard ? src.index : -1,
        scoreDelta,
        timeBonus,
        foundationStreak: dst.zone === 'foundation' ? this.foundationStreak : 0,
        collectedToken,
        isWin,
      };
    }

    getMovableCards(src) {
      if (src.zone === 'waste') {
        if (!this.waste.length) return null;
        return [this.waste[this.waste.length - 1]];
      }
      if (src.zone === 'foundation') {
        const pile = this.foundations[src.index];
        if (!pile || !pile.length) return null;
        return [pile[pile.length - 1]];
      }
      if (src.zone === 'tableau') {
        const col = this.tableau[src.index];
        if (!col || src.cardIndex < 0 || src.cardIndex >= col.length) return null;
        if (!col[src.cardIndex].faceUp) return null;
        return col.slice(src.cardIndex);
      }
      return null;
    }

    // Spec 5.2: Tap-to-Move (Priority 1: Foundation for top single card; Priority 2: Tableau)
    findSmartTapDestination(src) {
      const moving = this.getMovableCards(src);
      if (!moving || !moving.length) return null;
      const lead = moving[0];

      if (moving.length === 1 && src.zone !== 'foundation') {
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(lead, f)) return { zone: 'foundation', index: f };
        }
      }
      for (let c = 0; c < 7; c++) {
        if (src.zone === 'tableau' && src.index === c) continue;
        if (this.tableau[c].length > 0 && this.canPlaceOnTableau(lead, c)) {
          return { zone: 'tableau', index: c };
        }
      }
      if (lead.rank === 13) {
        const alreadyAtBase = src.zone === 'tableau' && src.cardIndex === 0;
        if (!alreadyAtBase) {
          for (let c = 0; c < 7; c++) {
            if (this.tableau[c].length === 0) return { zone: 'tableau', index: c };
          }
        }
      }
      return null;
    }

    undo() {
      if (!this.undoStack.length) return { ok: false, reason: 'no_undo' };
      const prev = this.undoStack.pop();
      this.tableau = prev.tableau;
      this.foundations = prev.foundations;
      this.stock = prev.stock;
      this.waste = prev.waste;
      this.wasteFanCount = prev.wasteFanCount;
      this.score = prev.score;
      this.moves = prev.moves;
      this.stockPassesUsed = prev.stockPassesUsed;
      this.foundationStreak = prev.foundationStreak;
      this.puzzleTokensCollected = prev.puzzleTokensCollected;
      this.usedUndo = true;
      this.undoCount += 1;
      this.won = false;

      // Spec 6.2: Standard Undo penalty -2 (clamped >= 0), Vegas $0
      if (this.scoreMode === 'standard') {
        this._addScore(SC.STD_UNDO);
      }
      return { ok: true };
    }

    // ==================== 18-LEVEL DETERMINISTIC SMART HINT TREE (P1–P18, Spec 6.3) ====================
    _minOppFoundationRank(color) {
      let minRank = 13;
      const oppSuits = color === 'red' ? [2, 4] : [1, 3];
      for (const s of oppSuits) {
        const pile = this.foundations.find((p) => p.length > 0 && p[0].suit === s);
        const r = pile ? pile.length : 0;
        if (r < minRank) minRank = r;
      }
      return minRank;
    }

    _countColFaceDown(cIdx) {
      let n = 0;
      for (const card of this.tableau[cIdx]) {
        if (!card.faceUp) n++;
      }
      return n;
    }

    _findFoundationSlot(card) {
      for (let f = 0; f < 4; f++) {
        if (this.canPlaceOnFoundation(card, f)) return f;
      }
      return -1;
    }

    findBestHint() {
      if (this.won) return null;

      // Helpers to collect tableau top / firstUp runs
      const tabTops = [];
      const tabRuns = [];
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        tabTops.push({ c, idx: col.length - 1, card: col[col.length - 1], downCount: this._countColFaceDown(c) });
        const firstUp = col.findIndex((x) => x.faceUp);
        if (firstUp !== -1) {
          tabRuns.push({ c, firstUp, lead: col[firstUp], downCount: firstUp, len: col.length - firstUp });
        }
      }
      const wasteTop = this.waste.length > 0 ? this.waste[this.waste.length - 1] : null;
      const hasWaitingBuriedKing = tabRuns.some((r) => r.downCount > 0 && r.lead.rank === 13);
      const makeMove = (priorityLevel, reason, src, dst, card) => {
        this.hintCount += 1;
        return { priorityLevel, reason, type: 'move', src, dst, card };
      };

      // P1: Safe Ace or 2 from Tableau or Waste directly to Foundation
      for (const t of tabTops) {
        if (t.card.rank <= 2) {
          const f = this._findFoundationSlot(t.card);
          if (f !== -1) return makeMove(1, 'P1: 安全收 A/2 入收牌槽', { zone: 'tableau', index: t.c, cardIndex: t.idx }, { zone: 'foundation', index: f }, t.card);
        }
      }
      if (wasteTop && wasteTop.rank <= 2) {
        const f = this._findFoundationSlot(wasteTop);
        if (f !== -1) return makeMove(1, 'P1: 废牌 A/2 入收牌槽', { zone: 'waste', index: 0 }, { zone: 'foundation', index: f }, wasteTop);
      }

      // P2: Balanced Foundation advancement (rank <= min opposite-color foundation + 2)
      for (const t of tabTops) {
        const f = this._findFoundationSlot(t.card);
        if (f !== -1 && t.card.rank <= this._minOppFoundationRank(t.card.color) + 2) {
          return makeMove(2, 'P2: 均衡推进收牌槽', { zone: 'tableau', index: t.c, cardIndex: t.idx }, { zone: 'foundation', index: f }, t.card);
        }
      }
      if (wasteTop) {
        const f = this._findFoundationSlot(wasteTop);
        if (f !== -1 && wasteTop.rank <= this._minOppFoundationRank(wasteTop.color) + 2) {
          return makeMove(2, 'P2: 废牌均衡入收牌槽', { zone: 'waste', index: 0 }, { zone: 'foundation', index: f }, wasteTop);
        }
      }

      // P3: Move Tableau full face-up run to non-empty col revealing a face-down card (deepest downCount first)
      const revealingRuns = tabRuns.filter((r) => r.downCount > 0).sort((a, b) => b.downCount - a.downCount);
      for (const r of revealingRuns) {
        for (let dst = 0; dst < 7; dst++) {
          if (dst !== r.c && this.tableau[dst].length > 0 && this.canPlaceOnTableau(r.lead, dst)) {
            return makeMove(3, 'P3: 移动牌串翻开最深暗牌', { zone: 'tableau', index: r.c, cardIndex: r.firstUp }, { zone: 'tableau', index: dst }, r.lead);
          }
        }
      }

      // P4: Move King covering face-down cards to an empty Tableau column
      const emptyCol = this.tableau.findIndex((col) => col.length === 0);
      if (emptyCol !== -1) {
        for (const r of revealingRuns) {
          if (r.lead.rank === 13) {
            return makeMove(4, 'P4: 移 K 入空列解锁暗牌', { zone: 'tableau', index: r.c, cardIndex: r.firstUp }, { zone: 'tableau', index: emptyCol }, r.lead);
          }
        }
      }

      // P5: Clear a 0-face-down Tableau column to open space for a waiting buried King
      if (hasWaitingBuriedKing && emptyCol === -1) {
        for (const r of tabRuns) {
          if (r.downCount === 0 && r.lead.rank !== 13) {
            for (let dst = 0; dst < 7; dst++) {
              if (dst !== r.c && this.tableau[dst].length > 0 && this.canPlaceOnTableau(r.lead, dst)) {
                return makeMove(5, 'P5: 腾出空列迎接待命 K', { zone: 'tableau', index: r.c, cardIndex: 0 }, { zone: 'tableau', index: dst }, r.lead);
              }
            }
          }
        }
      }

      // P6: Waste -> Tableau that creates a landing spot for a face-down-covering run
      if (wasteTop) {
        for (let dst = 0; dst < 7; dst++) {
          if (!this.canPlaceOnTableau(wasteTop, dst)) continue;
          const unlocksBuried = revealingRuns.some((r) => r.c !== dst && r.lead.color !== wasteTop.color && r.lead.rank === wasteTop.rank - 1);
          if (unlocksBuried) {
            return makeMove(6, 'P6: 借废牌搭桥解锁暗牌', { zone: 'waste', index: 0 }, { zone: 'tableau', index: dst }, wasteTop);
          }
        }
      }

      // P7: Partial Tableau split that directly exposes a Foundation-playable card
      for (const r of tabRuns) {
        const col = this.tableau[r.c];
        for (let idx = r.firstUp + 1; idx < col.length; idx++) {
          const exposed = col[idx - 1];
          if (this._findFoundationSlot(exposed) !== -1) {
            for (let dst = 0; dst < 7; dst++) {
              if (dst !== r.c && this.canPlaceOnTableau(col[idx], dst)) {
                return makeMove(7, 'P7: 拆分牌串直通收牌槽', { zone: 'tableau', index: r.c, cardIndex: idx }, { zone: 'tableau', index: dst }, col[idx]);
              }
            }
          }
        }
      }

      // P8: Any remaining Tableau top -> Foundation
      for (const t of tabTops) {
        const f = this._findFoundationSlot(t.card);
        if (f !== -1) return makeMove(8, 'P8: 常规牌列入收牌槽', { zone: 'tableau', index: t.c, cardIndex: t.idx }, { zone: 'foundation', index: f }, t.card);
      }

      // P9: Any remaining Waste top -> Foundation
      if (wasteTop) {
        const f = this._findFoundationSlot(wasteTop);
        if (f !== -1) return makeMove(9, 'P9: 废牌入收牌槽', { zone: 'waste', index: 0 }, { zone: 'foundation', index: f }, wasteTop);
      }

      // P10: Move from column with longest face-down depth even via empty slot / valid placement
      for (const r of revealingRuns) {
        for (let dst = 0; dst < 7; dst++) {
          if (dst !== r.c && this.canPlaceOnTableau(r.lead, dst)) {
            return makeMove(10, 'P10: 优先削减最长暗牌列', { zone: 'tableau', index: r.c, cardIndex: r.firstUp }, { zone: 'tableau', index: dst }, r.lead);
          }
        }
      }

      // P11: Waste non-King -> Tableau
      if (wasteTop && wasteTop.rank !== 13) {
        for (let dst = 0; dst < 7; dst++) {
          if (this.canPlaceOnTableau(wasteTop, dst)) {
            return makeMove(11, 'P11: 废牌进入牌列', { zone: 'waste', index: 0 }, { zone: 'tableau', index: dst }, wasteTop);
          }
        }
      }

      // P12: Waste King -> Empty Tableau column
      if (wasteTop && wasteTop.rank === 13 && emptyCol !== -1) {
        return makeMove(12, 'P12: 废牌 K 落位空列', { zone: 'waste', index: 0 }, { zone: 'tableau', index: emptyCol }, wasteTop);
      }

      // P13: Draw from unflipped Stock
      if (this.stock.length > 0) {
        this.hintCount += 1;
        return { priorityLevel: 13, reason: 'P13: 翻开发牌库探索新牌', type: 'draw', src: { zone: 'stock', index: 0 }, dst: { zone: 'waste', index: 0 } };
      }

      // P14: Consolidate full Tableau run (downCount === 0) onto a higher Tableau card (non-empty)
      for (const r of tabRuns) {
        if (r.downCount === 0 && r.lead.rank !== 13) {
          for (let dst = 0; dst < 7; dst++) {
            if (dst !== r.c && this.tableau[dst].length > 0 && this.canPlaceOnTableau(r.lead, dst)) {
              return makeMove(14, 'P14: 牌列重排整合腾出空位', { zone: 'tableau', index: r.c, cardIndex: 0 }, { zone: 'tableau', index: dst }, r.lead);
            }
          }
        }
      }

      // P15: Borrow top card from Foundation -> Tableau ONLY if it immediately enables a buried reveal
      for (let f = 0; f < 4; f++) {
        const pile = this.foundations[f];
        if (pile.length <= 2) continue;
        const fCard = pile[pile.length - 1];
        for (let dst = 0; dst < 7; dst++) {
          if (!this.canPlaceOnTableau(fCard, dst)) continue;
          const unlocksBuried = revealingRuns.some((r) => r.c !== dst && r.lead.color !== fCard.color && r.lead.rank === fCard.rank - 1);
          if (unlocksBuried) {
            return makeMove(15, 'P15: 借道收牌槽协同翻暗牌', { zone: 'foundation', index: f }, { zone: 'tableau', index: dst }, fCard);
          }
        }
      }

      // P16–P18: Recycle Waste -> Stock if allowed and any card in Waste can help
      if (this.canRecycleStock()) {
        const hasUsefulWaste = this._getReachableStockWasteCards().some((c) => {
          const tc = { ...c, faceUp: true };
          return this._findFoundationSlot(tc) !== -1 || this.tableau.some((_, ci) => this.canPlaceOnTableau(tc, ci));
        });
        this.hintCount += 1;
        return {
          priorityLevel: hasUsefulWaste ? 16 : 18,
          reason: hasUsefulWaste ? 'P16: 重翻废牌库获取可走牌' : 'P18: 重翻牌库检视余牌',
          type: 'recycle',
          src: { zone: 'stock', index: 0 },
          dst: { zone: 'stock', index: 0 },
        };
      }

      return null;
    }

    getFaceDownCount() {
      let cnt = 0;
      for (const col of this.tableau) {
        for (const c of col) if (!c.faceUp) cnt++;
      }
      return cnt;
    }

    canAutoComplete() {
      if (this.won) return false;
      if (this.getFaceDownCount() > 0) return false;
      const inFound = this.foundations.reduce((s, p) => s + p.length, 0);
      if (inFound >= 52) return false;
      if (this.stock.length === 0 && this.waste.length === 0) return true;
      if (this.drawCount === 1 && this.scoreMode === 'standard') return true;
      return false;
    }

    stepAutoComplete() {
      if (this.won) return null;
      let best = null;
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const card = col[col.length - 1];
        const f = this._findFoundationSlot(card);
        if (f !== -1 && (!best || card.rank < best.card.rank)) {
          best = { src: { zone: 'tableau', index: c, cardIndex: col.length - 1 }, dst: { zone: 'foundation', index: f }, card };
        }
      }
      if (this.waste.length > 0) {
        const card = this.waste[this.waste.length - 1];
        const f = this._findFoundationSlot(card);
        if (f !== -1 && (!best || card.rank < best.card.rank)) {
          best = { src: { zone: 'waste', index: 0 }, dst: { zone: 'foundation', index: f }, card };
        }
      }
      if (best) return this.moveCards(best.src, best.dst);

      if (this.drawCount === 1 && this.scoreMode === 'standard' && (this.stock.length > 0 || this.waste.length > 0)) {
        let guard = 0;
        while (guard++ < 60) {
          if (this.waste.length > 0) {
            const top = this.waste[this.waste.length - 1];
            const f = this._findFoundationSlot(top);
            if (f !== -1) return this.moveCards({ zone: 'waste', index: 0 }, { zone: 'foundation', index: f });
          }
          if (this.stock.length > 0) {
            const c = this.stock.shift();
            c.faceUp = true;
            this.waste.push(c);
          } else if (this.waste.length > 0) {
            this.stock = this.waste.map((c) => ({ ...c, faceUp: false }));
            this.waste = [];
          } else break;
        }
      }
      return null;
    }

    // ==================== DUAL-STATE DEADLOCK DETECTOR ('none' | 'no_moves' | 'no_shuffle') ====================
    getShufflePoolSize() {
      return this.stock.length + this.waste.length + this.getFaceDownCount();
    }

    getDeadlockState() {
      if (this.won || this.canAutoComplete()) return 'none';

      // 1. Any Tableau top -> Foundation?
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (col.length && this._findFoundationSlot(col[col.length - 1]) !== -1) return 'none';
      }

      // 2. Any constructive Tableau -> Tableau move?
      const hasWaitingBuriedKing = this.tableau.some((col) => {
        const fi = col.findIndex((x) => x.faceUp);
        return fi > 0 && col[fi].rank === 13;
      });
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const firstUp = col.findIndex((x) => x.faceUp);
        if (firstUp === -1) continue;
        const lead = col[firstUp];
        for (let dst = 0; dst < 7; dst++) {
          if (dst === c || !this.canPlaceOnTableau(lead, dst)) continue;
          if (firstUp > 0) return 'none';
          if (this.tableau[dst].length > 0 && hasWaitingBuriedKing) return 'none';
        }
        for (let idx = firstUp + 1; idx < col.length; idx++) {
          if (this._findFoundationSlot(col[idx - 1]) !== -1) {
            for (let dst = 0; dst < 7; dst++) {
              if (dst !== c && this.canPlaceOnTableau(col[idx], dst)) return 'none';
            }
          }
        }
      }

      // 3. Any reachable Waste/Stock card playable under current Draw/Vegas limits?
      const reachable = this._getReachableStockWasteCards();
      for (const card of reachable) {
        const tc = { ...card, faceUp: true };
        if (this._findFoundationSlot(tc) !== -1) return 'none';
        for (let dst = 0; dst < 7; dst++) {
          if (this.canPlaceOnTableau(tc, dst)) return 'none';
        }
      }

      // Deadlocked! Distinguish 'no_moves' (can still shuffle buried/stock cards) vs 'no_shuffle' (no shuffleable pool!)
      const poolSize = this.getShufflePoolSize();
      return poolSize >= 2 ? 'no_moves' : 'no_shuffle';
    }

    isDeadlocked() {
      return this.getDeadlockState() !== 'none';
    }

    _getReachableStockWasteCards() {
      const result = [];
      if (this.waste.length > 0) result.push(this.waste[this.waste.length - 1]);
      const simStock = [...this.stock];
      const simWaste = [...this.waste];
      let passes = this.stockPassesUsed;

      while (simStock.length > 0) {
        const step = Math.min(this.drawCount, simStock.length);
        for (let i = 0; i < step; i++) simWaste.push(simStock.shift());
        result.push(simWaste[simWaste.length - 1]);
      }
      if (this.stock.length > 0) passes += 1;

      if (passes < this.maxStockPasses && simWaste.length > 0) {
        const nextStock = [...simWaste];
        const nextWaste = [];
        while (nextStock.length > 0) {
          const step = Math.min(this.drawCount, nextStock.length);
          for (let i = 0; i < step; i++) nextWaste.push(nextStock.shift());
          result.push(nextWaste[nextWaste.length - 1]);
        }
      }
      return result;
    }

    // ==================== MAGIC WAND (Face-Down Priority Extraction, Spec 6.3) ====================
    applyMagicWand() {
      if (this.won) return { ok: false, reason: 'already_won' };

      // Helper to check if a hidden card can immediately land on Foundation or a Tableau column
      const findBestTargetForCard = (card, skipCol = -1) => {
        const probe = { ...card, faceUp: true };
        const f = this._findFoundationSlot(probe);
        if (f !== -1) return { zone: 'foundation', index: f, score: 100 - card.rank };
        for (let c = 0; c < 7; c++) {
          if (c === skipCol) continue;
          if (this.canPlaceOnTableau(probe, c)) {
            return { zone: 'tableau', index: c, score: 50 };
          }
        }
        return null;
      };

      // Priority 1: Face-Down Tableau cards (deepest buried first!)
      let bestPick = null;
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        for (let i = 0; i < col.length; i++) {
          if (col[i].faceUp) continue;
          const dst = findBestTargetForCard(col[i], c);
          if (dst) {
            const score = dst.score + (20 - i); // prefer Foundation & deeply buried
            if (!bestPick || score > bestPick.score) {
              bestPick = { fromZone: 'tableau', col: c, idx: i, card: col[i], dst, score };
            }
          }
        }
      }

      // Priority 2: Stock / buried Waste cards if no face-down tableau card matches
      if (!bestPick) {
        for (let i = 0; i < this.stock.length; i++) {
          const dst = findBestTargetForCard(this.stock[i]);
          if (dst && (!bestPick || dst.score > bestPick.score)) {
            bestPick = { fromZone: 'stock', idx: i, card: this.stock[i], dst, score: dst.score };
          }
        }
      }
      if (!bestPick) {
        for (let i = 0; i < this.waste.length; i++) {
          const dst = findBestTargetForCard(this.waste[i]);
          if (dst && (!bestPick || dst.score > bestPick.score)) {
            bestPick = { fromZone: 'waste', idx: i, card: this.waste[i], dst, score: dst.score };
          }
        }
      }

      // Fallback: lowest needed Foundation card anywhere on board
      if (!bestPick) {
        for (let f = 0; f < 4; f++) {
          const pile = this.foundations[f];
          const neededRank = pile.length + 1;
          if (neededRank > 13) continue;
          const neededSuit = pile.length > 0 ? pile[0].suit : null;
          for (let c = 0; c < 7; c++) {
            const idx = this.tableau[c].findIndex((x) => x.rank === neededRank && (neededSuit === null || x.suit === neededSuit));
            if (idx !== -1) {
              bestPick = { fromZone: 'tableau', col: c, idx, card: this.tableau[c][idx], dst: { zone: 'foundation', index: f }, score: 10 };
              break;
            }
          }
          if (bestPick) break;
        }
      }

      if (!bestPick) return { ok: false, reason: 'no_target' };

      this._pushUndoFrame();
      this.timerStarted = true;

      let card;
      let flippedCard = null;
      if (bestPick.fromZone === 'tableau') {
        const col = this.tableau[bestPick.col];
        [card] = col.splice(bestPick.idx, 1);
        if (col.length > 0 && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
          flippedCard = col[col.length - 1];
        }
      } else if (bestPick.fromZone === 'stock') {
        [card] = this.stock.splice(bestPick.idx, 1);
      } else {
        [card] = this.waste.splice(bestPick.idx, 1);
        this.wasteFanCount = Math.min(this.wasteFanCount, this.waste.length);
      }

      card.faceUp = true;
      card.wandExtracted = true;
      if (bestPick.dst.zone === 'foundation') {
        this.foundations[bestPick.dst.index].push(card);
        this.foundationStreak = Math.min(8, this.foundationStreak + 1);
        this._addScore(this.scoreMode === 'standard' ? SC.STD_TO_FOUNDATION : SC.VEGAS_TO_FOUNDATION);
      } else {
        this.tableau[bestPick.dst.index].push(card);
        this.foundationStreak = 0;
        if (this.scoreMode === 'standard') this._addScore(SC.STD_WASTE_TO_TAB);
      }
      this.wandsUsed += 1;
      this.moves += 1;

      const isWin = this.checkVictory();
      let timeBonus = 0;
      if (isWin && this.scoreMode === 'standard') {
        timeBonus = this.computeVictoryTimeBonus(this.elapsedSec);
        this._addScore(timeBonus);
      }

      return {
        ok: true,
        card,
        fromZone: bestPick.fromZone,
        fromCol: bestPick.col,
        dst: bestPick.dst,
        flippedCard,
        foundationStreak: bestPick.dst.zone === 'foundation' ? this.foundationStreak : 0,
        isWin,
        timeBonus,
      };
    }

    // ==================== SHUFFLE WITH 33% SMART BOOST (Spec 6.3) ====================
    applyBoostedShuffle(forceBoost = null) {
      if (this.won) return { ok: false, reason: 'already_won' };
      const poolSize = this.getShufflePoolSize();
      if (poolSize < 2) return { ok: false, reason: 'no_shuffle' };

      this._pushUndoFrame();
      this.timerStarted = true;

      // Collect all face-down tableau slots + all stock + all waste into one shuffle pool
      const downSlots = [];
      const pool = [];
      for (let c = 0; c < 7; c++) {
        for (let i = 0; i < this.tableau[c].length; i++) {
          if (!this.tableau[c][i].faceUp) {
            downSlots.push({ c, i });
            pool.push(this.tableau[c][i]);
          }
        }
      }
      const stockLen = this.stock.length + this.waste.length;
      for (const c of this.stock) pool.push({ ...c, faceUp: false });
      for (const c of this.waste) pool.push({ ...c, faceUp: false });

      // Fisher-Yates shuffle
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }

      // 33% Smart Boost (Spec 6.3): place at least 1 immediately playable card at top of Stock!
      const boostTriggered = forceBoost !== null ? !!forceBoost : (Math.random() < CFG.SHUFFLE_BOOST_PROB);
      let boostedCard = null;
      if (boostTriggered && stockLen > 0) {
        const usefulIdx = pool.findIndex((c) => {
          const probe = { ...c, faceUp: true };
          return this._findFoundationSlot(probe) !== -1 || this.tableau.some((_, ci) => this.canPlaceOnTableau(probe, ci));
        });
        if (usefulIdx !== -1) {
          // Place at index `downSlots.length` (or `downSlots.length + drawCount - 1` for Draw-3 immediate top!)
          const targetSlotInStock = Math.min(stockLen - 1, this.drawCount === 3 ? 2 : 0);
          const targetPoolIdx = downSlots.length + targetSlotInStock;
          [pool[usefulIdx], pool[targetPoolIdx]] = [pool[targetPoolIdx], pool[usefulIdx]];
          boostedCard = pool[targetPoolIdx];
        }
      }

      // Write back face-down slots & reset Stock/Waste cleanly
      let pIdx = 0;
      for (const slot of downSlots) {
        const card = pool[pIdx++];
        card.faceUp = false;
        this.tableau[slot.c][slot.i] = card;
      }
      this.stock = pool.slice(pIdx).map((c) => ({ ...c, faceUp: false }));
      this.waste = [];
      this.wasteFanCount = 0;
      this.stockPassesUsed = 0;
      this.shufflesUsed += 1;
      this.moves += 1;

      return {
        ok: true,
        boostTriggered: !!boostedCard,
        boostedCard,
        poolSize: pool.length,
      };
    }

    checkVictory() {
      const total = this.foundations.reduce((sum, p) => sum + p.length, 0);
      if (total === 52) {
        this.won = true;
        return true;
      }
      return false;
    }
  }

  window.SolitaireApp.SolitaireEngine = SolitaireEngine;
})();
