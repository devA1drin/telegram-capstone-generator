import { Pool } from "pg";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "./config";
import type { AnalyticsFeature } from "./types";
import { countDuplicatesPrevented } from "./uniqueness";

export interface ProfileInput {
  userId: number;
  firstName?: string;
  username?: string;
}

export interface EventInput {
  userId: number;
  feature: AnalyticsFeature;
  status: "success" | "error";
  title?: string;
  industry?: string;
  projectType?: string;
  techStack?: string;
  durationMs?: number;
  errorKind?: string;
  errorMessage?: string;
}

export interface DashboardMetrics {
  generatedAtManila: string;
  storageMode: "supabase-api" | "supabase-pg" | "memory";
  totalUsers: number;
  activeToday: number;
  active7d: number;
  totalGenerations: number;
  totalErrors: number;
  duplicatesPrevented: number;
  registeredIdeas: number;
  dailySeries: { date: string; label: string; count: number }[];
  byFeature: { feature: string; count: number }[];
  topIndustries: { name: string; count: number }[];
  topProjectTypes: { name: string; count: number }[];
  topTechStacks: { name: string; count: number }[];
  recentGenerations: {
    id: number;
    feature: string;
    title: string;
    userLabel: string;
    industry: string;
    projectType: string;
    atManila: string;
  }[];
  recentErrors: {
    id: number;
    feature: string;
    errorKind: string;
    errorMessage: string;
    userLabel: string;
    atManila: string;
  }[];
}

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export function formatManila(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return String(isoOrDate);
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const mm = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm} PHT`;
}

function manilaDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function last14ManilaDays(now = new Date()): { date: string; label: string }[] {
  const days: { date: string; label: string }[] = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(now.getTime() - i * 86400000);
    const key = manilaDateKey(dt);
    days.push({ date: key, label: key.slice(5) });
  }
  return days;
}

// --- In-memory fallback (for tests & local dev) ---
interface MemProfile {
  user_id: number;
  first_name: string | null;
  username: string | null;
  first_seen_at: string;
  last_seen_at: string;
}
interface MemEvent {
  id: number;
  user_id: number;
  feature: AnalyticsFeature;
  status: "success" | "ok" | "error";
  title: string | null;
  industry: string | null;
  project_type: string | null;
  tech_stack: string | null;
  duration_ms: number | null;
  error_kind: string | null;
  error_message: string | null;
  created_at: string;
}

const memProfiles = new Map<number, MemProfile>();
const memEvents: MemEvent[] = [];
let memEventSeq = 1;

let pgPool: Pool | null = null;
let supaClient: SupabaseClient | null = null;

function getSupabaseApi(): SupabaseClient | null {
  if (process.env.NODE_TEST_CONTEXT) return null;
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  if (!supaClient) {
    supaClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supaClient;
}

function getPgPool(): Pool | null {
  if (process.env.NODE_TEST_CONTEXT) return null;
  const dbUrl = env("SUPABASE_DB_URL");
  if (!dbUrl) return null;
  if (!pgPool) {
    const parsed = new URL(dbUrl);
    pgPool = new Pool({
      host: parsed.hostname,
      port: Number(parsed.port || "5432"),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\//, "") || "postgres",
      max: 4,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 8000,
      ssl: { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

export async function recordProfile(input: ProfileInput): Promise<void> {
  const now = new Date().toISOString();
  try {
    const api = getSupabaseApi();
    if (api) {
      await api.from("capstone_profiles").upsert(
        {
          user_id: input.userId,
          first_name: input.firstName ?? null,
          username: input.username ?? null,
          last_seen_at: now,
        },
        { onConflict: "user_id" },
      );
      return;
    }
    const pool = getPgPool();
    if (pool) {
      await pool.query(
        `INSERT INTO public.capstone_profiles (user_id, first_name, username, first_seen_at, last_seen_at)
         VALUES ($1, $2, $3, $4, $4)
         ON CONFLICT (user_id) DO UPDATE SET
           first_name = COALESCE(EXCLUDED.first_name, public.capstone_profiles.first_name),
           username = COALESCE(EXCLUDED.username, public.capstone_profiles.username),
           last_seen_at = EXCLUDED.last_seen_at`,
        [input.userId, input.firstName ?? null, input.username ?? null, now],
      );
      return;
    }
    const existing = memProfiles.get(input.userId);
    memProfiles.set(input.userId, {
      user_id: input.userId,
      first_name: input.firstName ?? existing?.first_name ?? null,
      username: input.username ?? existing?.username ?? null,
      first_seen_at: existing?.first_seen_at ?? now,
      last_seen_at: now,
    });
  } catch (error) {
    console.warn("Analytics recordProfile skipped:", error instanceof Error ? error.message : String(error));
  }
}

export async function recordEvent(input: EventInput): Promise<void> {
  const now = new Date().toISOString();
  const row = {
    user_id: input.userId,
    feature: input.feature,
    // The capstone_events.status check constraint allows 'ok' and 'error'.
    status: (input.status === "success" ? "ok" : "error") as "ok" | "error",
    title: input.title ? input.title.slice(0, 160) : null,
    industry: input.industry ? input.industry.slice(0, 80) : null,
    project_type: input.projectType ? input.projectType.slice(0, 80) : null,
    tech_stack: input.techStack ? input.techStack.slice(0, 80) : null,
    duration_ms: input.durationMs ?? null,
    error_kind: input.errorKind ? input.errorKind.slice(0, 60) : null,
    error_message: input.errorMessage ? input.errorMessage.slice(0, 240) : null,
    created_at: now,
  };
  try {
    const api = getSupabaseApi();
    if (api) {
      await api.from("capstone_events").insert(row);
      return;
    }
    const pool = getPgPool();
    if (pool) {
      await pool.query(
        `INSERT INTO public.capstone_events
          (user_id, feature, status, title, industry, project_type, tech_stack, duration_ms, error_kind, error_message, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          row.user_id,
          row.feature,
          row.status,
          row.title,
          row.industry,
          row.project_type,
          row.tech_stack,
          row.duration_ms,
          row.error_kind,
          row.error_message,
          row.created_at,
        ],
      );
      return;
    }
    memEvents.push({ id: memEventSeq++, ...row });
  } catch (error) {
    console.warn("Analytics recordEvent skipped:", error instanceof Error ? error.message : String(error));
  }
}

