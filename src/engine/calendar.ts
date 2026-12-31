import { MAP_V2 } from "../data/mapV2.ts";
import { nextInt } from "./rng.ts";
import type { GameState } from "./types.ts";

export const DAYS_PER_WEEK = 7;
export const DAYS_PER_MONTH = 28;

// Match lengths offered on the title screen. null plays until one hero is left.
export const MATCH_LENGTHS: ReadonlyArray<{ days: number | null; label: string; note: string }> = [
  { days: 14, label: "半月", note: "14天" },
  { days: 28, label: "一月", note: "28天" },
  { days: 56, label: "两月", note: "56天" },
  { days: null, label: "无尽", note: "战到最后" },
];
export const DEFAULT_MATCH_DAYS = 28;

// One copper coin takes this much silver off a shop price
export const COIN_VALUE = 10;
const COINS_AT_START = 18;
const COINS_PER_DAY = 3;
const COINS_ON_MONDAY = 8;

// Weekly interest stops growing here so an endless match cannot run away
export const WEEKLY_INTEREST_CAP = 300;

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const DIGITS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];

export type DayKind = "payday" | "scrolls" | "build" | "contest" | "sage" | "plain";

const DAY_TITLES: Record<DayKind, string> = {
  payday: "钱庄派息",
  scrolls: "秘籍落江湖",
  build: "动土吉日",
  contest: "比武大会",
  sage: "扫地僧赠宝",
  plain: "",
};

// True when this match runs on days and weeks
export function isCalendar(state: Pick<GameState, "mode">): boolean {
  return state.mode === "calendar";
}

// Weekday index of a match day, Monday first. Day 1 is a Monday.
export function weekdayIndex(day: number): number {
  return (Math.max(1, day) - 1) % DAYS_PER_WEEK;
}

export function weekdayLabel(day: number): string {
  return WEEKDAYS[weekdayIndex(day)]!;
}

// Lunar-style day name such as 初五, 十四, or 廿八
function dayName(dayOfMonth: number): string {
  if (dayOfMonth <= 10) return "初" + DIGITS[dayOfMonth - 1];
  if (dayOfMonth < 20) return "十" + DIGITS[dayOfMonth - 11];
  if (dayOfMonth === 20) return "二十";
  return "廿" + DIGITS[dayOfMonth - 21];
}

// Month name such as 正月 or 十二月; the year simply wraps
function monthName(day: number): string {
  const index = Math.floor((day - 1) / DAYS_PER_MONTH) % 12;
  if (index === 0) return "正月";
  return (index < 10 ? DIGITS[index] : "十" + DIGITS[index - 10]) + "月";
}

export function dateLabel(day: number): string {
  return monthName(day) + dayName(((day - 1) % DAYS_PER_MONTH) + 1);
}

// What happens at dawn on this day
export function dayKind(day: number): DayKind {
  const weekday = weekdayIndex(day);
  if (weekday === 0) return day === 1 ? "plain" : "payday";
  if (weekday === 2) return "scrolls";
  if (weekday === 3) return "build";
  if (weekday === 5) return "contest";
  if (weekday === 6) return "sage";
  return "plain";
}

export function dayTitle(day: number): string {
  return DAY_TITLES[dayKind(day)];
}

// Next weekend event and how many days away it is
export function nextWeekendEvent(day: number): { inDays: number; title: string } {
  for (let ahead = 0; ahead < DAYS_PER_WEEK; ahead++) {
    const kind = dayKind(day + ahead);
    if (kind === "contest" || kind === "sage") return { inDays: ahead, title: DAY_TITLES[kind] };
  }
  return { inDays: 0, title: "" };
}

// Rents climb every week after the first month, faster as weeks pass, so long matches reach an end
export function rentGrowth(state: Pick<GameState, "mode" | "round">): number {
  if (!isCalendar(state) || state.round <= DAYS_PER_MONTH) return 1;
  const weeks = Math.ceil((state.round - DAYS_PER_MONTH) / DAYS_PER_WEEK);
  return 1 + 0.2 * weeks + 0.03 * weeks * weeks;
}

// Drop copper coins on empty main-road tiles
export function scatterCoins(state: GameState, count: number): void {
  const taken = new Set(state.coins);
  const pool = MAP_V2.filter((node) => node.zone === "main" && node.type !== "start" && node.type !== "heaven_gate" && !taken.has(node.id)).map((node) => node.id);
  for (let i = 0; i < count && pool.length > 0; i++) {
    state.coins.push(pool.splice(nextInt(state, 0, pool.length - 1), 1)[0]!);
  }
}

// Coins laid out before the first turn
export function layOpeningCoins(state: GameState): void {
  scatterCoins(state, COINS_AT_START);
}

// Fresh coins at dawn, with a bigger drop on Mondays
export function restockCoins(state: GameState): void {
  scatterCoins(state, weekdayIndex(state.round) === 0 ? COINS_ON_MONDAY : COINS_PER_DAY);
}
