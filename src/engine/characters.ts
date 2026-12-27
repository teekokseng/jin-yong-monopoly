import { heroById } from "../data/characters.ts";
import { tileDef } from "../data/mapV1.ts";
import { emit, silver } from "./events.ts";
import { nextInt } from "./rng.ts";
import type { GameEvent, GameState, PlayerState } from "./types.ts";

// Interest rate collected when passing or landing on Start
export function interestRate(player: PlayerState): number {
  if (player.heroId === "zhangwuji") return 0.15;
  if (player.heroId === "weixiaobao") return 0.14;
  return 0.1;
}

// Buy price after 郭靖 discount
export function buyCost(player: PlayerState, base: number): number {
  const raw = player.heroId === "guojing" ? base * 0.8 : base;
  return silver(raw);
}

// Upgrade price after hero modifiers
export function upgradeCost(player: PlayerState, base: number, rate: number): number {
  let raw = base * rate;
  if (player.heroId === "guojing") raw *= 0.8;
  if (player.heroId === "weixiaobao") raw *= 1.15;
  return silver(raw);
}

// Shop price after 黄蓉 discount
export function shopCost(player: PlayerState, price: number): number {
  const raw = player.heroId === "huangrong" ? price * 0.75 : price;
  return silver(raw);
}

// Dice faces for this hero
export function diceMax(player: PlayerState): number {
  return player.heroId === "dongfang" ? 8 : 6;
}

// Whether 九阳护体 or a held 软猬甲 can stop poison / traps
export function hasJiuYang(player: PlayerState): boolean {
  return player.heroId === "zhangwuji";
}

// Attack silver damage, ×1.5 against 韦小宝
export function attackDamage(target: PlayerState, base: number): number {
  const raw = target.heroId === "weixiaobao" ? base * 1.5 : base;
  return silver(raw);
}

// Stun length, longer for 韦小宝
export function attackStun(target: PlayerState, base: number): number {
  if (target.heroId === "weixiaobao") return Math.ceil(base * 1.5);
  return base;
}

// Bonus multiplier for shrine and mini-game silver
export function fortuneBonus(player: PlayerState): number {
  let mul = 1;
  if (player.heroId === "yangguo") mul += 0.3;
  return mul;
}

// Mini-game silver multiplier, including 韦小宝
export function minigameBonus(player: PlayerState): number {
  let mul = fortuneBonus(player);
  if (player.heroId === "weixiaobao") mul += 0.4;
  return mul;
}

// Apply start-of-turn hero quirks. Returns true if the turn is skipped.
export function applyTurnStart(state: GameState, player: PlayerState, events: GameEvent[]): boolean {
  player.turnsTaken += 1;
  player.cannotUseItems = false;
  player.doubleDiceArmed = false;
  player.shoesArmed = false;
  player.controlArmed = null;
  if (player.rentImmuneTurns > 0) player.rentImmuneTurns -= 1;

  if (player.stunned > 0) {
    player.stunned -= 1;
    player.expression = "dizzy";
    player.banter = "头晕眼花，这回合动弹不得。";
    emit(state, events, "stun_skip", player.name + " 眩晕未醒，跳过本回合。", { playerId: player.id });
    return true;
  }

  if (player.heroId === "dongfang" && player.turnsTaken % 6 === 0) {
    player.expression = "idle";
    player.banter = "闭关绣花，今日不见客。";
    emit(state, events, "dongfang_skip", "东方不败闭关绣花，跳过行动，租金照收。", { playerId: player.id });
    return true;
  }

  if (player.heroId === "huangrong" && player.turnsTaken % 5 === 0) {
    if (player.cash >= 500) {
      player.cash -= 500;
      player.expression = "happy";
      player.banter = "叫花鸡来一只！";
      emit(state, events, "huangrong_chicken", "黄蓉花 500 两买了叫花鸡。", { playerId: player.id, amount: -500 });
    } else {
      player.hungryPenalty = true;
      player.expression = "shocked";
      player.banter = "没钱买鸡，脚步都虚了。";
      emit(state, events, "huangrong_hungry", "黄蓉买不起叫花鸡，下次少走 1 步。", { playerId: player.id });
    }
  }

  if (player.heroId === "yangguo" && player.turnsTaken % 4 === 0 && player.poisonTurns <= 0) {
    const armored = player.items.includes("soft_armor");
    if (armored) {
      player.items = player.items.filter((id) => id !== "soft_armor");
      emit(state, events, "poison_blocked", "软猬甲挡住了情花毒。", { playerId: player.id, itemId: "soft_armor" });
    } else {
      player.cash -= 600;
      player.poisonTurns = 1;
      player.expression = "dizzy";
      player.banter = "情花毒发，脚步沉重。";
      emit(state, events, "yangguo_poison", "杨过情花毒发，支付 600 两，本回合骰子最多 3 点。", {
        playerId: player.id,
        amount: -600,
      });
    }
  }

  return false;
}

// Modify a finished dice total with hero debuffs and return steps to walk
export function applyRollDebuffs(
  state: GameState,
  player: PlayerState,
  rolled: number,
  events: GameEvent[],
): number {
  let steps = rolled;

  if (player.heroId === "guojing" && rolled === 1) {
    player.cannotUseItems = true;
    player.cash -= 300;
    player.expression = "dizzy";
    player.banter = "哎呀，又发呆了。";
    emit(state, events, "guojing_daze", "郭靖掷出 1 点，发呆中被拿走 300 两。", { playerId: player.id, amount: -300 });
  }

  if (player.hungryPenalty) {
    steps = Math.max(1, steps - 1);
    player.hungryPenalty = false;
    emit(state, events, "hungry_step", player.name + " 腹中空空，少走 1 步。", { playerId: player.id });
  }

  if (player.poisonTurns > 0) {
    steps = Math.min(steps, 3);
    player.poisonTurns = 0;
    emit(state, events, "poison_cap", "情花毒未清，步数不超过 3。", { playerId: player.id });
  }

  return steps;
}

