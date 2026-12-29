// 奇遇 chest pick lock and labels. Pure data, no DOM.

export const CHEST_LABELS = ["甲", "乙", "丙"] as const;
export const CHEST_REVEAL_MS = 1200;
export const CHEST_OPEN_MS = 650;

export interface ChestPick {
  index: 0 | 1 | 2 | null;
  locked: boolean;
}

// Fresh chest choice with every lid closed
export function makeChestPick(): ChestPick {
  return { index: null, locked: false };
}

// First tap locks the pick; later taps are ignored
export function pickChest(pick: ChestPick, index: 0 | 1 | 2): ChestPick {
  if (pick.locked) return pick;
  return { index, locked: true };
}

// Prompt while a chest is opening
export function chestOpenPrompt(index: 0 | 1 | 2): string {
  return "打开了「" + CHEST_LABELS[index] + "」宝箱…";
}

// Accessible name for one chest
export function chestAriaLabel(index: 0 | 1 | 2): string {
  return "宝箱" + CHEST_LABELS[index];
}
