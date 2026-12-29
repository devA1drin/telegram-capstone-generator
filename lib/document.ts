import {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from "docx";
import type { CapstoneInput, Chapter, Idea } from "./types";
import { sdgNames } from "./types";

export interface Run {
  text: string;
  bold?: boolean;
  italics?: boolean;
  code?: boolean;
}

export interface Block {
  kind: "title" | "center" | "heading" | "subheading" | "paragraph" | "item" | "code";
  runs: Run[];
}

function clean(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function unnumber(text: string): string {
  return clean(text).replace(/^(?:\d+[.)]|[-•])\s+/, "");
}

export function chapterBlocks(input: CapstoneInput, chapter: Chapter): Block[] {
  const blocks: Block[] = [];
  const add = (kind: Block["kind"], text: string) =>
    blocks.push({ kind, runs: [{ text: clean(text) }] });
  const heading = (text: string) => add("heading", text);
  const paragraphs = (items: string[]) => items.forEach((item) => add("paragraph", item));
  const numbered = (items: string[]) =>
    items.forEach((item, index) => add("item", `${index + 1}. ${unnumber(item)}`));

  add("title", "CHAPTER 1");
  add("center", "THE PROBLEM AND ITS BACKGROUND");
  add("center", input.title);

  heading("Introduction");
  paragraphs(chapter.introduction);
  heading("Background of the Study");
  paragraphs(chapter.background);

  heading("Statement of the Problem");
  add("subheading", "General Problem");
  add("paragraph", chapter.generalProblem);
  add("subheading", "Specific Problems");
  numbered(chapter.specificProblems);

  heading("Objectives of the Study");
  add("subheading", "General Objective");
  add("paragraph", chapter.generalObjective);
  add("subheading", "Specific Objectives");
  numbered(chapter.specificObjectives);

  heading("Significance of the Study");
  add("paragraph", chapter.significanceIntro);
  for (const entry of chapter.significance) {
    const name = clean(entry.beneficiary).replace(/[.:]+$/, "");
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: `${name}. `, bold: true },
        { text: clean(entry.details) },
      ],
    });
  }

  heading("Scope and Limitations");
  add("subheading", "Scope");
  paragraphs(chapter.scope);
  add("subheading", "Limitations");
  numbered(chapter.limitations);

  heading("Definition of Terms");
  const terms = [...chapter.terms].sort((a, b) => a.term.localeCompare(b.term));
  for (const term of terms) {
    blocks.push({ kind: "subheading", runs: [{ text: clean(term.term) }] });
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "Conceptual: ", bold: true, italics: true },
        { text: clean(term.conceptual) },
      ],
    });
    blocks.push({
      kind: "paragraph",
      runs: [
        { text: "Operational: ", bold: true, italics: true },
        { text: clean(term.operational) },
      ],
    });
  }
  return blocks;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function runHtml(run: Run): string {
  let text = escapeHtml(run.text);
  if (!text) return "";
  if (run.code) return `<pre>${text}</pre>`;
  if (run.bold) text = `<b>${text}</b>`;
  if (run.italics) text = `<i>${text}</i>`;
  return text;
}

function styledRuns(block: Block): Run[] {
  if (["title", "center", "heading", "subheading"].includes(block.kind)) {
    return block.runs.map((run) => ({ ...run, bold: true }));
  }
  return block.runs;
}

export function renderHtml(block: Block): string {
  return styledRuns(block).map(runHtml).join("");
}

export function blockText(block: Block): string {
  return block.runs.map((run) => run.text).join("");
}

