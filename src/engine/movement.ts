import { applyDrunkStumble, applyLandQuirks, applyRollDebuffs, diceMax, settleStart, stealIfCrowded } from "./characters.ts";
import { springPoison } from "./bankAndEvents.ts";
import { emit } from "./events.ts";
import { nextInt } from "./rng.ts";
import type { GameEvent, GameState, PlayerState } from "./types.ts";

export interface RollOutcome {
  dice: number[];
  total: number;
  steps: number;
}

// Roll this player's dice, honoring forced faces, shoes, skills, and poison caps
export function rollForPlayer(state: GameState, player: PlayerState, events: GameEvent[]): RollOutcome {
  const faces: number[] = [];
  const max = diceMax(player);
  const twoDice = player.shoesArmed || player.doubleDiceArmed;

  if (player.controlArmed !== null) {
    faces.push(player.controlArmed);
    player.controlArmed = null;
  } else if (player.nextRollForced !== null) {
    faces.push(player.nextRollForced);
    player.nextRollForced = null;
  } else if (twoDice) {
    faces.push(nextInt(state, 1, 6), nextInt(state, 1, 6));
  } else {
    faces.push(nextInt(state, 1, max));
  }

  player.shoesArmed = false;
  player.doubleDiceArmed = false;

  const total = faces.reduce((sum, n) => sum + n, 0);
  state.lastDice = faces.slice();
  emit(state, events, "dice_roll", player.name + " 掷出 " + faces.join("+") + "。", { playerId: player.id, amount: total });

  let steps = applyRollDebuffs(state, player, total, events);
  if (player.bonusSteps > 0) {
    steps += player.bonusSteps;
    emit(state, events, "bonus_steps", player.name + " 额外前进 " + player.bonusSteps + " 步。", { playerId: player.id });
    player.bonusSteps = 0;
  }
  state.lastSteps = steps;
  return { dice: faces, total, steps };
}

// Walk step by step, paying Start and letting 韦小宝 steal along the way
export function walkPlayer(state: GameState, player: PlayerState, steps: number, events: GameEvent[]): void {
  const dir = steps >= 0 ? 1 : -1;
  const count = Math.abs(steps);
  for (let i = 0; i < count; i++) {
    player.position = (player.position + dir + 28) % 28;
    emit(state, events, "step_hop", player.name + " 走到 " + player.position + "。", { playerId: player.id, tile: player.position });
    if (player.position === 0 && dir > 0) settleStart(state, player, events);
    stealIfCrowded(state, player, player.position, events);
  }
}

// Finish movement: drunk stumble, poison, then landing quirks
export function finishMove(state: GameState, player: PlayerState, rolled: number, events: GameEvent[]): void {
  const stumble = applyDrunkStumble(state, player, rolled, events);
  if (stumble !== 0) {
    player.position = (player.position + stumble + 28) % 28;
    if (player.position === 0 && stumble > 0) settleStart(state, player, events);
    stealIfCrowded(state, player, player.position, events);
  }
  springPoison(state, player, events);
  applyLandQuirks(state, player, events);
}
