import path from "node:path";
import { instance } from "@viz-js/viz";
import { Resvg } from "@resvg/resvg-js";
import type {
  ClassDiagramSpec,
  DatabaseTable,
  DfdContextSpec,
  DfdLevel1Spec,
  FlowchartSpec,
  SequenceSpec,
  UseCaseSpec,
} from "./types";

let vizPromise: ReturnType<typeof instance> | null = null;

function getViz() {
  if (!vizPromise) vizPromise = instance();
  return vizPromise;
}

function fontFiles(): string[] {
  const dir = path.join(process.cwd(), "assets", "fonts");
  return [
    path.join(dir, "DejaVuSans.ttf"),
    path.join(dir, "DejaVuSans-Bold.ttf"),
    path.join(dir, "DejaVuSansMono.ttf"),
  ];
}

function escDot(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n");
}

function escHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, "_");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? "n_" + cleaned : cleaned;
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

function wrapHtml(text: string, maxChars: number): string {
  return wrapText(text, maxChars).map(escHtml).join("<BR/>");
}

function wrapDot(text: string, maxChars: number): string {
  return wrapText(text, maxChars).map(escDot).join("\\n");
}

function svgToPng(svg: string, targetWidth = 1600): Buffer {
  const resvg = new Resvg(svg, {
    background: "#FFFFFF",
    fitTo: { mode: "width", value: targetWidth },
    font: {
      fontFiles: fontFiles(),
      loadSystemFonts: false,
      defaultFontFamily: "DejaVu Sans",
    },
  });
  return Buffer.from(resvg.render().asPng());
}

async function dotToPng(dot: string, targetWidth = 1600): Promise<Buffer> {
  const viz = await getViz();
  const svg = viz.renderString(dot, { format: "svg", engine: "dot" });
  return svgToPng(svg, targetWidth);
}

export async function renderFlowchartPng(spec: FlowchartSpec): Promise<Buffer> {
  const lines: string[] = [
    "digraph Flowchart {",
    '  graph [rankdir=TB, bgcolor="#FFFFFF", pad="0.45", nodesep="0.55", ranksep="0.55", splines=polyline, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">' +
      escHtml(spec.title) +
      '</FONT></B><BR/><FONT POINT-SIZE="10" COLOR="#64748B">System Flowchart (Top-to-Bottom Process Flow)</FONT>>];',
    '  node [fontname="DejaVu Sans", fontsize=11, penwidth=1.6, margin="0.22,0.12"];',
    '  edge [fontname="DejaVu Sans", fontsize=10, color="#475569", fontcolor="#1E293B", penwidth=1.4, arrowsize=0.8];',
  ];

  const idMap = new Map<string, string>();
  spec.nodes.forEach((node, idx) => {
    const id = safeId(node.id, "f_" + idx);
    idMap.set(node.id, id);
    const label = wrapDot(node.label, 22);
    switch (node.type) {
      case "terminator":
        lines.push(
          `  ${id} [shape=box, style="rounded,filled", fillcolor="#1E3A5F", color="#1E3A5F", fontcolor="#FFFFFF", label="${label}"];`,
        );
        break;
      case "decision":
        lines.push(
          `  ${id} [shape=diamond, style="filled", fillcolor="#FEF3C7", color="#B45309", fontcolor="#78350F", margin="0.18,0.12", label="${label}"];`,
        );
        break;
      case "io":
        lines.push(
          `  ${id} [shape=parallelogram, style="filled", fillcolor="#F1F5F9", color="#334155", fontcolor="#0F172A", label="${label}"];`,
        );
        break;
      case "database":
        lines.push(
          `  ${id} [shape=cylinder, style="filled", fillcolor="#ECFDF5", color="#047857", fontcolor="#064E3B", label="${label}"];`,
        );
        break;
      default:
        lines.push(
          `  ${id} [shape=box, style="filled", fillcolor="#EEF4FB", color="#1E3A5F", fontcolor="#0F172A", label="${label}"];`,
        );
    }
  });

  for (const edge of spec.edges) {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (!from || !to) continue;
    const lbl = (edge.label ?? "").trim();
    if (lbl) {
      const color = /^no$/i.test(lbl) ? "#B91C1C" : /^yes$/i.test(lbl) ? "#047857" : "#475569";
      lines.push(`  ${from} -> ${to} [label=" ${escDot(lbl)} ", color="${color}", fontcolor="${color}"];`);
    } else {
      lines.push(`  ${from} -> ${to};`);
    }
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1400);
}

