import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type {
  RecommendedTechStack,
  CapstoneInput,
  Chapter,
  Chapter2,
  Chapter3,
  DefensePack,
  Idea,
} from "./types";
export function sanitizeFilename(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned || "capstone";
}

export type Block =
  | { kind: "title"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "subheading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; text: string; prefix?: string }
  | { kind: "labeled"; label: string; text: string }
  | { kind: "notice"; text: string }
  | { kind: "code"; text: string }
  | { kind: "note"; text: string };

export interface TelegramChunk {
  html: string;
  text: string;
}

export const TELEGRAM_LIMIT = 4096;
export const FOOTER_HTML =
  '— Developed by <a href="https://github.com/devA1drin">devA1drin</a>';
export const FOOTER_TEXT = "— Developed by devA1drin";

const TELEGRAM_CHUNK_BUDGET = 3850;

export const SDG_TITLES: Record<number, string> = {
  1: "No Poverty",
  2: "Zero Hunger",
  3: "Good Health and Well-being",
  4: "Quality Education",
  5: "Gender Equality",
  6: "Clean Water and Sanitation",
  7: "Affordable and Clean Energy",
  8: "Decent Work and Economic Growth",
  9: "Industry, Innovation and Infrastructure",
  10: "Reduced Inequalities",
  11: "Sustainable Cities and Communities",
  12: "Responsible Consumption and Production",
  13: "Climate Action",
  14: "Life Below Water",
  15: "Life on Land",
  16: "Peace, Justice and Strong Institutions",
  17: "Partnerships for the Goals",
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function withFooter(chunk: TelegramChunk): TelegramChunk {
  const html = chunk.html.trimEnd();
  const text = chunk.text.trimEnd();
  return {
    html: html.endsWith(FOOTER_HTML) ? html : `${html}\n\n${FOOTER_HTML}`,
    text: text.endsWith(FOOTER_TEXT) ? text : `${text}\n\n${FOOTER_TEXT}`,
  };
}

export function chapterBlocks(input: CapstoneInput, chapter: Chapter): Block[] {
  const blocks: Block[] = [
    { kind: "title", text: input.title },
    { kind: "heading", text: "Chapter 1" },
    { kind: "heading", text: "THE PROBLEM AND ITS BACKGROUND" },
    { kind: "subheading", text: "Introduction" },
    ...chapter.introduction.map((text): Block => ({ kind: "paragraph", text })),
    { kind: "subheading", text: "Objectives of the Project" },
    { kind: "paragraph", text: chapter.generalObjective },
    { kind: "paragraph", text: "Specifically, the project aimed to:" },
    ...chapter.specificObjectives.map(
      (text, index): Block => ({ kind: "bullet", prefix: `${index + 1}.`, text }),
    ),
    { kind: "subheading", text: "Scope and Limitation of the Project" },
    ...chapter.scope.map((text): Block => ({ kind: "paragraph", text })),
  ];

  if (chapter.userRoles?.length) {
    blocks.push({ kind: "paragraph", text: "User Roles and Privileges:" });
    for (const item of chapter.userRoles) {
      blocks.push({ kind: "labeled", label: item.role, text: item.privileges });
    }
  }

  blocks.push(
    { kind: "paragraph", text: "Limitations of the Project:" },
    ...chapter.limitations.map((text): Block => ({ kind: "bullet", text })),
    { kind: "subheading", text: "Significance of the Project" },
  );

  if (chapter.significanceIntro) {
    blocks.push({ kind: "paragraph", text: chapter.significanceIntro });
  }
  for (const item of chapter.significance) {
    blocks.push({ kind: "labeled", label: item.beneficiary, text: item.details });
  }

  blocks.push({ kind: "subheading", text: "Definitions of Terms" });
  if (chapter.termsIntro) {
    blocks.push({ kind: "paragraph", text: chapter.termsIntro });
  }
  const sortedTerms = [...chapter.terms].sort((a, b) => a.term.localeCompare(b.term));
  for (const item of sortedTerms) {
    blocks.push({ kind: "labeled", label: item.term, text: item.definition ?? [item.conceptual, item.operational].filter(Boolean).join(" ") });
  }

  blocks.push({
    kind: "note",
    text: "Draft guide — review and adjust details to match your school's format and adviser feedback.",
  });
  return blocks;
}

export function chapter2Blocks(input: CapstoneInput, chapter2: Chapter2): Block[] {
  const blocks: Block[] = [
    { kind: "title", text: input.title },
    { kind: "heading", text: "Chapter 2" },
    { kind: "heading", text: "REVIEW OF RELATED LITERATURE AND STUDIES" },
    { kind: "notice", text: chapter2.citationNotice },
  ];

  for (const theme of chapter2.themes) {
    blocks.push({ kind: "subheading", text: theme.heading });
    for (const para of theme.paragraphs) {
      blocks.push({ kind: "paragraph", text: para });
    }
  }

  blocks.push({ kind: "subheading", text: "Synthesis" });
  for (const para of chapter2.synthesis) {
    blocks.push({ kind: "paragraph", text: para });
  }

  blocks.push(
    { kind: "subheading", text: "Conceptual Framework" },
    { kind: "paragraph", text: chapter2.conceptualFramework.intro },
    { kind: "labeled", label: "Input", text: chapter2.conceptualFramework.inputs.join("; ") },
    { kind: "labeled", label: "Process", text: chapter2.conceptualFramework.processes.join("; ") },
    { kind: "labeled", label: "Output", text: chapter2.conceptualFramework.outputs.join("; ") },
    { kind: "paragraph", text: chapter2.conceptualFramework.explanation },
    {
      kind: "note",
      text: "Replace every [Author, Year — verify] placeholder with verified academic sources before submission.",
    },
  );
  return blocks;
}

export function chapter3Blocks(input: CapstoneInput, chapter3: Chapter3): Block[] {
  const totalResp = chapter3.subjects.groups.reduce((sum, g) => sum + g.count, 0);
  const blocks: Block[] = [
    { kind: "title", text: input.title },
    { kind: "heading", text: "Chapter 3" },
    { kind: "heading", text: "METHODOLOGY" },
    { kind: "paragraph", text: chapter3.intro },
    { kind: "subheading", text: "Research Design" },
    ...chapter3.researchDesign.map((text): Block => ({ kind: "paragraph", text })),
    { kind: "subheading", text: "Project Development Framework" },
    { kind: "labeled", label: "Methodology", text: chapter3.developmentFramework.model },
    ...chapter3.developmentFramework.rationale.map((text): Block => ({ kind: "paragraph", text })),
    ...chapter3.developmentFramework.stages.map(
      (stage): Block => ({ kind: "labeled", label: stage.name, text: stage.description }),
    ),
    ...(chapter3.technicalRequirements ? techStackBlocks(chapter3.technicalRequirements) : []),
    { kind: "subheading", text: "Locale of the Project" },
    ...chapter3.locale.map((text): Block => ({ kind: "paragraph", text })),
    { kind: "subheading", text: "Subject of the Project" },
    { kind: "labeled", label: "Sampling Method", text: chapter3.subjects.samplingMethod },
    { kind: "paragraph", text: chapter3.subjects.summary },
    ...chapter3.subjects.groups.map(
      (g): Block => ({
        kind: "bullet",
        text: `${g.group}: ${g.count} respondents (${g.role})`,
      }),
    ),
    { kind: "labeled", label: "Total Respondents", text: String(totalResp) },
    { kind: "subheading", text: "Research Instruments and Evaluation" },
    { kind: "labeled", label: "Quality Assurance Test Plan", text: chapter3.instruments.qaTestPlan },
    { kind: "labeled", label: "ISO/IEC 25010 Evaluation", text: chapter3.instruments.iso25010 },
    ...chapter3.instruments.likertScale.map(
      (row): Block => ({
        kind: "bullet",
        prefix: `${row.rating}`,
        text: `(${row.range}) — ${row.interpretation}`,
      }),
    ),
    { kind: "subheading", text: "Statistical Treatment of Data" },
    ...chapter3.statisticalTreatment.map((text): Block => ({ kind: "paragraph", text })),
    { kind: "subheading", text: "Procedure of the Project" },
    { kind: "paragraph", text: chapter3.procedure.intro },
    ...chapter3.procedure.phases.map(
      (p): Block => ({
        kind: "labeled",
        label: `${p.phase} (${p.timeframe})`,
        text: p.description,
      }),
    ),
    {
      kind: "note",
      text: "Draft guide — adjust respondent counts, locale specifics, and calendar dates to match your institution.",
    },
  ];
  return blocks;
}

export function defensePackBlocks(input: CapstoneInput, pack: DefensePack): Block[] {
  const recommended = pack.options[pack.recommendedIndex] ?? pack.options[0];
  const blocks: Block[] = [
    { kind: "title", text: "Title Defense Pack" },
    { kind: "paragraph", text: `Project Concept: ${input.title}` },
    { kind: "subheading", text: "3 Title Options (Short & Punchy)" },
    ...pack.options.map(
      (opt, idx): Block => ({
        kind: "labeled",
        label: `Option ${idx + 1}: ${opt.title}`,
        text: opt.rationale,
      }),
    ),
    { kind: "subheading", text: "Recommended Title" },
    { kind: "labeled", label: recommended.title, text: pack.recommendedReason },
    { kind: "subheading", text: "Likely Panel Questions & Suggested Answers" },
    ...pack.panelQuestions.flatMap((qa, idx): Block[] => [
      { kind: "labeled", label: `Q${idx + 1}`, text: qa.question },
      { kind: "paragraph", text: `Suggested Answer: ${qa.answer}` },
    ]),
    { kind: "subheading", text: "Defense Presentation Slide Outline" },
    ...pack.slides.flatMap((slide, idx): Block[] => [
      { kind: "labeled", label: `Slide ${idx + 1}`, text: slide.title },
      ...slide.bullets.map((b): Block => ({ kind: "bullet", text: b })),
    ]),
  ];
  return blocks;
}


export function techStackBlocks(stack: RecommendedTechStack, includeHeading = true): Block[] {
  const blocks: Block[] = [];
  if (includeHeading) blocks.push({ kind: "subheading", text: "Recommended Tech Stack" });
  else blocks.push({ kind: "subheading", text: "Recommended Tech Stack by Layer" });
  if (stack.selectedStack && stack.selectedStack !== "Random") {
    blocks.push({ kind: "labeled", label: "Your Selected Stack", text: stack.selectedStack });
  }
  blocks.push({ kind: "paragraph", text: stack.overview });
  for (const layer of stack.layers) {
    blocks.push({ kind: "labeled", label: layer.layer, text: `${layer.recommendation} — ${layer.reason}` });
  }
  blocks.push(
    { kind: "subheading", text: "Hardware & Software Requirements" },
    { kind: "paragraph", text: "Development (minimum):" },
    ...stack.developmentHardware.map((t): Block => ({ kind: "bullet", text: t })),
    ...stack.developmentSoftware.map((t): Block => ({ kind: "bullet", text: t })),
    { kind: "paragraph", text: "End users (minimum):" },
    ...stack.userHardware.map((t): Block => ({ kind: "bullet", text: t })),
    ...stack.userSoftware.map((t): Block => ({ kind: "bullet", text: t })),
  );
  return blocks;
}

function techStackDocChildren(stack: RecommendedTechStack): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [
    sectionHeading("Technical Requirements: Recommended Tech Stack"),
  ];
  if (stack.selectedStack && stack.selectedStack !== "Random") {
    out.push(labeledParagraph("Selected Tech Stack", stack.selectedStack));
  }
  out.push(
    bodyParagraph(stack.overview),
    simpleTable(
      ["Layer", "Recommended Technology", "Reason"],
      stack.layers.map((l) => [l.layer, l.recommendation, l.reason]),
    ),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 100, after: 200 },
      children: [run("Table. Recommended Technology Stack by Layer", { italics: true, size: 22 })],
    }),
    labeledParagraph("Development Hardware (Minimum)", stack.developmentHardware.join("; ")),
    labeledParagraph("Development Software", stack.developmentSoftware.join("; ")),
    labeledParagraph("End-User Hardware (Minimum)", stack.userHardware.join("; ")),
    labeledParagraph("End-User Software", stack.userSoftware.join("; ")),
  );
  return out;
}

