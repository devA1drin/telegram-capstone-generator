import { createClient as createLibsqlClient, type Client } from "@libsql/client";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import { env } from "./config";
import type { UserState } from "./types";

interface MemoryStore {
  users: Map<number, UserState>;
  updates: Map<number, number>;
  client?: Client;
  ready?: Promise<void>;
  supabase?: SupabaseClient;
  pg?: Pool;
}

const globalStore = globalThis as typeof globalThis & {
  capstoneStore?: MemoryStore;
};
const memory: MemoryStore = (globalStore.capstoneStore ??= {
  users: new Map(),
  updates: new Map(),
});

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const UPDATE_RETENTION_MS = 24 * 60 * 60 * 1000;
const USERS = "capstone_users";
const UPDATES = "capstone_updates";

export type StorageBackend = "supabase" | "supabase-postgres" | "turso" | "memory";

function supabaseConfigured(): boolean {
  return Boolean(env("SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY"));
}

function supabasePostgresConfigured(): boolean {
  return Boolean(env("SUPABASE_DB_URL"));
}

export function storageBackend(): StorageBackend {
  if (supabaseConfigured()) return "supabase";
  if (supabasePostgresConfigured()) return "supabase-postgres";
  if (env("TURSO_DATABASE_URL")) return "turso";
  return "memory";
}

export function persistentStorage(): boolean {
  return storageBackend() !== "memory";
}

export function emptyState(): UserState {
  return {
    answers: [],
    recentTitles: [],
    lastRequest: 0,
    day: "",
    dailyCount: 0,
    updatedAt: Date.now(),
  };
}

function supabase(): SupabaseClient {
  if (!memory.supabase) {
    memory.supabase = createSupabaseClient(
      env("SUPABASE_URL")!,
      env("SUPABASE_SERVICE_ROLE_KEY")!,
      {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      },
    );
  }
  return memory.supabase;
}

function pgPool(): Pool {
  if (!memory.pg) {
    const connectionString = env("SUPABASE_DB_URL")!;
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString);
    memory.pg = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
    memory.pg.on("error", () => {
      console.error("Supabase Postgres pool error");
    });
  }
  return memory.pg;
}

async function database(): Promise<Client | undefined> {
  const url = env("TURSO_DATABASE_URL");
  if (!url) return undefined;
  if (!memory.client) {
    memory.client = createLibsqlClient({ url, authToken: env("TURSO_AUTH_TOKEN") });
  }
  const client = memory.client;
  if (!memory.ready) {
    memory.ready = (async () => {
      await client.batch(
        [
          "CREATE TABLE IF NOT EXISTS capstone_users (user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS capstone_updates (update_id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL)",
        ],
        "write",
      );
    })().catch((error) => {
      memory.ready = undefined;
      throw error;
    });
  }
  await memory.ready;
  return client;
}

function fresh(state: UserState | undefined): UserState {
  if (!state || Date.now() - state.updatedAt > RETENTION_MS) return emptyState();
  return state;
}

function parseState(data: unknown): UserState | undefined {
  if (!data) return undefined;
  if (typeof data === "string") return JSON.parse(data) as UserState;
  return data as UserState;
}

function pruneMemory() {
  const now = Date.now();
  for (const [id, state] of memory.users) {
    if (now - state.updatedAt > RETENTION_MS) memory.users.delete(id);
  }
  if (memory.users.size > 2000) {
    for (const [id, state] of memory.users) {
      if (!state.job || state.job.until < now) {
        memory.users.delete(id);
        if (memory.users.size <= 1800) break;
      }
    }
  }
  for (const [id, time] of memory.updates) {
    if (now - time > UPDATE_RETENTION_MS) memory.updates.delete(id);
    else break;
  }
}

function storageError(action: string, error: { code?: string; message?: string } | null): Error {
  return new Error(`Storage ${action} failed${error?.code ? " (" + error.code + ")" : ""}`);
}

