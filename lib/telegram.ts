import { sleep, telegramToken } from "./config";
import { escapeHtml, splitPlain, withFooter, type TelegramChunk } from "./document";

export interface Button {
  text: string;
  callback_data: string;
}
export type Keyboard = Button[][];

export interface TelegramUser {
  id: number;
  first_name?: string;
  username?: string;
  is_bot?: boolean;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TelegramUser;
  text?: string;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: {
    id: string;
    from: TelegramUser;
    message?: TelegramMessage;
    data?: string;
  };
}

export class TelegramError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly reason: "unchanged" | "parse" | "other" = "other",
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

export async function telegram<T = unknown>(
  method: string,
  payload: Record<string, unknown> | FormData = {},
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const token = telegramToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is missing");

  for (let attempt = 0; attempt < 3; attempt++) {
    options.signal?.throwIfAborted();
    let response: Response;
    let body: {
      ok?: boolean;
      result?: T;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    };
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 20000);
    const signal = options.signal
      ? AbortSignal.any([timeout, options.signal])
      : timeout;
    try {
      const form = payload instanceof FormData;
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: form ? undefined : { "Content-Type": "application/json" },
        body: form ? payload : JSON.stringify(payload),
        signal,
      });
      body = await response.json();
    } catch {
      if (options.signal?.aborted) throw new Error("Telegram request aborted");
      if (method === "getUpdates" && attempt < 2) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      throw new TelegramError(0, `Telegram ${method} network request failed`);
    }

    if (response.ok && body.ok) return body.result as T;
    const code = body.error_code ?? response.status;
    const retryAfter = body.parameters?.retry_after;
    if (attempt < 2 && code === 429 && retryAfter !== undefined && retryAfter <= 30) {
      await sleep(retryAfter * 1000 + 100);
      continue;
    }
    if (attempt < 2 && code >= 500 && (method === "getUpdates" || method === "setMyCommands")) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    const description = body.description ?? "";
    const reason = /message is not modified/i.test(description)
      ? "unchanged"
      : /parse entities|can't parse|unsupported start tag/i.test(description)
        ? "parse"
        : "other";
    throw new TelegramError(code, `Telegram ${method} failed (${code})`, reason);
  }
  throw new TelegramError(0, `Telegram ${method} failed`);
}

export interface Messenger {
  send(chatId: number, text: string, keyboard?: Keyboard): Promise<void>;
  rich(chatId: number, chunk: TelegramChunk, keyboard?: Keyboard): Promise<void>;
  document(
    chatId: number,
    buffer: Buffer,
    filename: string,
    caption: string,
    keyboard?: Keyboard,
  ): Promise<void>;
  photo?(
    chatId: number,
    buffer: Buffer,
    filename: string,
    caption: string,
    keyboard?: Keyboard,
  ): Promise<void>;
  answer(callbackId: string, text?: string): Promise<void>;
  typing(chatId: number): Promise<void>;
  edit?(chatId: number, messageId: number, chunk: TelegramChunk, keyboard?: Keyboard): Promise<void>;
}

function markup(keyboard?: Keyboard) {
  return keyboard ? { inline_keyboard: keyboard } : undefined;
}

function safeCaption(caption: string): string {
  const full = withFooter({ html: escapeHtml(caption), text: caption }).html;
  if (full.length <= 1024) return full;
  const trimmed = caption.slice(0, 880).trimEnd() + "...";
  return withFooter({ html: escapeHtml(trimmed), text: trimmed }).html;
}