function splitBlock(block: Block, limit: number): Block[] {
  if (renderHtml(block).length <= limit) return [block];
  const parts: Block[] = [];
  let current: Run[] = [];
  let length = 0;

  const flush = () => {
    if (current.length) parts.push({ ...block, runs: current });
    current = [];
    length = 0;
  };
  const append = (piece: string, run: Run) => {
    const part = { ...run, text: piece };
    const size = runHtml(part).length;
    if (length + size > limit) flush();
    const previous = current[current.length - 1];
    if (
      previous &&
      previous.bold === part.bold &&
      previous.italics === part.italics &&
      previous.code === part.code
    ) {
      previous.text += piece;
    } else {
      current.push(part);
    }
    length += size;
  };

  // Reserve room for repeated formatting tags around each split run.
  const safeLimit = Math.max(100, limit - 32);
  for (const run of block.runs) {
    const tokens = run.text.match(/\S+\s*|\s+/gu) ?? [];
    for (const token of tokens) {
      const size = runHtml({ ...run, text: token }).length;
      if (size > safeLimit) {
        for (const character of Array.from(token)) {
          const charSize = runHtml({ ...run, text: character }).length;
          if (length + charSize > safeLimit) flush();
          append(character, run);
        }
      } else {
        if (length + size > safeLimit) flush();
        append(token, run);
      }
    }
  }
  flush();
  return parts;
}

export interface TelegramChunk {
  html: string;
  text: string;
}

export const DEVELOPER_FOOTER_HTML = '— Developed by <a href="https://github.com/devA1drin">devA1drin</a>';
export const DEVELOPER_FOOTER_TEXT = "— Developed by devA1drin";
export const MESSAGE_LIMIT = 3900 - 100;

export function withFooter(chunk: { html: string; text: string }): { html: string; text: string } {
  return {
    html: chunk.html + "\n\n" + DEVELOPER_FOOTER_HTML,
    text: chunk.text + "\n\n" + DEVELOPER_FOOTER_TEXT,
  };
}

export function chunkBlocks(blocks: Block[], limit = MESSAGE_LIMIT): TelegramChunk[] {
  if (limit < 200 || limit > 4096) throw new Error("Invalid Telegram chunk limit");
  const chunks: TelegramChunk[] = [];
  let html = "";
  let text = "";

  const flush = () => {
    if (html.trim()) chunks.push({ html: html.trim(), text: text.trim() });
    html = "";
    text = "";
  };

  const pieces = blocks.flatMap((block) => splitBlock(block, limit - 2));
  for (let i = 0; i < pieces.length; i++) {
    const block = pieces[i];
    const pieceHtml = renderHtml(block);
    const pieceText = blockText(block);
    const separator = html ? "\n\n" : "";
    if (html.length + separator.length + pieceHtml.length > limit) flush();

    const join = html ? "\n\n" : "";
    html += join + pieceHtml;
    text += join + pieceText;

    // Avoid leaving a heading at the end of a message.
    const next = pieces[i + 1];
    if (
      next &&
      ["title", "heading", "subheading"].includes(block.kind) &&
      html.length + 2 + renderHtml(next).length > limit
    ) {
      const trimmedHtml = html.slice(0, html.length - pieceHtml.length).trim();
      if (trimmedHtml) {
        html = trimmedHtml;
        text = text.slice(0, text.length - pieceText.length).trim();
        flush();
        html = pieceHtml;
        text = pieceText;
      }
    }
  }
  flush();
  return chunks;
}

function splitPlain(text: string, limit = MESSAGE_LIMIT): TelegramChunk[] {
  return chunkBlocks(
    text
      .split(/\n{2,}/)
      .filter((part) => part.trim())
      .map((part) => ({ kind: "paragraph" as const, runs: [{ text: part }] })),
    limit,
  );
}

export { splitPlain };

