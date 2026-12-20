/**
 * Core Klondike Solitaire Rules Engine.
 * Supports Draw 1 / Draw 3, Standard / Vegas / Vegas Cumulative scoring,
 * Vegas Stock Pass Hard Limits (D1=1 pass, D3=3 passes), Full Immutable Undo Stack,
 * Two-Pass Smart Tap Pathfinding, Heuristic Hint Solver, Auto-Complete,
 * Deadlock (No More Moves) Detection, and Purple-Gold Neon Joker Rescue.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  const DEALS = window.SolitaireApp.DEALS;
  const CFG = window.SolitaireApp.CONFIG;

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
      this.codes = [];
      this.drawCount = 1;
      this.scoreMode = 'standard'; // 'standard' | 'vegas' | 'vegas_cumulative'
      this.tableau = [[], [], [], [], [], [], []];
      this.foundations = [[], [], [], []]; // Suit order assigned dynamically or 0..3
      this.stock = []; // index 0 is next card to draw
      this.waste = []; // last element is top interactive card
      this.wasteFanCount = 0; // 1..3 fanned visible count in Draw 3
      this.score = 0;
      this.moves = 0;
      this.elapsedSec = 0;
      this.timerStarted = false;
      this.stockPassesUsed = 0; // Incremented each time stock is emptied (pass completed)
      this.maxStockPasses = Infinity;
      this.comboCount = 0; // 1..13 ascending foundation sound scale
      this.usedUndo = false;
      this.undoCount = 0;
      this.consecutiveUndos = 0;
      this.hintCount = 0;
      this.jokersUsed = 0;
      this.undoStack = [];
      this.won = false;
      this.puzzleTokensCollected = 0;
      this.showUndoGuide = false;
      this.showJokerHint = false;
      this.recentMoves = [];
      this.hasMovedOnce = false;
    }

    startDeal({ deal, drawCount = 1, scoreMode = 'standard', dealType = 'winning', dailyDate = null }) {
      this.resetEmpty();
      this.dealId = deal.dealId;
      this.dealType = dealType;
      this.dailyDate = dailyDate;
      this.codes = [...deal.codes];
      this.drawCount = drawCount === 3 ? 3 : 1;
      this.scoreMode = scoreMode;

      // Spec Section 5.2: Vegas initial score & strict stock pass limits
      if (this.scoreMode === 'vegas' || this.scoreMode === 'vegas_cumulative') {
        this.score = -52;
        this.maxStockPasses = this.drawCount === 3 ? 3 : 1;
      } else {
        this.score = 0;
        this.maxStockPasses = Infinity;
      }

      // Spec Section 6.2: Triangular deal 0..27 -> Tableau[0..6], 28..51 -> Stock (first pop = codes[28])
      let idx = 0;
      for (let c = 0; c < 7; c++) {
        const col = [];
        for (let r = 0; r <= c; r++) {
          const card = DEALS.decodeCardValue(this.codes[idx++]);
          card.faceUp = r === c;
          // Place subtle puzzle fragment tokens on 2 strategic cards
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
        timerStarted: this.timerStarted,
        stockPassesUsed: this.stockPassesUsed,
        maxStockPasses: this.maxStockPasses === Infinity ? null : this.maxStockPasses,
        comboCount: this.comboCount,
        usedUndo: this.usedUndo,
        undoCount: this.undoCount,
        hintCount: this.hintCount,
        jokersUsed: this.jokersUsed,
        won: this.won,
        puzzleTokensCollected: this.puzzleTokensCollected,
        undoStack: deepClone(this.undoStack.slice(-60)), // Keep last 60 full undo frames
      };
    }

    restoreSnapshot(snap) {
      if (!snap || !Array.isArray(snap.tableau) || snap.tableau.length !== 7) return false;
      this.resetEmpty();
      this.dealId = snap.dealId || 'RESTORED';
      this.dealType = snap.dealType || 'winning';
      this.dailyDate = snap.dailyDate || null;
      this.codes = snap.codes || [];
      this.drawCount = snap.drawCount === 3 ? 3 : 1;
      this.scoreMode = snap.scoreMode || 'standard';
      this.tableau = deepClone(snap.tableau);
      this.foundations = deepClone(snap.foundations);
      this.stock = deepClone(snap.stock);
      this.waste = deepClone(snap.waste);
      this.wasteFanCount = snap.wasteFanCount || Math.min(this.drawCount, this.waste.length);
      this.score = snap.score || 0;
      this.moves = snap.moves || 0;
      this.elapsedSec = snap.elapsedSec || 0;
      this.timerStarted = !!snap.timerStarted;
      this.stockPassesUsed = snap.stockPassesUsed || 0;
      this.maxStockPasses = snap.maxStockPasses === null || snap.maxStockPasses === undefined ? Infinity : snap.maxStockPasses;
      this.comboCount = snap.comboCount || 0;
      this.usedUndo = !!snap.usedUndo;
      this.undoCount = snap.undoCount || 0;
      this.hintCount = snap.hintCount || 0;
      this.jokersUsed = snap.jokersUsed || 0;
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
        comboCount: this.comboCount,
        puzzleTokensCollected: this.puzzleTokensCollected,
      });
      if (this.undoStack.length > 150) this.undoStack.shift();
    }

    _addScore(delta) {
      this.score += delta;
      if (this.scoreMode === 'standard' && this.score < 0) {
        this.score = 0;
      }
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
      // If maxStockPasses = 1 (Vegas Draw 1), after emptying stock once (stockPassesUsed === 1), cannot recycle!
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
        this.hasMovedOnce = true;
        this.consecutiveUndos = 0;
        this.showUndoGuide = false;

        const count = Math.min(this.drawCount, this.stock.length);
        const drawn = [];
        for (let i = 0; i < count; i++) {
          const card = this.stock.shift();
          card.faceUp = true;
          this.waste.push(card);
          drawn.push(card);
        }
        this.wasteFanCount = count;
        this.moves += 1;

        // If stock just became empty, count 1 full pass completed
        if (this.stock.length === 0) {
          this.stockPassesUsed += 1;
        }
        this._updateGuidesAfterMove('draw');
        return { ok: true, action: 'draw', cards: drawn };
      }

      // Stock is empty: attempt recycle
      if (this.waste.length === 0) {
        return { ok: false, reason: 'empty' };
      }
      if (!this.canRecycleStock()) {
        return {
          ok: false,
          reason: 'vegas_limit_reached',
          message: this.drawCount === 1
            ? '维加斯翻 1 张模式仅允许翻阅发牌堆 1 轮'
            : '维加斯翻 3 张模式仅允许翻阅发牌堆 3 轮',
        };
      }

      this._pushUndoFrame();
      this.timerStarted = true;
      this.hasMovedOnce = true;
      this.consecutiveUndos = 0;
      this.stock = this.waste.map((c) => ({ ...c, faceUp: false }));
      this.waste = [];
      this.wasteFanCount = 0;
      this.moves += 1;
      if (this.scoreMode === 'standard' && this.drawCount === 1) {
        this._addScore(-100);
      }
      this._updateGuidesAfterMove('recycle');
      return { ok: true, action: 'recycle' };
    }

    /**
     * Execute a validated card move.
     * src: { zone: 'waste' | 'tableau' | 'foundation', index: number, cardIndex?: number }
     * dst: { zone: 'tableau' | 'foundation', index: number }
     */
    moveCards(src, dst) {
      if (this.won) return { ok: false, reason: 'already_won' };
      const moving = this.getMovableCards(src);
      if (!moving || moving.length === 0) return { ok: false, reason: 'invalid_source' };

      const lead = moving[0];
      if (dst.zone === 'foundation') {
        if (moving.length !== 1) return { ok: false, reason: 'single_only_foundation' };
        if (!this.canPlaceOnFoundation(lead, dst.index)) return { ok: false, reason: 'illegal_foundation' };
      } else if (dst.zone === 'tableau') {
        if (!this.canPlaceOnTableau(lead, dst.index)) return { ok: false, reason: 'illegal_tableau' };
      } else {
        return { ok: false, reason: 'invalid_dst' };
      }

      // Reject same pile move
      if (src.zone === dst.zone && src.index === dst.index) {
        return { ok: false, reason: 'same_pile' };
      }

      this._pushUndoFrame();
      this.timerStarted = true;
      this.hasMovedOnce = true;
      this.consecutiveUndos = 0;
      this.showUndoGuide = false;

      // Remove from source
      let flippedCard = null;
      if (src.zone === 'waste') {
        this.waste.pop();
        this.wasteFanCount = Math.max(1, Math.min(this.drawCount, this.wasteFanCount - 1, this.waste.length));
        if (this.waste.length === 0) this.wasteFanCount = 0;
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

      // Check puzzle fragment collection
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

      // Add to destination
      if (dst.zone === 'foundation') {
        this.foundations[dst.index].push(lead);
        this.comboCount += 1;
      } else {
        this.tableau[dst.index].push(...moving);
        this.comboCount = 0;
      }

      // Apply scoring rules (Spec 5.2)
      let scoreDelta = 0;
      if (this.scoreMode === 'standard') {
        if (src.zone === 'waste' && dst.zone === 'tableau') scoreDelta += 5;
        if (dst.zone === 'foundation' && src.zone !== 'foundation') scoreDelta += 10;
        if (src.zone === 'foundation' && dst.zone === 'tableau') scoreDelta -= 15;
        if (flippedCard) scoreDelta += 5;
      } else {
        // Vegas & Vegas Cumulative
        if (dst.zone === 'foundation' && src.zone !== 'foundation') scoreDelta += 5;
        if (src.zone === 'foundation' && dst.zone === 'tableau') scoreDelta -= 5;
      }
      this._addScore(scoreDelta);
      this.moves += 1;

      const moveSig = `${lead.id}:${src.zone}${src.index}->${dst.zone}${dst.index}`;
      this._updateGuidesAfterMove(moveSig);

      const isWin = this.checkVictory();
      let timeBonus = 0;
      if (isWin && this.scoreMode === 'standard' && this.elapsedSec > 30) {
        timeBonus = Math.floor(700000 / Math.max(31, Math.floor(this.elapsedSec)));
        this._addScore(timeBonus);
      }

      return {
        ok: true,
        cards: moving,
        src,
        dst,
        flippedCard,
        scoreDelta,
        timeBonus,
        comboStep: dst.zone === 'foundation' ? this.comboCount : 0,
        collectedToken,
        isWin,
      };
    }

    getMovableCards(src) {
      if (src.zone === 'waste') {
        if (this.waste.length === 0) return null;
        return [this.waste[this.waste.length - 1]];
      }
      if (src.zone === 'foundation') {
        const pile = this.foundations[src.index];
        if (!pile || pile.length === 0) return null;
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

    /**
     * Spec Section 5.3: Two-Pass Smart Tap Pathfinding Algorithm
     * Pass 1:
     *   1. Single top card -> Foundation (highest priority)
     *   2. Tableau 0..6 left-to-right (non-empty columns strictly before empty columns)
     *   3. King to empty column (only if useful: from waste/foundation or exposes face-down cards)
     * Pass 2: null (caller triggers 6pi / 8px shake)
     */
    findSmartTapDestination(src) {
      const moving = this.getMovableCards(src);
      if (!moving || moving.length === 0) return null;
      const lead = moving[0];

      // 1. Foundation highest priority for single card
      if (moving.length === 1 && src.zone !== 'foundation') {
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(lead, f)) {
            return { zone: 'foundation', index: f };
          }
        }
      }

      // 2. Non-empty Tableau columns first (left-to-right)
      for (let c = 0; c < 7; c++) {
        if (src.zone === 'tableau' && src.index === c) continue;
        if (this.tableau[c].length > 0 && this.canPlaceOnTableau(lead, c)) {
          return { zone: 'tableau', index: c };
        }
      }

      // 3. Empty Tableau column for King (prevent pointless empty-to-empty K bounce)
      if (lead.rank === 13) {
        const alreadyAtBaseOfCol = src.zone === 'tableau' && src.cardIndex === 0;
        if (!alreadyAtBaseOfCol) {
          for (let c = 0; c < 7; c++) {
            if (this.tableau[c].length === 0) {
              return { zone: 'tableau', index: c };
            }
          }
        }
      }

      return null;
    }

    undo() {
      if (this.undoStack.length === 0) return { ok: false, reason: 'no_undo' };
      const prev = this.undoStack.pop();
      this.tableau = prev.tableau;
      this.foundations = prev.foundations;
      this.stock = prev.stock;
      this.waste = prev.waste;
      this.wasteFanCount = prev.wasteFanCount;
      this.score = prev.score;
      this.moves = prev.moves;
      this.stockPassesUsed = prev.stockPassesUsed;
      this.comboCount = prev.comboCount;
      this.puzzleTokensCollected = prev.puzzleTokensCollected;
      this.usedUndo = true;
      this.undoCount += 1;
      this.consecutiveUndos += 1;
      this.won = false;
      if (this.consecutiveUndos >= CFG.UNDO_LOOP_THRESHOLD) {
        this.showUndoGuide = true;
      }
      return { ok: true };
    }

    /**
     * Heuristic Hint Solver (Spec Section 5.4)
     * Priority: Foundation > Reveal Face-Down > Free Empty Col for Waiting K > Waste->Tableau > Useful Merge > Stock Draw/Recycle
     */
    findBestHint() {
      if (this.won) return null;
      const candidates = [];

      // 1. Tableau top -> Foundation
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const card = col[col.length - 1];
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(card, f)) {
            const prio = card.rank <= 2 ? 120 : 105;
            candidates.push({
              prio,
              type: 'move',
              src: { zone: 'tableau', index: c, cardIndex: col.length - 1 },
              dst: { zone: 'foundation', index: f },
              card,
            });
            break;
          }
        }
      }

      // 2. Waste top -> Foundation
      if (this.waste.length > 0) {
        const card = this.waste[this.waste.length - 1];
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(card, f)) {
            candidates.push({
              prio: card.rank <= 2 ? 118 : 102,
              type: 'move',
              src: { zone: 'waste', index: 0 },
              dst: { zone: 'foundation', index: f },
              card,
            });
            break;
          }
        }
      }

      // Check if any King is waiting to enter an empty column
      const hasWaitingKing = this.tableau.some((col) => {
        const firstUp = col.findIndex((x) => x.faceUp);
        return firstUp > 0 && col[firstUp].rank === 13;
      }) || (this.waste.length > 0 && this.waste[this.waste.length - 1].rank === 13);

      // 3. Tableau -> Tableau moves
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const firstUp = col.findIndex((x) => x.faceUp);
        if (firstUp === -1) continue;

        // Consider moving the full face-up run (primary)
        const lead = col[firstUp];
        for (let dst = 0; dst < 7; dst++) {
          if (dst === c) continue;
          if (!this.canPlaceOnTableau(lead, dst)) continue;

          // Avoid pointless King bounce from base of one col to another empty col
          if (firstUp === 0 && this.tableau[dst].length === 0) continue;

          let prio = 0;
          if (firstUp > 0) {
            prio = 95; // Reveals a face-down card!
          } else if (this.tableau[dst].length > 0 && hasWaitingKing) {
            prio = 85; // Empties a column for a waiting King!
          } else if (this.tableau[dst].length > 0 && lead.rank !== 13) {
            // Check if moving a sub-stack exposes a card playable to foundation
            prio = 30;
          }

          if (prio > 0) {
            candidates.push({
              prio,
              type: 'move',
              src: { zone: 'tableau', index: c, cardIndex: firstUp },
              dst: { zone: 'tableau', index: dst },
              card: lead,
            });
          }
        }

        // Also check partial splits ONLY if splitting immediately allows the newly uncovered card to go to Foundation
        for (let idx = firstUp + 1; idx < col.length; idx++) {
          const exposed = col[idx - 1];
          const canExposedFoundation = [0, 1, 2, 3].some((f) => this.canPlaceOnFoundation(exposed, f));
          if (!canExposedFoundation) continue;
          const leadSub = col[idx];
          for (let dst = 0; dst < 7; dst++) {
            if (dst === c) continue;
            if (this.canPlaceOnTableau(leadSub, dst)) {
              candidates.push({
                prio: 88,
                type: 'move',
                src: { zone: 'tableau', index: c, cardIndex: idx },
                dst: { zone: 'tableau', index: dst },
                card: leadSub,
              });
            }
          }
        }
      }

      // 4. Waste top -> Tableau
      if (this.waste.length > 0) {
        const card = this.waste[this.waste.length - 1];
        for (let dst = 0; dst < 7; dst++) {
          if (this.canPlaceOnTableau(card, dst)) {
            candidates.push({
              prio: 75,
              type: 'move',
              src: { zone: 'waste', index: 0 },
              dst: { zone: 'tableau', index: dst },
              card,
            });
            break;
          }
        }
      }

      // 5. Stock draw or recycle
      if (this.stock.length > 0) {
        candidates.push({ prio: 40, type: 'draw', src: { zone: 'stock', index: 0 }, dst: { zone: 'waste', index: 0 } });
      } else if (this.canRecycleStock()) {
        candidates.push({ prio: 35, type: 'recycle', src: { zone: 'stock', index: 0 }, dst: { zone: 'stock', index: 0 } });
      }

      if (!candidates.length) return null;
      candidates.sort((a, b) => b.prio - a.prio);
      this.hintCount += 1;
      return candidates[0];
    }

    getFaceDownCount() {
      let cnt = 0;
      for (const col of this.tableau) {
        for (const c of col) {
          if (!c.faceUp) cnt++;
        }
      }
      return cnt;
    }

    /**
     * Spec Section 5.4: Auto-Complete eligibility
     * True when all 7 tableau columns have 0 face-down cards AND remaining cards are unobstructed
     */
    canAutoComplete() {
      if (this.won) return false;
      if (this.getFaceDownCount() > 0) return false;
      const totalInFoundations = this.foundations.reduce((acc, p) => acc + p.length, 0);
      if (totalInFoundations >= 52) return false;
      // In Draw 1 Standard mode, 0 face-down cards means every stock/waste card can be collected cleanly!
      if (this.stock.length === 0 && this.waste.length === 0) return true;
      if (this.drawCount === 1 && this.scoreMode === 'standard') return true;
      return false;
    }

    /**
     * Pull the next lowest-rank available card directly to its matching Foundation during Auto-Complete
     */
    stepAutoComplete() {
      if (this.won) return null;
      // Find lowest rank card currently movable to foundation across Tableau tops, Waste, or Stock (in D1 Standard)
      let best = null;
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const card = col[col.length - 1];
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(card, f)) {
            if (!best || card.rank < best.card.rank) {
              best = { src: { zone: 'tableau', index: c, cardIndex: col.length - 1 }, dst: { zone: 'foundation', index: f }, card };
            }
            break;
          }
        }
      }
      if (this.waste.length > 0) {
        const card = this.waste[this.waste.length - 1];
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(card, f)) {
            if (!best || card.rank < best.card.rank) {
              best = { src: { zone: 'waste', index: 0 }, dst: { zone: 'foundation', index: f }, card };
            }
            break;
          }
        }
      }
      if (best) {
        return this.moveCards(best.src, best.dst);
      }
      // If Draw 1 Standard and cards remain in stock/waste, pull next playable card from stock/waste directly
      if (this.drawCount === 1 && this.scoreMode === 'standard' && (this.stock.length > 0 || this.waste.length > 0)) {
        // Cycle stock/waste quickly until top of waste is playable to foundation
        let guard = 0;
        while (guard++ < 60) {
          if (this.waste.length > 0) {
            const top = this.waste[this.waste.length - 1];
            for (let f = 0; f < 4; f++) {
              if (this.canPlaceOnFoundation(top, f)) {
                return this.moveCards({ zone: 'waste', index: 0 }, { zone: 'foundation', index: f });
              }
            }
          }
          if (this.stock.length > 0) {
            const c = this.stock.shift();
            c.faceUp = true;
            this.waste.push(c);
          } else if (this.waste.length > 0) {
            this.stock = this.waste.map((c) => ({ ...c, faceUp: false }));
            this.waste = [];
          } else {
            break;
          }
        }
      }
      return null;
    }

    /**
     * Spec Section 6.5: True Deadlock Detection (No More Moves)
     * Scans all constructive Tableau moves + all reachable cards across remaining Stock/Waste passes.
     */
    isDeadlocked() {
      if (this.won || this.canAutoComplete()) return false;

      // 1. Any card on Tableau top -> Foundation?
      for (let c = 0; c < 7; c++) {
        const col = this.tableau[c];
        if (!col.length) continue;
        const top = col[col.length - 1];
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(top, f)) return false;
        }
      }

      // 2. Any constructive Tableau -> Tableau move (reveals face-down OR empties col for waiting K OR uncovers foundation card)?
      const hasWaitingKing = this.tableau.some((col) => {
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
          if (dst === c) continue;
          if (!this.canPlaceOnTableau(lead, dst)) continue;
          if (firstUp > 0) return false;
          if (this.tableau[dst].length > 0 && hasWaitingKing) return false;
        }
        // Check split exposing a foundation-ready card
        for (let idx = firstUp + 1; idx < col.length; idx++) {
          const exposed = col[idx - 1];
          if ([0, 1, 2, 3].some((f) => this.canPlaceOnFoundation(exposed, f))) {
            for (let dst = 0; dst < 7; dst++) {
              if (dst !== c && this.canPlaceOnTableau(col[idx], dst)) return false;
            }
          }
        }
      }

      // 3. Check all reachable Waste tops across remaining Stock & allowed recycles
      const reachable = this._getReachableStockWasteCards();
      for (const card of reachable) {
        const tempCard = { ...card, faceUp: true };
        for (let f = 0; f < 4; f++) {
          if (this.canPlaceOnFoundation(tempCard, f)) return false;
        }
        for (let dst = 0; dst < 7; dst++) {
          if (this.canPlaceOnTableau(tempCard, dst)) return false;
        }
      }

      return true;
    }

    _getReachableStockWasteCards() {
      const result = [];
      if (this.waste.length > 0) {
        result.push(this.waste[this.waste.length - 1]);
      }
      // Simulate drawing remaining cards in current pass
      const simStock = [...this.stock];
      const simWaste = [...this.waste];
      let passes = this.stockPassesUsed;

      // Current pass
      while (simStock.length > 0) {
        const step = Math.min(this.drawCount, simStock.length);
        for (let i = 0; i < step; i++) simWaste.push(simStock.shift());
        result.push(simWaste[simWaste.length - 1]);
      }
      if (this.stock.length > 0) passes += 1;

      // If another full pass is allowed, simulate 1 more pass from start of deck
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

    /**
     * Purple-Gold Neon Joker Wildcard Rescue (Spec 5.4 & 6.5):
     * Magically locates the most impactful needed card (lowest missing Foundation card buried in
     * face-down Tableau or trapped Stock/Waste), extracts it cleanly with Neon Joker energy,
     * reveals any card beneath it, and flies it straight to its Foundation (preserving 52-card integrity!).
     */
    applyJokerRescue() {
      if (this.won) return { ok: false, reason: 'already_won' };

      // Build list of next needed (suit, rank) for the 4 Foundations, sorted by lowest rank first
      const needed = [];
      const assignedSuits = new Set();
      for (let f = 0; f < 4; f++) {
        if (this.foundations[f].length > 0) {
          const top = this.foundations[f][this.foundations[f].length - 1];
          assignedSuits.add(top.suit);
          if (top.rank < 13) {
            needed.push({ fIdx: f, suit: top.suit, rank: top.rank + 1 });
          }
        }
      }
      // Assign unassigned suits to empty foundation slots for Rank 1 (Aces)
      const emptySlots = [];
      for (let f = 0; f < 4; f++) {
        if (this.foundations[f].length === 0) emptySlots.push(f);
      }
      for (const s of [1, 2, 3, 4]) {
        if (!assignedSuits.has(s) && emptySlots.length > 0) {
          needed.push({ fIdx: emptySlots.shift(), suit: s, rank: 1 });
        }
      }
      needed.sort((a, b) => a.rank - b.rank);

      let targetInfo = null;
      for (const req of needed) {
        // Search deepest buried Tableau face-down first, then Stock, then Waste, then Tableau face-up
        for (let c = 0; c < 7; c++) {
          const idx = this.tableau[c].findIndex((x) => x.suit === req.suit && x.rank === req.rank);
          if (idx !== -1) {
            targetInfo = { zone: 'tableau', col: c, idx, fIdx: req.fIdx, card: this.tableau[c][idx] };
            break;
          }
        }
        if (targetInfo) break;
        const sIdx = this.stock.findIndex((x) => x.suit === req.suit && x.rank === req.rank);
        if (sIdx !== -1) {
          targetInfo = { zone: 'stock', idx: sIdx, fIdx: req.fIdx, card: this.stock[sIdx] };
          break;
        }
        const wIdx = this.waste.findIndex((x) => x.suit === req.suit && x.rank === req.rank);
        if (wIdx !== -1) {
          targetInfo = { zone: 'waste', idx: wIdx, fIdx: req.fIdx, card: this.waste[wIdx] };
          break;
        }
      }

      if (!targetInfo) return { ok: false, reason: 'no_target' };

      this._pushUndoFrame();
      this.timerStarted = true;
      this.hasMovedOnce = true;

      let rescuedCard;
      let flippedCard = null;
      if (targetInfo.zone === 'tableau') {
        const col = this.tableau[targetInfo.col];
        [rescuedCard] = col.splice(targetInfo.idx, 1);
        if (col.length > 0 && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
          flippedCard = col[col.length - 1];
        }
      } else if (targetInfo.zone === 'stock') {
        [rescuedCard] = this.stock.splice(targetInfo.idx, 1);
      } else {
        [rescuedCard] = this.waste.splice(targetInfo.idx, 1);
        this.wasteFanCount = Math.min(this.wasteFanCount, this.waste.length);
      }

      rescuedCard.faceUp = true;
      rescuedCard.jokerRescued = true;
      this.foundations[targetInfo.fIdx].push(rescuedCard);
      this.jokersUsed += 1;
      this.comboCount += 1;
      this.moves += 1;
      this._addScore(this.scoreMode === 'standard' ? 15 : 5);
      this.showJokerHint = false;

      const isWin = this.checkVictory();
      return {
        ok: true,
        card: rescuedCard,
        fIdx: targetInfo.fIdx,
        fromZone: targetInfo.zone,
        fromCol: targetInfo.col,
        flippedCard,
        isWin,
      };
    }

    _updateGuidesAfterMove(sig) {
      this.recentMoves.push(sig);
      if (this.recentMoves.length > 10) this.recentMoves.shift();
      // Detect A->B->A->B oscillation loop (Spec 5.4 Undo Guide 5,5)
      if (this.recentMoves.length >= 6) {
        const uniq = new Set(this.recentMoves.slice(-6));
        if (uniq.size <= 2) {
          this.showUndoGuide = true;
        }
      }
      // Spec 5.4 & VFX 3.2: Joker hint check starting at move 50, every 10 moves
      if (this.moves >= CFG.JOKER_HINT_FIRST_MOVE && (this.moves - CFG.JOKER_HINT_FIRST_MOVE) % CFG.JOKER_HINT_INTERVAL === 0) {
        if (this.getFaceDownCount() > 3) {
          this.showJokerHint = true;
        }
      }
    }

    checkVictory() {
      const total = this.foundations.reduce((sum, pile) => sum + pile.length, 0);
      if (total === 52) {
        this.won = true;
        return true;
      }
      return false;
    }
  }

  window.SolitaireApp.SolitaireEngine = SolitaireEngine;
})();
