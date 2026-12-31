import { GoogleGenAI } from "@google/genai";
import { Pool } from "pg";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, geminiKey } from "./config";
import { generateIdea, isShortPunchyTitle, type GenerateOptions } from "./generator";
import type { Idea, IdeaSelection } from "./types";

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMS = 768;

/** Cosine similarity at or above this on concept embeddings counts as the same concept. */
export const CONCEPT_SIMILARITY_THRESHOLD = 0.81;
/** Title token similarity at or above this counts as a near-duplicate title. */
export const TITLE_SIMILARITY_THRESHOLD = 0.6;
/** Extra generation attempts after the first when a duplicate is detected. */
export const MAX_DUPLICATE_RETRIES = 3;

export interface StoredIdea {
  id: number;
  userId: number;
  title: string;
  titleKey: string;
  concept: string;
  industry: string | null;
  projectType: string | null;
  techStack: string | null;
  embedding: number[] | null;
  createdAt: string;
}

export interface DuplicateMatch {
  idea: StoredIdea;
  similarity: number;
  reason: "same_title" | "near_title" | "same_concept";
}

export interface UniquenessResult {
  idea: Idea;
  embedding: number[] | null;
  duplicatesPrevented: number;
  rejected: { title: string; match: DuplicateMatch }[];
  attempts: number;
}

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "with", "based", "using",
  "system", "platform", "application", "app", "web", "mobile", "online", "smart", "integrated",
]);

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleTokens(title: string): Set<string> {
  return new Set(
    normalizeTitle(title)
      .split(" ")
      .filter((t) => t.length > 1 && !STOPWORDS.has(t)),
  );
}

function brandName(title: string): string {
  const [head] = title.split(/[:\-–—]/);
  return normalizeTitle(head ?? "");
}

/** Jaccard similarity of meaningful title tokens, with a brand-name boost. */
export function titleSimilarity(a: string, b: string): number {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  let score = union > 0 ? inter / union : 0;
  const ba = brandName(a);
  const bb = brandName(b);
  if (ba && ba === bb && ba.length >= 4) score = Math.max(score, 0.75);
  return score;
}

export function cosineSimilarity(a: number[] | null, b: number[] | null): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

const CONCEPT_STOP = new Set([
  ...STOPWORDS,
  "that", "this", "which", "their", "them", "they", "will", "can", "into", "from", "by", "is",
  "are", "be", "as", "it", "its", "helps", "help", "allows", "allow", "provides", "provide",
  "users", "user", "through", "via", "such", "also", "more", "than", "these", "those",
]);

function conceptTokens(text: string): Set<string> {
  return new Set(
    normalizeTitle(text)
      .split(" ")
      .filter((t) => t.length > 2 && !CONCEPT_STOP.has(t)),
  );
}

/** Lexical fallback when embeddings are unavailable. */
export function lexicalConceptSimilarity(a: string, b: string): number {
  const ta = conceptTokens(a);
  const tb = conceptTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.min(ta.size, tb.size);
}

export function conceptText(idea: Pick<Idea, "title" | "description" | "conceptSummary" | "client" | "features">): string {
  const summary = idea.conceptSummary?.trim() || idea.description;
  return `${idea.title}. ${summary}`;
}

function normalizeVector(values: number[]): number[] {
  const norm = Math.sqrt(values.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? values.map((v) => v / norm) : values;
}

export type Embedder = (texts: string[]) => Promise<number[][]>;

export const geminiEmbedder: Embedder = async (texts) => {
  const apiKey = geminiKey();
  if (!apiKey) throw new Error("Gemini API key missing for embeddings");
  const ai = new GoogleGenAI({ apiKey });
  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: texts,
    // Default task type: SEMANTIC_SIMILARITY compresses scores and blurs duplicates vs. distinct ideas.
    config: { outputDimensionality: EMBEDDING_DIMS },
  });
  const out = (res.embeddings ?? []).map((e) => normalizeVector(e.values ?? []));
  if (out.length !== texts.length || out.some((v) => v.length !== EMBEDDING_DIMS)) {
    throw new Error("Unexpected embedding response");
  }
  return out;
};

// ---------- Storage ----------

interface MemRegistry {
  ideas: StoredIdea[];
  duplicates: { userId: number; candidateTitle: string; matchedTitle?: string; similarity?: number; reason: string }[];
  seq: number;
}
const g = globalThis as typeof globalThis & { capstoneIdeaRegistry?: MemRegistry; capstoneIdeaPool?: Pool; capstoneIdeaSupa?: SupabaseClient };
const mem: MemRegistry = (g.capstoneIdeaRegistry ??= { ideas: [], duplicates: [], seq: 1 });

