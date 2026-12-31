import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

delete process.env.TURSO_DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.SUPABASE_URL;
process.env.COOLDOWN_SECONDS = "15";
process.env.DAILY_AI_LIMIT = "20";

import { createBot } from "../lib/bot";
import { blockText, buildDocx, chapterBlocks, chunkBlocks, documentFilename } from "../lib/document";
import { generateChapter, GenerationError } from "../lib/generator";
import { claimUpdate, getState, resetMemoryStore, updateState } from "../lib/store";
import type { Messenger, TelegramUpdate } from "../lib/telegram";
import type { CapstoneInput, Chapter, Idea } from "../lib/types";

const input: CapstoneInput = {
  title: "BayanDocs: Barangay Document System",
  description: "Residents wait in long lines to request barangay certificates.",
  client: "Barangay Dolores, Taytay, Rizal",
  users: "Residents and barangay staff",
};

const chapter: Chapter = {
  introduction: [
    "Introduction paragraph with <special> & characters.",
    "Philippine local government units face increasing demand for digital services.",
    "Barangay Dolores needs a streamlined platform.",
  ],
  generalObjective: "The general objective of the project is to design and develop BayanDocs.",
  specificObjectives: [
    "Develop an online request and tracking portal for residents.",
    "Assess the quality of the developed system using the Quality Assurance Test Plan at a 95% passing rate.",
    "Determine the level of acceptability using ISO/IEC 25010 across all eight quality characteristics.",
  ],
  scope: ["The system covers online barangay document requests and approval workflows."],
  userRoles: [
    { role: "Admin", privileges: "Manages accounts, templates, and approvals." },
    { role: "Resident", privileges: "Submits requests and tracks status." },
  ],
  limitations: ["Requires an active internet connection."],
  significanceIntro: "This project is expected to benefit the following stakeholders:",
  significance: [
    { beneficiary: "Client Organization", details: "Streamlines barangay operations." },
    { beneficiary: "Residents", details: "Request certificates without long queues." },
    { beneficiary: "Project Team", details: "Applies full-stack skills to civic tech." },
    { beneficiary: "Future Project Team", details: "Serves as a reference for future LGU systems." },
  ],
  termsIntro: "For a better understanding of the paper, the project team listed down terms:",
  terms: ["Alpha", "Beta", "Delta", "Gamma", "ISO/IEC 25010", "Portal"].map((term) => ({
    term,
    definition: "Operational definition for " + term + ".",
  })),
};

const idea: Idea = {
  ...input,
  sector: "Government",
  features: ["Online requests"],
  technologies: ["Next.js"],
};

beforeEach(() => {
  resetMemoryStore();
  process.env.COOLDOWN_SECONDS = "15";
  process.env.DAILY_AI_LIMIT = "20";
});

function fixture(overrides: Parameters<typeof createBot>[0] = {}) {
  const messages: string[] = [];
  const documents: { filename: string; buffer: Buffer }[] = [];
  let buttons: string[] = [];
  const tg: Messenger = {
    async send(_chat, text, keyboard) {
      messages.push(text);
      buttons = keyboard?.flat().map((b) => b.callback_data) ?? buttons;
    },
    async rich(_chat, chunk, keyboard) {
      messages.push(chunk.html);
      buttons = keyboard?.flat().map((b) => b.callback_data) ?? buttons;
    },
    async document(_chat, buffer, filename, _caption, keyboard) {
      documents.push({ filename, buffer });
      if (keyboard) buttons = keyboard.flat().map((b) => b.callback_data);
    },
    async answer() {},
    async typing() {},
  };
  const handle = createBot({
    telegram: tg,
    chapter: async () => chapter,
    idea: async () => idea,
    ...overrides,
  });
  const chat = { id: 123, type: "private" };
  const send = (text: string) => {
    const update: TelegramUpdate = { message: { message_id: 1, chat, from: { id: 123, first_name: "Aldrin" }, text } };
    return handle(update);
  };
  const click = (data: string) =>
    handle({ callback_query: { id: "cb", from: { id: 123 }, message: { message_id: 1, chat }, data } });
  const complete = async () => {
    await send("/chapter1");
    for (const answer of [input.title, input.description, input.client, input.users]) await send(answer);
  };
  return { send, click, complete, messages, documents, buttons: () => buttons };
}

test("welcome, guided Chapter 1, Word delivery, and redownload", async () => {
  let received: CapstoneInput | undefined;
  const f = fixture({
    chapter: async (value) => {
      received = value;
      return chapter;
    },
  });
  await f.send("/start");
  assert.match(f.messages[0], /Welcome to Capstone Idea Generator/);
  await f.send("/chapter1");
  await f.send("x");
  assert.match(f.messages.at(-1)!, /between 4 and 120 characters/);
  await f.send("An incorrect initial title");
  await f.send("/back");
  for (const answer of Object.values(input)) await f.send(answer);
  assert.deepEqual(received, input);
  assert.equal(f.documents.length, 1);
  assert.equal(f.documents[0].buffer.subarray(0, 2).toString(), "PK");
  assert.match(f.documents[0].filename, /\.docx$/);
  await f.send("/download");
  assert.equal(f.documents.length, 2);
});

