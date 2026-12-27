import { minigameBonus } from "./characters.ts";
import { tryGiveItem } from "./bankAndEvents.ts";
import { emit, silver } from "./events.ts";
import { nextInt, pickOne } from "./rng.ts";
import { ITEM_IDS } from "../data/items.ts";
import type { GameEvent, GameState, LudingBet, PlayerState, PulseGrade } from "./types.ts";

export interface LingboResult {
  payout: number;
  hits: number;
  bonusItem: boolean;
}

// Score the five-pulse 凌波点穴 bar
export function scoreLingbo(pulses: PulseGrade[]): LingboResult {
  let payout = 0;
  let hits = 0;
  for (const pulse of pulses) {
    if (pulse === "gold") {
      payout += 500;
      hits += 1;
    } else if (pulse === "green") {
      payout += 250;
      hits += 1;
    }
  }
  return { payout, hits, bonusItem: hits === 5 };
}

// Pay out 凌波点穴, with hero fortune bonuses
export function resolveLingbo(state: GameState, player: PlayerState, pulses: PulseGrade[], events: GameEvent[]): LingboResult {
  const clean = pulses.slice(0, 5);
  while (clean.length < 5) clean.push("miss");
  const scored = scoreLingbo(clean);
  const payout = silver(scored.payout * minigameBonus(player));
  player.cash += payout;
  let bonusItem = false;
  if (scored.bonusItem) bonusItem = tryGiveItem(player, pickOne(state, ITEM_IDS));
  player.expression = scored.hits >= 3 ? "happy" : "shocked";
  player.banter = scored.hits >= 3 ? "气海冲关，漂亮！" : "气息乱了……";
  emit(state, events, scored.hits >= 3 ? "minigame_win" : "minigame_lose", player.name + " 凌波点穴获得 " + payout + " 两" + (bonusItem ? "，并得秘籍一本" : "") + "。", {
    playerId: player.id,
    amount: payout,
  });
  return { payout, hits: scored.hits, bonusItem };
}

export interface LudingResult {
  dice: [number, number, number];
  win: boolean;
  delta: number;
}

// Classify three dice as 豹子, 大, or 小
export function ludingOutcome(dice: [number, number, number]): "triple" | "big" | "small" {
  if (dice[0] === dice[1] && dice[1] === dice[2]) return "triple";
  const sum = dice[0] + dice[1] + dice[2];
  return sum >= 11 ? "big" : "small";
}

// Resolve 鹿鼎骰盅. Stake is taken first; a win returns stake times the odds.
export function resolveLuding(
  state: GameState,
  player: PlayerState,
  stake: number,
  bet: LudingBet,
  events: GameEvent[],
): LudingResult | string {
  const allowed = [0, 500, 1000, 2000];
  if (!allowed.includes(stake)) return "押注只能是 500、1,000 或 2,000 两。";
  if (stake === 0) {
    emit(state, events, "minigame_lose", player.name + " 囊中羞涩，这局只看不押。", { playerId: player.id, amount: 0 });
    return { dice: [1, 1, 1], win: false, delta: 0 };
  }
  if (player.cash < stake) return "现金不足，无法押宝。";
  player.cash -= stake;
  const dice: [number, number, number] = [nextInt(state, 1, 6), nextInt(state, 1, 6), nextInt(state, 1, 6)];
  const outcome = ludingOutcome(dice);
  const win = outcome === bet;
  const odds = bet === "triple" ? 6 : 2;
  let delta = -stake;
  if (win) {
    const payout = silver(stake * odds * minigameBonus(player));
    player.cash += payout;
    delta = payout - stake;
  }
  player.expression = win ? "happy" : "shocked";
  player.banter = win ? "小宝我赌运一向很好。" : "这盅骰子不讲武德。";
  emit(
    state,
    events,
    win ? "minigame_win" : "minigame_lose",
    player.name + " 押" + (bet === "big" ? "大" : bet === "small" ? "小" : "豹子") + "，开出 " + dice.join("-") + (win ? "，赢了。" : "，输了。"),
    { playerId: player.id, amount: delta },
  );
  return { dice, win, delta };
}

// Deterministic AI pulses for 凌波点穴
export function aiLingboPulses(state: GameState): PulseGrade[] {
  const pulses: PulseGrade[] = [];
  for (let i = 0; i < 5; i++) {
    const roll = nextInt(state, 1, 10);
    pulses.push(roll >= 8 ? "gold" : roll >= 4 ? "green" : "miss");
  }
  return pulses;
}