export function ideaBlocks(idea: Idea): Block[] {
  const blocks: Block[] = [
    { kind: "title", text: idea.title },
    { kind: "paragraph", text: idea.description },
    { kind: "labeled", label: "Sector", text: idea.sector },
    ...(idea.projectType ? [{ kind: "labeled" as const, label: "Project Type", text: idea.projectType }] : []),
    { kind: "labeled", label: "Client / Location", text: idea.client },
    { kind: "labeled", label: "Target Users", text: idea.users },
    ...(idea.problems?.length
      ? [
          { kind: "subheading" as const, text: "Problems Addressed" },
          ...idea.problems.map((text): Block => ({ kind: "bullet", text })),
        ]
      : []),
    ...(idea.objectives?.length
      ? [
          { kind: "subheading" as const, text: "Objectives" },
          ...idea.objectives.map(
            (text, index): Block => ({ kind: "bullet", prefix: `${index + 1}.`, text }),
          ),
        ]
      : []),
    { kind: "subheading", text: "Key Features" },
    ...idea.features.map((text): Block => ({ kind: "bullet", text })),
    { kind: "subheading", text: "Suggested Tech Stack" },
    { kind: "paragraph", text: idea.technologies.join(", ") },
  ];

  if (idea.recommendedStack) {
    blocks.push(...techStackBlocks(idea.recommendedStack, false));
  }

  if (idea.sdgs?.length) {
    blocks.push(
      { kind: "subheading", text: "UN Sustainable Development Goals" },
      ...idea.sdgs.map((sdg): Block => ({
        kind: "labeled",
        label: `SDG ${sdg.number}: ${SDG_TITLES[sdg.number] ?? "Sustainable Development Goal"}`,
        text: sdg.relevance,
      })),
    );
  }

  if (idea.chapterStarter?.length) {
    blocks.push(
      { kind: "subheading", text: "Chapter 1 Starter" },
      ...idea.chapterStarter.map((text): Block => ({ kind: "paragraph", text })),
    );
  }

  if (idea.database?.length) {
    blocks.push(
      { kind: "subheading", text: "3NF Database Schema" },
      { kind: "code", text: formatDatabase(idea.database) },
    );
  }
  return blocks;
}

