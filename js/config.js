/**
 * Authoritative Configuration for Classic Klondike Solitaire (100% Original & IAA-Only).
 * Strictly aligned with bot-2 Design Spec & In-Game VFX / Multi-Sensory Feedback Spec.
 */
window.SolitaireApp = window.SolitaireApp || {};

window.SolitaireApp.CONFIG = {
  APP_TITLE: '经典纸牌接龙 · Classic Klondike Solitaire',
  STORAGE_KEY: 'klondike_club_iaa_v2_state',
  SNAPSHOT_KEY: 'klondike_club_iaa_v2_snapshot',

  // Card Geometry & Interaction Physics (Spec 2.1, 3.1, 5.1, 5.2)
  CARD_DESIGN_W: 160,
  CARD_DESIGN_H: 228,
  CARD_ASPECT: 228 / 160,          // Exact 1 : 1.425
  CARD_RADIUS_RATIO: 8 / 160,      // Exact 5% (8px at 160px)
  DRAG_DEADZONE_RATIO: 0.0442,     // 0.0707 / 1.60 = 4.42% card width
  MAX_DRAG_TILT_DEG: 40,           // ±40° horizontal velocity dynamic tilt
  SHAKE_DURATION_MS: 200,          // 200ms 3-cycle in-place horizontal shake
  SHAKE_AMPLITUDE_RATIO: 0.055,    // 5.5% card width
  SHAKE_CYCLES: 3,

  // Linear Dynamic Stack Compression (Spec 5.1)
  FACE_DOWN_OFFSET_RATIO: 0.13 / 2.28,           // Fixed 5.70% of cardH
  PORTRAIT_UP_MAX_RATIO: 0.30 / 2.28,            // 13.16% at Count=0
  PORTRAIT_UP_MIN_RATIO: 0.20 / 2.28,            // 8.77% at Count=18
  LANDSCAPE_UP_MAX_RATIO: 0.20 / 2.28,           // 8.77% at Count=0
  LANDSCAPE_UP_MIN_RATIO: 0.15 / 2.28,           // 6.58% at Count=18
  COMPRESSION_MAX_COUNT: 18,
  WASTE_FAN_STEP_RATIO: 30 / 160,                // 18.75% of cardW

  // T1–T4 Motion Timing Contract (Spec 2.3 & VFX Spec 2–4)
  SNAP_DURATION_MS: 125,                         // T1: legal snap & illegal spring-back
  FLIP_3D_DURATION_MS: 250,                      // T2: 3D Y-axis card flip
  DEAL_LEAD_DELAY_MS: 300,                       // Deal sequence lead delay
  DEAL_FLIGHT_MS: 250,                           // T2: opening card flight
  DEAL_STAGGER_MS: 7.5,                          // 28 cards stagger
  DEAL_TOP_FLIP_DELAY_MS: 500,                   // 7 top cards flip lead delay
  DEAL_TOP_FLIP_STAGGER_MS: 90,                  // 7 top cards flip stagger
  QUICKPLAY_FLIGHT_MS: 300,                      // T3: Quickplay / Auto-Complete flight
  QUICKPLAY_INTERVAL_MS: 350,                    // T3: Quickplay stagger interval
  HINT_LIFT_MS: 1000,                            // T4 Stage 1: lift
  HINT_FLY_MS: 900,                              // T4 Stage 2: fly to destination
  HINT_PAUSE_MS: 20,                             // T4 Stage 3: brief hold
  HINT_RETURN_MS: 300,                           // T4 Stage 4: smooth return
  SHUFFLE_STAGES_MS: [550, 450, 250, 450],       // T4: 1,700ms 4-stage shuffle choreography
  SHUFFLE_BOOST_PROB: 0.33,                      // 33% smart shuffle boost
  VICTORY_START_DELAY_MS: 250,                   // T2: 250ms pre-cascade delay
  CASCADE_INTERVAL_MS: 150,                      // 150ms staggered waterfall launch
  CASCADE_BASE_DURATION_MS: 3000,                // 3.0s base showcase

  // Dual Scoring Constants (Spec 6.2)
  SCORING: {
    STD_TO_FOUNDATION: 10,
    STD_WASTE_TO_TAB: 5,
    STD_FLIP_DOWN: 5,
    STD_FOUND_TO_TAB: -15,
    STD_RECYCLE_D1: -100,
    STD_RECYCLE_D3: -20,
    STD_UNDO: -2,
    STD_TIME_DECAY_EVERY_SEC: 10,
    STD_TIME_DECAY_PTS: -2,
    STD_HINT: 0,
    STD_TIME_BONUS_NUM: 700000,
    STD_TIME_BONUS_MIN_SEC: 25,                  // Cap at 700000/25 = 28,000
    VEGAS_INIT: -52,
    VEGAS_TO_FOUNDATION: 5,
    VEGAS_FOUND_TO_TAB: -5,
    VEGAS_D1_PASSES: 1,
    VEGAS_D3_PASSES: 3,
  },

  // Performance Praise Capsule Toast (Spec 4.3 & VFX 5)
  PRAISE: {
    MAX_TIME_SEC: 136,
    MAX_MOVES: 128,
    MIN_STD_SCORE: 5600,
    PROBABILITY: 0.75,
    MESSAGES: [
      '🌟 行云流水！大师级速通表现！',
      '🏆 精准犀利！堪称经典牌局教科书！',
      '⚡ 节奏惊艳！高分速胜无人能挡！',
    ],
  },

  // 8 Built-in Club Baize Themes + Light/Custom Photo Polarity-Flip Mode (Spec 3.4)
  TABLE_THEMES: [
    {
      id: 'club_green',
      name: '经典俱乐部绿',
      subtitle: 'Club Baize · Shader 暗角',
      mode: 'shader',
      shaderBaseHex: '#0BFF00',
      centerTargetRgb: [11, 107, 30],   // #0B6B1E (CR 6.38:1 vs #FBF9F6)
      edgeTargetRgb: [4, 34, 11],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)', // #00000040
      polarityFlip: false,
      unlockType: 'free',
      unlockLevel: 1,
    },
    {
      id: 'pure_green_a',
      name: '高对比纯绿 A',
      subtitle: '无 Shader 安全变体 #008100',
      mode: 'solid',
      solidHex: '#008100',
      dailyOverlay: 'rgba(0, 0, 0, 0.125)', // #00000020
      polarityFlip: false,
      unlockType: 'free',
      unlockLevel: 1,
    },
    {
      id: 'pure_green_b',
      name: '高对比纯绿 B',
      subtitle: '无 Shader 安全变体 #1D8C48',
      mode: 'solid',
      solidHex: '#1D8C48',
      dailyOverlay: 'rgba(0, 0, 0, 0.125)', // #00000020
      polarityFlip: false,
      unlockType: 'free',
      unlockLevel: 1,
    },
    {
      id: 'club_burgundy',
      name: '经典酒红',
      subtitle: 'Club Burgundy · #FF240B 调制',
      mode: 'shader',
      shaderBaseHex: '#FF240B',
      centerTargetRgb: [108, 18, 12],
      edgeTargetRgb: [36, 5, 4],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: false,
      unlockType: 'level_or_rv',
      unlockLevel: 2,
    },
    {
      id: 'club_deep_blue',
      name: '深海蓝',
      subtitle: 'Club Deep Blue · #064EFF 调制',
      mode: 'shader',
      shaderBaseHex: '#064EFF',
      centerTargetRgb: [10, 44, 118],
      edgeTargetRgb: [4, 15, 46],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: false,
      unlockType: 'level_or_rv',
      unlockLevel: 3,
    },
    {
      id: 'club_jade',
      name: '青碧玉绿',
      subtitle: 'Club Peacock Jade · #00FFD5 调制',
      mode: 'shader',
      shaderBaseHex: '#00FFD5',
      centerTargetRgb: [8, 92, 82],
      edgeTargetRgb: [3, 32, 30],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: false,
      unlockType: 'level_or_rv',
      unlockLevel: 4,
    },
    {
      id: 'club_purple',
      name: '皇家紫',
      subtitle: 'Club Royal Plum · #CF26FF 调制',
      mode: 'shader',
      shaderBaseHex: '#CF26FF',
      centerTargetRgb: [78, 16, 102],
      edgeTargetRgb: [28, 5, 40],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: false,
      unlockType: 'level_or_rv',
      unlockLevel: 5,
    },
    {
      id: 'club_sky',
      name: '天际浅蓝',
      subtitle: 'Club Cobalt Sky · #38D6FF 调制',
      mode: 'shader',
      shaderBaseHex: '#38D6FF',
      centerTargetRgb: [20, 74, 108],
      edgeTargetRgb: [7, 28, 46],
      noiseAlpha: 0.075,
      vignetteTransparency: 0.95,
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: false,
      unlockType: 'level_or_rv',
      unlockLevel: 6,
    },
    {
      id: 'light_paper_custom',
      name: '浅色羊皮纸 / 自定义相册',
      subtitle: '极性翻转 · 顶底 35% 黑透护航',
      mode: 'light_custom',
      solidHex: '#D8CEBC',
      dailyOverlay: 'rgba(0, 0, 0, 0.25)',
      polarityFlip: true,
      unlockType: 'rv',
      unlockLevel: 1,
    },
  ],

  // 7 Card Backs (All exact 320x456 = 1:1.425 with #FBF9F6 ivory border; 100% IAA unlock)
  CARD_BACKS: [
    { id: 'club_blue', name: '标准俱乐部蓝', subtitle: '#6489A7 默认蓝牌背', src: 'assets/backs/back_club_blue.webp', unlockType: 'free', unlockLevel: 1 },
    { id: 'deep_navy', name: '深蓝典藏纹', subtitle: '#1E558E 经典深蓝', src: 'assets/backs/back_deep_navy.webp', unlockType: 'free', unlockLevel: 1 },
    { id: 'royal_emerald', name: '翡翠俱乐部', subtitle: '翠绿织纹纹章', src: 'assets/backs/back_royal_emerald.webp', unlockType: 'free', unlockLevel: 1 },
    { id: 'crimson_classic', name: '绯红鎏金纹', subtitle: 'Lv.2 或激励解锁', src: 'assets/backs/back_crimson_classic.webp', unlockType: 'level_or_rv', unlockLevel: 2 },
    { id: 'cute_corgi', name: '萌宠暖心柯基', subtitle: '激励视频免费解锁', src: 'assets/backs/back_cute_corgi.webp', unlockType: 'rv', unlockLevel: 1 },
    { id: 'botanical_fern', name: '森语金蕨', subtitle: 'Lv.3 或激励解锁', src: 'assets/backs/back_botanical_fern.webp', unlockType: 'level_or_rv', unlockLevel: 3 },
    { id: 'starry_royal', name: '星穹月冕', subtitle: '日挑奖杯或激励解锁', src: 'assets/backs/back_starry_royal.webp', unlockType: 'rv', unlockLevel: 1 },
  ],

  // Standard & XLarge Dual Card Faces
  CARD_FACES: [
    { id: 'standard', name: '标准经典版', subtitle: 'Standard · 均衡典雅' },
    { id: 'xlarge', name: '大字护眼版 (XLarge)', subtitle: '超大号左右分列 · 18张极限零遮挡' },
  ],

  COURT_ART: {
    red_11: 'assets/court/court_red_j.webp',
    red_12: 'assets/court/court_red_q.webp',
    red_13: 'assets/court/court_red_k.webp',
    black_11: 'assets/court/court_black_j.webp',
    black_12: 'assets/court/court_black_q.webp',
    black_13: 'assets/court/court_black_k.webp',
  },

  // Daily Challenge Monthly 4-Tier Crown Trophies (3 / 10 / 20 / 31 days; IAA rewards: XP & Wand!)
  DAILY_TROPHIES: [
    { tier: 1, days: 3, name: '启程奖牌', xpBonus: 150, wandBonus: 1, icon: 'assets/trophies/trophy_tier1_starter.png' },
    { tier: 2, days: 10, name: '青铜奖牌', xpBonus: 300, wandBonus: 1, icon: 'assets/trophies/trophy_tier2_bronze.png' },
    { tier: 3, days: 20, name: '白银奖牌', xpBonus: 500, wandBonus: 2, icon: 'assets/trophies/trophy_tier3_silver.png' },
    { tier: 4, days: 31, name: '黄金全勤奖牌', xpBonus: 1000, wandBonus: 3, icon: 'assets/trophies/trophy_tier4_gold.png' },
  ],

  // Puzzle Collection Event (3 Acts, 100% IAA — zero coins, unlock by game pieces & RV double)
  PUZZLE_ACTS: [
    { act: 1, title: '第一幕 · 晨光花语小屋', grid: 3, totalPieces: 9, rewardLabel: '解锁星穹牌背 +300 XP', art: 'assets/puzzles/puzzle_act1.webp', mosaic: 'assets/puzzles/puzzle_act1_mosaic.webp' },
    { act: 2, title: '第二幕 · 落日蔚蓝港湾', grid: 6, totalPieces: 36, rewardLabel: '+600 XP + 魔棒 ×2', art: 'assets/puzzles/puzzle_act2.webp', mosaic: 'assets/puzzles/puzzle_act2_mosaic.webp' },
    { act: 3, title: '第三幕 · 极光星湖秘境', grid: 8, totalPieces: 64, rewardLabel: '+1,200 XP + 魔棒 ×4', art: 'assets/puzzles/puzzle_act3.webp', mosaic: 'assets/puzzles/puzzle_act3_mosaic.webp' },
  ],

  // User XP Curve (Spec 4.3: +100 XP base per win, Lv.2=280, Lv.3=420 ... Lv.50=1480, Lv.100=1500)
  XP: {
    BASE_WIN_XP: 100,
    FIRST_TRY_FLAGS: [
      { minStreak: 1, label: '首通旗帜 ×1.0', mult: 1.0, color: '#3EB81F' },
      { minStreak: 2, label: '2连首通 ×1.2', mult: 1.2, color: '#1877D4' },
      { minStreak: 3, label: '3连首通 ×1.5', mult: 1.5, color: '#9333EA' },
      { minStreak: 5, label: '5连王者 ×2.0', mult: 2.0, color: '#F28E1F' },
    ],
    getXpRequiredForNextLevel(level) {
      // Exact Spec 4.3 anchor points: Lv1->2: 280, Lv2->3: 420, smoothly climbing to Lv50: 1480, Lv100: 1500
      if (level <= 1) return 280;
      if (level === 2) return 420;
      if (level < 50) return Math.round(420 + ((level - 2) / 48) * (1480 - 420));
      if (level < 100) return Math.round(1480 + ((level - 50) / 50) * 20);
      return Math.min(2000, 1500 + Math.floor((level - 100) * 0.45));
    },
  },

  // 100% IAA Pure Ad Architecture (Spec 7.2 & 8.2 — ZERO IAP!)
  IAA: {
    BANNER_PREFETCH_DELAY_SEC: 10,
    INTERSTITIAL_PREFETCH_DELAY_SEC: 120,
    BANNER_SMALL_DESIGN_PX: 70,
    BANNER_LARGE_DESIGN_PX: 140,
    DEFAULT_COOLDOWN_TUPLE: {
      newbieGraceGames: 2,       // 新手免广告期 (局数)
      transitionGames: 5,        // 过渡局数
      transitionCooldownSec: 90, // 过渡期冷却秒数
      steadyCooldownSec: 60,     // 稳态冷却秒数
    },
    INTERSTITIAL_PLACEMENTS: [
      'cold_app_open', 'resume_foreground', 'game_new', 'game_continue',
      'game_replay', 'mid_game_break', 'victory_settlement',
      'powerup_shuffle', 'powerup_undo', 'powerup_hint',
    ],
    REWARDED_PLACEMENTS: [
      { id: 'rv_magic_wand', name: '魔棒补给 (+1)' },
      { id: 'rv_shuffle_boost', name: '助推洗牌补给' },
      { id: 'rv_xp_booster', name: 'XP 经验翻倍加速' },
      { id: 'rv_puzzle_double', name: '拼图碎片翻倍' },
      { id: 'rv_deadlock_rescue', name: '死局魔棒强解救援' },
      { id: 'rv_daily_makeup', name: '每日挑战补签' },
      { id: 'rv_theme_unlock', name: '桌面/牌背外观解锁' },
      { id: 'rv_hint_extra', name: '智能提示扩展' },
      { id: 'rv_undo_extra', name: '撤回扩展' },
      { id: 'rv_expand_tool', name: '牌堆展开工具' },
      { id: 'rv_exit_retain', name: '重开挽留奖励' },
    ],
  },
};