export async function renderDfd0Png(spec: DfdContextSpec): Promise<Buffer> {
  const lines: string[] = [
    "digraph DFD0 {",
    '  graph [rankdir=LR, bgcolor="#FFFFFF", pad="0.5", nodesep="0.75", ranksep="1.25", splines=true, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">Context Diagram (DFD Level 0)</FONT></B><BR/><FONT POINT-SIZE="10" COLOR="#64748B">' +
      escHtml(spec.systemName) +
      "</FONT>>];",
    '  node [fontname="DejaVu Sans", fontsize=11, penwidth=1.6];',
    '  edge [fontname="DejaVu Sans", fontsize=10, color="#334155", fontcolor="#1E293B", penwidth=1.4, arrowsize=0.8];',
    '  system [shape=plain, label=<<TABLE BORDER="2" CELLBORDER="0" CELLSPACING="0" CELLPADDING="8" COLOR="#1E3A5F" STYLE="ROUNDED"><TR><TD BGCOLOR="#1E3A5F"><FONT COLOR="#FFFFFF"><B>0</B></FONT></TD></TR><TR><TD BGCOLOR="#EEF4FB"><FONT COLOR="#0F172A"><B>' +
      wrapHtml(spec.systemName, 22) +
      "</B></FONT></TD></TR></TABLE>>];",
  ];

  const idMap = new Map<string, string>([["system", "system"]]);
  spec.entities.forEach((entity, idx) => {
    const id = safeId(entity.id, "e_" + idx);
    idMap.set(entity.id, id);
    lines.push(
      `  ${id} [shape=box, style="filled", fillcolor="#F8FAFC", color="#1E3A5F", fontcolor="#0F172A", margin="0.25,0.16", label="${wrapDot(entity.name, 18)}"];`,
    );
  });

  for (const flow of spec.flows) {
    const from = idMap.get(flow.from);
    const to = idMap.get(flow.to);
    if (!from || !to) continue;
    lines.push(`  ${from} -> ${to} [label=" ${wrapDot(flow.label, 20)} "];`);
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1600);
}

export async function renderDfd1Png(spec: DfdLevel1Spec): Promise<Buffer> {
  const lines: string[] = [
    "digraph DFD1 {",
    '  graph [rankdir=LR, bgcolor="#FFFFFF", pad="0.5", nodesep="0.6", ranksep="1.05", splines=true, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">Level 1 Data Flow Diagram (DFD)</FONT></B><BR/><FONT POINT-SIZE="10" COLOR="#64748B">' +
      escHtml(spec.title) +
      "</FONT>>];",
    '  node [fontname="DejaVu Sans", fontsize=11, penwidth=1.5];',
    '  edge [fontname="DejaVu Sans", fontsize=9.5, color="#334155", fontcolor="#1E293B", penwidth=1.35, arrowsize=0.8];',
  ];

  const idMap = new Map<string, string>();
  spec.entities.forEach((entity, idx) => {
    const id = safeId(entity.id, "ent_" + idx);
    idMap.set(entity.id, id);
    lines.push(
      `  ${id} [shape=box, style="filled", fillcolor="#F1F5F9", color="#1E3A5F", fontcolor="#0F172A", margin="0.22,0.14", label="${wrapDot(entity.name, 18)}"];`,
    );
  });

  spec.processes.forEach((proc, idx) => {
    const id = safeId(proc.id, "proc_" + idx);
    idMap.set(proc.id, id);
    lines.push(
      `  ${id} [shape=plain, label=<<TABLE BORDER="1.6" CELLBORDER="0" CELLSPACING="0" CELLPADDING="6" COLOR="#1E3A5F" STYLE="ROUNDED"><TR><TD BGCOLOR="#1E3A5F"><FONT COLOR="#FFFFFF" POINT-SIZE="10"><B>${escHtml(proc.number)}</B></FONT></TD></TR><TR><TD BGCOLOR="#EEF4FB"><FONT COLOR="#0F172A">${wrapHtml(proc.name, 20)}</FONT></TD></TR></TABLE>>];`,
    );
  });

  spec.stores.forEach((store, idx) => {
    const id = safeId(store.id, "store_" + idx);
    idMap.set(store.id, id);
    lines.push(
      `  ${id} [shape=plain, label=<<TABLE BORDER="0" CELLBORDER="1.4" CELLSPACING="0" CELLPADDING="6" COLOR="#047857"><TR><TD SIDES="LTB" BGCOLOR="#D1FAE5"><FONT COLOR="#065F46"><B>${escHtml(store.code)}</B></FONT></TD><TD SIDES="TB" BGCOLOR="#ECFDF5"><FONT COLOR="#064E3B">${wrapHtml(store.name, 20)}</FONT></TD></TR></TABLE>>];`,
    );
  });

  for (const flow of spec.flows) {
    const from = idMap.get(flow.from);
    const to = idMap.get(flow.to);
    if (!from || !to) continue;
    lines.push(`  ${from} -> ${to} [label=" ${wrapDot(flow.label, 18)} "];`);
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1800);
}

