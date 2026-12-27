import { ITEM_IDS } from "../data/items.ts";
import { tryGiveItem } from "./bankAndEvents.ts";
import { emit } from "./events.ts";
import { pickOne } from "./rng.ts";
import type { GameEvent, GameState } from "./types.ts";

const CHEAT_ALIASES: Record<string, string> = {
  KUIHUA: "KUIHUA",
  葵花宝典: "KUIHUA",
  SHOWMETHEGOLD: "SHOWMETHEGOLD",
  富可敌国: "SHOWMETHEGOLD",
  SHENXING: "SHENXING",
  神行百变: "SHENXING",
  WULIN: "WULIN",
  神功大成: "WULIN",
  DEBUGWIN: "DEBUGWIN",
};

// Normalize a typed cheat code
export function normalizeCheat(code: string): string | null {
  const trimmed = code.trim();
  return CHEAT_ALIASES[trimmed] ?? CHEAT_ALIASES[trimmed.toUpperCase()] ?? null;
}

// Apply a match cheat for the acting player. KUIHUA only unlocks the hidden hero.
export function applyCheat(state: GameState, code: string, playerId: number, events: GameEvent[]): string | null {
  const key = normalizeCheat(code);
  if (!key) return "没有这句秘籍。";
  const player = state.players[playerId] ?? state.players[state.currentPlayer];
  if (!player) return "没有可作用的侠客。";

  if (key === "KUIHUA") {
    state.dongfangUnlocked = true;
    emit(state, events, "cheat_unlock", "葵花宝典现世，东方不败可以出山。", { playerId: player.id });
    return null;
  }
  if (key === "SHOWMETHEGOLD") {
    player.cash += 10000;
    emit(state, events, "cheat_unlock", player.name + " 富可敌国，获得 10,000 两。", { playerId: player.id, amount: 10000 });
    return null;
  }
  if (key === "SHENXING") {
    for (let i = 0; i < 3; i++) tryGiveItem(player, "control_dice");
    emit(state, events, "cheat_unlock", player.name + " 神行百变，获得控步骰。", { playerId: player.id, itemId: "control_dice" });
    return null;
  }
  if (key === "WULIN") {
    for (let i = 0; i < 4; i++) tryGiveItem(player, pickOne(state, ITEM_IDS));
    emit(state, events, "cheat_unlock", player.name + " 神功大成，行囊鼓了起来。", { playerId: player.id });
    return null;
  }
  if (key === "DEBUGWIN") {
    for (const rival of state.players) {
      if (rival.id === player.id) continue;
      rival.cash = 500;
      rival.bank = 0;
    }
    emit(state, events, "cheat_unlock", "DEBUGWIN：对手只剩 500 两现金。", { playerId: player.id });
    return null;
  }
  return "没有这句秘籍。";
}