export async function getState(userId: number): Promise<UserState> {
  if (!supabaseConfigured() && supabasePostgresConfigured()) {
    const result = await pgPool().query("SELECT data FROM capstone_users WHERE user_id = $1", [userId]);
    const row = result.rows[0];
    return fresh(row ? parseState(row.data) : undefined);
  }
  if (supabaseConfigured()) {
    const { data, error } = await supabase()
      .from(USERS)
      .select("data")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw storageError("read", error);
    return fresh(parseState(data?.data));
  }
  const db = await database();
  if (!db) return structuredClone(fresh(memory.users.get(userId)));
  const result = await db.execute({
    sql: "SELECT data FROM capstone_users WHERE user_id = ?",
    args: [userId],
  });
  const row = result.rows[0];
  return fresh(row ? parseState(row.data) : undefined);
}

/**
 * Applies a synchronous change atomically. The callback may run more than once
 * if another instance updates the same user, so it must not send messages.
 */
export async function updateState<T>(
  userId: number,
  change: (state: UserState) => T,
): Promise<T> {
  if (!supabaseConfigured() && supabasePostgresConfigured()) {
    return updatePostgresState(userId, change);
  }

  if (supabaseConfigured()) {
    const db = supabase();
    for (let attempt = 0; attempt < 8; attempt++) {
      const existing = await db
        .from(USERS)
        .select("data, version")
        .eq("user_id", userId)
        .maybeSingle();
      if (existing.error) throw storageError("read", existing.error);
      const row = existing.data as { data: unknown; version: number } | null;
      const state = fresh(row ? parseState(row.data) : undefined);
      const result = change(state);
      state.updatedAt = Date.now();

      if (row) {
        const saved = await db
          .from(USERS)
          .update({ data: state, version: Number(row.version) + 1, updated_at: state.updatedAt })
          .eq("user_id", userId)
          .eq("version", Number(row.version))
          .select("user_id");
        if (saved.error) throw storageError("write", saved.error);
        if ((saved.data ?? []).length > 0) return result;
      } else {
        const saved = await db
          .from(USERS)
          .insert({ user_id: userId, data: state, version: 1, updated_at: state.updatedAt });
        if (!saved.error) return result;
        if (saved.error.code !== "23505") throw storageError("write", saved.error);
      }
    }
    throw new Error("Could not save user state because of concurrent updates");
  }

  const db = await database();
  if (!db) {
    const state = structuredClone(fresh(memory.users.get(userId)));
    const result = change(state);
    state.updatedAt = Date.now();
    memory.users.delete(userId);
    memory.users.set(userId, state);
    if (memory.users.size > 2000) pruneMemory();
    return result;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await db.execute({
      sql: "SELECT data, version FROM capstone_users WHERE user_id = ?",
      args: [userId],
    });
    const row = existing.rows[0];
    const state = fresh(row ? parseState(row.data) : undefined);
    const result = change(state);
    state.updatedAt = Date.now();
    const saved = row
      ? await db.execute({
          sql: "UPDATE capstone_users SET data = ?, version = version + 1, updated_at = ? WHERE user_id = ? AND version = ?",
          args: [JSON.stringify(state), state.updatedAt, userId, Number(row.version)],
        })
      : await db.execute({
          sql: "INSERT OR IGNORE INTO capstone_users (user_id, data, version, updated_at) VALUES (?, ?, 1, ?)",
          args: [userId, JSON.stringify(state), state.updatedAt],
        });
    if (saved.rowsAffected > 0) return result;
  }
  throw new Error("Could not save user state because of concurrent updates");
}

