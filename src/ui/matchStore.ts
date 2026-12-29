import { boardIdFromSaved, type BoardId } from "../data/board.ts";
import type { GameState } from "../engine/types.ts";

export const MATCH_SAVE_KEY = "jy_match_save";
export const ROOM_SAVE_PREFIX = "jy_room_";

export interface RoomRecord {
  roomId: string;
  boardId: BoardId;
  state: GameState;
}

export interface MatchStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

// Browser storage, or null when the page cannot persist a match
function browserStorage(): MatchStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch (_) {
    return null;
  }
}

// Save the live match, including the board chosen when it was created
export function saveMatch(state: GameState, storage: MatchStorage | null = browserStorage()): void {
  if (!storage) return;
  storage.setItem(MATCH_SAVE_KEY, JSON.stringify(state));
}

// Read a saved match, or null when none is stored
export function loadMatch(storage: MatchStorage | null = browserStorage()): GameState | null {
  if (!storage) return null;
  const raw = storage.getItem(MATCH_SAVE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed || !Array.isArray(parsed.players)) return null;
    parsed.boardId = boardIdFromSaved(parsed);
    return parsed;
  } catch (_) {
    return null;
  }
}

// Drop the saved match after the player leaves the board
export function clearMatch(storage: MatchStorage | null = browserStorage()): void {
  storage?.removeItem(MATCH_SAVE_KEY);
}

// Room storage key for one online table
export function roomKey(roomId: string): string {
  return ROOM_SAVE_PREFIX + roomId;
}

// Write the online room record with the board chosen at creation
export function saveRoom(roomId: string, state: GameState, storage: MatchStorage | null = browserStorage()): RoomRecord {
  const record: RoomRecord = { roomId, boardId: boardIdFromSaved(state), state };
  storage?.setItem(roomKey(roomId), JSON.stringify(record));
  return record;
}

// Read an online room record, or null when this table has not been created
export function loadRoom(roomId: string, storage: MatchStorage | null = browserStorage()): RoomRecord | null {
  if (!storage) return null;
  const raw = storage.getItem(roomKey(roomId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RoomRecord;
    if (!parsed?.state || !Array.isArray(parsed.state.players)) return null;
    parsed.boardId = boardIdFromSaved(parsed.state.boardId ? parsed.state : parsed);
    parsed.state.boardId = parsed.boardId;
    return parsed;
  } catch (_) {
    return null;
  }
}