function userDisplay(firstName?: string | null, username?: string | null, userId?: number): string {
  const parts: string[] = [];
  if (firstName) parts.push(firstName);
  if (username) parts.push("@" + username);
  if (parts.length > 0) return parts.join(" ");
  return userId ? `User #${userId}` : "Unknown";
}

function aggregateEvents(
  storageMode: DashboardMetrics["storageMode"],
  profiles: MemProfile[],
  events: MemEvent[],
): DashboardMetrics {
  const now = new Date();
  const todayKey = manilaDateKey(now);
  const cutoff7d = now.getTime() - 7 * 86400000;
  const profileMap = new Map<number, MemProfile>();
  for (const p of profiles) profileMap.set(Number(p.user_id), p);

  const activeTodaySet = new Set<number>();
  const active7dSet = new Set<number>();

  for (const p of profiles) {
    const t = new Date(p.last_seen_at).getTime();
    if (manilaDateKey(p.last_seen_at) === todayKey) activeTodaySet.add(Number(p.user_id));
    if (t >= cutoff7d) active7dSet.add(Number(p.user_id));
  }

  const dailyMap = new Map<string, number>();
  const days = last14ManilaDays(now);
  for (const d of days) dailyMap.set(d.date, 0);

  const featureCounts = new Map<string, number>([
    ["idea", 0],
    ["chapter1", 0],
    ["chapter2", 0],
    ["chapter3", 0],
    ["manuscript", 0],
    ["defense_pack", 0],
    ["diagrams", 0],
  ]);
  const industryCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  const stackCounts = new Map<string, number>();

  let totalGenerations = 0;
  let totalErrors = 0;

  for (const ev of events) {
    const uid = Number(ev.user_id);
    const ts = new Date(ev.created_at).getTime();
    const dayKey = manilaDateKey(ev.created_at);
    if (dayKey === todayKey) activeTodaySet.add(uid);
    if (ts >= cutoff7d) active7dSet.add(uid);

    if ((ev.status === "ok" || (ev.status as string) === "success")) {
      totalGenerations++;
      if (dailyMap.has(dayKey)) dailyMap.set(dayKey, (dailyMap.get(dayKey) ?? 0) + 1);
      featureCounts.set(ev.feature, (featureCounts.get(ev.feature) ?? 0) + 1);
      if (ev.industry && ev.industry !== "Random") {
        industryCounts.set(ev.industry, (industryCounts.get(ev.industry) ?? 0) + 1);
      }
      if (ev.project_type && ev.project_type !== "Random") {
        typeCounts.set(ev.project_type, (typeCounts.get(ev.project_type) ?? 0) + 1);
      }
      if (ev.tech_stack && ev.tech_stack !== "Random") {
        stackCounts.set(ev.tech_stack, (stackCounts.get(ev.tech_stack) ?? 0) + 1);
      }
    } else {
      totalErrors++;
    }
  }

  const topList = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));

  const sortedEvents = [...events].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  const recentGenerations = sortedEvents
    .filter((e) => (e.status === "ok" || (e.status as string) === "success"))
    .slice(0, 25)
    .map((e) => {
      const p = profileMap.get(Number(e.user_id));
      return {
        id: Number(e.id),
        feature: e.feature,
        title: e.title || "(untitled)",
        userLabel: userDisplay(p?.first_name, p?.username, Number(e.user_id)),
        industry: e.industry || "—",
        projectType: e.project_type || "—",
        atManila: formatManila(e.created_at),
      };
    });

  const recentErrors = sortedEvents
    .filter((e) => e.status === "error")
    .slice(0, 20)
    .map((e) => {
      const p = profileMap.get(Number(e.user_id));
      return {
        id: Number(e.id),
        feature: e.feature,
        errorKind: e.error_kind || "error",
        errorMessage: e.error_message || "Unknown error",
        userLabel: userDisplay(p?.first_name, p?.username, Number(e.user_id)),
        atManila: formatManila(e.created_at),
      };
    });

  return {
    generatedAtManila: formatManila(now),
    storageMode,
    totalUsers: Math.max(profiles.length, new Set(events.map((e) => Number(e.user_id))).size),
    activeToday: activeTodaySet.size,
    active7d: active7dSet.size,
    totalGenerations,
    totalErrors,
    duplicatesPrevented: 0,
    registeredIdeas: 0,
    dailySeries: days.map((d) => ({ ...d, count: dailyMap.get(d.date) ?? 0 })),
    byFeature: [...featureCounts.entries()].map(([feature, count]) => ({ feature, count })),
    topIndustries: topList(industryCounts),
    topProjectTypes: topList(typeCounts),
    topTechStacks: topList(stackCounts),
    recentGenerations,
    recentErrors,
  };
}