export async function renderErdPng(title: string, database: DatabaseTable[]): Promise<Buffer> {
  const lines: string[] = [
    "digraph ERD {",
    '  graph [rankdir=LR, bgcolor="#FFFFFF", pad="0.5", nodesep="0.7", ranksep="1.0", splines=polyline, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">Entity-Relationship Diagram (3NF Schema)</FONT></B><BR/><FONT POINT-SIZE="10" COLOR="#64748B">' +
      escHtml(title) +
      "</FONT>>];",
    '  node [fontname="DejaVu Sans", fontsize=10.5, shape=plain];',
    '  edge [fontname="DejaVu Sans", fontsize=9.5, color="#334155", fontcolor="#475569", penwidth=1.4];',
  ];

  const tableIds = new Map<string, string>();
  database.forEach((table, idx) => {
    const id = safeId(table.table, "t_" + idx);
    tableIds.set(table.table, id);
    const rows = table.columns
      .map((col) => {
        const badge = col.primaryKey
          ? '<FONT COLOR="#B45309"><B>PK</B></FONT>'
          : col.references !== "none"
            ? '<FONT COLOR="#1D4ED8"><B>FK</B></FONT>'
            : "  ";
        return `<TR><TD ALIGN="LEFT" WIDTH="28">${badge}</TD><TD ALIGN="LEFT"><FONT FACE="DejaVu Sans" POINT-SIZE="9.5">${escHtml(col.name)}  </FONT></TD><TD ALIGN="RIGHT"><FONT COLOR="#64748B" POINT-SIZE="9">  ${escHtml(col.type)}</FONT></TD></TR>`;
      })
      .join("");
    lines.push(
      `  ${id} [label=<<TABLE BORDER="1.5" CELLBORDER="0" CELLSPACING="0" CELLPADDING="7" COLOR="#1E3A5F" BGCOLOR="#FFFFFF"><TR><TD COLSPAN="3" BGCOLOR="#1E3A5F" ALIGN="LEFT"><FONT COLOR="#FFFFFF"><B>${escHtml(table.table)}</B></FONT></TD></TR>${rows}</TABLE>>];`,
    );
  });

  for (const table of database) {
    const fromId = tableIds.get(table.table);
    if (!fromId) continue;
    for (const col of table.columns) {
      if (col.references === "none") continue;
      const [refTable] = col.references.split(".");
      const targetId = tableIds.get(refTable);
      if (!targetId) continue;
      lines.push(
        `  ${targetId} -> ${fromId} [dir=both, arrowtail=tee, arrowhead=crow, label=" 1 : N "];`,
      );
    }
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1800);
}

