import { randomUUID } from "node:crypto";
import { recordEvent, recordProfile } from "./analytics";
import {
  chaptersSubmenu,
  diagramsSubmenu,
  downloadsSubmenu,
  ideaHubKeyboard,
  industries,
  industryMenu,
  projectMenu,
  projectTypes,
  randomSelection,
  selectionSummary,
  techMenu,
  techStacks,
  view,
  welcome,
} from "./choices";
import { isAllowed, positiveInt } from "./config";
import {
  renderClassPng,
  renderDfd0Png,
  renderDfd1Png,
  renderErdPng,
  renderFlowchartPng,
  renderSequencePng,
  renderUseCasePng,
} from "./diagrams";
import {
  buildChapter2Docx,
  buildChapter3Docx,
  buildDefensePackDocx,
  buildDocx,
  buildFullManuscriptDocx,
  chapter2Blocks,
  chapter3Blocks,
  chapterBlocks,
  chunkBlocks,
  defensePackBlocks,
  documentFilename,
  escapeHtml,
  ideaBlocks,
  techStackBlocks,
  sanitizeFilename,
  type EmbeddedDiagram,
  type TelegramChunk,
} from "./document";
import {
  generateChapter,
  generateChapter2,
  generateChapter3,
  generateDefensePack,
  generateErdTables,
  generateFlowAndDfd,
  generateIdea,
  generateUmlSpecs,
  GenerationError,
  userErrorMessage,
} from "./generator";
import {
  conceptText,
  generateUniqueIdea,
  saveIdeaToRegistry,
} from "./uniqueness";
import { getState, updateState } from "./store";
import {
  messenger as defaultMessenger,
  signedMessenger,
  type Keyboard,
  type Messenger,
  type TelegramUpdate,
  type TelegramUser,
} from "./telegram";
import type {
  AnalyticsFeature,
  CapstoneInput,
  IdeaSelection,
  UserState,
} from "./types";

const QUESTIONS = [
  {
    label: "Project Title",
    min: 4,
    max: 120,
    prompt:
      "<b>Step 1 of 4 — Project Title</b>\n\nSend a short, punchy capstone title (3–8 words, big concept).\n<i>Example: AgriSense: Smart Crop Advisory System</i>",
  },
  {
    label: "Project Description & Problem",
    min: 15,
    max: 800,
    prompt:
      "<b>Step 2 of 4 — Problem &amp; Concept</b>\n\nBriefly describe the operational problem and what your proposed system will do.",
  },
  {
    label: "Client & Location",
    min: 4,
    max: 200,
    prompt:
      "<b>Step 3 of 4 — Client &amp; Location</b>\n\nWho is the target client or beneficiary, and where in the Philippines are they located?",
  },
  {
    label: "Target Users",
    min: 3,
    max: 200,
    prompt:
      "<b>Step 4 of 4 — Target Users</b>\n\nWho will use the system? (e.g., Residents, Barangay Staff, and Administrators)",
  },
];

const HELP_VIEW = view(
  "<b>Capstone Project Generator — Help</b>\n\n" +
  "Generate short, punchy capstone ideas, full Philippine-format Chapters 1–3, Title Defense Packs, and crisp PNG diagrams.\n\n" +
  "<b>Commands</b>\n" +
  "/start — Choose industry, project type, and tech stack\n" +
  "/random — Generate a random capstone idea immediately\n" +
  "/chapter1 — Write Chapter 1 (or start guided builder)\n" +
  "/chapter2 — Write Chapter 2 (RRL &amp; IPO Framework)\n" +
  "/chapter3 — Write Chapter 3 (Methodology &amp; Evaluation)\n" +
  "/defense — Generate Title Defense Pack (3 titles, Q&amp;As, slides)\n" +
  "/diagrams — Generate Flowchart, DFD, ERD, and UML PNGs\n" +
  "/download — Download Word (.docx) files &amp; Full Manuscript\n" +
  "/back — Go back to the previous question\n" +
  "/cancel — Cancel the current action",
);

const JOB_LEASE_MS = 260_000;
const activeRuns = new Map<number, AbortController>();

export interface BotDependencies {
  telegram?: Messenger;
  chapter?: typeof generateChapter;
  chapter2?: typeof generateChapter2;
  chapter3?: typeof generateChapter3;
  defense?: typeof generateDefensePack;
  idea?: typeof generateIdea;
  uniqueIdea?: typeof generateUniqueIdea;
  flowDfd?: typeof generateFlowAndDfd;
  uml?: typeof generateUmlSpecs;
  erd?: typeof generateErdTables;
  now?: () => number;
}

function parseCommand(text: string): { name: string; arg: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const [head, ...rest] = trimmed.split(/\s+/);
  const name = head.slice(1).split("@")[0].toLowerCase();
  return { name, arg: rest.join(" ").trim() };
}

function todayKey(nowMs: number): string {
  const manila = new Date(nowMs + 8 * 3600 * 1000);
  return manila.toISOString().slice(0, 10);
}