export function formatDatabase(database: NonNullable<Idea["database"]>): string {
  return database
    .map((table) => {
      const columns = table.columns.map((column) => {
        const flags = [
          column.primaryKey ? "PK" : "",
          column.references !== "none" ? `FK -> ${column.references}` : "",
        ].filter(Boolean);
        const suffix = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
        return `  - ${column.name} (${column.type})${suffix}`;
      });
      return `${table.table}\n${columns.join("\n")}`;
    })
    .join("\n\n");
}

function renderBlock(block: Block): TelegramChunk {
  switch (block.kind) {
    case "title":
      return { html: `<b>${escapeHtml(block.text)}</b>`, text: block.text };
    case "heading":
      return { html: `<b>${escapeHtml(block.text)}</b>`, text: block.text };
    case "subheading":
      return { html: `<b>${escapeHtml(block.text)}</b>`, text: block.text };
    case "paragraph":
      return { html: escapeHtml(block.text), text: block.text };
    case "bullet": {
      const prefix = block.prefix ?? "•";
      return {
        html: `${escapeHtml(prefix)} ${escapeHtml(block.text)}`,
        text: `${prefix} ${block.text}`,
      };
    }
    case "labeled":
      return {
        html: `<b>${escapeHtml(block.label)}:</b> ${escapeHtml(block.text)}`,
        text: `${block.label}: ${block.text}`,
      };
    case "notice":
      return {
        html: `<blockquote>${escapeHtml(block.text)}</blockquote>`,
        text: `Note: ${block.text}`,
      };
    case "code":
      return {
        html: `<pre>${escapeHtml(block.text)}</pre>`,
        text: block.text,
      };
    case "note":
      return {
        html: `<i>${escapeHtml(block.text)}</i>`,
        text: block.text,
      };
  }
}

