import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cosineSimilarity,
  findDuplicate,
  generateUniqueIdea,
  lexicalConceptSimilarity,
  normalizeTitle,
  resetMemoryRegistry,
  saveIdeaToRegistry,
  loadIdeaRegistry,
  titleSimilarity,
  countDuplicatesPrevented,
  type StoredIdea,
} from "../lib/uniqueness";
import { techStackBlocks } from "../lib/document";
import type { Idea } from "../lib/types";

delete process.env.SUPABASE_DB_URL;
delete process.env.SUPABASE_URL;

function stored(id: number, userId: number, title: string, concept: string, embedding: number[] | null): StoredIdea {
  return { id, userId, title, titleKey: normalizeTitle(title), concept, industry: null, projectType: null, techStack: null, embedding, createdAt: new Date().toISOString() };
}

test("title similarity catches exact, near, and renamed titles", () => {
  assert.equal(titleSimilarity("AgriSense: Smart Crop Advisory System", "agrisense smart crop advisory system"), 1);
  assert.ok(titleSimilarity("AgriSense: Smart Crop Advisory System", "AgriSense: Crop Advisory Platform") >= 0.6);
  assert.ok(titleSimilarity("MedTrack: Clinic Queue Manager", "BayanDocs: Barangay Document System") < 0.6);
});

test("findDuplicate flags same concept under a different title", () => {
  const registry = [stored(1, 5, "AgriSense: Smart Crop Advisory System", "Advises farmers on crops", [1, 0, 0])];
  const renamed = findDuplicate({ title: "FarmWise: Intelligent Planting Guide", concept: "Guides farmers on crop choices", embedding: [0.98, 0.1, 0] }, registry, 5);
  assert.ok(renamed);
  assert.equal(renamed!.reason, "same_concept");
  const different = findDuplicate({ title: "FloodWatch: Barangay Early Warning", concept: "Warns residents of floods", embedding: [0, 1, 0] }, registry, 5);
  assert.equal(different, null);
  const sameTitle = findDuplicate({ title: "AgriSense Smart Crop Advisory System", concept: "x", embedding: [0, 0, 1] }, registry, 9);
  assert.equal(sameTitle!.reason, "same_title");
  assert.ok(cosineSimilarity([1, 0], [1, 0]) > 0.999);
  assert.ok(lexicalConceptSimilarity("farmers crop advisory planting", "crop advisory for farmers") > 0.6);
});

test("generateUniqueIdea regenerates duplicates and records them", async () => {
  resetMemoryRegistry();
  await saveIdeaToRegistry({ userId: 1, title: "AgriSense: Smart Crop Advisory System", concept: "Advises farmers on crops", embedding: [1, 0, 0] });
  const vectors: Record<string, number[]> = {
    "FarmWise: Intelligent Planting Guide": [0.99, 0.05, 0],
    "FloodWatch: Barangay Early Warning": [0, 1, 0],
  };
  const titles = ["FarmWise: Intelligent Planting Guide", "FloodWatch: Barangay Early Warning"];
  let calls = 0;
  const avoidSeen: number[] = [];
  const result = await generateUniqueIdea("Agriculture", [], {
    userId: 2,
    selection: { industry: "Agriculture", projectType: "Web App", techStack: "Random" },
    registryLoader: loadIdeaRegistry,
    embedder: async (texts) => texts.map((t) => vectors[Object.keys(vectors).find((k) => t.startsWith(k))!] ?? [0, 0, 1]),
    generator: (async (_s: string, _r: string[], opts: { avoid?: unknown[] }) => {
      avoidSeen.push(opts.avoid?.length ?? 0);
      const title = titles[Math.min(calls, titles.length - 1)];
      calls++;
      return { title, description: "d", client: "c", users: "u", sector: "Agriculture", features: ["f"], technologies: ["t"] } as Idea;
    }) as never,
  });
  assert.equal(result.idea.title, "FloodWatch: Barangay Early Warning");
  assert.equal(result.duplicatesPrevented, 1);
  assert.equal(calls, 2);
  assert.ok(avoidSeen[1] > avoidSeen[0], "retry should pass rejected ideas as avoid list");
  assert.equal(await countDuplicatesPrevented(), 1);
});

test("tech stack blocks render layers and requirements", () => {
  const blocks = techStackBlocks({
    selectedStack: "React / Next.js",
    overview: "Fits the project.",
    layers: [
      { layer: "Frontend", recommendation: "Next.js", reason: "Fast." },
      { layer: "Backend", recommendation: "Next.js API routes", reason: "Simple." },
      { layer: "Database", recommendation: "PostgreSQL", reason: "Relational." },
      { layer: "Hosting/Deployment", recommendation: "Vercel", reason: "Free tier." },
    ],
    developmentHardware: ["8 GB RAM"],
    developmentSoftware: ["Node.js"],
    userHardware: ["Smartphone"],
    userSoftware: ["Modern browser"],
  });
  const text = JSON.stringify(blocks);
  assert.match(text, /Frontend/);
  assert.match(text, /End users/);
});
