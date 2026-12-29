import { createHmac } from "node:crypto";

export function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

export function telegramToken(): string | undefined {
  return env("TELEGRAM_BOT_TOKEN") ?? env("TELEGRAM_TOKEN");
}

export function geminiKey(): string | undefined {
  return env("GOOGLE_GENERATIVE_AI_API_KEY") ?? env("GEMINI_API_KEY");
}

export function positiveInt(name: string, fallback: number): number {
  const raw = env(name);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export function webhookSecret(): string | undefined {
  const explicit = env("TELEGRAM_WEBHOOK_SECRET");
  if (explicit) return explicit;
  const token = telegramToken();
  if (!token) return undefined;
  return createHmac("sha256", token)
    .update("telegram-capstone-generator:webhook")
    .digest("hex");
}

export function isAllowed(userId: number): boolean {
  const raw = env("ALLOWED_TELEGRAM_USER_IDS");
  if (!raw) return true;
  return raw.split(",").map((id) => id.trim()).includes(String(userId));
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
