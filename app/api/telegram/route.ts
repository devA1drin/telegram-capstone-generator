import { createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { handleUpdate } from "@/lib/bot";
import { geminiKey, telegramToken, webhookSecret } from "@/lib/config";
import { claimUpdate, persistentStorage, storageBackend } from "@/lib/store";
import type { TelegramUpdate } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function equal(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export async function GET() {
  return Response.json(
    {
      ok: true,
      service: "telegram-capstone-generator",
      configured: {
        telegram: Boolean(telegramToken()),
        gemini: Boolean(geminiKey()),
        persistentStorage: persistentStorage(),
        storage: storageBackend(),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const secret = webhookSecret();
  if (!secret || !telegramToken() || !geminiKey()) {
    return Response.json({ error: "Server is not configured" }, { status: 503 });
  }
  const supplied = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!equal(supplied, secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > 256 * 1024) {
      return Response.json({ error: "Payload too large" }, { status: 413 });
    }
    update = JSON.parse(body) as TelegramUpdate;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!update || typeof update !== "object" || Array.isArray(update)) {
    return Response.json({ error: "Invalid update" }, { status: 400 });
  }

  try {
    if (!(await claimUpdate(update.update_id))) {
      return Response.json({ ok: true, duplicate: true });
    }
  } catch {
    console.error("Could not record Telegram update");
    return Response.json({ error: "Storage unavailable" }, { status: 503 });
  }

  after(async () => {
    await handleUpdate(update);
  });
  return Response.json({ ok: true });
}
