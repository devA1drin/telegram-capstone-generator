# Telegram Capstone Project Generator

A Next.js + TypeScript Telegram bot that helps Philippine BSIT, BSIS, and BSCS students generate practical, original capstone project ideas ("small title, big concept"), full Philippine-format Chapters 1–3, Title Defense Packs, and publication-grade PNG system diagrams, plus a password-protected `/admin` analytics dashboard.

## Features

- **Guided Idea Generator (`/start`, `/random`)**: Choose an Industry, Project Type, and Tech Stack (or Custom / Random) to generate short, punchy titles (3–8 words) backed by substantial project concepts, problem statements, objectives, UN SDG matches, Chapter 1 starters, and 3NF database schemas.
- **Full Manuscript Chapters (Chapters 1–3 + Full Manuscript `.docx`)**:
  - **Chapter 1** (`/chapter1`): Introduction, Objectives (with 95% QA Test Plan & ISO/IEC 25010 evaluation), Scope & Limitations (with User Roles), Significance of the Project, and Definitions of Terms.
  - **Chapter 2** (`/chapter2`): Thematic Review of Related Literature and Studies (with explicit `[Author, Year — verify]` citation placeholders), Synthesis, and IPO Conceptual Framework.
  - **Chapter 3** (`/chapter3`): Research Design, Agile Scrum 5-stage Project Development Framework, Locale, Respondent Breakdown Table, QA & ISO/IEC 25010 Instruments with 5-point Likert Scale Table, Statistical Treatment, and Phased Procedure.
  - **Full Manuscript (Ch 1–3 + Diagrams)**: Combines Chapters 1–3 and all 7 rendered PNG diagrams into a single formatted Word (`.docx`) document.
- **Title Defense Pack (`/defense`)**: 3 short, punchy title options with rationale, recommended title, anticipated panel Q&As, and a slide-by-slide defense presentation outline (Telegram + `.docx`).
- **System Diagrams as PNG (`/diagrams`)**: High-resolution PNGs rendered server-side via Graphviz WASM and Resvg (no headless browser required):
  - Complete Top-to-Bottom **System Flowchart**
  - **DFD Level 0 (Context Diagram)** & **DFD Level 1**
  - **Entity-Relationship Diagram (3NF Schema)**
  - **UML Use Case**, **UML Class**, and **UML Sequence** diagrams
- **Admin Dashboard (`/admin`)**: Password-protected analytics dashboard (Asia/Manila timezone) showing total/active users, 14-day generation trends, counts by feature, top selections, recent generations, and error logs.

## Environment Variables

See `.env.example` for the full list:

- `TELEGRAM_BOT_TOKEN` — Bot token from `@BotFather`
- `GOOGLE_GENERATIVE_AI_API_KEY` — Google Gemini API key
- `ADMIN_PASSWORD` — Passcode for `/admin`
- `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_DB_URL`) — Persistent storage & analytics on Vercel

## Scripts

```bash
npm run dev
npm run typecheck
npm test
npm run build
npm run webhook:setup -- https://your-domain.vercel.app/api/telegram
```

— Developed by [devA1drin](https://github.com/devA1drin)
