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
  "Generate BSIT and BSCS capstone project ideas with problem statements, UN SDG matches, Chapter 1 starters, and 3NF database schemas.\n\n" +
  "Step 1 of 3: Select an <b>industry</b>, or send /random for an immediate idea.",
);

export function industryMenu() {
  return optionsKeyboard(industries, "pick:i:");
}

export function projectMenu(industry: number) {
  const keyboard = optionsKeyboard(projectTypes, `pick:t:${industry}:`);
  keyboard.push([{ text: "Back to Industry", callback_data: "pick:back:i" }]);
  return {
    message: view(
      `Industry: ${escapeHtml(industries[industry])}\n\n` +
      "Step 2 of 3: Choose a <b>project type</b>.",
    ),
    keyboard,
  };
}

export function techMenu(industry: number, type: number) {
  const keyboard = optionsKeyboard(techStacks, `pick:s:${industry}:${type}:`);
  keyboard.push([{ text: "Back to Project Type", callback_data: `pick:back:t:${industry}` }]);
  return {
    message: view(
      `Industry: ${escapeHtml(industries[industry])}\n` +
      `Project Type: ${escapeHtml(projectTypes[type])}\n\n` +
      "Step 3 of 3: Choose a <b>tech stack</b>.",
    ),
    keyboard,
  };
}

export function selectionSummary(selection: IdeaSelection): TelegramChunk {
  return view(
    "<b>Selections Complete</b>\n\n" +
    `• Industry: ${escapeHtml(selection.industry)}\n` +
    `• Project Type: ${escapeHtml(selection.projectType)}\n` +
    `• Tech Stack: ${escapeHtml(selection.techStack)}\n\n` +
    "Generating your capstone idea...",
  );
}

export const randomSelection: IdeaSelection = {
  industry: "Random",
  projectType: "Random",
  techStack: "Random",
};

