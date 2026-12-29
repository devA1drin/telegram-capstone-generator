import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createBot } from "../lib/bot";
import { chunkBlocks, ideaBlocks } from "../lib/document";
import { validDatabase } from "../lib/generator";
import { resetMemoryStore, updateState } from "../lib/store";
import { commands, type Keyboard, type Messenger } from "../lib/telegram";
import type { TelegramChunk } from "../lib/document";
import type { CapstoneInput, Idea, IdeaSelection } from "../lib/types";

const sample: Idea = {
  title: "Clinic Queue <Manager> & Tracker",
  description: "A web system that lets rural patients check clinic queues.",
  client: "Rural Health Unit, Taytay, Rizal",
  users: "Patients and clinic staff",
  sector: "Healthcare",
  projectType: "Web App",
  problems: ["Patients wait without knowing their queue position."],
  objectives: ["To develop an online clinic queue system."],
  features: ["Queue tracking"],
  technologies: ["React / Next.js"],
  sdgs: [{ number: 3, relevance: "Improves access to health services." }],
  chapterStarter: ["Rural clinics often serve many patients.", "This study proposes a clinic queue system."],
  database: [
    {
      table: "patients",
      columns: [
        { name: "patient_id", type: "INTEGER", primaryKey: true, references: "none" },
        { name: "full_name", type: "VARCHAR(100)", primaryKey: false, references: "none" },
      ],
    },
    {
      table: "visits",
      columns: [
        { name: "visit_id", type: "INTEGER", primaryKey: true, references: "none" },
        { name: "patient_id", type: "INTEGER", primaryKey: false, references: "patients.patient_id" },
      ],
    },
  ],
};

beforeEach(() => {
  resetMemoryStore();
  process.env.COOLDOWN_SECONDS = "0";
  process.env.DAILY_AI_LIMIT = "20";
});

function setup(idea: Idea = sample) {
  const sent: { edited: boolean; messageId?: number; content: TelegramChunk; keyboard: Keyboard }[] = [];
  const selections: (IdeaSelection | undefined)[] = [];
  let chapterInput: CapstoneInput | undefined;
  const tg: Messenger = {
    async send() { throw new Error("Expected signed HTML message"); },
    async rich(_chat, content, keyboard = []) {
      sent.push({ edited: false, content, keyboard });
    },
    async edit(_chat, messageId, content, keyboard = []) {
      sent.push({ edited: true, messageId, content, keyboard });
    },
    async document(_chat, _buffer, _filename, caption) {
      sent.push({ edited: false, content: { html: caption, text: caption }, keyboard: [] });
    },
    async answer() {},
    async typing() {},
  };
  const handle = createBot({
    telegram: tg,
    idea: async (_sector, _recent, options) => {
      selections.push(options?.selection);
      return idea;
    },
    chapter: async (input) => {
      chapterInput = input;
      throw new Error("Stop after capturing input");
    },
  });
  const chat = { id: 7, type: "private" };
  const send = (text: string) =>
    handle({ message: { message_id: 1, chat, from: { id: 7 }, text } });
  const last = () => sent[sent.length - 1];
  const press = (label: string) => {
    const button = last().keyboard.flat().find((b) => b.text === label);
    assert.ok(button, "Missing button: " + label);
    return handle({
      callback_query: {
        id: "callback",
        from: { id: 7 },
        message: { message_id: 42, chat },
        data: button!.callback_data,
      },
    });
  };
  return { sent, selections, send, press, last, handle, chapter: () => chapterInput };
}

test("start and three-step navigation edit the same message", async () => {
  const f = setup();
  await f.send("/start");
  assert.match(f.last().content.html, /^<b>Welcome to Capstone Idea Generator<\/b>/);
  assert.match(f.last().content.html, /Step 1 of 3: Select an <b>industry<\/b>, or send \/random/);
  assert.deepEqual(f.last().keyboard[0].map((b) => b.text), ["Random"]);
  assert.deepEqual(f.last().keyboard[1].map((b) => b.text), ["Healthcare", "Education"]);
  assert.equal(f.last().keyboard.flat().length, 15);

  await f.press("Healthcare");
  assert.equal(f.last().edited, true);
  assert.equal(f.last().messageId, 42);
  assert.match(f.last().content.html, /Industry: Healthcare\n\nStep 2 of 3: Choose a <b>project type<\/b>/);
  assert.equal(f.last().keyboard.flat().length, 12);

  await f.press("Back to Industry");
  assert.match(f.last().content.text, /Step 1 of 3/);
  await f.press("Healthcare");
  await f.press("Web App");
  assert.match(f.last().content.html, /Project Type: Web App\n\nStep 3 of 3: Choose a <b>tech stack<\/b>/);
  assert.equal(f.last().keyboard.flat().length, 16);

  await f.press("Back to Project Type");
  assert.match(f.last().content.text, /Step 2 of 3/);
  await f.press("Web App");
  await f.press("React / Next.js");

  const summary = f.sent.find((m) => m.content.text.startsWith("Selections Complete"));
  assert.ok(summary);
  assert.equal(summary!.edited, true);
  assert.equal(summary!.keyboard.length, 0);
  assert.match(summary!.content.html, /• Industry: Healthcare\n• Project Type: Web App\n• Tech Stack: React \/ Next\.js\n\nGenerating your capstone idea\.\.\./);
  assert.deepEqual(f.selections[0], {
    industry: "Healthcare",
    projectType: "Web App",
    techStack: "React / Next.js",
  });
  assert.deepEqual(f.last().keyboard.flat().map((b) => b.text), [
    "Generate Full Chapter 1", "Regenerate", "New Idea",
  ]);

  await f.press("Regenerate");
  assert.deepEqual(f.selections[1], f.selections[0]);
  await f.press("New Idea");
  assert.match(f.last().content.text, /Step 1 of 3/);

  for (const message of f.sent) {
    assert.ok(message.content.html.endsWith(
      '— Developed by <a href="https://github.com/devA1drin">devA1drin</a>',
    ));
    for (const button of message.keyboard.flat()) {
      assert.ok(Buffer.byteLength(button.callback_data) <= 64);
    }
  }
});

