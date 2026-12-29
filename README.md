# Telegram Capstone Generator

A Telegram bot that helps Philippine IT and Information Systems students draft **Chapter 1** of their capstone project using Google Gemini. It works in private Telegram chats and sends both chat messages and an editable Microsoft Word document.

Built with Next.js, TypeScript, and @google/genai.

## Finding a capstone idea

1. Send /start and select an industry.
2. Choose a project type.
3. Choose a tech stack or enter a custom one.

You can go back between steps. Select **Random** at any step to let Gemini choose. To skip the selections entirely, send /random.

Each idea includes a description, problem statements, objectives, key features, matching UN Sustainable Development Goals, a Chapter 1 starter, and a 3NF database schema showing tables, columns, primary keys, and foreign keys. From there, choose **Generate Full Chapter 1**, **Regenerate**, or **New Idea**. Generating the full chapter lets you enter your client and location or use the suggested client.

## Features

- **Guided Chapter 1 writing:** answer four questions about your title, system and problem, client and location, and target users.
- **Complete Chapter 1:** Introduction, Background of the Study, Statement of the Problem (general and specific), Objectives of the Study (general and specific), Significance of the Study, Scope and Limitations, and Definition of Terms (conceptual and operational).
- **Word export:** download an editable .docx formatted in Times New Roman on A4 paper.
- **Capstone ideas:** choose an industry, project type, and tech stack, request a random idea, or enter your own topic, then turn the generated idea into Chapter 1.
- **Controls and limits:** back and cancel actions, per-user cooldown, daily limits, automatic retries, and a fallback Gemini model.

## Commands

| Command | Description |
| --- | --- |
| /start | Show the welcome message and start choosing an industry |
| /random | Generate a completely random capstone idea immediately |
| /chapter1 | Start or restart the Chapter 1 questionnaire |
| /idea | Choose an industry, project type, and tech stack |
| /idea school library | Generate an idea for a custom topic |
| /download | Download the latest saved Chapter 1 as a Word file |
| /back | Return to the previous question |
| /cancel | Cancel the questionnaire or an active generation |
| /help | Show all commands |

## Setup

Requires **Node.js 22 or later** and npm.

### 1. Create a Telegram bot