function inTestRun(): boolean {
  return Boolean(process.env.NODE_TEST_CONTEXT);
}
function useSupabaseApi(): boolean {
  if (inTestRun()) return false;
  return Boolean(env("SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY"));
}
function usePg(): boolean {
  if (inTestRun()) return false;
  return Boolean(env("SUPABASE_DB_URL"));
}
function supa(): SupabaseClient {
  if (!g.capstoneIdeaSupa) {
    g.capstoneIdeaSupa = createClient(env("SUPABASE_URL")!, env("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return g.capstoneIdeaSupa;
}
function pool(): Pool {
  if (!g.capstoneIdeaPool) {
    const connectionString = env("SUPABASE_DB_URL")!;
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString);
    g.capstoneIdeaPool = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
    g.capstoneIdeaPool.on("error", () => console.error("Idea registry pool error"));
  }
  return g.capstoneIdeaPool;
}

function parseVector(value: unknown): number[] | null {
  if (!value) return null;
  if (Array.isArray(value)) return value.map(Number);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.map(Number) : null;
    } catch {
      return null;
    }
  }
  return null;
}

function vectorLiteral(values: number[] | null): string | null {
  return values && values.length === EMBEDDING_DIMS ? "[" + values.map((v) => Number(v.toFixed(7))).join(",") + "]" : null;
}

interface IdeaRow {
  id: number | string;
  user_id: number | string;
  title: string;
  title_key: string;
  concept_summary: string;
  industry: string | null;
  project_type: string | null;
  tech_stack: string | null;
  embedding: unknown;
  created_at: string | Date;
}

function rowToIdea(r: IdeaRow): StoredIdea {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    title: r.title,
    titleKey: r.title_key,
    concept: r.concept_summary,
    industry: r.industry,
    projectType: r.project_type,
    techStack: r.tech_stack,
    embedding: parseVector(r.embedding),
    createdAt: typeof r.created_at === "string" ? r.created_at : r.created_at.toISOString(),
  };
}

const SELECT_COLS = "id, user_id, title, title_key, concept_summary, industry, project_type, tech_stack, embedding, created_at";

