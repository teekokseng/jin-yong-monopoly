import type { GameState } from "../engine/types.ts";
import { loadRoom, saveRoom } from "./matchStore.ts";
import { onlineEnabled } from "./onlineFlag.ts";

export { onlineEnabled };

// Absolute path of the online-room API on this host
function apiUrl(roomId?: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const path = base.replace(/\/$/, "") + "/api/online-room";
  return roomId ? path + "?room=" + encodeURIComponent(roomId) : path;
}

// Read JSON from the room API, or null when the host has no usable payload
async function readApi(url: string, init?: RequestInit): Promise<Record<string, unknown> | null> {
  if (!onlineEnabled) return null;
  try {
    const response = await fetch(url, init);
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

// True when the Grok room API answers
export async function onlineRoomReachable(): Promise<boolean> {
  if (!onlineEnabled) return false;
  const data = await readApi(apiUrl());
  return Boolean(data && data.ok);
}

// Create a room on the host API and keep a local copy of the match
export async function createOnlineRoom(state: GameState): Promise<string> {
  const data = await readApi(apiUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create", state }),
  });
  const roomId = typeof data?.roomId === "string" && data.roomId ? data.roomId : "";
  if (!roomId || typeof data?.seq !== "number") return "";
  saveRoom(roomId, state);
  return roomId;
}

// Load a room from the API, then from this browser
export async function fetchOnlineRoom(roomId: string): Promise<GameState | null> {
  const code = roomId.trim().toUpperCase();
  if (!code) return null;
  const data = await readApi(apiUrl(code));
  const remote = data?.state;
  if (remote && typeof remote === "object" && Array.isArray((remote as GameState).players)) {
    const state = remote as GameState;
    saveRoom(code, state);
    return state;
  }
  return loadRoom(code)?.state ?? null;
}

// Persist the live room locally and, when the API accepts it, on the host
export async function saveOnlineRoom(roomId: string, state: GameState): Promise<void> {
  const code = roomId.trim().toUpperCase();
  if (!code) return;
  saveRoom(code, state);
  if (!onlineEnabled) return;
  await readApi(apiUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "save", roomId: code, state }),
  });
}