test("cancel stops the questionnaire and an active generation", async () => {
  let calls = 0;
  const f = fixture({
    chapter: async (_input, options) => {
      calls++;
      await new Promise<void>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new GenerationError("cancelled", "Cancelled")));
      });
      return chapter;
    },
  });
  await f.send("/chapter1");
  await f.send("/cancel");
  assert.equal((await getState(123)).step, undefined);

  const running = f.complete();
  for (let i = 0; i < 100 && calls === 0; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 1);
  await f.send("/cancel");
  await running;
  assert.equal(f.documents.length, 0);
  assert.equal((await getState(123)).job, undefined);
});

test("rate limits preserve input and failed generations refund quota", async () => {
  let fail = true;
  const f = fixture({
    chapter: async () => {
      if (fail) throw new GenerationError("rate_limit", "limited", true);
      return chapter;
    },
  });
  await f.complete();
  assert.match(f.messages.at(-1)!, /quota/);
  assert.equal((await getState(123)).dailyCount, 0);
  fail = false;
  await updateState(123, (s) => { s.input = input; });
  await f.click("gen:ch1");
  assert.equal(f.documents.length, 1);
  await f.click("gen:ch1");
  assert.match(f.messages.at(-1)!, /Please wait/);
  await updateState(123, (s) => { s.lastRequest = 0; });
  process.env.DAILY_AI_LIMIT = "1";
  await f.click("gen:ch1");
  assert.match(f.messages.at(-1)!, /today's generation limit/);
});

test("idea workspace opens Chapters submenu and generates Chapter 1", async () => {
  const f = fixture();
  await f.send("/random");
  const chBtn = f.buttons().find((b) => b.startsWith("menu:chapters:"));
  assert.ok(chBtn);
  await f.click(chBtn!);
  await updateState(123, (s) => { s.lastRequest = 0; });
  await f.click("gen:ch1");
  assert.equal(f.documents.length, 1);
  assert.deepEqual((await getState(123)).chapterInput, input);
});

test("long content is split into safe Telegram messages without losing text", async () => {
  const long: Chapter = {
    ...chapter,
    introduction: [
      ...chapter.introduction,
      "Text with <tags> & emoji 😀 ".repeat(500),
      "&😀".repeat(2500),
    ],
  };
  const blocks = chapterBlocks(input, long);
  const chunks = chunkBlocks(blocks);
  assert.ok(chunks.length > 3);
  for (const chunk of chunks) {
    assert.ok(chunk.html.length <= 4096, "HTML chunk too long");
    assert.ok(chunk.text.length <= 4096, "plain chunk too long");
    assert.equal((chunk.html.match(/<b>/g) ?? []).length, (chunk.html.match(/<\/b>/g) ?? []).length);
    assert.ok(!/[\uD800-\uDBFF]$/.test(chunk.text));
  }
  const normalize = (s: string) => s.replace(/\s+/g, "");
  assert.equal(normalize(chunks.map((c) => c.text).join("")), normalize(blocks.map(blockText).join("")));
  assert.ok(chunks.some((c) => c.html.includes("&lt;special&gt; &amp;")));
  assert.equal(documentFilename("../../Hello / World"), "hello-world-chapter1.docx");
  const doc = await buildDocx(input, chapter);
  assert.ok(doc.length > 1000);
});

test("Gemini retries truncated responses and reports blocked content", async () => {
  let calls = 0;
  const result = await generateChapter(input, {
    retryDelayMs: 0,
    request: async () => {
      calls++;
      return calls === 1
        ? { text: "{}", finishReason: "MAX_TOKENS" }
        : { text: JSON.stringify(chapter), finishReason: "STOP" };
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.generalObjective, chapter.generalObjective);
  await assert.rejects(
    generateChapter(input, {
      retryDelayMs: 0,
      request: async () => ({ blocked: true }),
    }),
    (error: unknown) => error instanceof GenerationError && error.kind === "blocked",
  );
});

test("database storage persists state and deduplicates updates", async () => {
  const dir = await mkdtemp(join(tmpdir(), "capstone-test-"));
  process.env.TURSO_DATABASE_URL = "file:" + join(dir, "test.db");
  try {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        updateState(456, (s) => {
          s.dailyCount += 1;
        }),
      ),
    );
    assert.equal((await getState(456)).dailyCount, 5);
    assert.equal(await claimUpdate(10), true);
    assert.equal(await claimUpdate(10), false);
  } finally {
    delete process.env.TURSO_DATABASE_URL;
    await rm(dir, { recursive: true, force: true });
  }
});
