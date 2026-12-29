import "./env";
import { createServer } from "node:http";

async function main() {
  const { geminiKey, sleep, telegramToken } = await import("../lib/config");
  const missing = [
    !telegramToken() ? "TELEGRAM_BOT_TOKEN" : "",
    !geminiKey() ? "GOOGLE_GENERATIVE_AI_API_KEY" : "",
  ].filter(Boolean);
  if (missing.length) {
    console.error("Missing environment variables: " + missing.join(", "));
    process.exit(1);
  }

  const { telegram, commands } = await import("../lib/telegram");
  type Update = import("../lib/telegram").TelegramUpdate;
  const { handleUpdate } = await import("../lib/bot");
  const { claimUpdate } = await import("../lib/store");

  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  const me = await telegram<{ username: string }>("getMe");
  const webhook = await telegram<{ url: string }>("getWebhookInfo");
  if (webhook.url) {
    if (!process.argv.includes("--remove-webhook")) {
      console.error(
        "This bot has an active webhook. Stop the webhook deployment first, then run npm run poll -- --remove-webhook to switch to polling.",
      );
      process.exit(1);
    }
    await telegram("deleteWebhook", { drop_pending_updates: false });
  }
  await telegram("setMyCommands", { commands });

  let server: ReturnType<typeof createServer> | undefined;
  if (process.env.PORT) {
    server = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    server.listen(Number(process.env.PORT), "0.0.0.0");
  }

  console.log("Capstone Generator is running as @" + me.username + " (long polling).");
  let offset = 0;
  let failures = 0;
  const pending = new Set<Promise<void>>();

  while (!shutdown.signal.aborted) {
    try {
      const updates = await telegram<Update[]>(
        "getUpdates",
        {
          offset,
          timeout: 25,
          allowed_updates: ["message", "callback_query"],
        },
        { timeoutMs: 35000, signal: shutdown.signal },
      );
      failures = 0;
      for (const update of updates) {
        if (typeof update.update_id === "number") offset = update.update_id + 1;
        if (!(await claimUpdate(update.update_id))) continue;

        const task: Promise<void> = handleUpdate(update).finally(() => {
          pending.delete(task);
        });
        pending.add(task);
      }
    } catch (error) {
      if (shutdown.signal.aborted) break;
      failures++;
      const code =
        error && typeof error === "object" && "code" in error
          ? Number(error.code)
          : 0;
      if (code === 401 || code === 404) {
        console.error("Telegram rejected the bot token. Check TELEGRAM_BOT_TOKEN.");
        process.exit(1);
      }
      console.error(
        "Polling error" +
          (code ? " (Telegram " + code + ")" : "") +
          ". Retrying shortly.",
      );
      await sleep(Math.min(30000, 1000 * 2 ** Math.min(failures, 5)));
    }
  }

  server?.close();
  console.log("Stopping Capstone Generator.");
  // Allow a short period for active work; force exit so Ctrl+C remains responsive.
  await Promise.race([Promise.allSettled([...pending]), sleep(2000)]);
  process.exit(0);
}

main().catch((error) => {
  console.error(
    "Could not start Capstone Generator:",
    error instanceof Error ? error.name : "Unknown error",
  );
  process.exit(1);
});
