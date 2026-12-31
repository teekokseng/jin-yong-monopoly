// Sequential event presenter for 金庸大富翁. Pure data, no DOM.

import type { GameEvent, GameState, TurnPhase } from "../engine/types.ts";

export const STEP_HOP_MS = 350;
export const PRESENTER_FAILSAFE_MS = 3000;
export const PROMPT_POSE_MS = 600;

export interface Presenter {
  presentedSeq: number;
  queue: GameEvent[];
  eventSeq: number;
  current: GameEvent | null;
  waitMs: number;
}

export interface PresentTick {
  started: GameEvent[];
  finished: GameEvent[];
}

const PROMPT_PHASES: TurnPhase[] = [
  "AWAITING_DIRECTION",
  "AWAITING_PASS_BANK",
  "AWAITING_PASS_SHOP",
  "AWAITING_CHEST",
  "AWAITING_LAND_CHOICE",
  "AWAITING_MINIGAME",
  "AWAITING_JAIL",
  "AWAITING_PARRY",
];

// Engine eventSeq is the monotonic state.seq counter
export function eventSeqOf(state: GameState): number {
  return state.seq;
}

// Fresh presenter caught up to the given event seq
export function makePresenter(seq = 0): Presenter {
  return { presentedSeq: seq, queue: [], eventSeq: seq, current: null, waitMs: 0 };
}

// Per-hop hold shrinks at 2× and 3× from the 350ms base
export function stepHoldMs(speed = 1): number {
  return STEP_HOP_MS / Math.max(1, speed);
}

// Hold a walk tile for the speed-scaled hop; every other event presents at once
export function eventHoldMs(event: GameEvent, speed = 1): number {
  return event.type === "step_hop" ? stepHoldMs(speed) : 0;
}

// True when this phase opens a player prompt
export function isPromptPhase(phase: TurnPhase): boolean {
  return PROMPT_PHASES.includes(phase);
}

// Queue newly resolved events and remember the engine eventSeq
export function enqueuePresentation(presenter: Presenter, events: GameEvent[], eventSeq: number): void {
  for (const event of events) presenter.queue.push(event);
  presenter.eventSeq = eventSeq;
}

// Remaining walk tiles still waiting on the presenter, including the current hop
export function pendingHopNodes(presenter: Presenter): string[] {
  const nodes: string[] = [];
  if (presenter.current?.type === "step_hop" && presenter.current.nodeId) nodes.push(presenter.current.nodeId);
  for (const event of presenter.queue) {
    if (event.type === "step_hop" && event.nodeId) nodes.push(event.nodeId);
  }
  return nodes;
}

// True when every engine event has been shown
export function presentationCaughtUp(presenter: Presenter, eventSeq: number): boolean {
  return presenter.presentedSeq === eventSeq && presenter.queue.length === 0 && presenter.current === null;
}

// Prompts and AI turns wait until presentedSeq matches eventSeq
export function promptAllowed(presenter: Presenter, state: GameState): boolean {
  return presentationCaughtUp(presenter, eventSeqOf(state));
}

// One gate for every sheet: the walk is presented, the hero is on the tile, the camera has settled, and the pose has played
export function canShowPrompt(presentedSeq: number, eventSeq: number, heroOnTile: boolean, poseReady: boolean, cameraReady = true): boolean {
  return presentedSeq >= eventSeq && heroOnTile && poseReady && cameraReady;
}

// Drop the backlog and catch the presenter up to the live eventSeq
export function snapPresenter(presenter: Presenter, eventSeq: number): void {
  presenter.presentedSeq = eventSeq;
  presenter.eventSeq = eventSeq;
  presenter.queue.length = 0;
  presenter.current = null;
  presenter.waitMs = 0;
}

// True when presentation has lagged behind the engine for longer than the failsafe
export function shouldFailsafeSnap(behindMs: number, presentedSeq: number, eventSeq: number): boolean {
  return presentedSeq < eventSeq && behindMs > PRESENTER_FAILSAFE_MS;
}

// Start the next queued event, finishing zero-hold beats immediately
function startNext(presenter: Presenter, started: GameEvent[], finished: GameEvent[], speed: number): void {
  while (!presenter.current && presenter.queue.length > 0) {
    const next = presenter.queue.shift()!;
    started.push(next);
    const hold = eventHoldMs(next, speed);
    if (hold <= 0) {
      presenter.presentedSeq = next.seq;
      finished.push(next);
      continue;
    }
    presenter.current = next;
    presenter.waitMs = hold;
    return;
  }
}

// Advance presentation by dtMs. hopBusy keeps a step_hop open until the sprite lands.
export function tickPresenter(presenter: Presenter, dtMs: number, speed = 1, hopBusy = false): PresentTick {
  const started: GameEvent[] = [];
  const finished: GameEvent[] = [];
  let left = Math.max(0, dtMs);
  if (!presenter.current) startNext(presenter, started, finished, speed);
  while (presenter.current) {
    if (presenter.waitMs > left) {
      presenter.waitMs -= left;
      break;
    }
    left -= presenter.waitMs;
    presenter.waitMs = 0;
    if (hopBusy) break;
    presenter.presentedSeq = presenter.current.seq;
    finished.push(presenter.current);
    presenter.current = null;
    startNext(presenter, started, finished, speed);
  }
  return { started, finished };
}
