import { nextInt } from "./rng.ts";
import type { GameState, MiniGameId, PlayerState } from "./types.ts";

export const MINI_GAMES: MiniGameId[] = ["catch_gold", "flag_reflex", "qinggong_sprint"];

export const MINI_PAYOUTS = [600, 350, 200, 80];

// Pick one of the three arcade games from the match RNG
export function pickMiniGame(state: GameState): MiniGameId {
  return MINI_GAMES[nextInt(state, 0, MINI_GAMES.length - 1)]!;
}

// Deterministic headless score for one hero in a mini-game
export function headlessScore(state: GameState, player: PlayerState, gameId: MiniGameId): number {
  const base = nextInt(state, 40, 120);
  const perk = player.heroId === "weixiaobao" ? 18 : player.heroId === "yangguo" ? 12 : 0;
  const flavor = gameId === "catch_gold" ? 8 : gameId === "flag_reflex" ? 4 : 6;
  return base + perk + flavor + player.id;
}

// Rank living players by score, then seat order
export function rankByScore(players: PlayerState[], scores: number[]): string[] {
  return players
    .map((player, index) => ({ id: String(player.id), score: scores[index] ?? 0, seat: player.id }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat)
    .map((row) => row.id);
}

// Headless rankings used by AI sims and verify
export function resolveMiniGame(state: GameState, gameId: MiniGameId): string[] {
  const living = state.players.filter((player) => player.alive);
  const scores = living.map((player) => headlessScore(state, player, gameId));
  return rankByScore(living, scores);
}

// Scale a podium payout by 韦小宝 and 杨过 perks
export function scaledPayout(player: PlayerState, rank: number): number {
  const base = MINI_PAYOUTS[rank] ?? 80;
  if (player.heroId === "weixiaobao") return Math.round(base * 1.3);
  if (player.heroId === "yangguo") return Math.round(base * 1.2);
  return base;
}