export function splitPlain(text: string, limit = TELEGRAM_CHUNK_BUDGET): TelegramChunk[] {
  const parts: TelegramChunk[] = [];
  let remaining = text.trim();
  while (remaining.length > 0) {
    if (escapeHtml(remaining).length <= limit) {
      parts.push({ html: escapeHtml(remaining), text: remaining });
      break;
    }
    // Binary search max prefix whose escaped HTML fits within limit
    let lo = 1;
    let hi = Math.min(remaining.length, limit);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (escapeHtml(remaining.slice(0, mid)).length <= limit) lo = mid;
      else hi = mid - 1;
    }
    let cut = lo;
    // Avoid splitting surrogate pairs (emoji)
    if (cut > 1 && /[\uD800-\uDBFF]/.test(remaining[cut - 1])) cut--;
    const nl = remaining.lastIndexOf("\n", cut);
    if (nl >= cut * 0.4) cut = nl;
    else {
      const sp = remaining.lastIndexOf(" ", cut);
      if (sp >= cut * 0.4) cut = sp;
    }
    const slice = remaining.slice(0, cut).trim();
    if (slice) parts.push({ html: escapeHtml(slice), text: slice });
    remaining = remaining.slice(cut).trim();
  }
  return parts;
}

export function formatTelegramChunks(blocks: Block[], limit = TELEGRAM_CHUNK_BUDGET): TelegramChunk[] {
  const chunks: TelegramChunk[] = [];
  let html = "";
  let text = "";

  const flush = () => {
    if (html) chunks.push({ html, text });
    html = "";
    text = "";
  };

  for (const block of blocks) {
    const rendered = renderBlock(block);
    const pieces =
      rendered.html.length <= limit
        ? [rendered]
        : block.kind === "code"
          ? splitPlain(block.text, limit - 20).map((part) => ({
              html: `<pre>${part.html}</pre>`,
              text: part.text,
            }))
          : splitPlain(rendered.text, limit);

    for (const piece of pieces) {
      const separator = html ? "\n\n" : "";
      if (html && html.length + separator.length + piece.html.length > limit) {
        flush();
      }
      html = html ? `${html}\n\n${piece.html}` : piece.html;
      text = text ? `${text}\n\n${piece.text}` : piece.text;
    }
  }
  flush();
  return chunks;
}

