import { randomUUID } from "node:crypto";
import { isAllowed, positiveInt, sleep } from "./config";
import {
  buildDocx,
  chapterBlocks,
  chunkBlocks,
  documentFilename,
  ideaBlocks,
} from "./document";
import {
  GenerationError,
  generateChapter,
  generateIdea,
  userErrorMessage,
} from "./generator";
import { getState, updateState } from "./store";
import { messenger, signedMessenger, type Keyboard, type Messenger, type TelegramUpdate } from "./telegram";
import type { TelegramChunk } from "./document";
import {
  industries,
  industryMenu,
  projectMenu,
  projectTypes,
  randomSelection,
  selectionSummary,
  techMenu,
  techStacks,
  welcome,
} from "./choices";
import type { CapstoneInput, Idea, IdeaSelection, UserState } from "./types";

export const questions = [
  {
    key: "title",
    prompt: "What is the title of your capstone project?",
    example: "A Web-Based Barangay Document Request System",
    min: 5,
    max: 250,
  },
  {
    key: "description",
    prompt: "Briefly describe your proposed system and the problem it solves.",
    example: "Residents wait in long lines to request certificates. The system lets them submit requests online and track their status.",
    min: 15,
    max: 2000,
  },
  {
    key: "client",
    prompt: "Who is your target client or beneficiary, and where are they located?",
    example: "Barangay Dolores, Taytay, Rizal",
    min: 3,
    max: 300,
  },
  {
    key: "users",
    prompt: "Who will use the system?",
    example: "Residents, barangay staff, and administrators",
    min: 3,
    max: 400,
  },
] as const;

const home: Keyboard = [
  [
    { text: "📝 Write Chapter 1", callback_data: "chapter:new" },
    { text: "💡 Get an Idea", callback_data: "idea:menu" },
  ],
];

const retryChapter: Keyboard = [
  [
    { text: "🔁 Try Again", callback_data: "chapter:retry" },
    { text: "✏️ Start Over", callback_data: "chapter:new" },
  ],
];

export const HELP = [
  "Commands:",
  "/start — Choose an industry, project type, and tech stack",
  "/random — Get a random capstone idea immediately",
  "/chapter1 — Write a complete Chapter 1 draft",
  "/idea — Choose selections or try /idea agriculture",
  "/download — Download your latest Chapter 1 as a Word file",
  "/back — Return to the previous question",
  "/cancel — Cancel your current conversation or generation",
  "/help — Show this help",
].join("\n");

const controllers = new Map<string, AbortController>();

function active(state: UserState): boolean {
  return Boolean(state.job && state.job.until > Date.now());
}

