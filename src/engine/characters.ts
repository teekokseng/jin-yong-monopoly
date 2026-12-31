import { districtNodes, nodeById } from "../data/mapV2.ts";
import { COIN_VALUE, rentGrowth } from "./calendar.ts";
import { silver } from "./events.ts";
import type { GameState, PlayerState, PropertyState } from "./types.ts";

const BASE_RENT = 0.2;
const RENT_MULT = [0, 1, 2, 4, 7];
const UPGRADE_RATE = [0, 0.4, 0.6, 0.85, 1.1, 1.5];

// Property record for a node, if the node is buyable
export function propertyAt(state: GameState, nodeId: string): PropertyState | null {
  return state.properties.find((prop) => prop.nodeId === nodeId) ?? null;
}

// Land list price plus money spent raising the buildings
export function landWorth(state: GameState, player: PlayerState): { land: number; buildings: number } {
  let land = 0;
  let buildings = 0;
  for (const prop of state.properties) {
    if (prop.owner !== player.id) continue;
    const base = nodeById(prop.nodeId).basePrice ?? 0;
    land += base;
    buildings += Math.max(0, prop.invested - buyCost(player, base));
  }
  return { land, buildings };
}

// 现银 plus 钱庄 deposits plus land price plus building value
export function netWorth(state: GameState, player: PlayerState): number {
  const lots = landWorth(state, player);
  return player.cash + player.bank + lots.land + lots.buildings;
}

// Strict last place by net worth, then lowest cash
export function isLastPlace(state: GameState, player: PlayerState): boolean {
  const living = state.players.filter((entry) => entry.alive);
  if (living.length <= 1) return false;
  const mine = netWorth(state, player);
  for (const other of living) {
    if (other.id === player.id) continue;
    const theirs = netWorth(state, other);
    if (theirs < mine) return false;
    if (theirs === mine && other.cash < player.cash) return false;
  }
  return living.some((other) => other.id !== player.id && (netWorth(state, other) > mine || (netWorth(state, other) === mine && other.cash > player.cash)));
}

// Buy price after 郭靖's discount
export function buyCost(player: PlayerState, basePrice: number): number {
  const raw = player.heroId === "guojing" ? basePrice * 0.8 : basePrice;
  return silver(raw);
}

// Upgrade price for the next level after 郭靖's discount
export function upgradeCost(player: PlayerState, basePrice: number, nextLevel: number): number {
  const rate = UPGRADE_RATE[nextLevel] ?? 1.5;
  const raw = player.heroId === "guojing" ? basePrice * rate * 0.8 : basePrice * rate;
  return silver(raw);
}

// Shop price for one hero: 黄蓉 haggles, then copper coins cover what they can
export function shopQuote(player: PlayerState, listPrice: number): { price: number; coins: number; silver: number } {
  const price = silver(player.heroId === "huangrong" ? listPrice * 0.75 : listPrice);
  const coins = Math.min(player.coins ?? 0, Math.floor(price / COIN_VALUE));
  return { price, coins, silver: price - coins * COIN_VALUE };
}

// Bank interest rate for a hero
export function interestRate(player: PlayerState): number {
  return player.heroId === "zhangwuji" ? 0.15 : 0.1;
}

// True when this owner holds every property in the district
export function ownsDistrict(state: GameState, ownerId: number, nodeId: string): boolean {
  const node = nodeById(nodeId);
  if (!node.district) return false;
  return districtNodes(node.district).every((id) => propertyAt(state, id)?.owner === ownerId);
}

// Toll owed when landing on a rival property
export function computeToll(state: GameState, lander: PlayerState, prop: PropertyState): number {
  const node = nodeById(prop.nodeId);
  const base = node.basePrice ?? 0;
  const owner = state.players[prop.owner ?? -1];
  if (!owner) return 0;
  let toll = base * BASE_RENT * (RENT_MULT[prop.level] ?? 0);
  if (ownsDistrict(state, owner.id, prop.nodeId)) toll *= 1.5;
  if (owner.heroId === "huangrong") toll *= 1.6;
  if (owner.heroId === "dongfang" && prop.level >= 4) toll *= 1.35;
  if (lander.heroId === "linghuchong") toll *= 0.5;
  toll *= rentGrowth(state);
  return silver(toll);
}

// Pull cash, then bank, then liquidate land until the bill is paid
export function chargePlayer(state: GameState, player: PlayerState, amount: number): number {
  let due = silver(Math.max(0, amount));
  if (due <= 0) return 0;
  const fromCash = Math.min(player.cash, due);
  player.cash -= fromCash;
  due -= fromCash;
  if (due > 0 && player.bank > 0) {
    const fromBank = Math.min(player.bank, due);
    player.bank -= fromBank;
    due -= fromBank;
  }
  if (due > 0) {
    const owned = state.properties.filter((prop) => prop.owner === player.id).sort((a, b) => a.invested - b.invested);
    for (const prop of owned) {
      if (due <= 0) break;
      const refund = silver(prop.invested * 0.5);
      player.cash += refund;
      prop.owner = null;
      prop.level = 0;
      prop.invested = 0;
      const pay = Math.min(player.cash, due);
      player.cash -= pay;
      due -= pay;
    }
  }
  player.cash = Math.max(0, silver(player.cash));
  player.bank = Math.max(0, silver(player.bank));
  return silver(amount - due);
}

// Credit silver and keep the purse finite
export function creditPlayer(player: PlayerState, amount: number): void {
  player.cash = Math.max(0, silver(player.cash + amount));
}

// Attack and valley losses scale for 韦小宝
export function scaledLoss(player: PlayerState, amount: number): number {
  return silver(player.heroId === "weixiaobao" ? amount * 1.5 : amount);
}

// Trap fines scale for 黄蓉
export function trapFine(player: PlayerState, amount: number): number {
  let fine = amount;
  if (player.heroId === "huangrong") fine *= 1.2;
  if (player.heroId === "weixiaobao") fine *= 1.5;
  return silver(fine);
}

// Early rounds keep valley fines from wiping a hero's pocket cash
export function earlyValleyFine(round: number, player: PlayerState, amount: number): number {
  const fine = trapFine(player, amount);
  if (round > 3) return fine;
  const share = silver(player.cash * 0.35);
  return Math.min(fine, 150, Math.max(0, share));
}