1. Open [@BotFather](https://t.me/BotFather) in Telegram.
2. Send /newbot.
3. Choose a display name, such as **Capstone Generator**, and a unique username ending in **bot**.
4. Copy the token BotFather provides. Keep it private.
5. Create an API key in [Google AI Studio](https://aistudio.google.com/apikey).

### 2. Install and configure

```bash
git clone https://github.com/devA1drin/telegram-capstone-generator.git
cd telegram-capstone-generator
npm install
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` to copy the file.

Open `.env` and fill in `TELEGRAM_BOT_TOKEN` and `GOOGLE_GENERATIVE_AI_API_KEY`. Never commit this file.

### Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| TELEGRAM_BOT_TOKEN | Yes | — | Telegram bot token from BotFather |
| GOOGLE_GENERATIVE_AI_API_KEY | Yes | — | Google Gemini API key |
| GEMINI_MODEL | No | gemini-3.8-flash | Primary Gemini model |
| GEMINI_FALLBACK_MODEL | No | gemini-3.5-flash-lite,gemini-3.1-flash-lite | Comma-separated fallback models, tried in order; leave empty to disable |
| TELEGRAM_WEBHOOK_SECRET | No | Derived from bot token | Secret used to verify webhook requests. If set, use only letters, digits, underscores, and hyphens, and use the same value locally and on your host |
| TELEGRAM_BOT_USERNAME | No | — | Bot username for the link on the landing page |
| TURSO_DATABASE_URL | No | In-memory storage | Turso database URL for persistent conversations and usage limits |
| TURSO_AUTH_TOKEN | No | — | Turso authentication token |
| COOLDOWN_SECONDS | No | 15 | Minimum seconds between generations by the same user |
| DAILY_AI_LIMIT | No | 20 | Generations per user per day, reset at midnight Philippine time; 0 disables the daily limit |
| ALLOWED_TELEGRAM_USER_IDS | No | Everyone | Comma-separated numeric Telegram IDs allowed to use the bot |

The alternative names `TELEGRAM_TOKEN` and `GEMINI_API_KEY` are also accepted when the primary variables are unset.

## Run locally

```bash
npm run poll
```

Polling does not need a public URL. Once the terminal shows that the bot is running, open your bot in Telegram and send /start. Press Ctrl+C to stop it.

To generate a sample Chapter 1 and Word document without sending anything to Telegram:

```bash
npm run demo
```

The sample is saved in the ignored `generated/` folder. This command makes a real Gemini API request.

Other commands:

```bash
npm run dev          # Start the Next.js website and webhook server
npm run build        # Build the production website
npm start            # Serve the production website
npm run typecheck
npm test
```

## Deployment

Use only one mode per bot: polling or a webhook. Registering a webhook disconnects polling, and polling cannot start while a webhook is registered unless you explicitly remove it.

### Option 1: An always-running polling service

This is the simplest deployment for one instance. Run `npm run poll` on Railway, Render, a VPS, or another Node.js host. If the host requires an HTTP port, set `PORT`; the polling process then serves a basic health endpoint on that port.

Using Docker:

```bash
docker build -t telegram-capstone-generator .
docker run --rm -p 3000:3000 --env-file .env -e PORT=3000 telegram-capstone-generator
```

A Render Blueprint is included as `render.yaml`. Render free web services sleep when idle, so use an always-on plan if you need the bot to respond continuously.

If the bot previously used a webhook, switch it back with:

```bash
npm run webhook:delete
npm run poll
```

### Option 2: Vercel webhook (recommended for 24/7 use)

Vercel keeps the webhook available without running a server yourself. Use Supabase as the persistent store so conversations survive across serverless instances.

1. Create a Supabase project, then run the SQL in [`supabase/migrations/20261229190000_capstone_storage.sql`](supabase/migrations/20261229190000_capstone_storage.sql) in the Supabase SQL editor. The migration creates `capstone_users` and `capstone_updates`, enables Row Level Security, and grants access only to the server.
2. Import this repository into [Vercel](https://vercel.com). If the GitHub integration is connected, pushes to `main` deploy automatically. Otherwise deploy with `vercel --prod`.
3. Add these Production environment variables:
   - `TELEGRAM_BOT_TOKEN`
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (preferred), or `SUPABASE_DB_URL` for the dedicated database role described below
   - `TELEGRAM_WEBHOOK_SECRET` (a random string using letters, numbers, underscores, or hyphens)
   - `TELEGRAM_BOT_USERNAME` (optional, for the website link)
4. Deploy. `vercel.json` sets the function region to Singapore (`sin1`) and allows up to 300 seconds, which is the Hobby plan maximum. The webhook responds immediately and finishes generation afterwards, and duplicate Telegram deliveries are ignored by `update_id`.
5. From your local project, with the same environment variables in `.env`, register the webhook:

```bash
npm run webhook:setup -- https://your-project.vercel.app
npm run webhook:info
```

The setup command also registers the bot's command menu. After updating a webhook deployment, rerun this command to refresh the command menu. Polling mode refreshes it automatically at startup. For local webhook testing, expose `npm run dev` through an HTTPS tunnel such as Cloudflare Tunnel and register the tunnel URL.

## Storage and privacy

Storage is chosen in this order:

1. **Supabase service role** when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set. This is the default for Vercel.
2. **Supabase Postgres** when `SUPABASE_DB_URL` is set. Use this when the server connects with a dedicated database role through the Supabase pooler.
3. **Turso** when `TURSO_DATABASE_URL` is set.
4. **In-memory storage** otherwise. Conversations are lost when the process restarts, and serverless instances do not share memory.

Never expose `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_DB_URL` in client-side code. The tables have Row Level Security enabled and no policies for `anon` or `authenticated`, so only the server can read or write them.

If you use a dedicated database role instead of the service role key, create it in SQL, grant the permissions listed at the end of the migration, and set `SUPABASE_DB_URL` to the pooler connection string for that role.

To use Turso:

```bash
turso db create telegram-capstone-generator
turso db show telegram-capstone-generator --url
turso db tokens create telegram-capstone-generator
```

Set the returned values as `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. The required tables are created automatically.

User data expires after seven days of inactivity and is ignored after expiration. Processed Telegram update IDs are kept for one day. Expired database records are cleaned up periodically. Cooldowns and daily limits are stored with each user's conversation. Project details are sent to Google Gemini for generation, so users should not enter confidential or sensitive personal information.

## Project structure

```text
app/                   Website and Telegram webhook
lib/bot.ts             Commands, conversation flow, and usage limits
lib/choices.ts         Idea selection menus and inline keyboards
lib/generator.ts       Gemini prompts, validation, and retries
lib/document.ts        Telegram message formatting and Word export
lib/store.ts           Supabase, Turso, and in-memory storage
supabase/migrations/   Supabase tables for persistent bot storage
lib/telegram.ts        Telegram Bot API client
scripts/               Polling, webhook setup, and sample generation
tests/                 Automated tests
```

## Academic use

Generated chapters are drafts. Review them with your adviser, follow your school's research manual, and support general statements with verified information.

## Author

**Aldrin Navarro ([devA1drin](https://github.com/devA1drin))**

## License

[MIT](LICENSE) © 2026 Aldrin Navarro.
