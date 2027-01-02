import type { IncomingMessage, ServerResponse } from "node:http";
import { loadStoredRoom, roomTaken, saveStoredRoom, seqOf } from "./roomStore.ts";

const BODY_CAP = 512 * 1024;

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
async function makeRoomId(): Promise<string> {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let id = "";
  for (let i = 0; i < 6; i++) id += alphabet[Math.floor(Math.random() * alphabet.length)];
  return (await roomTaken(id)) ? makeRoomId() : id;
}

// True when the value looks like a saved match
function isMatchState(value: unknown): value is { players: unknown[]; seq?: number } {
  return Boolean(value && typeof value === "object" && Array.isArray((value as { players?: unknown }).players));
}

// Empty match used when a create request omits the board state
function emptyRoomState(): { seq: number; players: unknown[] } {
  return { seq: 0, players: [] };
}

// Room payload shared by the Node server and the Grok function
async function roomReply(method: string, urlText: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const url = new URL(urlText || "/", "http://online.local");
  if (method === "GET") {
    const roomId = (url.searchParams.get("room") || "").trim().toUpperCase();
    if (!roomId) return { status: 200, body: { ok: true } };
    const room = await loadStoredRoom(roomId);
    if (!room) return { status: 404, body: { ok: false } };
    return { status: 200, body: { ok: true, roomId, seq: room.seq, state: room.state } };
  }
  if (method === "POST") {
    const payload = body && typeof body === "object" ? (body as { action?: string; roomId?: string; state?: unknown }) : {};
    if (payload.action === "create") {
      const state = isMatchState(payload.state) ? payload.state : emptyRoomState();
      const roomId = await makeRoomId();
      const saved = await saveStoredRoom(roomId, state);
      return { status: 200, body: { ok: true, roomId, seq: saved.seq, state: saved.state } };
    }
    if (payload.action === "save" && typeof payload.roomId === "string" && isMatchState(payload.state)) {
      const roomId = payload.roomId.trim().toUpperCase();
      const existing = await loadStoredRoom(roomId);
      if (!existing) return { status: 404, body: { ok: false } };
      const saved = await saveStoredRoom(roomId, payload.state);
      return { status: 200, body: { ok: true, roomId, seq: saved.seq } };
    }
    return { status: 400, body: { ok: false } };
  }
  return { status: 405, body: { ok: false } };
}

// Handle GET and POST for /api/online-room
export async function handleOnlineRoom(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    let body: unknown = null;
    if (req.method === "POST") {
      try {
        body = await readBody(req);
      } catch {
        send(res, 400, { ok: false });
        return;
      }
    }
    const reply = await roomReply(req.method || "GET", req.url || "/", body);
    send(res, reply.status, reply.body);
  } catch {
    send(res, 500, { ok: false });
  }
}

// Handle the same room API when the host passes a Web Request
export async function handleOnlineRoomRequest(request: Request): Promise<Response> {
  try {
    let body: unknown = null;
    if (request.method === "POST") {
      const text = await request.text();
      if (text.length > BODY_CAP) return Response.json({ ok: false }, { status: 400 });
      body = text ? JSON.parse(text) : null;
    }
    const reply = await roomReply(request.method, request.url, body);
    return Response.json(reply.body, { status: reply.status, headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}

// True when this request targets the online-room route
export function isOnlineRoomUrl(url: string | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0] || "";
  return path === "/api/online-room" || path.endsWith("/api/online-room");
}

export { seqOf };
