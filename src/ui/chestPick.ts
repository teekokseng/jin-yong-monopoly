// 奇遇 chest pick lock and labels. Pure data, no DOM.

import type { GameEvent, TurnPhase } from "../engine/types.ts";

export const CHEST_LABELS = ["甲", "乙", "丙"] as const;
export const CHEST_REVEAL_MS = 1200;
export const CHEST_OPEN_MS = 650;
export const CHEST_FAILSAFE_MS = 3000;

export interface ChestPick {
  index: 0 | 1 | 2 | null;
  locked: boolean;
}

export interface ChestSession {
  openSeq: number;
  index: 0 | 1 | 2 | null;
  pickedAt: number;
  openedAt: number;
}

// Fresh chest choice with every lid closed
export function makeChestPick(): ChestPick {
  return { index: null, locked: false };
}

// Fresh session for one chest_open event
export function makeChestSession(openSeq = 0, openedAt = 0): ChestSession {
  return { openSeq, index: null, pickedAt: 0, openedAt };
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

// Lock only while the engine is still waiting and a pick is pending
export function chestPickLocked(phase: TurnPhase, index: 0 | 1 | 2 | null): boolean {
  return phase === "AWAITING_CHEST" && index !== null;
}

// Seq of a new chest_open event, or null when this batch did not open one
export function chestOpenEventSeq(events: GameEvent[]): number | null {
  const opened = events.find((event) => event.type === "chest_open");
  return opened ? opened.seq : null;
}

// Reset the local pick when a newer chest_open seq arrives
export function resetChestSession(session: ChestSession, openSeq: number, openedAt = 0): ChestSession {
  if (openSeq === session.openSeq) return session;
  return makeChestSession(openSeq, openedAt);
}

// Remember the tapped lid and when the pick started
export function noteChestPick(session: ChestSession, index: 0 | 1 | 2, now: number): ChestSession {
  if (session.index !== null) return session;
  return { openSeq: session.openSeq, index, pickedAt: now, openedAt: session.openedAt };
}

// Drop the local pick after a rejected dispatch or a no-pick failsafe
export function unlockChestSession(session: ChestSession): ChestSession {
  return { openSeq: session.openSeq, index: null, pickedAt: 0, openedAt: session.openedAt };
}

// After 3s with no result, resend the same pick or unlock an empty lock
export function chestFailsafeAction(
  session: ChestSession,
  phase: TurnPhase,
  now: number,
): { kind: "resend"; index: 0 | 1 | 2 } | { kind: "unlock" } | { kind: "none" } {
  if (phase !== "AWAITING_CHEST") return { kind: "none" };
  if (session.index !== null && now - session.pickedAt >= CHEST_FAILSAFE_MS) return { kind: "resend", index: session.index };
  if (session.index === null && session.openedAt !== 0 && now - session.openedAt >= CHEST_FAILSAFE_MS) return { kind: "unlock" };
  return { kind: "none" };
}

// Chest sheet stays up while the engine is still awaiting a pick
export function chestSheetStaysOpen(phase: TurnPhase, latched: boolean, humanTurn: boolean): boolean {
  return phase === "AWAITING_CHEST" && latched && humanTurn;
}

// Reveal line for any chest outcome, including ones with no chest_good text
export function chestResultMessage(events: GameEvent[]): string {
  const hit = events.find((event) =>
    event.type === "chest_good" ||
    event.type === "chest_curse" ||
    event.type === "equalize" ||
    event.type === "heaven_enter" ||
    event.type === "valley_enter" ||
    event.type === "valley_resist",
  );
  return hit?.message ?? "";
}