// 令狐冲 rolling a 2 pays for wine and stumbles after the walk
export function applyDrunkStumble(
  state: GameState,
  player: PlayerState,
  rolled: number,
  events: GameEvent[],
): number {
  if (player.heroId !== "linghuchong" || rolled !== 2) return 0;
  player.cash -= 300;
  const delta = nextInt(state, 0, 1) === 0 ? 1 : -1;
  player.expression = "dizzy";
  player.banter = "酒意上头，脚下打滑。";
  emit(state, events, "linghu_drunk", "令狐冲掷出 2 点，花 300 两买酒，踉跄 " + (delta > 0 ? "+1" : "-1") + " 格。", {
    playerId: player.id,
    amount: -300,
  });
  return delta;
}

// Start salary, interest, and 张无忌 donation
export function settleStart(state: GameState, player: PlayerState, events: GameEvent[]): void {
  const salary = player.heroId === "guojing" ? 2600 : 2000;
  const interest = silver(player.bank * interestRate(player));
  player.cash += salary + interest;
  player.laps += 1;
  player.expression = "happy";
  player.banter = heroById(player.heroId).banter[0]!;
  emit(state, events, "pass_start", player.name + " 经过襄阳城门，领取 " + salary + " 两" + (interest ? "，利息 " + interest + " 两" : "") + "。", {
    playerId: player.id,
    amount: salary + interest,
    tile: 0,
  });
  if (player.heroId === "zhangwuji" && player.cash > 20000) {
    const gift = silver(player.cash * 0.05);
    player.cash -= gift;
    emit(state, events, "wuji_donate", "张无忌心软，捐出 " + gift + " 两。", { playerId: player.id, amount: -gift });
  }
}

// Landing quirks that fire before the tile itself resolves
export function applyLandQuirks(state: GameState, player: PlayerState, events: GameEvent[]): void {
  const tile = state.tiles[player.position]!;
  const def = tileDef(player.position);

  if (player.heroId === "linghuchong" && def.kind === "property" && tile.level === 1) {
    player.cash += 400;
    player.expression = "happy";
    emit(state, events, "linghu_inn", "令狐冲在客栈讨到 400 两酒钱。", { playerId: player.id, amount: 400, tile: player.position });
  }

  if (player.heroId === "zhangwuji" && tile.owner !== null && tile.owner !== player.id) {
    const owner = state.players[tile.owner];
    if (owner?.alive) {
      const gift = Math.min(300, Math.max(0, player.cash));
      player.cash -= gift;
      owner.cash += gift;
      emit(state, events, "wuji_gift", "张无忌心软，赠予地主 " + gift + " 两。", { playerId: player.id, amount: -gift });
    }
  }
}

// 韦小宝 steals 400 from each rival standing on a tile he passes or lands on
export function stealIfCrowded(state: GameState, walker: PlayerState, tile: number, events: GameEvent[]): void {
  if (walker.heroId !== "weixiaobao" || !walker.alive) return;
  for (const rival of state.players) {
    if (!rival.alive || rival.id === walker.id || rival.position !== tile) continue;
    const stolen = Math.min(400, Math.max(0, rival.cash));
    if (stolen <= 0) continue;
    rival.cash -= stolen;
    walker.cash += stolen;
    walker.expression = "happy";
    walker.banter = "顺手牵羊，莫怪莫怪。";
    emit(state, events, "weixiao_steal", "韦小宝顺手牵走 " + rival.name + " " + stolen + " 两。", {
      playerId: walker.id,
      amount: stolen,
      tile,
    });
  }
}

// Toll modifiers from owner buffs, payer buffs, district monopoly, and iron shirt
export function computeToll(state: GameState, payer: PlayerState, tileIndex: number): number {
  const tile = state.tiles[tileIndex]!;
  const def = tileDef(tileIndex);
  if (def.kind !== "property" || tile.owner === null || def.price === undefined) return 0;
  const owner = state.players[tile.owner]!;
  const rate = [0.15, 0.35, 0.75, 1.3, 2.2][tile.level] ?? 0.15;
  let toll = def.price * rate;
  if (def.district && ownsDistrict(state, owner.id, def.district)) toll *= 1.5;
  if (owner.heroId === "huangrong") toll *= 1.25;
  if (owner.heroId === "dongfang" && tile.level >= 3) toll *= 1.35;
  if (tile.ironTurns > 0 && tile.ironOwner === owner.id) toll *= 1.3;
  if (payer.heroId === "linghuchong") toll *= 0.75;
  // Bankruptcy matches tighten rents after the opening so a last survivor emerges
  if (state.mode === "bankruptcy" && state.round > 18) toll *= 1 + (state.round - 18) * 0.12;
  return Math.max(0, silver(toll));
}

// True when a player owns every property in a district
export function ownsDistrict(state: GameState, playerId: number, district: string): boolean {
  const ids = state.tiles.filter((t) => tileDef(t.index).district === district);
  return ids.length === 4 && ids.every((t) => t.owner === playerId);
}

// Net worth used by quick-match scoring and AI
export function netWorth(state: GameState, player: PlayerState): number {
  let worth = player.cash + player.bank;
  for (const tile of state.tiles) {
    if (tile.owner === player.id) worth += tile.invested;
  }
  return worth;
}
