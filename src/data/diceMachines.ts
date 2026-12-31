// ============================================================================
//  骰子机台设置 / DICE MACHINE SETTINGS
//  Everything about how hard and how generous the machines are lives here.
//  Change a number, save, then run `npm run build` (or keep `npm run dev` open).
//  `node scripts/verify-machines.mjs` checks the numbers and prints the odds.
// ============================================================================

export const DICE_MACHINES = {
  // --- 江湖转盘: shoot a ball into a spinning wheel ---------------------------
  wheel: {
    // How often it appears. Only the share matters: 50 and 50 is half each, 0 switches it off
    chance: 50,
    // Wheel speed. 1.4 easy, 1.8 hard, 2.2 very hard
    speed: 1.8,
  },

  // --- パチスロ: stop three reels so they add up to the goal -------------------
  pachislot: {
    chance: 50,
    // Reel speed in symbols a second. 4.5 easy, 6.5 hard, 9.5 very hard
    speed: 6.5,
    // Help on the last reel, in milliseconds: it slides on to the wanted symbol
    // when that is this close. 0 is no help, 60 is friendly, 120 is very easy
    helpMs: 0,
  },

  // --- 瞄准条: the plain bar, 1 to 6 steps ------------------------------------
  // Always used when a throw is short (恶人谷, 侠客岛, 杨过 every 4th turn)
  bar: {
    chance: 0,
    // Seconds the needle takes to cross one number. Smaller is harder
    secondsPerNumber: 0.25,
  },

  // --- Prizes, in silver -----------------------------------------------------
  prizes: {
    // Landing exactly on the chosen goal, on either machine
    goal: 60,
    // Wheel: the 金 slot, the 滑 slot (taken away), each gong, and how many gongs pay
    wheelGold: 150,
    wheelSlip: 60,
    gong: 10,
    gongMax: 5,
    // Reels: three of one number, three 宝, and each single 宝
    threeSame: 100,
    threeTreasure: 150,
    treasure: 20,
  },

  // --- 彩池: one jackpot shared by everybody ----------------------------------
  jackpot: {
    start: 300,
    // Added on every spin, by people and computers
    perSpin: 15,
    // What is left after somebody wins it
    afterWin: 100,
    max: 1500,
  },

  // --- 内力: four lights; when full, the next spin is easier -------------------
  power: {
    full: 4,
    onGoal: 2,
    // A miss on the reels, or a gong on the wheel
    otherwise: 1,
    // Reel speed on a power spin. 0.5 is half speed
    reelSpeed: 0.5,
    // Balls on a power shot
    balls: 3,
  },

  // --- Computer players -------------------------------------------------------
  computer: {
    // Share of spins that land on their goal, 0 to 1
    hitRate: 0.42,
    // Share of spins that win the jackpot
    jackpotRate: 0.006,
  },
};

// Slots round the wheel, clockwise. Every number from 1 to 12 must be there
export const WHEEL_SLOTS = ["12", "滑", "3", "8", "停", "金", "1", "6", "×2", "2", "11", "宝", "5", "9", "4", "再", "7", "2", "10", "4"];

// Symbols on the three reels, bottom to top. All three need the same length and the numbers 1 to 4
export const REEL_STRIPS = [
  ["1", "3", "七", "2", "4", "1", "宝", "3", "2", "1", "七", "4", "2", "宝"],
  ["2", "宝", "4", "1", "3", "七", "2", "1", "4", "3", "宝", "1", "七", "2"],
  ["3", "1", "2", "七", "4", "2", "宝", "1", "3", "4", "2", "七", "1", "宝"],
];