export function ideaBlocks(idea: Idea): Block[] {
  const label = (name: string, value: string): Block => ({
    kind: "paragraph",
    runs: [{ text: `${name}: `, bold: true }, { text: clean(value) }],
  });
  const heading = (text: string): Block => ({
    kind: "subheading",
    runs: [{ text }],
  });
  const paragraph = (text: string): Block => ({
    kind: "paragraph",
    runs: [{ text: clean(text) }],
  });
  const bullets = (items: string[]): Block => ({
    kind: "paragraph",
    runs: [{ text: items.map((item) => "• " + unnumber(item)).join("\n") }],
  });

  const blocks: Block[] = [
    { kind: "heading", runs: [{ text: "💡 Capstone Idea" }] },
    { kind: "title", runs: [{ text: clean(idea.title) }] },
    label("Industry", idea.sector),
  ];
  if (idea.projectType) blocks.push(label("Project Type", idea.projectType));
  blocks.push(
    label("Description", idea.description),
    label("Suggested Client and Location", idea.client),
    label("Target Users", idea.users),
  );
  if (idea.problems?.length) blocks.push(heading("Statement of the Problem"), bullets(idea.problems));
  if (idea.objectives?.length) blocks.push(heading("Objectives"), bullets(idea.objectives));
  blocks.push(
    heading("Key Features"),
    bullets(idea.features),
    label("Suggested Technologies", idea.technologies.join(", ")),
  );
  if (idea.sdgs?.length) {
    blocks.push(heading("UN Sustainable Development Goals"));
    for (const sdg of idea.sdgs) {
      blocks.push({
        kind: "paragraph",
        runs: [
          { text: `SDG ${sdg.number}: ${sdgNames[sdg.number - 1] ?? "Sustainable Development Goal"}`, bold: true },
          { text: " — " + clean(sdg.relevance) },
        ],
      });
    }
  }
  if (idea.chapterStarter?.length) {
    blocks.push(heading("Chapter 1 Starter"), ...idea.chapterStarter.map(paragraph));
  }
  if (idea.database?.length) {
    blocks.push(heading("3NF Database Schema (PK = primary key, FK = foreign key)"));
    for (const table of idea.database) {
      const lines = [clean(table.table)];
      for (const column of table.columns) {
        const keys: string[] = [];
        if (column.primaryKey) keys.push("PK");
        if (column.references !== "none") keys.push("FK -> " + clean(column.references));
        lines.push(
          "  " + clean(column.name) + " " + clean(column.type) +
          (keys.length ? " [" + keys.join(", ") + "]" : ""),
        );
      }
      blocks.push({ kind: "code", runs: [{ text: lines.join("\n"), code: true }] });
    }
  }
  return blocks;
}

export async function buildDocx(input: CapstoneInput, chapter: Chapter): Promise<Buffer> {
  const children = chapterBlocks(input, chapter).map((block) => {
    const centered = block.kind === "title" || block.kind === "center";
    const heading = block.kind === "heading" || block.kind === "subheading";
    return new Paragraph({
      heading:
        block.kind === "heading"
          ? HeadingLevel.HEADING_1
          : block.kind === "subheading"
            ? HeadingLevel.HEADING_2
            : undefined,
      alignment: centered
        ? AlignmentType.CENTER
        : heading
          ? AlignmentType.LEFT
          : AlignmentType.JUSTIFIED,
      keepNext: centered || heading,
      spacing: {
        before: block.kind === "heading" ? 360 : heading ? 200 : 0,
        after: 160,
        line: 360,
      },
      indent:
        block.kind === "paragraph"
          ? { firstLine: 720 }
          : block.kind === "item"
            ? { left: 720, hanging: 360 }
            : undefined,
      children: styledRuns(block).map(
        (run) =>
          new TextRun({
            text: run.text,
            bold: run.bold,
            italics: run.italics,
            font: "Times New Roman",
            size: block.kind === "title" ? 28 : 24,
            color: "000000",
          }),
      ),
    });
  });

  const doc = new Document({
    creator: "Aldrin Navarro",
    lastModifiedBy: "Aldrin Navarro",
    title: `Chapter 1 - ${clean(input.title)}`,
    description: "Chapter 1 draft created with Capstone Generator",
    styles: {
      default: {
        document: { run: { font: "Times New Roman", size: 24 } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            // A4 dimensions and one-inch margins, measured in twips.
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: "Times New Roman",
                    size: 22,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export function documentFilename(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
  return `Chapter-1${slug ? "-" + slug : ""}.docx`;
}