// --- Shared DOCX Helpers ---
const FONT = "Times New Roman";
const BODY_SIZE = 24; // 12pt
const DOUBLE = { line: 480, lineRule: LineRuleType.AUTO };

function run(text: string, opts: { bold?: boolean; italics?: boolean; size?: number; color?: string } = {}) {
  return new TextRun({
    text,
    font: FONT,
    size: opts.size ?? BODY_SIZE,
    bold: opts.bold,
    italics: opts.italics,
    color: opts.color,
  });
}

function bodyParagraph(text: string, indent = true): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { ...DOUBLE, after: 120 },
    indent: indent ? { firstLine: 720 } : undefined,
    children: [run(text)],
  });
}

function chapterHeader(chapterNum: string, chapterTitle: string, pageBreak = false): Paragraph[] {
  return [
    ...(pageBreak ? [new Paragraph({ children: [new PageBreak()] })] : []),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, before: 120, after: 0 },
      children: [run(`Chapter ${chapterNum}`, { bold: true })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, after: 240 },
      children: [run(chapterTitle, { bold: true })],
    }),
  ];
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    spacing: { ...DOUBLE, before: 240, after: 120 },
    keepNext: true,
    children: [run(text, { bold: true })],
  });
}

function labeledParagraph(label: string, details: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { ...DOUBLE, after: 120 },
    indent: { firstLine: 720 },
    children: [run(`${label}. `, { bold: true }), run(details)],
  });
}

function bulletParagraph(prefix: string, text: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { ...DOUBLE, after: 80 },
    indent: { left: 720, hanging: 360 },
    children: [run(`${prefix} `, { bold: true }), run(text)],
  });
}