async function loadDashboardMetrics(): Promise<DashboardMetrics> {
  const api = getSupabaseApi();
  if (api) {
    const [profilesRes, eventsRes] = await Promise.all([
      api.from("capstone_profiles").select("user_id, first_name, username, first_seen_at, last_seen_at"),
      api
        .from("capstone_events")
        .select("id, user_id, feature, status, title, industry, project_type, tech_stack, duration_ms, error_kind, error_message, created_at")
        .order("created_at", { ascending: false })
        .limit(2000),
    ]);
    return aggregateEvents(
      "supabase-api",
      (profilesRes.data ?? []) as MemProfile[],
      (eventsRes.data ?? []) as MemEvent[],
    );
  }

  const pool = getPgPool();
  if (pool) {
    const [profilesRes, eventsRes] = await Promise.all([
      pool.query<MemProfile>(
        "SELECT user_id, first_name, username, first_seen_at, last_seen_at FROM public.capstone_profiles",
      ),
      pool.query<MemEvent>(
        `SELECT id, user_id, feature, status, title, industry, project_type, tech_stack, duration_ms, error_kind, error_message, created_at
         FROM public.capstone_events
         ORDER BY created_at DESC
         LIMIT 2000`,
      ),
    ]);
    return aggregateEvents("supabase-pg", profilesRes.rows, eventsRes.rows);
  }

  return aggregateEvents("memory", [...memProfiles.values()], memEvents);
}

async function countRegisteredIdeas(): Promise<number> {
  try {
    const api = getSupabaseApi();
    if (api) {
      const { count, error } = await api.from("capstone_ideas").select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      return count ?? 0;
    }
    const p = getPgPool();
    if (p) {
      const res = await p.query<{ n: string }>("SELECT count(*)::text AS n FROM public.capstone_ideas");
      return Number(res.rows[0]?.n ?? 0);
    }
  } catch (error) {
    console.warn("Idea registry count skipped:", error instanceof Error ? error.message : String(error));
  }
  return 0;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const [metrics, duplicatesPrevented, registeredIdeas] = await Promise.all([
    loadDashboardMetrics(),
    countDuplicatesPrevented(),
    countRegisteredIdeas(),
  ]);
  return { ...metrics, duplicatesPrevented, registeredIdeas };
}