export async function renderUseCasePng(spec: UseCaseSpec): Promise<Buffer> {
  const lines: string[] = [
    "digraph UseCase {",
    '  graph [rankdir=LR, bgcolor="#FFFFFF", pad="0.5", nodesep="0.5", ranksep="1.0", splines=true, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">UML Use Case Diagram</FONT></B><BR/><FONT POINT-SIZE="10" COLOR="#64748B">' +
      escHtml(spec.systemName) +
      "</FONT>>];",
    '  node [fontname="DejaVu Sans", fontsize=11, penwidth=1.5];',
    '  edge [fontname="DejaVu Sans", fontsize=9.5, color="#334155", fontcolor="#475569", penwidth=1.3];',
  ];

  const actorIds = new Map<string, string>();
  spec.actors.forEach((actor, idx) => {
    const id = safeId(actor.id, "act_" + idx);
    actorIds.set(actor.id, id);
    lines.push(
      `  ${id} [shape=plain, label=<<TABLE BORDER="0" CELLBORDER="0" CELLSPACING="0" CELLPADDING="2"><TR><TD><FONT POINT-SIZE="18" COLOR="#1E3A5F">●</FONT></TD></TR><TR><TD BGCOLOR="#F1F5F9" BORDER="1" COLOR="#1E3A5F"><FONT COLOR="#0F172A"><B>${escHtml(actor.name)}</B></FONT></TD></TR></TABLE>>];`,
    );
  });

  lines.push("  subgraph cluster_system {");
  lines.push(`    label=<<B><FONT COLOR="#1E3A5F" POINT-SIZE="12">${escHtml(spec.systemName)}</FONT></B>>;`);
  lines.push('    style="rounded";');
  lines.push('    color="#94A3B8";');
  lines.push('    bgcolor="#F8FAFC";');
  lines.push('    margin="20";');

  const ucIds = new Map<string, string>();
  spec.useCases.forEach((uc, idx) => {
    const id = safeId(uc.id, "uc_" + idx);
    ucIds.set(uc.id, id);
    lines.push(
      `    ${id} [shape=ellipse, style="filled", fillcolor="#EEF4FB", color="#1E3A5F", fontcolor="#0F172A", margin="0.22,0.12", label="${wrapDot(uc.name, 22)}"];`,
    );
  });
  lines.push("  }");

  for (const assoc of spec.associations) {
    const a = actorIds.get(assoc.actorId);
    const u = ucIds.get(assoc.useCaseId);
    if (a && u) {
      lines.push(`  ${a} -> ${u} [arrowhead=none];`);
    }
  }

  for (const rel of spec.relations) {
    const from = ucIds.get(rel.from);
    const to = ucIds.get(rel.to);
    if (from && to) {
      lines.push(
        `  ${from} -> ${to} [style=dashed, arrowhead=vee, label=" «${escDot(rel.kind)}» "];`,
      );
    }
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1600);
}

export async function renderClassPng(spec: ClassDiagramSpec): Promise<Buffer> {
  const lines: string[] = [
    "digraph ClassDiagram {",
    '  graph [rankdir=TB, bgcolor="#FFFFFF", pad="0.5", nodesep="0.65", ranksep="0.8", splines=polyline, fontname="DejaVu Sans", labelloc="t", label=<<B><FONT POINT-SIZE="16" COLOR="#0F172A">UML Class Diagram</FONT></B>>];',
    '  node [fontname="DejaVu Sans", fontsize=10, shape=plain];',
    '  edge [fontname="DejaVu Sans", fontsize=9.5, color="#334155", fontcolor="#475569", penwidth=1.4];',
  ];

  const clsIds = new Map<string, string>();
  spec.classes.forEach((cls, idx) => {
    const id = safeId(cls.name, "cls_" + idx);
    clsIds.set(cls.name, id);
    const attrs = cls.attributes
      .map((a) => `<FONT FACE="DejaVu Sans" POINT-SIZE="9.5">${escHtml(a)}</FONT>`)
      .join('<BR ALIGN="LEFT"/>');
    const methods = cls.methods
      .map((m) => `<FONT FACE="DejaVu Sans" POINT-SIZE="9.5">${escHtml(m)}</FONT>`)
      .join('<BR ALIGN="LEFT"/>');
    lines.push(
      `  ${id} [label=<<TABLE BORDER="1.5" CELLBORDER="1" CELLSPACING="0" CELLPADDING="8" COLOR="#1E3A5F" BGCOLOR="#FFFFFF"><TR><TD BGCOLOR="#1E3A5F"><FONT COLOR="#FFFFFF" POINT-SIZE="11"><B>${escHtml(cls.name)}</B></FONT></TD></TR><TR><TD ALIGN="LEFT" BALIGN="LEFT">${attrs}<BR ALIGN="LEFT"/></TD></TR><TR><TD ALIGN="LEFT" BALIGN="LEFT">${methods}<BR ALIGN="LEFT"/></TD></TR></TABLE>>];`,
    );
  });

  for (const rel of spec.relations) {
    const from = clsIds.get(rel.from);
    const to = clsIds.get(rel.to);
    if (!from || !to) continue;
    const attrs: string[] = [];
    if (rel.kind === "inheritance") attrs.push("arrowhead=empty");
    else if (rel.kind === "composition") attrs.push("dir=back, arrowtail=diamond");
    else if (rel.kind === "aggregation") attrs.push("dir=back, arrowtail=odiamond");
    else attrs.push("arrowhead=vee");
    if ((rel.label ?? "").trim()) attrs.push(`label=" ${escDot((rel.label ?? "").trim())} "`);
    if ((rel.multiplicityFrom ?? "").trim()) attrs.push(`taillabel=" ${escDot((rel.multiplicityFrom ?? "").trim())} "`);
    if ((rel.multiplicityTo ?? "").trim()) attrs.push(`headlabel=" ${escDot((rel.multiplicityTo ?? "").trim())} "`);
    lines.push(`  ${from} -> ${to} [${attrs.join(", ")}];`);
  }

  lines.push("}");
  return dotToPng(lines.join("\n"), 1700);
}