function simpleTable(headers: string[], rows: string[][]): Table {
  const border = { style: BorderStyle.SINGLE, size: 6, color: "334155" };
  const borders = { top: border, bottom: border, left: border, right: border };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map(
          (h) =>
            new TableCell({
              borders,
              shading: { fill: "EEF4FB" },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 80, after: 80 },
                  children: [run(h, { bold: true, size: 22 })],
                }),
              ],
            }),
        ),
      }),
      ...rows.map(
        (r) =>
          new TableRow({
            children: r.map(
              (cell) =>
                new TableCell({
                  borders,
                  children: [
                    new Paragraph({
                      spacing: { before: 60, after: 60 },
                      children: [run(cell, { size: 22 })],
                    }),
                  ],
                }),
            ),
          }),
      ),
    ],
  });
}

function wrapDocument(title: string, children: (Paragraph | Table)[]): Promise<Buffer> {
  const doc = new Document({
    creator: "devA1drin",
    title,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1440, bottom: 1440, left: 2160 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20 })],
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

function chapter1DocChildren(input: CapstoneInput, chapter: Chapter, includeTitle: boolean): (Paragraph | Table)[] {
  const sortedTerms = [...chapter.terms].sort((a, b) => a.term.localeCompare(b.term));
  const out: (Paragraph | Table)[] = [];
  if (includeTitle) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { ...DOUBLE, after: 240 },
        children: [run(input.title.toUpperCase(), { bold: true, size: 28 })],
      }),
    );
  }
  out.push(
    ...chapterHeader("1", "THE PROBLEM AND ITS BACKGROUND"),
    sectionHeading("Introduction"),
    ...chapter.introduction.map((text) => bodyParagraph(text)),
    sectionHeading("Objectives of the Project"),
    bodyParagraph(chapter.generalObjective),
    bodyParagraph("Specifically, the project aimed to:", false),
    ...chapter.specificObjectives.map((text, index) => bulletParagraph(`${index + 1}.`, text)),
    sectionHeading("Scope and Limitation of the Project"),
    ...chapter.scope.map((text) => bodyParagraph(text)),
  );
  if (chapter.userRoles?.length) {
    for (const role of chapter.userRoles) {
      out.push(labeledParagraph(role.role, role.privileges));
    }
  }
  for (const lim of chapter.limitations) {
    out.push(bulletParagraph("•", lim));
  }
  out.push(sectionHeading("Significance of the Project"));
  if (chapter.significanceIntro) out.push(bodyParagraph(chapter.significanceIntro));
  for (const sig of chapter.significance) {
    out.push(labeledParagraph(sig.beneficiary, sig.details));
  }
  out.push(sectionHeading("Definitions of Terms"));
  if (chapter.termsIntro) out.push(bodyParagraph(chapter.termsIntro));
  for (const t of sortedTerms) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        spacing: { ...DOUBLE, after: 100 },
        indent: { firstLine: 720 },
        children: [run(`${t.term} `, { bold: true }), run(`- ${t.definition ?? [t.conceptual, t.operational].filter(Boolean).join(" ")}`)],
      }),
    );
  }
  return out;
}

function chapter2DocChildren(chapter2: Chapter2, pageBreak: boolean): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [
    ...chapterHeader("2", "REVIEW OF RELATED LITERATURE AND STUDIES", pageBreak),
    new Paragraph({
      spacing: { after: 200 },
      children: [run(`Verification Reminder: ${chapter2.citationNotice}`, { italics: true, size: 22, color: "475569" })],
    }),
  ];
  for (const theme of chapter2.themes) {
    out.push(sectionHeading(theme.heading));
    for (const p of theme.paragraphs) out.push(bodyParagraph(p));
  }
  out.push(sectionHeading("Synthesis"));
  for (const p of chapter2.synthesis) out.push(bodyParagraph(p));
  out.push(
    sectionHeading("Conceptual Framework"),
    bodyParagraph(chapter2.conceptualFramework.intro),
    simpleTable(
      ["INPUT", "PROCESS", "OUTPUT"],
      [[
        chapter2.conceptualFramework.inputs.map((s) => `• ${s}`).join("\n"),
        chapter2.conceptualFramework.processes.map((s) => `• ${s}`).join("\n"),
        chapter2.conceptualFramework.outputs.map((s) => `• ${s}`).join("\n"),
      ]],
    ),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 200 },
      children: [run("Figure 1. Conceptual Framework of the Project (IPO Model)", { italics: true, size: 22 })],
    }),
    bodyParagraph(chapter2.conceptualFramework.explanation),
  );
  return out;
}

