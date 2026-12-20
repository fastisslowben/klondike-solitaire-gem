/**
 * Global configuration, theme catalog, progression curves, and monetization rules
 * for Classic Klondike Solitaire (100% original & de-identified).
 */
window.SolitaireApp = window.SolitaireApp || {};

window.SolitaireApp.CONFIG = {
  APP_TITLE: 'Classic Klondike Solitaire',
  STORAGE_KEY: 'klondike_solitaire_v1_state',
  SNAPSHOT_KEY: 'klondike_solitaire_v1_snapshot',

  // Interaction & animation constants from Dual Specifications
  TAP_MAX_DIST_PX: 3,
  TAP_MAX_TIME_MS: 350,
  MAGNETIC_SNAP_RADIUS_PX: 64,
  FLIGHT_DURATION_MS: 180,
  FLIGHT_ARC_MS: 150,
  SHAKE_DURATION_MS: 300,
  SHAKE_AMPLITUDE_PX: 8,
  SHAKE_CYCLES: 3, // 6*PI radians = 3 full sine cycles
  SHRINK_RATIO: 0.85,
  SHRINK_REBOUND_DELAY_MS: 260,
  HAPTIC_THROTTLE_MS: 80,
  CASCADE_INTERVAL_MS: 150,
  CASCADE_RESTITUTION: 0.75,
  UNDO_LOOP_THRESHOLD: 5,
  JOKER_HINT_FIRST_MOVE: 50,
  JOKER_HINT_INTERVAL: 10,
  JOKER_COIN_PRICE: 30,

  // Tablecloth Backgrounds (All calibrated: Top 18% L <= 0.14, Center CR vs #EDEDED >= 6.9:1)
  BACKGROUNDS: [
    {
      id: 'classic_green',
      name: '经典绿绒',
      subtitle: 'Classic Green Baize',
      src: 'assets/bg/bg_classic_green.webp',
      unlockType: 'free',
      cost: 0,
      topColor: '#174226',
      centerColor: '#275A33',
      bottomColor: '#083119',
      hudPolarity: 'light',
    },
    {
      id: 'midnight_indigo',
      name: '午夜深靛',
      subtitle: 'Royal Midnight Velvet',
      src: 'assets/bg/bg_midnight_indigo.webp',
      unlockType: 'free',
      cost: 0,
      topColor: '#1B1E3E',
      centerColor: '#2B2F58',
      bottomColor: '#11132B',
      hudPolarity: 'light',
    },
    {
      id: 'royal_plum',
      name: '皇家绛紫',
      subtitle: 'Imperial Plum Velvet',
      src: 'assets/bg/bg_royal_plum.webp',
      unlockType: 'coins',
      cost: 60,
      topColor: '#34073B',
      centerColor: '#480D4E',
      bottomColor: '#1B0220',
      hudPolarity: 'light',
    },
    {
      id: 'sakura_zen',
      name: '暮樱禅木',
      subtitle: 'Twilight Sakura Zen',
      src: 'assets/bg/bg_sakura_zen.webp',
      unlockType: 'ad',
      cost: 0,
      topColor: '#182C25',
      centerColor: '#243C33',
      bottomColor: '#10201B',
      hudPolarity: 'light',
      animatedPetals: true,
    },
  ],

  // Card Backs (Strict 2:3 aspect ratio)
  CARD_BACKS: [
    {
      id: 'crimson_classic',
      name: '经典绯红',
      subtitle: 'Crimson Filigree',
      src: 'assets/backs/back_crimson_classic.webp',
      unlockType: 'free',
      cost: 0,
    },
    {
      id: 'cute_corgi',
      name: '萌宠柯基',
      subtitle: 'Lucky Corgi Pup',
      src: 'assets/backs/back_cute_corgi.webp',
      unlockType: 'ad',
      cost: 0,
    },
    {
      id: 'botanical_fern',
      name: '森语蕨叶',
      subtitle: 'Botanical Fern',
      src: 'assets/backs/back_botanical_fern.webp',
      unlockType: 'coins',
      cost: 40,
    },
    {
      id: 'starry_royal',
      name: '璀璨星夜',
      subtitle: 'Celestial Royal',
      src: 'assets/backs/back_starry_royal.webp',
      unlockType: 'coins',
      cost: 80,
    },
  ],

  // Card Faces (Standard Classic & Big-Font Large-Index)
  CARD_FACES: [
    {
      id: 'classic',
      name: '标准经典',
      subtitle: 'Classic Royal Court',
      unlockType: 'free',
      cost: 0,
    },
    {
      id: 'bigfont',
      name: '大字护眼',
      subtitle: 'Big-Font Large Index',
      unlockType: 'free',
      cost: 0,
    },
  ],

  // Illustrated Court Portraits (J/Q/K Red & Black) + Purple-Gold Neon Joker
  COURT_ART: {
    red_11: 'assets/court/court_red_j.webp',
    red_12: 'assets/court/court_red_q.webp',
    red_13: 'assets/court/court_red_k.webp',
    black_11: 'assets/court/court_black_j.webp',
    black_12: 'assets/court/court_black_q.webp',
    black_13: 'assets/court/court_black_k.webp',
  },
  JOKER_ART: 'assets/joker/joker_wild.webp',
  VICTORY_BLUR_BG: 'assets/bg/victory_blur.webp',

  // 7-Color 3D Streak Gift Box Ladder (1..7 streak tiers, each with separate Lid & Base sprites)
  STREAK_BOXES: [
    { tier: 1, name: '翡翠启程盒', color: '#10B981', coins: 10, jokers: 0, lid: 'assets/gifts/gift_1_lid.png', base: 'assets/gifts/gift_1_base.png' },
    { tier: 2, name: '湛蓝顺风盒', color: '#2563EB', coins: 15, jokers: 0, lid: 'assets/gifts/gift_2_lid.png', base: 'assets/gifts/gift_2_base.png' },
    { tier: 3, name: '琥珀金辉盒', color: '#D97706', coins: 20, jokers: 0, lid: 'assets/gifts/gift_3_lid.png', base: 'assets/gifts/gift_3_base.png' },
    { tier: 4, name: '绯红荣耀盒', color: '#DC2626', coins: 25, jokers: 1, lid: 'assets/gifts/gift_4_lid.png', base: 'assets/gifts/gift_4_base.png' },
    { tier: 5, name: '紫晶秘宝盒', color: '#7C3AED', coins: 35, jokers: 1, lid: 'assets/gifts/gift_5_lid.png', base: 'assets/gifts/gift_5_base.png' },
    { tier: 6, name: '玫粉典藏盒', color: '#DB2777', coins: 45, jokers: 1, lid: 'assets/gifts/gift_6_lid.png', base: 'assets/gifts/gift_6_base.png' },
    { tier: 7, name: '星钻巅峰盒', color: '#0891B2', coins: 60, jokers: 2, lid: 'assets/gifts/gift_7_lid.png', base: 'assets/gifts/gift_7_base.png' },
  ],

  // Daily Challenge Monthly 4-Tier Crown Trophies (3 / 10 / 20 / 31 days)
  DAILY_TROPHIES: [
    { tier: 1, days: 3, name: '启程皇冠', jokers: 1, coins: 10, icon: 'assets/trophies/trophy_tier1_starter.png' },
    { tier: 2, days: 10, name: '青铜皇冠', jokers: 2, coins: 20, icon: 'assets/trophies/trophy_tier2_bronze.png' },
    { tier: 3, days: 20, name: '白银皇冠', jokers: 3, coins: 30, icon: 'assets/trophies/trophy_tier3_silver.png' },
    { tier: 4, days: 31, name: '璀璨金冠', jokers: 4, coins: 40, icon: 'assets/trophies/trophy_tier4_gold.png' },
  ],

  // Limited-Time 3-Act Jigsaw Puzzle Event (3x3 = 9, 6x6 = 36, 8x8 = 64 -> 109 total)
  PUZZLE_ACTS: [
    {
      act: 1,
      title: '第一幕 · 晨光花语小屋',
      subtitle: 'Sunlit Flower Cottage',
      grid: 3,
      totalPieces: 9,
      rewardCoins: 50,
      rewardJokers: 1,
      art: 'assets/puzzles/puzzle_act1.webp',
      mosaic: 'assets/puzzles/puzzle_act1_mosaic.webp',
    },
    {
      act: 2,
      title: '第二幕 · 落日蔚蓝港湾',
      subtitle: 'Golden Mediterranean Harbor',
      grid: 6,
      totalPieces: 36,
      rewardCoins: 120,
      rewardJokers: 2,
      art: 'assets/puzzles/puzzle_act2.webp',
      mosaic: 'assets/puzzles/puzzle_act2_mosaic.webp',
    },
    {
      act: 3,
      title: '第三幕 · 极光星湖秘境',
      subtitle: 'Aurora Alpine Sanctuary',
      grid: 8,
      totalPieces: 64,
      rewardCoins: 250,
      rewardJokers: 4,
      art: 'assets/puzzles/puzzle_act3.webp',
      mosaic: 'assets/puzzles/puzzle_act3_mosaic.webp',
    },
  ],

  // XP Level Progression Curve (Spec Section 4.4)
  LEVEL_CURVE: [
    { level: 1, starsReq: 10, baseCoins: 10 },
    { level: 2, starsReq: 20, baseCoins: 10 },
    { level: 3, starsReq: 40, baseCoins: 15 },
    { level: 4, starsReq: 60, baseCoins: 15 },
    { level: 5, starsReq: 80, baseCoins: 20 },
    { level: 6, starsReq: 100, baseCoins: 20 },
    { level: 7, starsReq: 120, baseCoins: 20 },
    { level: 8, starsReq: 140, baseCoins: 25 },
    { level: 9, starsReq: 160, baseCoins: 25 },
    { level: 10, starsReq: 180, baseCoins: 30 },
    { level: 11, starsReq: 240, baseCoins: 30 },
    { level: 12, starsReq: 300, baseCoins: 35 },
    { level: 13, starsReq: 380, baseCoins: 35 },
    { level: 14, starsReq: 450, baseCoins: 40 },
    { level: 15, starsReq: 500, baseCoins: 45 },
    { level: 20, starsReq: 750, baseCoins: 60 },
  ],

  // Level-up / Settlement Multiplier Wheel Zones (×2 / ×3 / ×5)
  WHEEL_ZONES: [
    { min: 0.00, max: 0.22, mult: 2, label: '×2', color: '#3B82F6' },
    { min: 0.22, max: 0.40, mult: 3, label: '×3', color: '#8B5CF6' },
    { min: 0.40, max: 0.60, mult: 5, label: '×5', color: '#F59E0B' },
    { min: 0.60, max: 0.78, mult: 3, label: '×3', color: '#8B5CF6' },
    { min: 0.78, max: 1.00, mult: 2, label: '×2', color: '#3B82F6' },
  ],

  // Monetization Policy Constants (Spec Section 7.1 & 7.2)
  MONETIZATION: {
    INTERSTITIAL_MIN_WINS: 3,
    INTERSTITIAL_MIN_PLAY_SEC: 600, // 10 minutes
    BANNER_MIN_WINS: 1,
    BANNER_MIN_PLAY_SEC: 300, // 5 minutes
    COOLDOWN_SEC: 60,
    REMOVE_ADS_PRICE: '$6.99',
    REWARD_COINS_AMOUNT: 40,
    REWARD_COINS_LIMIT_6H: 5,
    INTERSTITIAL_PLACEMENTS: [
      'game_new', 'game_replay', 'game_win', 'game_lose',
      'game_losereplay', 'game_nextdeal', 'game_gohome',
      'home_newplay', 'home_replay',
    ],
    REWARDED_PLACEMENTS: [
      { id: 'wheel_multiplier', name: '结算/升级倍率轮盘 (×2/×3/×5)' },
      { id: 'joker_rescue', name: '死局紫金万能卡救援' },
      { id: 'daily_makeup', name: '每日挑战历史日期补签' },
      { id: 'streak_protect', name: '7色连胜断连保护' },
      { id: 'shop_free_coins', name: '商店免费领币 (+40)' },
      { id: 'theme_unlock', name: '精选主题/卡背解锁' },
    ],
  },
};