/** Loads all previously generated ideas (global), newest first, capped for safety. */
export async function loadIdeaRegistry(limit = 5000): Promise<StoredIdea[]> {
  try {
    if (useSupabaseApi()) {
      const { data, error } = await supa()
        .from("capstone_ideas")
        .select(SELECT_COLS)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return ((data ?? []) as IdeaRow[]).map(rowToIdea);
    }
    if (usePg()) {
      const res = await pool().query<IdeaRow>(
        `SELECT ${SELECT_COLS} FROM public.capstone_ideas ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );
      return res.rows.map(rowToIdea);
    }
  } catch (error) {
    console.warn("Idea registry read skipped:", error instanceof Error ? error.message : String(error));
  }
  return [...mem.ideas].reverse();
}

export interface RegistryInsert {
  userId: number;
  title: string;
  concept: string;
  industry?: string;
  projectType?: string;
  techStack?: string;
  embedding: number[] | null;
}

export async function saveIdeaToRegistry(input: RegistryInsert): Promise<void> {
  const row = {
    user_id: input.userId,
    title: input.title.slice(0, 200),
    title_key: normalizeTitle(input.title).slice(0, 200),
    concept_summary: input.concept.slice(0, 1500),
    industry: input.industry?.slice(0, 80) ?? null,
    project_type: input.projectType?.slice(0, 80) ?? null,
    tech_stack: input.techStack?.slice(0, 80) ?? null,
    embedding_model: input.embedding ? EMBEDDING_MODEL : null,
  };
  try {
    if (useSupabaseApi()) {
      const { error } = await supa()
        .from("capstone_ideas")
        .insert({ ...row, embedding: vectorLiteral(input.embedding) });
      if (error) throw new Error(error.message);
      return;
    }
    if (usePg()) {
      await pool().query(
        `INSERT INTO public.capstone_ideas
          (user_id, title, title_key, concept_summary, industry, project_type, tech_stack, embedding, embedding_model)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::extensions.vector,$9)`,
        [row.user_id, row.title, row.title_key, row.concept_summary, row.industry, row.project_type, row.tech_stack, vectorLiteral(input.embedding), row.embedding_model],
      );
      return;
    }
  } catch (error) {
    console.warn("Idea registry write skipped:", error instanceof Error ? error.message : String(error));
  }
  mem.ideas.push({
    id: mem.seq++,
    userId: input.userId,
    title: row.title,
    titleKey: row.title_key,
    concept: row.concept_summary,
    industry: row.industry,
    projectType: row.project_type,
    techStack: row.tech_stack,
    embedding: input.embedding,
    createdAt: new Date().toISOString(),
  });
}

export interface DuplicateLogEntry {
  userId: number;
  candidateTitle: string;
  matchedTitle?: string;
  matchedIdeaId?: number;
  similarity?: number;
  reason: string;
  attempt: number;
}

export async function logDuplicatePrevented(entry: DuplicateLogEntry): Promise<void> {
  const row = {
    user_id: entry.userId,
    candidate_title: entry.candidateTitle.slice(0, 200),
    matched_title: entry.matchedTitle?.slice(0, 200) ?? null,
    matched_idea_id: entry.matchedIdeaId ?? null,
    similarity: entry.similarity ?? null,
    reason: entry.reason.slice(0, 40),
    attempt: entry.attempt,
  };
  try {
    if (useSupabaseApi()) {
      const { error } = await supa().from("capstone_duplicate_log").insert(row);
      if (error) throw new Error(error.message);
      return;
    }
    if (usePg()) {
      await pool().query(
        `INSERT INTO public.capstone_duplicate_log
          (user_id, candidate_title, matched_title, matched_idea_id, similarity, reason, attempt)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [row.user_id, row.candidate_title, row.matched_title, row.matched_idea_id, row.similarity, row.reason, row.attempt],
      );
      return;
    }
  } catch (error) {
    console.warn("Duplicate log write skipped:", error instanceof Error ? error.message : String(error));
  }
  mem.duplicates.push({ userId: entry.userId, candidateTitle: entry.candidateTitle, matchedTitle: entry.matchedTitle, similarity: entry.similarity, reason: entry.reason });
}

export async function countDuplicatesPrevented(): Promise<number> {
  try {
    if (useSupabaseApi()) {
      const { count, error } = await supa().from("capstone_duplicate_log").select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      return count ?? 0;
    }
    if (usePg()) {
      const res = await pool().query<{ n: string }>("SELECT count(*)::text AS n FROM public.capstone_duplicate_log");
      return Number(res.rows[0]?.n ?? 0);
    }
  } catch (error) {
    console.warn("Duplicate count skipped:", error instanceof Error ? error.message : String(error));
  }
  return mem.duplicates.length;
}

export function resetMemoryRegistry(): void {
  mem.ideas = [];
  mem.duplicates = [];
  mem.seq = 1;
}

// ---------- Comparison ----------

export function findDuplicate(
  candidate: { title: string; concept: string; embedding: number[] | null },
  registry: StoredIdea[],
  userId: number,
): DuplicateMatch | null {
  let best: DuplicateMatch | null = null;
  const consider = (m: DuplicateMatch) => {
    // Prefer matches from the same user when scores tie, otherwise the strongest match.
    if (!best || m.similarity > best.similarity + 1e-9 || (Math.abs(m.similarity - best.similarity) < 1e-9 && m.idea.userId === userId)) {
      best = m;
    }
  };
  const key = normalizeTitle(candidate.title);
  for (const stored of registry) {
    if (stored.titleKey === key) {
      consider({ idea: stored, similarity: 1, reason: "same_title" });
      continue;
    }
    const ts = titleSimilarity(candidate.title, stored.title);
    if (ts >= TITLE_SIMILARITY_THRESHOLD) {
      consider({ idea: stored, similarity: ts, reason: "near_title" });
      continue;
    }
    const sim = candidate.embedding && stored.embedding
      ? cosineSimilarity(candidate.embedding, stored.embedding)
      : lexicalConceptSimilarity(candidate.concept, stored.concept);
    const threshold = candidate.embedding && stored.embedding ? CONCEPT_SIMILARITY_THRESHOLD : 0.6;
    if (sim >= threshold) consider({ idea: stored, similarity: sim, reason: "same_concept" });
  }
  return best;
}