function chapter3DocChildren(chapter3: Chapter3, pageBreak: boolean): (Paragraph | Table)[] {
  const totalResp = chapter3.subjects.groups.reduce((sum, g) => sum + g.count, 0);
  const out: (Paragraph | Table)[] = [
    ...chapterHeader("3", "METHODOLOGY", pageBreak),
    bodyParagraph(chapter3.intro),
    sectionHeading("Research Design"),
    ...chapter3.researchDesign.map((p) => bodyParagraph(p)),
    sectionHeading("Project Development Framework"),
    labeledParagraph("Selected Framework", chapter3.developmentFramework.model),
    ...chapter3.developmentFramework.rationale.map((p) => bodyParagraph(p)),
    ...chapter3.developmentFramework.stages.map((s) => labeledParagraph(s.name, s.description)),
    ...(chapter3.technicalRequirements ? techStackDocChildren(chapter3.technicalRequirements) : []),
    sectionHeading("Locale of the Project"),
    ...chapter3.locale.map((p) => bodyParagraph(p)),
    sectionHeading("Subject of the Project"),
    labeledParagraph("Sampling Technique", chapter3.subjects.samplingMethod),
    bodyParagraph(chapter3.subjects.summary),
    simpleTable(
      ["Respondent Group", "Role in Evaluation", "Count"],
      [
        ...chapter3.subjects.groups.map((g) => [g.group, g.role, String(g.count)]),
        ["Total", "All Project Evaluators", String(totalResp)],
      ],
    ),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 100, after: 200 },
      children: [run("Table 1. Distribution of Project Respondents", { italics: true, size: 22 })],
    }),
    sectionHeading("Research Instruments and Evaluation"),
    labeledParagraph("Quality Assurance Test Plan", chapter3.instruments.qaTestPlan),
    labeledParagraph("ISO/IEC 25010 Software Quality Evaluation", chapter3.instruments.iso25010),
    simpleTable(
      ["Scale", "Mean Range", "Verbal Interpretation"],
      chapter3.instruments.likertScale.map((row) => [
        String(row.rating),
        row.range,
        row.interpretation,
      ]),
    ),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 100, after: 200 },
      children: [run("Table 2. Five-Point Likert Scale for ISO/IEC 25010 Evaluation", { italics: true, size: 22 })],
    }),
    sectionHeading("Statistical Treatment of Data"),
    ...chapter3.statisticalTreatment.map((p) => bodyParagraph(p)),
    sectionHeading("Procedure of the Project"),
    bodyParagraph(chapter3.procedure.intro),
    ...chapter3.procedure.phases.map((p) =>
      labeledParagraph(`${p.phase} (${p.timeframe})`, p.description),
    ),
  ];
  return out;
}

export async function buildDocx(input: CapstoneInput, chapter: Chapter): Promise<Buffer> {
  return wrapDocument(`${input.title} — Chapter 1`, chapter1DocChildren(input, chapter, true));
}

export async function buildChapter2Docx(input: CapstoneInput, chapter2: Chapter2): Promise<Buffer> {
  return wrapDocument(`${input.title} — Chapter 2`, [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, after: 240 },
      children: [run(input.title.toUpperCase(), { bold: true, size: 28 })],
    }),
    ...chapter2DocChildren(chapter2, false),
  ]);
}

export async function buildChapter3Docx(input: CapstoneInput, chapter3: Chapter3): Promise<Buffer> {
  return wrapDocument(`${input.title} — Chapter 3`, [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, after: 240 },
      children: [run(input.title.toUpperCase(), { bold: true, size: 28 })],
    }),
    ...chapter3DocChildren(chapter3, false),
  ]);
}