function resolveInput(state: UserState): CapstoneInput | null {
  if (state.chapterInput) return state.chapterInput;
  if (state.input) return state.input;
  if (state.idea) {
    return {
      title: state.idea.title,
      description: state.idea.description,
      client: state.idea.client,
      users: state.idea.users,
    };
  }
  return null;
}

function availableDocs(state: UserState) {
  return {
    ch1: Boolean(state.chapter),
    ch2: Boolean(state.chapter2),
    ch3: Boolean(state.chapter3),
    defense: Boolean(state.defensePack),
  };
}

function questionKeyboard(step: number): Keyboard {
  const row: Keyboard[number] = [];
  if (step > 0) row.push({ text: "← Back", callback_data: "chapter:back" });
  row.push({ text: "Cancel", callback_data: "chapter:cancel" });
  return [row];
}

export function createBot(deps: BotDependencies = {}) {
  const tg = signedMessenger(deps.telegram ?? defaultMessenger);
  const genCh1 = deps.chapter ?? generateChapter;
  const genCh2 = deps.chapter2 ?? generateChapter2;
  const genCh3 = deps.chapter3 ?? generateChapter3;
  const genDef = deps.defense ?? generateDefensePack;
  const genIdea = deps.idea;
  const genUnique = deps.uniqueIdea ?? generateUniqueIdea;
  const genFlowDfd = deps.flowDfd ?? generateFlowAndDfd;
  const genUml = deps.uml ?? generateUmlSpecs;
  const genErd = deps.erd ?? generateErdTables;
  const now = deps.now ?? Date.now;

  async function showView(
    chatId: number,
    messageId: number | undefined,
    chunk: TelegramChunk,
    keyboard?: Keyboard,
  ) {
    if (messageId && tg.edit) await tg.edit(chatId, messageId, chunk, keyboard);
    else await tg.rich(chatId, chunk, keyboard);
  }

  async function sendChunks(
    chatId: number,
    chunks: TelegramChunk[],
    finalKeyboard?: Keyboard,
  ) {
    for (let i = 0; i < chunks.length; i++) {
      await tg.rich(chatId, chunks[i], i === chunks.length - 1 ? finalKeyboard : undefined);
    }
  }

  async function reserveJob(
    userId: number,
    chatId: number,
  ): Promise<{ jobId: string; controller: AbortController } | null> {
    const currentNow = now();
    const cooldownMs = positiveInt("COOLDOWN_SECONDS", 15) * 1000;
    const dailyLimit = positiveInt("DAILY_AI_LIMIT", 20);
    const day = todayKey(currentNow);
    const jobId = randomUUID();

    const check = await updateState(userId, (state) => {
      if (state.job && state.job.until > currentNow) {
        return { ok: false as const, reason: "busy" as const };
      }
      if (cooldownMs > 0 && state.lastRequest > 0 && currentNow - state.lastRequest < cooldownMs) {
        const waitSec = Math.ceil((cooldownMs - (currentNow - state.lastRequest)) / 1000);
        return { ok: false as const, reason: "cooldown" as const, waitSec };
      }
      const count = state.day === day ? state.dailyCount : 0;
      if (dailyLimit > 0 && count >= dailyLimit) {
        return { ok: false as const, reason: "daily" as const };
      }
      state.lastRequest = currentNow;
      state.day = day;
      state.dailyCount = count + 1;
      state.job = { id: jobId, until: currentNow + JOB_LEASE_MS };
      return { ok: true as const };
    });

    if (!check.ok) {
      if (check.reason === "busy") {
        await tg.send(chatId, "I am still working on your previous request. Send /cancel to stop it.");
      } else if (check.reason === "cooldown") {
        await tg.send(chatId, "Please wait " + check.waitSec + "s before starting another generation.");
      } else {
        await tg.send(chatId, "You have reached today's generation limit. Please try again tomorrow.");
      }
      return null;
    }

    const controller = new AbortController();
    activeRuns.set(userId, controller);
    return { jobId, controller };
  }

  async function releaseJob(userId: number, jobId: string, controller: AbortController) {
    if (activeRuns.get(userId) === controller) activeRuns.delete(userId);
    await updateState(userId, (state) => {
      if (state.job?.id === jobId) state.job = undefined;
    });
  }

  async function runWithTracking(
    userId: number,
    chatId: number,
    feature: AnalyticsFeature,
    meta: { title?: string; selection?: IdeaSelection },
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    const lease = await reserveJob(userId, chatId);
    if (!lease) return;
    const startedAt = now();
    const timer = setInterval(() => {
      void tg.typing(chatId);
    }, 4500);
    await tg.typing(chatId);

    try {
      await work(lease.controller.signal);
      const latest = await getState(userId);
      void recordEvent({
        userId,
        feature,
        status: "success",
        title: meta.title ?? resolveInput(latest)?.title,
        industry: meta.selection?.industry ?? latest.lastSelection?.industry ?? latest.idea?.sector,
        projectType: meta.selection?.projectType ?? latest.lastSelection?.projectType ?? latest.idea?.projectType,
        techStack: meta.selection?.techStack ?? latest.lastSelection?.techStack,
        durationMs: now() - startedAt,
      });
    } catch (error) {
      await updateState(userId, (s) => {
        if (s.dailyCount > 0) s.dailyCount -= 1;
        s.lastRequest = 0;
      });
      if (error instanceof GenerationError && error.kind === "cancelled") return;
      const kind = error instanceof GenerationError ? error.kind : "error";
      const errMsg = error instanceof Error ? error.message : String(error);
      void recordEvent({
        userId,
        feature,
        status: "error",
        title: meta.title,
        industry: meta.selection?.industry,
        projectType: meta.selection?.projectType,
        techStack: meta.selection?.techStack,
        durationMs: now() - startedAt,
        errorKind: kind,
        errorMessage: errMsg,
      });
      await tg.send(chatId, userErrorMessage(error), [[{ text: "Main Menu", callback_data: "idea:menu" }]]);
    } finally {
      clearInterval(timer);
      await releaseJob(userId, lease.jobId, lease.controller);
    }
  }

  async function runIdea(
    userId: number,
    chatId: number,
    selection: IdeaSelection,
    messageId?: number,
  ) {
    await showView(chatId, messageId, selectionSummary(selection));
    await runWithTracking(userId, chatId, "idea", { selection }, async (signal) => {
      const state = await getState(userId);
      const result = genIdea
        ? { idea: await genIdea(selection.industry, state.recentTitles, { selection, signal }), embedding: null, duplicatesPrevented: 0 }
        : await genUnique(selection.industry, state.recentTitles, { selection, signal, userId });
      const idea = result.idea;
      if (result.duplicatesPrevented > 0) {
        console.info(`Uniqueness check regenerated ${result.duplicatesPrevented} duplicate candidate(s)`);
      }
      await saveIdeaToRegistry({
        userId,
        title: idea.title,
        concept: conceptText(idea),
        industry: idea.sector || selection.industry,
        projectType: idea.projectType || selection.projectType,
        techStack: selection.techStack,
        embedding: result.embedding,
      });
      const ideaId = randomUUID().slice(0, 8);
      await updateState(userId, (s) => {
        s.step = undefined;
        s.answers = [];
        s.customStack = undefined;
        s.lastSelection = selection;
        s.lastSector = selection.industry;
        s.idea = { ...idea, id: ideaId };
        s.input = {
          title: idea.title,
          description: idea.description,
          client: idea.client,
          users: idea.users,
        };
        s.chapterInput = s.input;
        s.chapter = undefined;
        s.chapter2 = undefined;
        s.chapter3 = undefined;
        s.defensePack = undefined;
        s.diagramSpecs = undefined;
        s.recentTitles = [...s.recentTitles.slice(-14), idea.title];
      });
      await sendChunks(chatId, chunkBlocks(ideaBlocks(idea)), ideaHubKeyboard(ideaId));
    });
  }

  async function runChapter1(
    userId: number,
    chatId: number,
    input: CapstoneInput,
    messageId?: number,
  ) {
    await showView(
      chatId,
      messageId,
      view(
        "<b>Generating Chapter 1</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Drafting Introduction, Objectives (with QA 95% &amp; ISO/IEC 25010), Scope &amp; Limitations, Significance, and Definitions of Terms...</i>",
      ),
    );
    await runWithTracking(userId, chatId, "chapter1", { title: input.title }, async (signal) => {
      const chapter = await genCh1(input, { signal });
      let ideaId: string | undefined;
      await updateState(userId, (s) => {
        s.step = undefined;
        s.answers = [];
        s.chapterInput = input;
        s.input = input;
        s.chapter = chapter;
        ideaId = s.idea?.id;
      });
      await sendChunks(chatId, chunkBlocks(chapterBlocks(input, chapter)));
      const docx = await buildDocx(input, chapter);
      await tg.document(
        chatId,
        docx,
        documentFilename(input.title, "chapter1"),
        "Chapter 1 (Word) — " + input.title,
        chaptersSubmenu(input.title, ideaId).keyboard,
      );
    });
  }

  async function runChapter2(userId: number, chatId: number, messageId?: number) {
    const state = await getState(userId);
    const input = resolveInput(state);
    if (!input) {
      await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first so I have your project details.", [
        [{ text: "Main Menu", callback_data: "idea:menu" }],
      ]);
      return;
    }
    await showView(
      chatId,
      messageId,
      view(
        "<b>Generating Chapter 2</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Drafting Review of Related Literature &amp; Studies, Synthesis, and IPO Conceptual Framework...</i>",
      ),
    );
    await runWithTracking(userId, chatId, "chapter2", { title: input.title }, async (signal) => {
      const ch2 = await genCh2(input, { signal });
      let ideaId: string | undefined;
      await updateState(userId, (s) => {
        s.chapterInput = input;
        s.chapter2 = ch2;
        ideaId = s.idea?.id;
      });
      await sendChunks(chatId, chunkBlocks(chapter2Blocks(input, ch2)));
      const docx = await buildChapter2Docx(input, ch2);
      await tg.document(
        chatId,
        docx,
        documentFilename(input.title, "chapter2"),
        "Chapter 2 (Word) — " + input.title,
        chaptersSubmenu(input.title, ideaId).keyboard,
      );
    });
  }

  async function runChapter3(userId: number, chatId: number, messageId?: number) {
    const state = await getState(userId);
    const input = resolveInput(state);
    if (!input) {
      await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first so I have your project details.", [
        [{ text: "Main Menu", callback_data: "idea:menu" }],
      ]);
      return;
    }
    await showView(
      chatId,
      messageId,
      view(
        "<b>Generating Chapter 3</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Drafting Research Design, Agile Scrum Framework, Locale, Respondents, QA &amp; ISO/IEC 25010 Instruments, Statistical Treatment, and Procedure...</i>",
      ),
    );
    await runWithTracking(userId, chatId, "chapter3", { title: input.title }, async (signal) => {
      const ch3 = await genCh3(input, { signal, preferredStack: state.lastSelection?.techStack });
      if (state.idea?.recommendedStack && state.idea.title === input.title) {
        ch3.technicalRequirements = state.idea.recommendedStack;
      }
      let ideaId: string | undefined;
      await updateState(userId, (s) => {
        s.chapterInput = input;
        s.chapter3 = ch3;
        ideaId = s.idea?.id;
      });
      await sendChunks(chatId, chunkBlocks(chapter3Blocks(input, ch3)));
      const docx = await buildChapter3Docx(input, ch3);
      await tg.document(
        chatId,
        docx,
        documentFilename(input.title, "chapter3"),
        "Chapter 3 (Word) — " + input.title,
        chaptersSubmenu(input.title, ideaId).keyboard,
      );
    });
  }

  async function runDefensePack(userId: number, chatId: number, messageId?: number) {
    const state = await getState(userId);
    const input = resolveInput(state);
    if (!input) {
      await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first.", [
        [{ text: "Main Menu", callback_data: "idea:menu" }],
      ]);
      return;
    }
    await showView(
      chatId,
      messageId,
      view(
        "<b>Generating Title Defense Pack</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Preparing 3 short, punchy title options, panel Q&amp;As, and defense slide outline...</i>",
      ),
    );
    await runWithTracking(userId, chatId, "defense_pack", { title: input.title }, async (signal) => {
      const pack = await genDef(input, { signal });
      let ideaId: string | undefined;
      await updateState(userId, (s) => {
        s.chapterInput = input;
        s.defensePack = pack;
        ideaId = s.idea?.id;
      });
      await sendChunks(chatId, chunkBlocks(defensePackBlocks(input, pack)));
      const docx = await buildDefensePackDocx(input, pack);
      await tg.document(
        chatId,
        docx,
        documentFilename(input.title, "title-defense-pack"),
        "Title Defense Pack (Word) — " + input.title,
        ideaId ? ideaHubKeyboard(ideaId) : [[{ text: "Main Menu", callback_data: "idea:menu" }]],
      );
    });
  }

  async function ensureFlowAndDfd(state: UserState, input: CapstoneInput, signal: AbortSignal) {
    if (state.diagramSpecs?.flowchart && state.diagramSpecs?.dfd0 && state.diagramSpecs?.dfd1) {
      return {
        flowchart: state.diagramSpecs.flowchart,
        dfd0: state.diagramSpecs.dfd0,
        dfd1: state.diagramSpecs.dfd1,
      };
    }
    const specs = await genFlowDfd(input, { signal });
    state.diagramSpecs = { ...(state.diagramSpecs ?? {}), ...specs };
    return specs;
  }

  async function ensureUml(state: UserState, input: CapstoneInput, signal: AbortSignal) {
    if (state.diagramSpecs?.usecase && state.diagramSpecs?.class && state.diagramSpecs?.sequence) {
      return {
        usecase: state.diagramSpecs.usecase,
        class: state.diagramSpecs.class,
        sequence: state.diagramSpecs.sequence,
      };
    }
    const specs = await genUml(input, { signal });
    state.diagramSpecs = { ...(state.diagramSpecs ?? {}), ...specs };
    return specs;
  }

  async function ensureErd(state: UserState, input: CapstoneInput, signal: AbortSignal) {
    if (state.idea?.database?.length) return state.idea.database;
    if (state.diagramSpecs?.erd?.length) return state.diagramSpecs.erd;
    const tables = await genErd(input, { signal });
    state.diagramSpecs = { ...(state.diagramSpecs ?? {}), erd: tables };
    return tables;
  }

  async function runDiagrams(
    userId: number,
    chatId: number,
    group: "flowchart" | "dfd" | "erd" | "uml" | "all",
    messageId?: number,
  ) {
    const state = await getState(userId);
    const input = resolveInput(state);
    if (!input) {
      await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first.", [
        [{ text: "Main Menu", callback_data: "idea:menu" }],
      ]);
      return;
    }

    const labels: Record<typeof group, string> = {
      flowchart: "System Flowchart",
      dfd: "DFD Level 0 & Level 1",
      erd: "ERD / 3NF Data Schema",
      uml: "UML Diagrams (Use Case, Class, Sequence)",
      all: "All 7 System Diagrams",
    };

    await showView(
      chatId,
      messageId,
      view(
        "<b>Rendering " + escapeHtml(labels[group]) + "</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Building structured model and rendering high-resolution PNG...</i>",
      ),
    );

    await runWithTracking(userId, chatId, "diagrams", { title: input.title }, async (signal) => {
      const cur = await getState(userId);
      const slug = sanitizeFilename(input.title);
      const out: { filename: string; caption: string; png: Buffer }[] = [];

      if (group === "flowchart" || group === "dfd" || group === "all") {
        const specs = await ensureFlowAndDfd(cur, input, signal);
        if (group === "flowchart" || group === "all") {
          out.push({
            filename: slug + "-flowchart.png",
            caption: "System Flowchart — " + input.title,
            png: await renderFlowchartPng(specs.flowchart),
          });
        }
        if (group === "dfd" || group === "all") {
          out.push({
            filename: slug + "-dfd-level0.png",
            caption: "Context Diagram (DFD Level 0) — " + input.title,
            png: await renderDfd0Png(specs.dfd0),
          });
          out.push({
            filename: slug + "-dfd-level1.png",
            caption: "Level 1 Data Flow Diagram — " + input.title,
            png: await renderDfd1Png(specs.dfd1),
          });
        }
      }

      if (group === "erd" || group === "all") {
        const tables = await ensureErd(cur, input, signal);
        out.push({
          filename: slug + "-erd.png",
          caption: "Entity-Relationship Diagram (3NF) — " + input.title,
          png: await renderErdPng(input.title, tables),
        });
      }

      if (group === "uml" || group === "all") {
        const uml = await ensureUml(cur, input, signal);
        out.push({
          filename: slug + "-uml-usecase.png",
          caption: "UML Use Case Diagram — " + input.title,
          png: await renderUseCasePng(uml.usecase),
        });
        out.push({
          filename: slug + "-uml-class.png",
          caption: "UML Class Diagram — " + input.title,
          png: await renderClassPng(uml.class),
        });
        out.push({
          filename: slug + "-uml-sequence.png",
          caption: "UML Sequence Diagram — " + input.title,
          png: await renderSequencePng(uml.sequence),
        });
      }

      await updateState(userId, (s) => {
        s.diagramSpecs = cur.diagramSpecs;
      });

      const menu = diagramsSubmenu(input.title, cur.idea?.id).keyboard;
      for (let i = 0; i < out.length; i++) {
        const item = out[i];
        const kb = i === out.length - 1 ? menu : undefined;
        if (tg.photo) await tg.photo(chatId, item.png, item.filename, item.caption, kb);
        else await tg.document(chatId, item.png, item.filename, item.caption, kb);
      }
    });
  }

  async function runFullManuscript(userId: number, chatId: number, messageId?: number) {
    const state = await getState(userId);
    const input = resolveInput(state);
    if (!input) {
      await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first.", [
        [{ text: "Main Menu", callback_data: "idea:menu" }],
      ]);
      return;
    }

    await showView(
      chatId,
      messageId,
      view(
        "<b>Building Full Manuscript (Chapters 1–3 + Diagrams)</b>\n\n" +
        "<b>Project:</b> " + escapeHtml(input.title) + "\n\n" +
        "<i>Generating any missing chapters and embedding 7 system diagrams into your Word (.docx) manuscript...</i>",
      ),
    );

    await runWithTracking(userId, chatId, "manuscript", { title: input.title }, async (signal) => {
      const cur = await getState(userId);
      const [ch1, ch2, ch3, flowDfd, uml, erdTables] = await Promise.all([
        cur.chapter ? Promise.resolve(cur.chapter) : genCh1(input, { signal }),
        cur.chapter2 ? Promise.resolve(cur.chapter2) : genCh2(input, { signal }),
        cur.chapter3 ? Promise.resolve(cur.chapter3) : genCh3(input, { signal }),
        ensureFlowAndDfd(cur, input, signal),
        ensureUml(cur, input, signal),
        ensureErd(cur, input, signal),
      ]);

      if (cur.idea?.recommendedStack && cur.idea.title === input.title) {
        ch3.technicalRequirements = cur.idea.recommendedStack;
      }
      await updateState(userId, (s) => {
        s.chapterInput = input;
        s.chapter = ch1;
        s.chapter2 = ch2;
        s.chapter3 = ch3;
        s.diagramSpecs = cur.diagramSpecs;
      });

      const [flowPng, dfd0Png, dfd1Png, erdPng, ucPng, clsPng, seqPng] = await Promise.all([
        renderFlowchartPng(flowDfd.flowchart),
        renderDfd0Png(flowDfd.dfd0),
        renderDfd1Png(flowDfd.dfd1),
        renderErdPng(input.title, erdTables),
        renderUseCasePng(uml.usecase),
        renderClassPng(uml.class),
        renderSequencePng(uml.sequence),
      ]);

      const diagrams: EmbeddedDiagram[] = [
        { title: "System Flowchart", caption: "System Flowchart of " + input.title, png: flowPng },
        { title: "Context Diagram (DFD Level 0)", caption: "Context Diagram of " + input.title, png: dfd0Png },
        { title: "Level 1 Data Flow Diagram", caption: "Level 1 DFD of " + input.title, png: dfd1Png },
        { title: "Entity-Relationship Diagram (3NF)", caption: "3NF Data Schema of " + input.title, png: erdPng },
        { title: "UML Use Case Diagram", caption: "Use Case Diagram of " + input.title, png: ucPng },
        { title: "UML Class Diagram", caption: "Class Diagram of " + input.title, png: clsPng },
        { title: "UML Sequence Diagram", caption: "Primary Workflow Sequence Diagram of " + input.title, png: seqPng },
      ];

      const docx = await buildFullManuscriptDocx(input, {
        chapter1: ch1,
        chapter2: ch2,
        chapter3: ch3,
        diagrams,
      });

      await tg.document(
        chatId,
        docx,
        documentFilename(input.title, "full-manuscript-ch1-3"),
        "Full Manuscript (Chapters 1–3 + 7 Diagrams) — " + input.title,
        cur.idea?.id ? ideaHubKeyboard(cur.idea.id) : [[{ text: "Main Menu", callback_data: "idea:menu" }]],
      );
    });
  }

  async function startGuidedChapter1(userId: number, chatId: number) {
    await updateState(userId, (s) => {
      s.step = 0;
      s.answers = [];
      s.customStack = undefined;
    });
    await tg.rich(chatId, view(QUESTIONS[0].prompt), questionKeyboard(0));
  }

  async function handleQuestionAnswer(userId: number, chatId: number, text: string) {
    const state = await getState(userId);
    const step = state.step;
    if (step === undefined || step < 0 || step >= QUESTIONS.length) return;
    const q = QUESTIONS[step];
    const cleaned = text.trim();
    if (cleaned.length < q.min || cleaned.length > q.max) {
      await tg.send(
        chatId,
        q.label + " should be between " + q.min + " and " + q.max + " characters. Please try again.",
        questionKeyboard(step),
      );
      return;
    }

    const nextStep = step + 1;
    const updatedAnswers = [...state.answers.slice(0, step), cleaned];
    if (nextStep < QUESTIONS.length) {
      await updateState(userId, (s) => {
        s.answers = updatedAnswers;
        s.step = nextStep;
      });
      await tg.rich(chatId, view(QUESTIONS[nextStep].prompt), questionKeyboard(nextStep));
      return;
    }

    const input: CapstoneInput = {
      title: updatedAnswers[0],
      description: updatedAnswers[1],
      client: updatedAnswers[2],
      users: updatedAnswers[3],
    };
    await updateState(userId, (s) => {
      s.step = undefined;
      s.answers = [];
    });
    await runChapter1(userId, chatId, input);
  }

  async function handleCommand(userId: number, chatId: number, name: string) {
    const state = await getState(userId);
    switch (name) {
      case "start":
        await updateState(userId, (s) => {
          s.step = undefined;
          s.customStack = undefined;
        });
        await tg.rich(chatId, welcome, industryMenu());
        return;
      case "random":
        await runIdea(userId, chatId, randomSelection);
        return;
      case "chapter1": {
        const input = resolveInput(state);
        if (input && state.idea) {
          await runChapter1(userId, chatId, input);
        } else {
          await startGuidedChapter1(userId, chatId);
        }
        return;
      }
      case "chapter2":
        await runChapter2(userId, chatId);
        return;
      case "chapter3":
        await runChapter3(userId, chatId);
        return;
      case "defense":
        await runDefensePack(userId, chatId);
        return;
      case "diagrams": {
        const input = resolveInput(state);
        if (!input) {
          await tg.send(chatId, "Generate a capstone idea or complete /chapter1 first.", [
            [{ text: "Main Menu", callback_data: "idea:menu" }],
          ]);
          return;
        }
        const sub = diagramsSubmenu(input.title, state.idea?.id);
        await tg.rich(chatId, sub.message, sub.keyboard);
        return;
      }
      case "download": {
        const input = resolveInput(state);
        if (!input) {
          await tg.send(chatId, "No Chapter draft found yet. Use /start or /chapter1 to create one.", [
            [{ text: "Main Menu", callback_data: "idea:menu" }],
          ]);
          return;
        }
        const docs = availableDocs(state);
        if (docs.ch1 && !docs.ch2 && !docs.ch3 && !docs.defense && state.chapter) {
          const docx = await buildDocx(input, state.chapter);
          await tg.document(chatId, docx, documentFilename(input.title, "chapter1"), "Chapter 1 (Word) — " + input.title);
          return;
        }
        const sub = downloadsSubmenu(input.title, docs);
        await tg.rich(chatId, sub.message, sub.keyboard);
        return;
      }
      case "help":
        await tg.rich(chatId, HELP_VIEW, [[{ text: "Main Menu", callback_data: "idea:menu" }]]);
        return;
      case "cancel": {
        const running = activeRuns.get(userId);
        if (running) running.abort();
        await updateState(userId, (s) => {
          s.step = undefined;
          s.answers = [];
          s.customStack = undefined;
          s.job = undefined;
        });
        await tg.send(chatId, "Cancelled.", [[{ text: "Main Menu", callback_data: "idea:menu" }]]);
        return;
      }
      case "back": {
        if (state.step !== undefined && state.step > 0) {
          const prev = state.step - 1;
          await updateState(userId, (s) => {
            s.step = prev;
          });
          await tg.rich(chatId, view(QUESTIONS[prev].prompt), questionKeyboard(prev));
          return;
        }
        await tg.rich(chatId, welcome, industryMenu());
        return;
      }
      default:
        await tg.send(chatId, "Unknown command. Send /help to see all commands.");
    }
  }

  async function handleCallback(
    userId: number,
    chatId: number,
    data: string,
    messageId?: number,
  ) {
    const state = await getState(userId);

    if (data === "idea:menu" || data === "pick:back:i") {
      await updateState(userId, (s) => {
        s.step = undefined;
        s.customStack = undefined;
      });
      await showView(chatId, messageId, welcome, industryMenu());
      return;
    }

    if (data === "idea:again") {
      await runIdea(userId, chatId, state.lastSelection ?? randomSelection, messageId);
      return;
    }

    if (data.startsWith("pick:i:")) {
      const indIdx = Number(data.slice(7));
      if (!Number.isInteger(indIdx) || indIdx < 0 || indIdx >= industries.length) return;
      const menu = projectMenu(indIdx);
      await showView(chatId, messageId, menu.message, menu.keyboard);
      return;
    }

    if (data.startsWith("pick:back:t:")) {
      const indIdx = Number(data.slice(12));
      if (!Number.isInteger(indIdx) || indIdx < 0 || indIdx >= industries.length) return;
      const menu = projectMenu(indIdx);
      await showView(chatId, messageId, menu.message, menu.keyboard);
      return;
    }

    if (data.startsWith("pick:t:")) {
      const parts = data.split(":");
      const indIdx = Number(parts[2]);
      const typeIdx = Number(parts[3]);
      if (indIdx < 0 || indIdx >= industries.length || typeIdx < 0 || typeIdx >= projectTypes.length) return;
      const menu = techMenu(indIdx, typeIdx);
      await showView(chatId, messageId, menu.message, menu.keyboard);
      return;
    }

    if (data.startsWith("pick:s:")) {
      const parts = data.split(":");
      const indIdx = Number(parts[2]);
      const typeIdx = Number(parts[3]);
      const stackIdx = Number(parts[4]);
      if (
        indIdx < 0 || indIdx >= industries.length ||
        typeIdx < 0 || typeIdx >= projectTypes.length ||
        stackIdx < 0 || stackIdx >= techStacks.length
      ) return;
      if (techStacks[stackIdx] === "Custom...") {
        await updateState(userId, (s) => {
          s.customStack = { industry: indIdx, projectType: typeIdx };
        });
        await showView(
          chatId,
          messageId,
          view("<b>Custom Tech Stack</b>\n\nReply with your preferred tech stack (e.g. Next.js + Supabase, Laravel + Vue, Flutter + Firebase)."),
          [[{ text: "← Back", callback_data: "pick:t:" + indIdx + ":" + typeIdx }]],
        );
        return;
      }
      const selection: IdeaSelection = {
        industry: industries[indIdx],
        projectType: projectTypes[typeIdx],
        techStack: techStacks[stackIdx],
      };
      await runIdea(userId, chatId, selection, messageId);
      return;
    }

    if (data.startsWith("menu:hub")) {
      const input = resolveInput(state);
      const title = input?.title ?? "Your Capstone Project";
      const ideaId = state.idea?.id ?? "current";
      await showView(
        chatId,
        messageId,
        view("<b>Project Workspace</b>\n\n<b>Project:</b> " + escapeHtml(title) + "\n\nSelect an action below:"),
        ideaHubKeyboard(ideaId),
      );
      return;
    }

    if (data.startsWith("menu:chapters")) {
      const input = resolveInput(state);
      if (!input) {
        await startGuidedChapter1(userId, chatId);
        return;
      }
      const sub = chaptersSubmenu(input.title, state.idea?.id);
      await showView(chatId, messageId, sub.message, sub.keyboard);
      return;
    }

    if (data.startsWith("menu:defense")) {
      await runDefensePack(userId, chatId, messageId);
      return;
    }

    if (data.startsWith("menu:stack")) {
      const stack = state.idea?.recommendedStack;
      const back: Keyboard = [
        [
          ...(state.idea?.id ? [{ text: "← Back to Project", callback_data: "menu:hub:" + state.idea.id }] : []),
          { text: "Main Menu", callback_data: "idea:menu" },
        ],
      ];
      if (!stack) {
        await showView(
          chatId,
          messageId,
          view("<b>Recommended Tech Stack</b>\n\nNo tech stack recommendation is saved for the current project. Generate a new idea to get one."),
          back,
        );
        return;
      }
      const blocks = [
        { kind: "title" as const, text: state.idea?.title ?? "Recommended Tech Stack" },
        ...techStackBlocks(stack),
      ];
      await sendChunks(chatId, chunkBlocks(blocks), back);
      return;
    }

    if (data.startsWith("menu:diagrams")) {
      const input = resolveInput(state);
      if (!input) {
        await tg.send(chatId, "Generate an idea or Chapter 1 first.");
        return;
      }
      const sub = diagramsSubmenu(input.title, state.idea?.id);
      await showView(chatId, messageId, sub.message, sub.keyboard);
      return;
    }

    if (data === "menu:downloads") {
      const input = resolveInput(state);
      const sub = downloadsSubmenu(input?.title ?? "Capstone Project", availableDocs(state));
      await showView(chatId, messageId, sub.message, sub.keyboard);
      return;
    }

    if (data === "gen:ch1" || data.startsWith("idea:chapter:")) {
      const input = resolveInput(state);
      if (input) await runChapter1(userId, chatId, input, messageId);
      else await startGuidedChapter1(userId, chatId);
      return;
    }
    if (data === "gen:ch2") {
      await runChapter2(userId, chatId, messageId);
      return;
    }
    if (data === "gen:ch3") {
      await runChapter3(userId, chatId, messageId);
      return;
    }
    if (data === "gen:manuscript" || data === "dl:manuscript") {
      await runFullManuscript(userId, chatId, messageId);
      return;
    }

    if (data.startsWith("diag:")) {
      const group = data.slice(5) as "flowchart" | "dfd" | "erd" | "uml" | "all";
      await runDiagrams(userId, chatId, group, messageId);
      return;
    }

    if (data === "dl:ch1" || data === "chapter:docx") {
      const input = resolveInput(state);
      if (input && state.chapter) {
        const docx = await buildDocx(input, state.chapter);
        await tg.document(chatId, docx, documentFilename(input.title, "chapter1"), "Chapter 1 (Word) — " + input.title);
      } else {
        await tg.send(chatId, "No Chapter 1 draft available yet.");
      }
      return;
    }
    if (data === "dl:ch2") {
      const input = resolveInput(state);
      if (input && state.chapter2) {
        const docx = await buildChapter2Docx(input, state.chapter2);
        await tg.document(chatId, docx, documentFilename(input.title, "chapter2"), "Chapter 2 (Word) — " + input.title);
      } else {
        await tg.send(chatId, "No Chapter 2 draft available yet.");
      }
      return;
    }
    if (data === "dl:ch3") {
      const input = resolveInput(state);
      if (input && state.chapter3 && !state.chapter3.technicalRequirements && state.idea?.recommendedStack && state.idea.title === input.title) {
        state.chapter3.technicalRequirements = state.idea.recommendedStack;
      }
      if (input && state.chapter3) {
        const docx = await buildChapter3Docx(input, state.chapter3);
        await tg.document(chatId, docx, documentFilename(input.title, "chapter3"), "Chapter 3 (Word) — " + input.title);
      } else {
        await tg.send(chatId, "No Chapter 3 draft available yet.");
      }
      return;
    }
    if (data === "dl:defense") {
      const input = resolveInput(state);
      if (input && state.defensePack) {
        const docx = await buildDefensePackDocx(input, state.defensePack);
        await tg.document(chatId, docx, documentFilename(input.title, "title-defense-pack"), "Title Defense Pack (Word) — " + input.title);
      } else {
        await tg.send(chatId, "No Title Defense Pack available yet.");
      }
      return;
    }

    if (data === "chapter:back") {
      await handleCommand(userId, chatId, "back");
      return;
    }
    if (data === "chapter:cancel") {
      await handleCommand(userId, chatId, "cancel");
      return;
    }
  }

  function touchProfile(user?: TelegramUser) {
    if (!user || user.is_bot) return;
    void recordProfile({
      userId: user.id,
      firstName: user.first_name,
      username: user.username,
    });
  }

  return async function handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat.id;
      if (!chatId || !isAllowed(cb.from.id)) return;
      touchProfile(cb.from);
      await tg.answer(cb.id);
      await handleCallback(cb.from.id, chatId, cb.data ?? "", cb.message?.message_id);
      return;
    }

    const msg = update.message;
    if (!msg || !msg.from || msg.from.is_bot) return;
    if (msg.chat.type !== "private") return;
    if (!isAllowed(msg.from.id)) return;
    touchProfile(msg.from);

    const text = msg.text?.trim() ?? "";
    if (!text) return;

    const cmd = parseCommand(text);
    if (cmd) {
      await handleCommand(msg.from.id, msg.chat.id, cmd.name);
      return;
    }

    const state = await getState(msg.from.id);
    if (state.customStack) {
      const stack = text.slice(0, 80);
      const { industry, projectType } = state.customStack;
      await updateState(msg.from!.id, (s) => {
        s.customStack = undefined;
      });
      await runIdea(msg.from.id, msg.chat.id, {
        industry: industries[industry],
        projectType: projectTypes[projectType],
        techStack: stack,
      });
      return;
    }

    if (state.step !== undefined) {
      await handleQuestionAnswer(msg.from.id, msg.chat.id, text);
      return;
    }

    await tg.rich(msg.chat.id, welcome, industryMenu());
  };
}

export const handleUpdate = createBot();