const DIVERSITY_HINTS = [
  "Focus on a different beneficiary group than the listed ideas (e.g., senior citizens, PWDs, indigenous communities, small vendors, OFW families, cooperatives).",
  "Use a different core technique than the listed ideas (e.g., forecasting, anomaly detection, route optimization, IoT sensing, computer vision, NLP in Filipino/local languages, gamification, blockchain-free audit trails).",
  "Approach the problem from an operations/decision-support angle (analytics, scheduling, resource allocation) rather than simple record-keeping.",
  "Approach the problem from a community outreach, accessibility, or disaster-preparedness angle.",
  "Focus on monitoring, early warning, or predictive maintenance rather than transactions.",
  "Focus on matching, recommendation, or coordination between multiple stakeholder groups.",
];

function pickHint(index: number, seed: number): string {
  return DIVERSITY_HINTS[(index + seed) % DIVERSITY_HINTS.length];
}

export interface UniqueIdeaOptions extends GenerateOptions {
  userId: number;
  embedder?: Embedder;
  generator?: typeof generateIdea;
  registryLoader?: () => Promise<StoredIdea[]>;
}

/**
 * Generates an idea and checks it against every previously generated idea (global and this user's).
 * Duplicates (same/near title or highly similar concept embedding) are regenerated with the
 * similar ideas passed as "avoid" examples, up to MAX_DUPLICATE_RETRIES extra attempts.
 */
export async function generateUniqueIdea(
  sector: string,
  recentTitles: string[],
  options: UniqueIdeaOptions,
): Promise<UniquenessResult> {
  const gen = options.generator ?? generateIdea;
  const embed = options.embedder ?? geminiEmbedder;
  const registry = await (options.registryLoader ?? loadIdeaRegistry)();
  const selection: IdeaSelection = options.selection ?? { industry: sector, projectType: "Random", techStack: "Random" };

  const mine = registry.filter((r) => r.userId === options.userId).slice(0, 15);
  const globalRecent = registry.filter((r) => r.userId !== options.userId).slice(0, 25);
  const baseAvoid = [...mine, ...globalRecent].map((r) => ({ title: r.title, concept: r.concept }));
  const exclusionTitles = [...new Set([...recentTitles, ...mine.map((r) => r.title), ...globalRecent.map((r) => r.title)])];

  const rejected: { title: string; match: DuplicateMatch }[] = [];
  const rejectedAvoid: { title: string; concept: string }[] = [];
  let bestFallback: { idea: Idea; embedding: number[] | null; score: number } | null = null;
  const seed = Math.floor(Math.random() * DIVERSITY_HINTS.length);

  for (let attempt = 0; attempt <= MAX_DUPLICATE_RETRIES; attempt++) {
    options.signal?.throwIfAborted();
    const idea = await gen(sector, exclusionTitles, {
      ...options,
      selection,
      avoid: [...rejectedAvoid, ...baseAvoid],
      diversityHint: attempt === 0 && mine.length === 0 && globalRecent.length === 0
        ? undefined
        : pickHint(attempt, seed),
    });
    const concept = conceptText(idea);
    let embedding: number[] | null = null;
    try {
      [embedding] = await embed([concept]);
    } catch (error) {
      console.warn("Embedding skipped:", error instanceof Error ? error.message : String(error));
    }

    const dup = findDuplicate({ title: idea.title, concept, embedding }, registry, options.userId);
    if (!dup) {
      return { idea, embedding, duplicatesPrevented: rejected.length, rejected, attempts: attempt + 1 };
    }

    rejected.push({ title: idea.title, match: dup });
    rejectedAvoid.unshift(
      { title: idea.title, concept },
      { title: dup.idea.title, concept: dup.idea.concept },
    );
    void logDuplicatePrevented({
      userId: options.userId,
      candidateTitle: idea.title,
      matchedTitle: dup.idea.title,
      matchedIdeaId: dup.idea.id,
      similarity: Number(dup.similarity.toFixed(4)),
      reason: dup.reason,
      attempt: attempt + 1,
    });
    if (!bestFallback || dup.similarity < bestFallback.score) bestFallback = { idea, embedding, score: dup.similarity };
    // Also avoid near-identical titles by adding them to exclusions.
    exclusionTitles.push(idea.title);
  }

  // All attempts were flagged; return the least similar candidate rather than failing.
  const fallback = bestFallback!;
  return { idea: fallback.idea, embedding: fallback.embedding, duplicatesPrevented: rejected.length, rejected, attempts: MAX_DUPLICATE_RETRIES + 1 };
}

export { isShortPunchyTitle };