async function updatePostgresState<T>(
  userId: number,
  change: (state: UserState) => T,
): Promise<T> {
  const pool = pgPool();
  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = await pool.query(
      "SELECT data, version FROM capstone_users WHERE user_id = $1",
      [userId],
    );
    const row = existing.rows[0] as { data: unknown; version: number } | undefined;
    const state = fresh(row ? parseState(row.data) : undefined);
    const result = change(state);
    state.updatedAt = Date.now();
    const saved = row
      ? await pool.query(
          "UPDATE capstone_users SET data = $1, version = version + 1, updated_at = $2 WHERE user_id = $3 AND version = $4",
          [JSON.stringify(state), state.updatedAt, userId, Number(row.version)],
        )
      : await pool.query(
          "INSERT INTO capstone_users (user_id, data, version, updated_at) VALUES ($1, $2, 1, $3) ON CONFLICT (user_id) DO NOTHING",
          [userId, JSON.stringify(state), state.updatedAt],
        );
    if ((saved.rowCount ?? 0) > 0) return result;
  }
  throw new Error("Could not save user state because of concurrent updates");
}

/** Removes expired conversations and processed updates. */
export async function cleanupStorage(): Promise<void> {
  const now = Date.now();
  if (!supabaseConfigured() && supabasePostgresConfigured()) {
    const pool = pgPool();
    await pool.query("DELETE FROM capstone_updates WHERE created_at < $1", [now - UPDATE_RETENTION_MS]);
    await pool.query("DELETE FROM capstone_users WHERE updated_at < $1", [now - RETENTION_MS]);
    return;
  }
  if (supabaseConfigured()) {
    const db = supabase();
    const [updates, users] = await Promise.all([
      db.from(UPDATES).delete().lt("created_at", now - UPDATE_RETENTION_MS),
      db.from(USERS).delete().lt("updated_at", now - RETENTION_MS),
    ]);
    if (updates.error) throw storageError("cleanup", updates.error);
    if (users.error) throw storageError("cleanup", users.error);
    return;
  }
  const db = await database();
  if (!db) {
    pruneMemory();
    return;
  }
  await db.batch(
    [
      { sql: "DELETE FROM capstone_updates WHERE created_at < ?", args: [now - UPDATE_RETENTION_MS] },
      { sql: "DELETE FROM capstone_users WHERE updated_at < ?", args: [now - RETENTION_MS] },
    ],
    "write",
  );
}

/** Returns true the first time an update is seen, false for Telegram retries. */
export async function claimUpdate(updateId: number | undefined): Promise<boolean> {
  if (typeof updateId !== "number") return true;

  if (!supabaseConfigured() && supabasePostgresConfigured()) {
    const result = await pgPool().query(
      "INSERT INTO capstone_updates (update_id, created_at) VALUES ($1, $2) ON CONFLICT (update_id) DO NOTHING",
      [updateId, Date.now()],
    );
    if (Math.random() < 0.02) {
      await cleanupStorage().catch(() => undefined);
    }
    return (result.rowCount ?? 0) > 0;
  }

  if (supabaseConfigured()) {
    const { error } = await supabase()
      .from(UPDATES)
      .insert({ update_id: updateId, created_at: Date.now() });
    if (error && error.code !== "23505") throw storageError("deduplication", error);
    if (Math.random() < 0.02) {
      await cleanupStorage().catch(() => undefined);
    }
    return !error;
  }

  const db = await database();
  if (!db) {
    if (memory.updates.has(updateId)) return false;
    memory.updates.set(updateId, Date.now());
    if (memory.updates.size > 5000) {
      pruneMemory();
      while (memory.updates.size > 5000) {
        const oldest = memory.updates.keys().next().value;
        if (oldest === undefined) break;
        memory.updates.delete(oldest);
      }
    }
    return true;
  }
  const result = await db.execute({
    sql: "INSERT OR IGNORE INTO capstone_updates (update_id, created_at) VALUES (?, ?)",
    args: [updateId, Date.now()],
  });
  if (Math.random() < 0.02) {
    await cleanupStorage().catch(() => undefined);
  }
  return result.rowsAffected > 0;
}

export function resetMemoryStore() {
  memory.users.clear();
  memory.updates.clear();
}
