import { createClient, type Client } from "@libsql/client";
import { env } from "./config";
import type { UserState } from "./types";

interface MemoryStore {
  users: Map<number, UserState>;
  updates: Map<number, number>;
  client?: Client;
  ready?: Promise<void>;
}

const globalStore = globalThis as typeof globalThis & {
  capstoneStore?: MemoryStore;
};
const memory: MemoryStore = (globalStore.capstoneStore ??= {
  users: new Map(),
  updates: new Map(),
});

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function persistentStorage(): boolean {
  return Boolean(env("TURSO_DATABASE_URL"));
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

async function database(): Promise<Client | undefined> {
  const url = env("TURSO_DATABASE_URL");
  if (!url) return undefined;
  if (!memory.client) {
    memory.client = createClient({ url, authToken: env("TURSO_AUTH_TOKEN") });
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
    if (now - time > 24 * 60 * 60 * 1000) memory.updates.delete(id);
    else break;
  }
}

export async function getState(userId: number): Promise<UserState> {
  const db = await database();
  if (!db) return structuredClone(fresh(memory.users.get(userId)));
  const result = await db.execute({
    sql: "SELECT data FROM capstone_users WHERE user_id = ?",
    args: [userId],
  });
  const row = result.rows[0];
  return fresh(row ? (JSON.parse(String(row.data)) as UserState) : undefined);
}

/**
 * Applies a synchronous change atomically. The callback may run more than once
 * if another instance updates the same user, so it must not send messages.
 */
export async function updateState<T>(
  userId: number,
  change: (state: UserState) => T,
): Promise<T> {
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
    const state = fresh(row ? (JSON.parse(String(row.data)) as UserState) : undefined);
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

export async function claimUpdate(updateId: number | undefined): Promise<boolean> {
  if (typeof updateId !== "number") return true;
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
    const now = Date.now();
    await db.batch(
      [
        {
          sql: "DELETE FROM capstone_updates WHERE created_at < ?",
          args: [now - 24 * 60 * 60 * 1000],
        },
        {
          sql: "DELETE FROM capstone_users WHERE updated_at < ?",
          args: [now - RETENTION_MS],
        },
      ],
      "write",
    );
  }
  return result.rowsAffected > 0;
}

export function resetMemoryStore() {
  memory.users.clear();
  memory.updates.clear();
}
