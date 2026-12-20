/**
 * Application Bootstrap for Classic Klondike Solitaire.
 * Connects Engine, UI, Persistence, Zero-BGM Audio, Haptics, and Monetization Simulator.
 */
window.SolitaireApp = window.SolitaireApp || {};

(function () {
  function boot() {
    const engine = new window.SolitaireApp.SolitaireEngine();
    const ui = new window.SolitaireApp.SolitaireUI(engine);
    window.SolitaireApp.engine = engine;
    window.SolitaireApp.ui = ui;

    ui.init();

    // Expose safe QA helper on namespace for automated E2E verification of end-game flows
    window.SolitaireApp._qaSetupNearWin = function () {
      const DEALS = window.SolitaireApp.DEALS;
      engine.resetEmpty();
      engine.dealId = 'QA_AUTO_COMPLETE';
      engine.dealType = 'winning';
      engine.drawCount = 1;
      engine.scoreMode = 'standard';
      engine.score = 420;
      engine.moves = 48;
      engine.elapsedSec = 65;
      engine.timerStarted = true;
      // Place A..10 of all 4 suits into Foundations (40 cards), and J/Q/K face-up on Tableau (12 cards)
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
      ui.showGameView();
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
