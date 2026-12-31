import type { TelegramChunk } from "./document";
import { escapeHtml } from "./document";
import type { Keyboard } from "./telegram";
import type { IdeaSelection } from "./types";

export const industries = [
  "Random", "Healthcare", "Education", "Agriculture", "Finance", "Retail",
  "Manufacturing", "Transportation", "Energy", "Entertainment", "Government",
  "Environment", "Disaster Response", "Tourism", "Logistics",
];

export const projectTypes = [
  "Random", "Mobile App", "Web App", "Web + Mobile", "Desktop App", "IoT App",
  "AI App", "Data App", "Game / Gamified", "Chatbot / Bot", "AR / VR App",
];

export const techStacks = [
  "Random", "Python / Django", "Python / Flask", "Python / FastAPI",
  "JS / Node.js", "React / Next.js", "PHP / Laravel", "Java / Spring",
  "C# / .NET", "Flutter", "React Native", "AI / ML (Python)",
  "Arduino / ESP32", "Unity / C#", "Custom...",
];

// Fixed markup only; interpolate dynamic values through escapeHtml.
export function view(html: string): TelegramChunk {
  const text = html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  return { html, text };
}

function optionsKeyboard(options: string[], prefix: string): Keyboard {
  const keyboard: Keyboard = [[{ text: options[0], callback_data: prefix + "0" }]];
  for (let i = 1; i < options.length; i += 2) {
    keyboard.push(
      options.slice(i, i + 2).map((text, offset) => ({
        text,
        callback_data: prefix + (i + offset),
      })),
    );
  }
  return keyboard;
}

export const welcome = view(
  "<b>Welcome to Capstone Idea Generator</b>\n\n" +
  "Generate BSIT and BSCS capstone project ideas with problem statements, UN SDG matches, Chapters 1–3, Title Defense Packs, and visual system diagrams.\n\n" +
  "<b>Step 1 of 3:</b> Select an <b>industry</b>, or send /random for an immediate idea.",
);

export function industryMenu(): Keyboard {
  return optionsKeyboard(industries, "pick:i:");
}

export function projectMenu(industry: number) {
  const keyboard = optionsKeyboard(projectTypes, `pick:t:${industry}:`);
  keyboard.push([{ text: "← Back to Industry", callback_data: "pick:back:i" }]);
  return {
    message: view(
      `<b>Industry:</b> ${escapeHtml(industries[industry])}\n\n` +
      "<b>Step 2 of 3:</b> Choose a <b>project type</b>.",
    ),
    keyboard,
  };
}

export function techMenu(industry: number, type: number) {
  const keyboard = optionsKeyboard(techStacks, `pick:s:${industry}:${type}:`);
  keyboard.push([
    { text: "← Back to Project Type", callback_data: `pick:back:t:${industry}` },
    { text: "Main Menu", callback_data: "idea:menu" },
  ]);
  return {
    message: view(
      `<b>Industry:</b> ${escapeHtml(industries[industry])}\n` +
      `<b>Project Type:</b> ${escapeHtml(projectTypes[type])}\n\n` +
      "<b>Step 3 of 3:</b> Choose a <b>tech stack</b>.",
    ),
    keyboard,
  };
}

export function selectionSummary(selection: IdeaSelection): TelegramChunk {
  return view(
    "<b>Selections Complete</b>\n\n" +
    `• <b>Industry:</b> ${escapeHtml(selection.industry)}\n` +
    `• <b>Project Type:</b> ${escapeHtml(selection.projectType)}\n` +
    `• <b>Tech Stack:</b> ${escapeHtml(selection.techStack)}\n\n` +
    "Generating your capstone idea...",
  );
}

export function ideaHubKeyboard(ideaId: string): Keyboard {
  return [
    [{ text: "Chapters (Ch 1–3)", callback_data: `menu:chapters:${ideaId}` }],
    [{ text: "Tech Stack", callback_data: `menu:stack:${ideaId}` }],
    [
      { text: "Title Defense Pack", callback_data: `menu:defense:${ideaId}` },
      { text: "Diagrams (PNG)", callback_data: `menu:diagrams:${ideaId}` },
    ],
    [
      { text: "Download .docx", callback_data: "menu:downloads" },
      { text: "Regenerate", callback_data: "idea:again" },
    ],
    [{ text: "New Idea", callback_data: "idea:menu" }],
  ];
}

