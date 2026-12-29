import "./env";

async function main() {
  const { webhookSecret } = await import("../lib/config");
  const { telegram, commands } = await import("../lib/telegram");
  const action = process.argv[2] ?? "info";

  if (action === "setup") {
    const args = process.argv.slice(3);
    const input = args[0];
    if (!input) throw new Error("Usage: npm run webhook:setup -- https://your-domain");
    const url = new URL(input);
    if (url.protocol !== "https:") throw new Error("The webhook must use HTTPS.");
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/api/telegram";
    const secret = webhookSecret();
    if (!secret) throw new Error("Set TELEGRAM_BOT_TOKEN first.");
    await telegram("setWebhook", {
      url: url.toString(),
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      max_connections: 10,
    });
    await telegram("setMyCommands", { commands });
    console.log("Webhook and bot commands registered: " + url.toString());
  } else if (action === "info") {
    const me = await telegram<{ username: string }>("getMe");
    const info = await telegram<{
      url: string;
      pending_update_count: number;
      last_error_message?: string;
    }>("getWebhookInfo");
    console.log({
      bot: "@" + me.username,
      webhook: info.url || "(none; polling can be used)",
      pendingUpdates: info.pending_update_count,
      lastError: info.last_error_message ?? null,
    });
  } else if (action === "delete") {
    await telegram("deleteWebhook", { drop_pending_updates: false });
    console.log("Webhook removed. Pending updates were kept.");
  } else {
    throw new Error("Unknown action.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Webhook command failed");
  process.exit(1);
});