export async function buildDefensePackDocx(input: CapstoneInput, pack: DefensePack): Promise<Buffer> {
  const recommended = pack.options[pack.recommendedIndex] ?? pack.options[0];
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, after: 120 },
      children: [run("TITLE DEFENSE PACK", { bold: true, size: 28 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { ...DOUBLE, after: 240 },
      children: [run(input.title, { italics: true, size: 24 })],
    }),
    sectionHeading("Three Proposed Title Options"),
    ...pack.options.map((opt, idx) =>
      labeledParagraph(`Option ${idx + 1}: ${opt.title}`, opt.rationale),
    ),
    sectionHeading("Recommended Title"),
    labeledParagraph(recommended.title, pack.recommendedReason),
    sectionHeading("Anticipated Panel Questions & Suggested Answers"),
    ...pack.panelQuestions.flatMap((qa, idx) => [
      labeledParagraph(`Question ${idx + 1}`, qa.question),
      bodyParagraph(`Suggested Answer: ${qa.answer}`),
    ]),
    sectionHeading("Title Defense Slide Outline"),
    ...pack.slides.flatMap((slide, idx) => [
      labeledParagraph(`Slide ${idx + 1}`, slide.title),
      ...slide.bullets.map((b) => bulletParagraph("•", b)),
    ]),
  ];
  return wrapDocument(`${input.title} — Title Defense Pack`, children);
}

export interface EmbeddedDiagram {
  title: string;
  caption: string;
  png: Buffer;
}

function pngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG IHDR chunk stores width at bytes 16..19 and height at 20..23 (big-endian)
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w > 0 && h > 0) return { width: w, height: h };
  }
  return { width: 1600, height: 1000 };
}

export async function buildFullManuscriptDocx(
  input: CapstoneInput,
  parts: {
    chapter1: Chapter;
    chapter2?: Chapter2;
    chapter3?: Chapter3;
    diagrams?: EmbeddedDiagram[];
  },
): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 2400, after: 400 },
      children: [run(input.title.toUpperCase(), { bold: true, size: 32 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [run("A Capstone Project Manuscript (Chapters 1 to 3)", { size: 24 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [run(`Client / Beneficiary: ${input.client}`, { size: 24 })],
    }),
    new Paragraph({ children: [new PageBreak()] }),
    ...chapter1DocChildren(input, parts.chapter1, false),
  ];

  if (parts.chapter2) {
    children.push(...chapter2DocChildren(parts.chapter2, true));
  }
  if (parts.chapter3) {
    children.push(...chapter3DocChildren(parts.chapter3, true));
  }

  if (parts.diagrams && parts.diagrams.length > 0) {
    children.push(
      new Paragraph({ children: [new PageBreak()] }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { ...DOUBLE, after: 240 },
        children: [run("SYSTEM DIAGRAMS & TECHNICAL MODELS", { bold: true, size: 26 })],
      }),
    );

    parts.diagrams.forEach((diag, idx) => {
      const dims = pngDimensions(diag.png);
      const maxW = 540; // ~5.6 in inside 1.5" left + 1" right margins
      const maxH = 620;
      const scale = Math.min(maxW / dims.width, maxH / dims.height, 1);
      const w = Math.max(200, Math.round(dims.width * scale));
      const h = Math.max(120, Math.round(dims.height * scale));
      children.push(
        sectionHeading(diag.title),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 80 },
          children: [
            new ImageRun({
              type: "png",
              data: diag.png,
              transformation: { width: w, height: h },
            }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 280 },
          children: [run(`Figure ${idx + 2}. ${diag.caption}`, { italics: true, size: 22 })],
        }),
      );
    });
  }

  return wrapDocument(`${input.title} — Full Manuscript (Ch 1-3)`, children);
}

export function docxFilename(title: string, suffix = "chapter1"): string {
  return `${sanitizeFilename(title)}-${suffix}.docx`;
}

export function blockText(block: Block): string {
  switch (block.kind) {
    case "labeled":
      return block.label + ": " + block.text;
    case "bullet":
      return (block.prefix ?? "•") + " " + block.text;
    default:
      return block.text;
  }
}

export const chunkBlocks = formatTelegramChunks;

export function documentFilename(title: string, suffix = "chapter1"): string {
  return docxFilename(title, suffix);
}
