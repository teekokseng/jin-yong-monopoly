// Title-screen hero assignment. Pure data, no DOM.

import type { HeroId } from "../engine/types.ts";

export interface SeatPick {
  heroId: HeroId;
  isAI: boolean;
}

// Seat index that already holds this hero, or -1 when it is free
export function holderSeat(seats: SeatPick[], heroId: HeroId, exceptSeat = -1): number {
  return seats.findIndex((seat, index) => index !== exceptSeat && seat.heroId === heroId);
}

// Assign a free hero to the edited seat; a taken hero leaves the seats unchanged
export function assignHero(seats: SeatPick[], seatIndex: number, heroId: HeroId): SeatPick[] {
  if (holderSeat(seats, heroId, seatIndex) >= 0) return seats.map((seat) => ({ ...seat }));
  return seats.map((seat, index) => (index === seatIndex ? { ...seat, heroId } : { ...seat }));
}

// Swap the edited seat with the seat that currently holds the centred hero
export function swapHero(seats: SeatPick[], seatIndex: number, heroId: HeroId): SeatPick[] {
  const other = holderSeat(seats, heroId, seatIndex);
  if (other < 0) return assignHero(seats, seatIndex, heroId);
  const next = seats.map((seat) => ({ ...seat }));
  const mine = next[seatIndex]!.heroId;
  next[seatIndex]!.heroId = heroId;
  next[other]!.heroId = mine;
  return next;
}

// Start button copy names the hero this seat will actually play
export function startGameLabel(heroName: string): string {
  return "开始游戏 · " + heroName;
}

// Seal on a card another seat already holds
export function takenSealLabel(seatIndex: number, isAI: boolean): string {
  return seatIndex + 1 + "席 " + (isAI ? "电脑" : "玩家");
}

// Seal on the edited seat's chosen hero
export function mineSealLabel(seatIndex: number, humanSeat: boolean): string {
  return humanSeat && seatIndex === 0 ? "你的侠客" : seatIndex + 1 + "席 侠客";
}

// Summary chip above the title buttons
export function selectionSummary(heroName: string, seatIndex: number): string {
  if (seatIndex === 0) return "你的侠客：" + heroName + " · 1席";
  return "正在为 " + (seatIndex + 1) + "席 选侠客 · " + heroName;
}