export function chaptersSubmenu(title: string, ideaId?: string): { message: TelegramChunk; keyboard: Keyboard } {
  const suffix = ideaId ? ":" + ideaId : "";
  return {
    message: view(
      "<b>Capstone Manuscript Chapters</b>\n\n" +
      `<b>Project:</b> ${escapeHtml(title)}\n\n` +
      "Choose a chapter to generate (Telegram text + Word .docx), or build the combined Chapters 1–3 manuscript with embedded diagrams.",
    ),
    keyboard: [
      [{ text: "Full Manuscript (Ch 1–3 + Diagrams)", callback_data: "gen:manuscript" }],
      [
        { text: "Chapter 1", callback_data: "gen:ch1" },
        { text: "Chapter 2", callback_data: "gen:ch2" },
      ],
      [
        { text: "Chapter 3", callback_data: "gen:ch3" },
        { text: "Download .docx", callback_data: "menu:downloads" },
      ],
      [
        ...(suffix ? [{ text: "← Back to Project", callback_data: "menu:hub" + suffix }] : []),
        { text: "Main Menu", callback_data: "idea:menu" },
      ],
    ],
  };
}

export function diagramsSubmenu(title: string, ideaId?: string): { message: TelegramChunk; keyboard: Keyboard } {
  const suffix = ideaId ? ":" + ideaId : "";
  return {
    message: view(
      "<b>System Diagrams (PNG)</b>\n\n" +
      `<b>Project:</b> ${escapeHtml(title)}\n\n` +
      "Select a diagram to render as a high-resolution PNG image, or generate the complete set.",
    ),
    keyboard: [
      [{ text: "Generate All Diagrams", callback_data: "diag:all" }],
      [
        { text: "System Flowchart", callback_data: "diag:flowchart" },
        { text: "DFD (Level 0 & 1)", callback_data: "diag:dfd" },
      ],
      [
        { text: "ERD / Data Schema", callback_data: "diag:erd" },
        { text: "UML Diagrams", callback_data: "diag:uml" },
      ],
      [
        ...(suffix ? [{ text: "← Back to Project", callback_data: "menu:hub" + suffix }] : []),
        { text: "Main Menu", callback_data: "idea:menu" },
      ],
    ],
  };
}

export function downloadsSubmenu(
  title: string,
  available: { ch1: boolean; ch2: boolean; ch3: boolean; defense: boolean },
): { message: TelegramChunk; keyboard: Keyboard } {
  const rows: Keyboard = [];
  if (available.ch1 && available.ch2 && available.ch3) {
    rows.push([{ text: "Full Manuscript (Ch 1–3).docx", callback_data: "dl:manuscript" }]);
  }
  const chRow: Keyboard[number] = [];
  if (available.ch1) chRow.push({ text: "Chapter 1.docx", callback_data: "dl:ch1" });
  if (available.ch2) chRow.push({ text: "Chapter 2.docx", callback_data: "dl:ch2" });
  if (chRow.length) rows.push(chRow);
  const row2: Keyboard[number] = [];
  if (available.ch3) row2.push({ text: "Chapter 3.docx", callback_data: "dl:ch3" });
  if (available.defense) row2.push({ text: "Defense Pack.docx", callback_data: "dl:defense" });
  if (row2.length) rows.push(row2);
  rows.push([
    { text: "Chapters (Ch 1–3)", callback_data: "menu:chapters" },
    { text: "Main Menu", callback_data: "idea:menu" },
  ]);

  const count = [available.ch1, available.ch2, available.ch3, available.defense].filter(Boolean).length;
  return {
    message: view(
      "<b>Download Word Documents (.docx)</b>\n\n" +
      `<b>Project:</b> ${escapeHtml(title)}\n\n` +
      (count > 0
        ? "Select a generated document to download:"
        : "No Word documents have been generated yet for this project. Choose a chapter or the Title Defense Pack first."),
    ),
    keyboard: rows,
  };
}

export const randomSelection: IdeaSelection = {
  industry: "Random",
  projectType: "Random",
  techStack: "Random",
};
