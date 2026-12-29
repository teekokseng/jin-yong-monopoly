import type { IncomingMessage, ServerResponse } from "node:http";

const ROOM_CAP = 200;
const BODY_CAP = 512 * 1024;
const rooms = new Map<string, unknown>();

// JSON reply for the online-room API
function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(text);
}

// Read a bounded JSON body from the request
function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_CAP) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

// Six-character room code that avoids look-alike glyphs
function makeRoomId(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let id = "";
  for (let i = 0; i < 6; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return rooms.has(id) ? makeRoomId() : id;
}

// True when the value looks like a saved match
function isMatchState(value: unknown): value is { players: unknown[] } {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { players?: unknown }).players));
}

// Drop the oldest room when the table is full
function remember(roomId: string, state: unknown): void {
  if (!rooms.has(roomId) && rooms.size >= ROOM_CAP) {
    const oldest = rooms.keys().next().value;
    if (oldest) rooms.delete(oldest);
  }
  rooms.set(roomId, state);
}

// Handle GET and POST for /api/online-room
export async function handleOnlineRoom(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || "/", "http://online.local");
  if (req.method === "GET") {
    const roomId = (url.searchParams.get("room") || "").trim().toUpperCase();
    if (!roomId) {
      send(res, 200, { ok: true });
      return;
    }
    const state = rooms.get(roomId);
    if (!state) {
      send(res, 404, { ok: false });
      return;
    }
    send(res, 200, { ok: true, roomId, state });
    return;
  }
  if (req.method === "POST") {
    let body: unknown;
    try {
      body = await readBody(req);
    } catch {
      send(res, 400, { ok: false });
      return;
    }
    const payload = body && typeof body === "object" ? (body as { action?: string; roomId?: string; state?: unknown }) : {};
    if (payload.action === "create" && isMatchState(payload.state)) {
      const roomId = makeRoomId();
      remember(roomId, payload.state);
      send(res, 200, { ok: true, roomId, state: payload.state });
      return;
    }
    if (payload.action === "save" && typeof payload.roomId === "string" && isMatchState(payload.state)) {
      const roomId = payload.roomId.trim().toUpperCase();
      if (!rooms.has(roomId)) {
        send(res, 404, { ok: false });
        return;
      }
      remember(roomId, payload.state);
      send(res, 200, { ok: true, roomId });
      return;
    }
    send(res, 400, { ok: false });
    return;
  }
  send(res, 405, { ok: false });
}

// True when this request targets the online-room route
export function isOnlineRoomUrl(url: string | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0] || "";
  return path === "/api/online-room" || path.endsWith("/api/online-room");
}