export const messenger: Messenger = {
  async send(chatId, text, keyboard) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text,
      reply_markup: markup(keyboard),
    });
  },
  async rich(chatId, chunk, keyboard) {
    try {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: chunk.html,
        parse_mode: "HTML",
        reply_markup: markup(keyboard),
        link_preview_options: { is_disabled: true },
      });
    } catch (error) {
      if (error instanceof TelegramError && error.code === 400) {
        await telegram("sendMessage", {
          chat_id: chatId,
          text: chunk.text,
          reply_markup: markup(keyboard),
          link_preview_options: { is_disabled: true },
        });
      } else {
        throw error;
      }
    }
  },
  async edit(chatId, messageId, chunk, keyboard) {
    const payload = {
      chat_id: chatId,
      message_id: messageId,
      text: chunk.html,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: keyboard ?? [] },
      link_preview_options: { is_disabled: true },
    };
    try {
      await telegram("editMessageText", payload);
    } catch (error) {
      if (error instanceof TelegramError && error.reason === "unchanged") return;
      if (!(error instanceof TelegramError) || error.code !== 400) throw error;
      if (error.reason === "parse") {
        const { parse_mode: _mode, ...plain } = payload;
        await telegram("editMessageText", { ...plain, text: chunk.text });
        return;
      }
      await messenger.rich(chatId, chunk, keyboard);
    }
  },
  async document(chatId, buffer, filename, caption, keyboard) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", safeCaption(caption));
    form.set("parse_mode", "HTML");
    form.set(
      "document",
      new Blob([new Uint8Array(buffer)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
      filename,
    );
    if (keyboard) form.set("reply_markup", JSON.stringify(markup(keyboard)));
    await telegram("sendDocument", form, { timeoutMs: 45000 });
  },
  async photo(chatId, buffer, filename, caption, keyboard) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", safeCaption(caption));
    form.set("parse_mode", "HTML");
    form.set("photo", new Blob([new Uint8Array(buffer)], { type: "image/png" }), filename);
    if (keyboard) form.set("reply_markup", JSON.stringify(markup(keyboard)));
    await telegram("sendPhoto", form, { timeoutMs: 45000 });
  },
  async answer(callbackId, text) {
    try {
      await telegram("answerCallbackQuery", {
        callback_query_id: callbackId,
        ...(text ? { text } : {}),
      });
    } catch {
      // An expired callback should not prevent the action from running.
    }
  },
  async typing(chatId) {
    try {
      await telegram("sendChatAction", { chat_id: chatId, action: "typing" });
    } catch {
      // Typing indicators are optional.
    }
  },
};

export function signedMessenger(base: Messenger): Messenger {
  async function sendRich(chatId: number, chunk: TelegramChunk, keyboard?: Keyboard) {
    if (withFooter(chunk).html.length <= 4096) {
      await base.rich(chatId, withFooter(chunk), keyboard);
      return;
    }
    const parts = splitPlain(chunk.text);
    for (let i = 0; i < parts.length; i++) {
      await base.rich(chatId, withFooter(parts[i]), i === parts.length - 1 ? keyboard : undefined);
    }
  }

  const signed: Messenger = {
    async send(chatId, text, keyboard) {
      await sendRich(chatId, { html: escapeHtml(text), text }, keyboard);
    },
    rich: sendRich,
    async document(chatId, buffer, filename, caption, keyboard) {
      await base.document(chatId, buffer, filename, caption, keyboard);
    },
    async photo(chatId, buffer, filename, caption, keyboard) {
      if (base.photo) await base.photo(chatId, buffer, filename, caption, keyboard);
      else await base.document(chatId, buffer, filename, caption, keyboard);
    },
    answer: (...args) => base.answer(...args),
    typing: (...args) => base.typing(...args),
    async edit(chatId, messageId, chunk, keyboard) {
      const content = withFooter(chunk);
      if (base.edit) await base.edit(chatId, messageId, content, keyboard);
      else await base.rich(chatId, content, keyboard);
    },
  };
  return signed;
}

export const commands = [
  { command: "start", description: "Main menu — choose industry, type, and stack" },
  { command: "random", description: "Generate a random capstone idea" },
  { command: "chapter1", description: "Generate Chapter 1 (or guided step-by-step)" },
  { command: "chapter2", description: "Generate Chapter 2 (RRL & IPO Framework)" },
  { command: "chapter3", description: "Generate Chapter 3 (Methodology)" },
  { command: "defense", description: "Generate Title Defense Pack" },
  { command: "diagrams", description: "Generate Flowchart, DFD, ERD & UML PNGs" },
  { command: "download", description: "Download Word (.docx) files" },
  { command: "help", description: "Show commands and guide" },
  { command: "cancel", description: "Cancel the current action" },
];
