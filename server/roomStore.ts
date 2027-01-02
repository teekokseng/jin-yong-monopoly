import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const ROOM_CAP = 200;
const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
// The platform sets CURSOR_APP_ID wherever the app is published, and nowhere else
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";

export interface StoredRoom {
  roomId: string;
  seq: number;
  state: unknown;
}

const memory = new Map<string, StoredRoom>();
const cache = globalThis as unknown as { roomPool?: pg.Pool; roomLocal?: Promise<PGlite> };

// True when the published Grok host must persist rooms in Postgres
function usesPostgres(): boolean {
  return databaseUrl !== "";
}

// Run one SQL statement against Postgres, or against local PGlite
async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  if (usesPostgres()) {
    cache.roomPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.roomPool.query(text, params)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.roomLocal ??= startLocal().catch((error: unknown) => {
    cache.roomLocal = undefined;
    throw error;
  });
  return (await (await cache.roomLocal).query<T>(text, params)).rows;
}

// Open the local PGlite database and apply room migrations
async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile("migrations/" + file, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

// True when this process should keep rooms in the in-memory Render table
function usesMemory(): boolean {
  return !usesPostgres() && !published && process.env.ROOM_STORE !== "pglite";
}

// Read the saved seq from a match payload
export function seqOf(state: unknown): number {
  if (state && typeof state === "object" && typeof (state as { seq?: unknown }).seq === "number") {
    return (state as { seq: number }).seq;
  }
  return 0;
}

// Drop the oldest rooms until the table is under the cap
async function trimRooms(): Promise<void> {
  if (usesMemory()) {
    while (memory.size >= ROOM_CAP) {
      const oldest = memory.keys().next().value;
      if (!oldest) break;
      memory.delete(oldest);
    }
    return;
  }
  await sql(
    `delete from online_rooms where room_id in (
      select room_id from online_rooms order by updated_at desc
      offset $1
    )`,
    [ROOM_CAP - 1],
  );
}

// Create the room table when a host starts before migrations have run
async function ensureSchema(): Promise<void> {
  await sql(`create table if not exists online_rooms (
    room_id text primary key,
    seq integer not null,
    state jsonb not null,
    updated_at timestamptz not null default now()
  )`);
}

// Load one room, or null when the code is unknown
export async function loadStoredRoom(roomId: string): Promise<StoredRoom | null> {
  if (usesMemory()) return memory.get(roomId) ?? null;
  await ensureSchema();
  const rows = await sql<{ room_id: string; seq: number; state: unknown }>(
    "select room_id, seq, state from online_rooms where room_id = $1",
    [roomId],
  );
  const row = rows[0];
  if (!row) return null;
  const state = typeof row.state === "string" ? JSON.parse(row.state) : row.state;
  return { roomId: row.room_id, seq: Number(row.seq) || 0, state };
}

// Insert or replace one room and return the stored seq
export async function saveStoredRoom(roomId: string, state: unknown): Promise<StoredRoom> {
  const seq = seqOf(state);
  const existing = await loadStoredRoom(roomId);
  if (!existing) await trimRooms();
  if (usesMemory()) {
    const saved = { roomId, seq, state };
    memory.set(roomId, saved);
    return saved;
  }
  await ensureSchema();
  await sql(
    `insert into online_rooms (room_id, seq, state, updated_at)
     values ($1, $2, $3::jsonb, now())
     on conflict (room_id) do update set seq = excluded.seq, state = excluded.state, updated_at = now()`,
    [roomId, seq, JSON.stringify(state)],
  );
  return { roomId, seq, state };
}

// True when a room code is already taken
export async function roomTaken(roomId: string): Promise<boolean> {
  return (await loadStoredRoom(roomId)) !== null;
}