test("custom tech stack, random ideas, cancellation, and command menu", async () => {
  const f = setup();
  await f.send("/start");
  await f.press("Education");
  await f.press("Mobile App");
  await f.press("Custom...");
  assert.match(f.last().content.text, /Type the tech stack/);
  await f.send("Svelte & <Node>");
  assert.equal(f.selections[0]?.techStack, "Svelte & <Node>");
  assert.ok(f.sent.some((m) => m.content.html.includes("Svelte &amp; &lt;Node&gt;")));

  await f.send("/random");
  assert.deepEqual(f.selections.at(-1), {
    industry: "Random",
    projectType: "Random",
    techStack: "Random",
  });

  await f.send("/start");
  await f.press("Random");
  await f.press("Random");
  await f.press("Custom...");
  await f.send("/cancel");
  assert.match(f.last().content.text, /^Cancelled/);

  assert.deepEqual(commands.map((c) => c.command), [
     "start", "random", "chapter1", "download", "help", "cancel", "back",
  ]);
});

test("full Chapter 1 from an idea accepts a client and location", async () => {
  const f = setup({ ...sample, client: "" });
  await f.send("/random");
  await f.press("Generate Full Chapter 1");
  assert.match(f.last().content.text, /Who is your target client/);
  assert.equal(f.last().keyboard.flat().some((b) => b.text === "Use Suggested Client"), false);
  await f.send("x");
  assert.match(f.last().content.text, /3 to 300 characters/);
  await updateState(7, (s) => { s.lastRequest = 0; });
  await f.send("Municipal Health Office, Morong, Rizal");
  assert.equal(f.chapter()?.client, "Municipal Health Office, Morong, Rizal");
  assert.equal(f.chapter()?.title, sample.title);
  assert.match(f.chapter()?.description ?? "", /React \/ Next\.js/);
});

test("detailed ideas render SDGs and split escaped monospace schemas safely", () => {
  const long: Idea = structuredClone(sample);
  long.database = Array.from({ length: 20 }, (_, i) => ({
    table: "table_" + i,
    columns: [
      { name: "id", type: "INTEGER", primaryKey: true, references: "none" },
      ...Array.from({ length: 8 }, (_, j) => ({
        name: "column_" + j,
        type: "VARCHAR(20) CHECK < & >",
        primaryKey: false,
        references: "none",
      })),
    ],
  }));
  long.database[0].columns.push({
    name: "very_long",
    type: "<&>".repeat(3000),
    primaryKey: false,
    references: "none",
  });

  const chunks = chunkBlocks(ideaBlocks(long));
  assert.ok(chunks.length > 2);
  const all = chunks.map((c) => c.html).join("\n");
  assert.match(all, /SDG 3: Good Health and Well-being/);
  assert.match(all, /Clinic Queue &lt;Manager&gt; &amp; Tracker/);
  for (const c of chunks) {
    assert.ok(c.html.length + 100 <= 4096);
    for (const tag of ["b", "i", "pre"]) {
      assert.equal(
        (c.html.match(new RegExp("<" + tag + ">", "g")) ?? []).length,
        (c.html.match(new RegExp("</" + tag + ">", "g")) ?? []).length,
      );
    }
    assert.equal(c.html.replace(/<\/?(b|i|pre)>/g, "").includes("<"), false);
  }

  assert.equal(validDatabase(sample.database!), true);
  const invalid = structuredClone(sample.database!);
  invalid[1].columns[1].references = "missing.patient_id";
  assert.equal(validDatabase(invalid), false);
});
