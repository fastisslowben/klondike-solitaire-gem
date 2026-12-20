/**
 * Application Bootstrap for Classic Klondike Solitaire (Table-First, 100% IAA).
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  function boot() {
    const engine = new window.SolitaireApp.SolitaireEngine();
    const ui = new window.SolitaireApp.SolitaireUI(engine);
    window.SolitaireApp.engine = engine;
    window.SolitaireApp.ui = ui;

    ui.init();

    // Safe QA helper for deterministic end-game Auto-Complete + Cascade + XP + Praise Toast verification
    window.SolitaireApp._qaSetupNearWin = function (elapsedSec = 85, moves = 62) {
      const DEALS = window.SolitaireApp.DEALS;
      engine.resetEmpty();
      engine.dealId = 'QA_AUTO_COMPLETE';
      engine.dealType = 'winning';
      engine.drawCount = 1;
      engine.scoreMode = 'standard';
      engine.score = 620;
      engine.moves = moves;
      engine.elapsedSec = elapsedSec;
      engine.timerStarted = true;
      for (let s = 1; s <= 4; s++) {
        engine.foundations[s - 1] = [];
        for (let r = 1; r <= 10; r++) {
          const c = DEALS.decodeCardValue(r * 10 + s);
          c.faceUp = true;
          engine.foundations[s - 1].push(c);
        }
      }
      engine.tableau = [[], [], [], [], [], [], []];
      for (let s = 1; s <= 4; s++) {
        for (let r = 13; r >= 11; r--) {
          const c = DEALS.decodeCardValue(r * 10 + s);
          c.faceUp = true;
          engine.tableau[s - 1].push(c);
        }
      }
      engine.stock = [];
      engine.waste = [];
      ui.quickplayFastTestMode = true;
      ui.renderBoard();
      return engine.canAutoComplete();
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