function manilaDay(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type Reservation =
  | { ok: true; id: string; day: string }
  | { ok: false; message: string };

async function reserve(userId: number): Promise<Reservation> {
  const cooldown = positiveInt("COOLDOWN_SECONDS", 15) * 1000;
  const dailyLimit = positiveInt("DAILY_AI_LIMIT", 20);
  return updateState<Reservation>(userId, (state) => {
    const now = Date.now();
    if (active(state)) {
      return { ok: false, message: "I'm already preparing something for you. Please wait, or send /cancel." };
    }
    const day = manilaDay();
    if (state.day !== day) {
      state.day = day;
      state.dailyCount = 0;
    }
    if (dailyLimit > 0 && state.dailyCount >= dailyLimit) {
      return {
        ok: false,
        message: "You've reached your daily generation limit. It resets at midnight (Philippine time).",
      };
    }
    const wait = cooldown - (now - state.lastRequest);
    if (wait > 0) {
      return {
        ok: false,
        message: `Please wait ${Math.ceil(wait / 1000)} seconds before generating again.`,
      };
    }
    const id = randomUUID();
    state.job = { id, until: now + 290000 };
    state.lastRequest = now;
    state.dailyCount += 1;
    return { ok: true, id, day };
  });
}

export interface BotDependencies {
  telegram: Messenger;
  chapter: typeof generateChapter;
  idea: typeof generateIdea;
}

export function createBot(overrides: Partial<BotDependencies> = {}) {
  const tg = signedMessenger(overrides.telegram ?? messenger);
  const makeChapter = overrides.chapter ?? generateChapter;
  const makeIdea = overrides.idea ?? generateIdea;

  async function present(
    chatId: number,
    message: TelegramChunk,
    keyboard: Keyboard,
    messageId?: number,
  ) {
    if (messageId !== undefined && tg.edit) {
      await tg.edit(chatId, messageId, message, keyboard);
    } else {
      await tg.rich(chatId, message, keyboard);
    }
  }

  async function ask(userId: number, chatId: number) {
    const state = await getState(userId);
    if (state.step === undefined) return;
    const q = questions[state.step];
    const row: Keyboard[number] = [];
    if (state.step > 0) row.push({ text: "⬅️ Back", callback_data: `flow:back:${state.step}` });
    row.push({ text: "✖️ Cancel", callback_data: "flow:cancel" });
    await tg.send(
      chatId,
      `Step ${state.step + 1} of 4\n\n${q.prompt}\n\nExample: ${q.example}\n\nSend /cancel anytime to stop.`,
      [row],
    );
  }

  async function begin(userId: number, chatId: number) {
    const busy = await updateState(userId, (state) => {
      if (active(state)) return true;
      state.step = 0;
      state.answers = [];
      delete state.prefilled;
      delete state.chapterDraft;
      delete state.customStack;
      return false;
    });
    if (busy) {
      await tg.send(chatId, "I'm still working on your previous request. Please wait, or send /cancel to stop it.");
      return;
    }
    await tg.send(chatId, "Let's draft your Chapter 1. I'll ask you four questions, then send the draft here along with an editable Word document.");
    await ask(userId, chatId);
  }

  async function cancel(userId: number, chatId: number) {
    const jobId = await updateState(userId, (state) => {
      const id = state.job?.id;
      const hadWork = Boolean(id || state.step !== undefined || state.prefilled || state.customStack || state.chapterDraft);
      delete state.job;
      delete state.step;
      delete state.prefilled;
      delete state.customStack;
      delete state.chapterDraft;
      state.answers = [];
      return { id, hadWork };
    });
    if (jobId.id) controllers.get(jobId.id)?.abort();
    await tg.send(
      chatId,
      jobId.hadWork
        ? "Cancelled. Send /start or /chapter1 whenever you're ready."
        : "There's nothing to cancel. Send /start or /chapter1 to begin.",
      home,
    );
  }

  async function back(userId: number, chatId: number, expected?: number) {
    const state = await getState(userId);
    if (state.chapterDraft) {
      await tg.send(chatId, "Enter the client and location, use the suggested client, or send /cancel.");
      return;
    }
    if (state.customStack) {
      const custom = state.customStack;
      await updateState(userId, (current) => {
        delete current.customStack;
      });
      const menu = techMenu(custom.industry, custom.projectType);
      await tg.rich(chatId, menu.message, menu.keyboard);
      return;
    }
    const result = await updateState(userId, (state) => {
      if (state.step === undefined) return "none";
      if (expected !== undefined && expected !== state.step) return "stale";
      if (state.step === 0) return "first";
      state.step -= 1;
      state.answers = state.answers.slice(0, state.step);
      return "ok";
    });
    if (result === "ok") await ask(userId, chatId);
    else if (result === "first") await tg.send(chatId, "You're already on the first question. Send /cancel to stop.");
    else if (result === "stale") await tg.send(chatId, "That button is from an earlier step. Please answer the latest question.");
    else await tg.send(chatId, "There is no active questionnaire. Send /chapter1 to start one.");
  }

  async function sendDocument(userId: number, chatId: number) {
    const state = await getState(userId);
    const savedInput = state.chapterInput ?? state.input;
    if (!state.chapter || !savedInput) {
      await tg.send(chatId, "I don't have a saved Chapter 1 for you yet. Send /chapter1 to create one.", home);
      return;
    }
    const buffer = await buildDocx(savedInput, state.chapter);
    const current = await getState(userId);
    await tg.document(
      chatId,
      buffer,
      documentFilename(savedInput.title),
      "Your editable Chapter 1 draft. Review it with your adviser and add verified sources before submitting.",
      current.step === undefined ? [
        [{ text: "🔁 Regenerate Chapter 1", callback_data: "chapter:retry" }],
        home[0],
      ] : undefined,
    );
  }

  async function runGeneration(
    userId: number,
    chatId: number,
    kind: "chapter" | "idea",
    sector = "Any",
    options: { selection?: IdeaSelection; messageId?: number } = {},
  ) {
    const reservation = await reserve(userId);
    if (!reservation.ok) {
      const state = await getState(userId);
      const keyboard: Keyboard | undefined =
        !active(state) && kind === "chapter" && state.input
          ? retryChapter
          : !active(state) && kind === "idea"
            ? [[
                { text: "Regenerate", callback_data: "idea:again" },
                { text: "New Idea", callback_data: "idea:menu" },
              ]]
            : undefined;
      if (!active(state) && kind === "idea") {
        await updateState(userId, (current) => {
          if (!active(current)) {
            current.lastSector = sector;
            current.lastSelection = options.selection;
          }
        });
      }
      await tg.send(
        chatId,
        reservation.message +
          (kind === "chapter" && state.input && !active(state)
            ? "\n\nYour project details are saved. Use the button below when you're ready."
            : ""),
        keyboard,
      );
      return;
    }

    const id = reservation.id;
    const controller = new AbortController();
    controllers.set(id, controller);
    const isCurrent = async () => {
      const state = await getState(userId);
      return !controller.signal.aborted && state.job?.id === id;
    };
    let indicator: ReturnType<typeof setInterval> | undefined;
    let completed = false;

    try {
      // A failed progress notice should not prevent generation.
      try {
      if (kind === "idea" && options.selection) {
        await present(
          chatId,
          selectionSummary(options.selection),
          [],
          options.messageId,
        );
      } else {
        await tg.send(
          chatId,
          kind === "chapter"
            ? "✍️ Writing your Chapter 1. This usually takes a minute or two. Send /cancel to stop."
            : "Generating your capstone idea...",
          kind === "chapter"
            ? [[{ text: "✖️ Cancel", callback_data: `job:cancel:${id}` }]]
            : undefined,
        );
      }
      } catch (error) {
        logError("Progress notice", error);
      }
      await tg.typing(chatId);
      indicator = setInterval(() => {
        void (async () => {
          try {
            if (!(await isCurrent())) {
              controller.abort();
              return;
            }
            await tg.typing(chatId);
          } catch {
            // The final state check still decides whether to deliver the result.
          }
        })();
      }, 5000);

      const initial = await getState(userId);
      if (initial.job?.id !== id) return;

      if (kind === "chapter") {
        const input = initial.input;
        if (!input) throw new Error("Missing project details");
        const chapter = await makeChapter(input, { signal: controller.signal });

        const saved = await updateState(userId, (state) => {
          if (state.job?.id !== id || controller.signal.aborted) return false;
          state.chapter = chapter;
          state.chapterInput = input;
          delete state.job;
          return true;
        });
        if (!saved) return;
        completed = true;
        clearInterval(indicator);

        // Deliver the document even if sending part of the text fails.
        let textFailed = false;
        try {
          const chunks = chunkBlocks(chapterBlocks(input, chapter));
          for (let i = 0; i < chunks.length; i++) {
            if (i > 0) await sleep(350);
            await tg.rich(chatId, chunks[i]);
          }
        } catch (error) {
          textFailed = true;
          logError("Sending chapter text", error);
        }
        try {
          await sendDocument(userId, chatId);
        } catch (error) {
          logError("Sending chapter document", error);
          await tg.send(
            chatId,
            textFailed
              ? "Your Chapter 1 was generated, but I couldn't deliver it. Send /download to retrieve the Word document."
              : "I couldn't attach the Word document. Send /download to try downloading it again.",
            [[{ text: "📄 Download Word Document", callback_data: "chapter:download" }]],
          );
        }
      } else {
        const idea = await makeIdea(sector, initial.recentTitles, {
          signal: controller.signal,
          ...(options.selection ? { selection: options.selection } : {}),
        });
        const ideaId = randomUUID().slice(0, 8);
        const saved = await updateState(userId, (state) => {
          if (state.job?.id !== id || controller.signal.aborted) return false;
          state.idea = { ...idea, id: ideaId };
          state.lastSector = sector;
          state.lastSelection = options.selection;
          state.recentTitles = [...state.recentTitles, idea.title].slice(-10);
          delete state.job;
          return true;
        });
        if (!saved) return;
        completed = true;
        clearInterval(indicator);
        const chunks = chunkBlocks(ideaBlocks(idea));
        for (let i = 0; i < chunks.length; i++) {
          await tg.rich(
            chatId,
            chunks[i],
            i === chunks.length - 1
              ? [
                  [{ text: "Generate Full Chapter 1", callback_data: `idea:use:${ideaId}` }],
                  [
                    { text: "Regenerate", callback_data: "idea:again" },
                    { text: "New Idea", callback_data: "idea:menu" },
                  ],
                ]
              : undefined,
          );
        }
      }
    } catch (error) {
      logError("Generation", error);
      const shouldNotify = await updateState(userId, (state) => {
        if (state.job?.id !== id) return completed;
        delete state.job;
        if (state.day === reservation.day && state.dailyCount > 0) {
          state.dailyCount -= 1;
        }
        state.lastRequest = 0;
        return true;
      });
      if (shouldNotify) {
        await tg.send(
          chatId,
          completed
            ? "I generated your result but couldn't send all of it. Please try again."
            : userErrorMessage(error),
          kind === "chapter"
            ? retryChapter
            : [[
                  { text: "Regenerate", callback_data: "idea:again" },
                  { text: "New Idea", callback_data: "idea:menu" },
                ]],
        );
      }
    } finally {
      if (indicator) clearInterval(indicator);
      controllers.delete(id);
    }
  }

  async function ideaMenu(chatId: number, messageId?: number) {
    await updateState(chatId, (state) => {
      delete state.customStack;
    });
    await present(chatId, welcome, industryMenu(), messageId);
  }

  async function startIdea(
    userId: number,
    chatId: number,
    sector: string,
    selection?: IdeaSelection,
    messageId?: number,
  ) {
    const state = await getState(userId);
    if (state.step !== undefined || state.prefilled) {
      await tg.send(chatId, "You're currently writing Chapter 1. Finish answering the questions, or send /cancel before requesting an idea.");
      return;
    }
    if (state.customStack) {
      await updateState(userId, (current) => {
        delete current.customStack;
      });
    }
    await runGeneration(userId, chatId, "idea", sector, { selection, messageId });
  }

  async function finishClient(userId: number, chatId: number, draftId: string) {
    const result = await updateState(userId, (state) => {
      if (active(state)) return "busy";
      if (!state.chapterDraft || state.chapterDraft.id !== draftId || !state.chapterDraft.input.client) {
        return "stale";
      }
      state.input = state.chapterDraft.input;
      delete state.chapterDraft;
      delete state.step;
      state.answers = [];
      return "ok";
    });
    if (result === "ok") return runGeneration(userId, chatId, "chapter");
    await tg.send(
      chatId,
      result === "busy"
        ? "I'm still working on your previous request. Please wait or send /cancel."
        : "That request is no longer active. Send /start to begin again.",
    );
  }

  async function promptClient(userId: number, chatId: number) {
    const state = await getState(userId);
    const draft = state.chapterDraft;
    if (!draft) return;
    const suggested = draft.input.client;
    const keyboard: Keyboard = [];
    if (suggested) {
      keyboard.push([{ text: "Use Suggested Client", callback_data: "client:use:" + draft.id }]);
    }
    keyboard.push([{ text: "Cancel", callback_data: "flow:cancel" }]);
    await tg.send(
      chatId,
      `Generate Full Chapter 1\n\n${draft.input.title}\n\nWho is your target client or beneficiary, and where are they located?\n\n` +
      (suggested
        ? `Suggested: ${suggested}\n\nType your own client and location, or use the suggestion below.\n\n`
        : "") +
      "Send /cancel anytime to stop.",
      keyboard,
    );
  }

  async function retry(userId: number, chatId: number) {
    const state = await getState(userId);
    if (state.step !== undefined || state.chapterDraft) {
      await tg.send(chatId, "Please finish your current questionnaire, or send /cancel.");
      return;
    }
    let input = state.prefilled ?? state.input;
    if (state.prefilled) {
      const pending = state.prefilled;
      await updateState(userId, (current) => {
        if (!active(current) && current.prefilled) {
          current.input = current.prefilled;
          // A previous chapter belongs to a different project.
          delete current.prefilled;
        }
      });
      input = pending;
    }
    if (!input) {
      await tg.send(chatId, "Send /chapter1 to enter your project details.");
      return;
    }
    await runGeneration(userId, chatId, "chapter");
  }

  async function handleMessage(update: TelegramUpdate) {
    const message = update.message;
    if (!message || !message.from || message.from.is_bot) return;
    const userId = message.from.id;
    const chatId = message.chat.id;
    if (message.chat.type !== "private") {
      if (message.text?.startsWith("/start") || message.text?.startsWith("/help") || message.text?.startsWith("/chapter1")) {
        await tg.send(chatId, "Please open a private chat with me to use Capstone Generator.");
      }
      return;
    }
    if (!isAllowed(userId)) {
      await tg.send(chatId, `This bot is private. Your Telegram user ID is ${userId}.`);
      return;
    }

    const text = (message.text ?? "").trim();
    if (text.startsWith("/")) {
      const match = text.match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);
      const command = match?.[1].toLowerCase();
      const args = (match?.[2] ?? "").trim();
      switch (command) {
        case "start": {
          // Return to the main menu. An active generation continues unless cancelled.
          await updateState(userId, (state) => {
            if (!active(state)) {
              delete state.step;
              delete state.prefilled;
              delete state.chapterDraft;
              delete state.customStack;
              state.answers = [];
            }
          });
          await tg.rich(chatId, welcome, industryMenu());
          return;
        }
        case "random":
          await startIdea(userId, chatId, "Any", { ...randomSelection });
          return;
        case "help":
          await tg.send(chatId, HELP, home);
          return;
        case "chapter1":
          await begin(userId, chatId);
          return;
        case "idea":
          if (args.length > 200) {
            await tg.send(chatId, "Please keep your topic under 200 characters.");
          } else if (args) {
            await startIdea(userId, chatId, args);
          } else {
            await ideaMenu(chatId);
          }
          return;
        case "cancel":
          await cancel(userId, chatId);
          return;
        case "back":
          await back(userId, chatId);
          return;
        case "download":
          await sendDocument(userId, chatId);
          return;
        default:
          await tg.send(chatId, "I don't recognize that command. Send /help to see the available commands.");
          return;
      }
    }

    const pending = await getState(userId);
    if (!active(pending) && pending.customStack) {
      if (!text || text.length < 2 || text.length > 150) {
        await tg.send(chatId, "Please type your tech stack as text, using 2 to 150 characters. Send /cancel to stop.");
        return;
      }
      const custom = pending.customStack;
      await updateState(userId, (state) => {
        delete state.customStack;
      });
      const selection: IdeaSelection = {
        industry: industries[custom.industry],
        projectType: projectTypes[custom.projectType],
        techStack: text.replace(/\s+/g, " "),
      };
      await startIdea(userId, chatId, selection.industry, selection);
      return;
    }
    if (!active(pending) && pending.chapterDraft) {
      if (!text || text.length < 3 || text.length > 300) {
        await tg.send(chatId, "Please type the client and location as text, using 3 to 300 characters.");
        return;
      }
      const draftId = pending.chapterDraft.id;
      await updateState(userId, (state) => {
        if (state.chapterDraft?.id === draftId) state.chapterDraft.input.client = text;
      });
      await finishClient(userId, chatId, draftId);
      return;
    }

    const result = await updateState(userId, (state) => {
      if (active(state)) return { kind: "busy" as const };
      if (state.prefilled) return { kind: "review" as const };
      if (state.step === undefined) return { kind: "idle" as const };
      const q = questions[state.step];
      const value = Array.from(text).filter((c) => c.charCodeAt(0) >= 32 || c === "\n" || c === "\t").join("").trim();
      if (!value) return { kind: "invalid" as const, message: "Please send your answer as a text message." };
      if (value.length < q.min) {
        return { kind: "invalid" as const, message: `Please provide a little more detail (at least ${q.min} characters).` };
      }
      if (value.length > q.max) {
        return { kind: "invalid" as const, message: `That answer is too long. Please use ${q.max} characters or fewer.` };
      }
      state.answers[state.step] = value;
      if (state.step < questions.length - 1) {
        state.step += 1;
        return { kind: "next" as const };
      }
      const input: CapstoneInput = {
        title: state.answers[0],
        description: state.answers[1],
        client: state.answers[2],
        users: state.answers[3],
      };
      state.input = input;
      delete state.step;
      state.answers = [];
      return { kind: "done" as const };
    });

    switch (result.kind) {
      case "busy":
        await tg.send(chatId, "I'm still working on your request. Please wait, or send /cancel.");
        break;
      case "review":
        await tg.send(chatId, "Choose Generate Chapter 1 below, or send /chapter1 to enter different details.", [
          [{ text: "📝 Generate Chapter 1", callback_data: "chapter:retry" }],
        ]);
        break;
      case "idle":
        await tg.send(chatId, "Send /start to choose an industry for a capstone idea, /random for an immediate idea, or /chapter1 to write your Chapter 1.", home);
        break;
      case "invalid":
        await tg.send(chatId, result.message);
        break;
      case "next":
        await ask(userId, chatId);
        break;
      case "done":
        await runGeneration(userId, chatId, "chapter");
        break;
    }
  }

  async function handleCallback(update: TelegramUpdate) {
    const callback = update.callback_query;
    if (!callback) return;
    await tg.answer(callback.id);
    const message = callback.message;
    if (!message || message.chat.type !== "private" || message.chat.id !== callback.from.id) return;
    const userId = callback.from.id;
    const chatId = message.chat.id;
    if (!isAllowed(userId)) {
      await tg.send(chatId, `This bot is private. Your Telegram user ID is ${userId}.`);
      return;
    }
    const data = callback.data ?? "";

    if (data === "chapter:new") return begin(userId, chatId);
    if (data === "chapter:retry") return retry(userId, chatId);
    if (data === "chapter:download") return sendDocument(userId, chatId);
    if (data === "flow:cancel") return cancel(userId, chatId);
    if (data.startsWith("flow:back:")) return back(userId, chatId, Number(data.split(":")[2]));
    if (data.startsWith("job:cancel:")) {
      const state = await getState(userId);
      if (state.job?.id === data.slice("job:cancel:".length)) return cancel(userId, chatId);
      await tg.send(chatId, "That generation has already finished or been cancelled.");
      return;
    }
    if (data === "idea:menu") return ideaMenu(chatId);
    if (data === "idea:random") return startIdea(userId, chatId, "Any", { ...randomSelection });
    if (data === "idea:again") {
      const state = await getState(userId);
      if (!state.lastSelection && !state.lastSector && !state.idea) {
        return ideaMenu(chatId);
      }
      return startIdea(
        userId,
        chatId,
        state.lastSector ?? "Any",
        state.lastSelection,
      );
    }
    if (data.startsWith("client:use:")) {
      return finishClient(userId, chatId, data.slice("client:use:".length));
    }
    if (data.startsWith("pick:")) {
      const state = await getState(userId);
      if (active(state)) {
        await tg.send(chatId, "I'm still working on your previous request. Please wait or send /cancel.");
        return;
      }
      if (state.step !== undefined || state.prefilled || state.chapterDraft) {
        await tg.send(chatId, "You're currently writing Chapter 1. Finish answering the questions, or send /cancel before requesting an idea.");
        return;
      }
      const parts = data.split(":");
      const index = (raw: string | undefined, size: number): number => {
        if (raw === undefined || !/^\d+$/.test(raw)) return -1;
        const value = Number(raw);
        return value < size ? value : -1;
      };
      if (state.customStack) {
        await updateState(userId, (current) => {
          delete current.customStack;
        });
      }

      if (parts[1] === "back" && parts[2] === "i") {
        return ideaMenu(chatId, message.message_id);
      }
      if (
        (parts[1] === "i" && parts.length === 3) ||
        (parts[1] === "back" && parts[2] === "t" && parts.length === 4)
      ) {
        const industry = index(parts[parts[1] === "i" ? 2 : 3], industries.length);
        if (industry >= 0) {
          const menu = projectMenu(industry);
          return present(chatId, menu.message, menu.keyboard, message.message_id);
        }
      } else if (parts[1] === "t" && parts.length === 4) {
        const industry = index(parts[2], industries.length);
        const type = index(parts[3], projectTypes.length);
        if (industry >= 0 && type >= 0) {
          const menu = techMenu(industry, type);
          return present(chatId, menu.message, menu.keyboard, message.message_id);
        }
      } else if (parts[1] === "s" && parts.length === 5) {
        const industry = index(parts[2], industries.length);
        const type = index(parts[3], projectTypes.length);
        const stack = index(parts[4], techStacks.length);
        if (industry >= 0 && type >= 0 && stack >= 0) {
          if (stack === techStacks.length - 1) {
            await updateState(userId, (current) => {
              current.customStack = { industry, projectType: type };
            });
            await tg.send(
              chatId,
              "Type the tech stack you want to use.\n\nExample: React + Node.js + PostgreSQL\n\nSend /cancel to stop.",
              [[
                { text: "Back to Tech Stack", callback_data: `pick:t:${industry}:${type}` },
              ]],
            );
            return;
          }
          const selection: IdeaSelection = {
            industry: industries[industry],
            projectType: projectTypes[type],
            techStack: techStacks[stack],
          };
          return startIdea(userId, chatId, selection.industry, selection, message.message_id);
        }
      }
    }
    if (data.startsWith("idea:use:")) {
      const result = await updateState(userId, (state) => {
        if (active(state)) return "busy";
        if (state.step !== undefined || state.chapterDraft) return "flow";
        if (!state.idea || state.idea.id !== data.split(":")[2]) return "stale";
        delete state.prefilled;
        delete state.customStack;
        state.chapterDraft = {
          id: randomUUID().slice(0, 8),
          input: chapterInputFromIdea(state.idea),
        };
        return "ok";
      });
      if (result === "ok") {
        await promptClient(userId, chatId);
      } else if (result === "busy") {
        await tg.send(chatId, "I'm still working on your previous request. Please wait or send /cancel.");
      } else if (result === "flow") {
        await tg.send(chatId, "Finish your current questionnaire or send /cancel first.");
      } else {
        await tg.send(chatId, "That idea is no longer available. Send /start to get a new one.");
      }
      return;
    }
    await tg.send(chatId, "That button is no longer available. Send /help to continue.");
  }

  return async function handleUpdate(update: TelegramUpdate): Promise<void> {
    try {
      if (update.callback_query) await handleCallback(update);
      else if (update.message) await handleMessage(update);
    } catch (error) {
      logError("Update", error);
      const chat = update.message?.chat ?? update.callback_query?.message?.chat;
      if (chat?.type === "private") {
        try {
          await tg.send(chat.id, "Sorry, something went wrong. Please try again, or send /start.");
        } catch (sendError) {
          logError("Error notification", sendError);
        }
      }
    }
  };
}

function chapterInputFromIdea(idea: Idea): CapstoneInput {
  const details: string[] = [idea.description];
  if (idea.problems?.length) details.push("Problems: " + idea.problems.join(" "));
  if (idea.projectType || idea.problems) {
    if (idea.projectType) details.push("Project type: " + idea.projectType + ".");
    details.push("Key features: " + idea.features.join("; ") + ".");
    details.push("Technologies: " + idea.technologies.join(", ") + ".");
  }
  return {
    title: idea.title,
    description: details.join("\n"),
    client: idea.client?.trim() ?? "",
    users: idea.users,
  };
}

function logError(context: string, error: unknown) {
  if (error instanceof GenerationError) {
    if (error.kind !== "cancelled") console.error(`${context}: ${error.kind}`);
    return;
  }
  // Avoid writing request details or user content to logs.
  console.error(`${context}: ${error instanceof Error ? error.name : "Unknown error"}`);
}

export const handleUpdate = createBot();