export async function renderSequencePng(spec: SequenceSpec): Promise<Buffer> {
  const participants = spec.participants;
  const colWidth = 230;
  const marginX = 70;
  const width = Math.max(920, marginX * 2 + (participants.length - 1) * colWidth + 180);
  const topHeaderH = 74;
  const boxW = 164;
  const boxH = 44;
  const topBoxY = topHeaderH + 14;
  const stepStartY = topBoxY + boxH + 46;
  const stepGap = 54;
  const bottomBoxY = stepStartY + spec.steps.length * stepGap + 24;
  const height = bottomBoxY + boxH + 40;

  const xs = new Map<string, number>();
  const span = width - marginX * 2 - boxW;
  const stepX = participants.length > 1 ? span / (participants.length - 1) : 0;
  participants.forEach((p, i) => {
    xs.set(p, Math.round(marginX + boxW / 2 + i * stepX));
  });

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>
      <marker id="arrow-solid" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#1E3A5F"/>
      </marker>
      <marker id="arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#475569" stroke-width="1.6"/>
      </marker>
    </defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${width / 2}" y="34" text-anchor="middle" font-family="DejaVu Sans" font-size="20" font-weight="bold" fill="#0F172A">UML Sequence Diagram</text>`,
    `<text x="${width / 2}" y="58" text-anchor="middle" font-family="DejaVu Sans" font-size="13" fill="#64748B">${escHtml(spec.title)}</text>`,
  ];

  for (const p of participants) {
    const cx = xs.get(p)!;
    parts.push(
      `<line x1="${cx}" y1="${topBoxY + boxH}" x2="${cx}" y2="${bottomBoxY}" stroke="#94A3B8" stroke-width="1.6" stroke-dasharray="6,6"/>`,
    );
    for (const y of [topBoxY, bottomBoxY]) {
      parts.push(
        `<rect x="${cx - boxW / 2}" y="${y}" width="${boxW}" height="${boxH}" rx="7" fill="#1E3A5F" stroke="#0F172A" stroke-width="1.2"/>`,
      );
      parts.push(
        `<text x="${cx}" y="${y + 27}" text-anchor="middle" font-family="DejaVu Sans" font-size="13" font-weight="bold" fill="#FFFFFF">${escHtml(p)}</text>`,
      );
    }
  }

  spec.steps.forEach((step, idx) => {
    const y = stepStartY + idx * stepGap;
    const x1 = xs.get(step.from);
    const x2 = xs.get(step.to);
    if (x1 === undefined || x2 === undefined) return;
    const label = `${idx + 1}. ${step.message}`;
    const isReturn = step.kind === "return";
    const stroke = isReturn ? "#475569" : "#1E3A5F";
    const dash = isReturn ? ' stroke-dasharray="6,4"' : "";
    const marker = isReturn ? "url(#arrow-open)" : "url(#arrow-solid)";

    if (x1 === x2) {
      const loopW = 54;
      const loopH = 26;
      parts.push(
        `<path d="M ${x1} ${y} L ${x1 + loopW} ${y} L ${x1 + loopW} ${y + loopH} L ${x1} ${y + loopH}" fill="none" stroke="${stroke}" stroke-width="1.8"${dash} marker-end="${marker}"/>`,
      );
      parts.push(
        `<text x="${x1 + loopW + 8}" y="${y + 17}" font-family="DejaVu Sans" font-size="12" fill="#0F172A">${escHtml(label)}</text>`,
      );
    } else {
      const midX = (x1 + x2) / 2;
      const textW = Math.min(Math.abs(x2 - x1) - 16, Math.max(110, label.length * 7.2 + 16));
      parts.push(
        `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${stroke}" stroke-width="1.8"${dash} marker-end="${marker}"/>`,
      );
      parts.push(
        `<rect x="${midX - textW / 2}" y="${y - 24}" width="${textW}" height="19" rx="3" fill="#FFFFFF" opacity="0.92"/>`,
      );
      parts.push(
        `<text x="${midX}" y="${y - 10}" text-anchor="middle" font-family="DejaVu Sans" font-size="12" fill="#0F172A">${escHtml(label)}</text>`,
      );
    }
  });

  parts.push("</svg>");
  return svgToPng(parts.join("\n"), 1600);
}
