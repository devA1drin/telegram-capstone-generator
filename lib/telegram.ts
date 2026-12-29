import { sleep, telegramToken } from "./config";
import type { TelegramChunk } from "./document";

export interface Button {
  text: string;
  callback_data: string;
}
export type Keyboard = Button[][];

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; first_name?: string; is_bot?: boolean };
  text?: string;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string };
    message?: TelegramMessage;
    data?: string;
  };
}

export class TelegramError extends Error {
  constructor(
    public readonly code: number,
    message: string,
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
      // Never log the request URL because it contains the bot token.
      // Do not automatically repeat sends after a timeout: Telegram may have received them.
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
    throw new TelegramError(code, `Telegram ${method} failed (${code})`);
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
  answer(callbackId: string, text?: string): Promise<void>;
  typing(chatId: number): Promise<void>;
}

function markup(keyboard?: Keyboard) {
  return keyboard ? { inline_keyboard: keyboard } : undefined;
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
  async document(chatId, buffer, filename, caption, keyboard) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", caption);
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

export const commands = [
  { command: "start", description: "Start Capstone Generator" },
  { command: "chapter1", description: "Write Chapter 1 step by step" },
  { command: "idea", description: "Generate a capstone project idea" },
  { command: "download", description: "Download your latest Chapter 1 as Word" },
  { command: "back", description: "Go back to the previous question" },
  { command: "cancel", description: "Cancel the current conversation or draft" },
  { command: "help", description: "Show commands and help" },
];
