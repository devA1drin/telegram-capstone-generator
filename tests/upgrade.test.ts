import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  createSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../lib/admin-auth";
import { getDashboardMetrics, recordEvent, recordProfile } from "../lib/analytics";
import {
  renderClassPng,
  renderDfd0Png,
  renderDfd1Png,
  renderErdPng,
  renderFlowchartPng,
  renderSequencePng,
  renderUseCasePng,
} from "../lib/diagrams";
import {
  buildChapter2Docx,
  buildChapter3Docx,
  buildDefensePackDocx,
  buildFullManuscriptDocx,
} from "../lib/document";
import { isShortPunchyTitle } from "../lib/generator";

test("isShortPunchyTitle enforces short, punchy titles (small title, big concept)", () => {
  assert.equal(isShortPunchyTitle("AgriSense: Smart Crop Advisory System"), true);
  assert.equal(isShortPunchyTitle("BayanDocs: Barangay Document Platform"), true);
  assert.equal(isShortPunchyTitle("MedTrack: Clinic Queue Manager"), true);
  assert.equal(
    isShortPunchyTitle(
      "Design and Development of a Web and Mobile-Based Automated Barangay Document Request, Tracking, and Analytics Information Management System for Barangay Dolores",
    ),
    false,
  );
  assert.equal(isShortPunchyTitle("SingleWord"), false);
});

test("all 7 diagram renderers produce valid high-res PNGs", async () => {
  const [flow, dfd0, dfd1, erd, uc, cls, seq] = await Promise.all([
    renderFlowchartPng({
      title: "AgriSense Flowchart",
      nodes: [
        { id: "n1", label: "Start", type: "terminator" },
        { id: "n2", label: "Login / Register", type: "io" },
        { id: "n3", label: "Valid User?", type: "decision" },
        { id: "n4", label: "Analyze Soil & Weather", type: "process" },
        { id: "n5", label: "Save Advisory", type: "database" },
        { id: "n6", label: "End", type: "terminator" },
      ],
      edges: [
        { from: "n1", to: "n2", label: "" },
        { from: "n2", to: "n3", label: "" },
        { from: "n3", to: "n2", label: "No" },
        { from: "n3", to: "n4", label: "Yes" },
        { from: "n4", to: "n5", label: "" },
        { from: "n5", to: "n6", label: "" },
      ],
    }),
    renderDfd0Png({
      systemName: "AgriSense Advisory System",
      entities: [
        { id: "e1", name: "Farmer" },
        { id: "e2", name: "Agronomist" },
      ],
      flows: [
        { from: "e1", to: "system", label: "Crop & Soil Data" },
        { from: "system", to: "e1", label: "Planting Advisory" },
        { from: "e2", to: "system", label: "Validated Rules" },
      ],
    }),
    renderDfd1Png({
      title: "AgriSense Level 1 DFD",
      entities: [{ id: "e1", name: "Farmer" }],
      processes: [
        { id: "p1", number: "1.0", name: "Authenticate User" },
        { id: "p2", number: "2.0", name: "Generate Crop Advisory" },
      ],
      stores: [
        { id: "d1", code: "D1", name: "Users" },
        { id: "d2", code: "D2", name: "Advisories" },
      ],
      flows: [
        { from: "e1", to: "p1", label: "Credentials" },
        { from: "p1", to: "d1", label: "User Record" },
        { from: "e1", to: "p2", label: "Field Input" },
        { from: "p2", to: "d2", label: "Advisory" },
      ],
    }),
    renderErdPng("AgriSense", [
      {
        table: "farmers",
        columns: [
          { name: "farmer_id", type: "SERIAL", primaryKey: true, references: "none" },
          { name: "full_name", type: "VARCHAR(120)", primaryKey: false, references: "none" },
        ],
      },
      {
        table: "advisories",
        columns: [
          { name: "advisory_id", type: "SERIAL", primaryKey: true, references: "none" },
          { name: "farmer_id", type: "INT", primaryKey: false, references: "farmers.farmer_id" },
        ],
      },
    ]),
    renderUseCasePng({
      systemName: "AgriSense",
      actors: [
        { id: "a1", name: "Farmer" },
        { id: "a2", name: "Admin" },
      ],
      useCases: [
        { id: "u1", name: "Login" },
        { id: "u2", name: "Submit Soil Data" },
        { id: "u3", name: "View Advisory" },
      ],
      associations: [
        { actorId: "a1", useCaseId: "u2" },
        { actorId: "a1", useCaseId: "u3" },
        { actorId: "a2", useCaseId: "u1" },
      ],
      relations: [{ from: "u2", to: "u1", kind: "include" }],
    }),
    renderClassPng({
      classes: [
        { name: "Farmer", attributes: ["- id: int", "- name: string"], methods: ["+ register(): void"] },
        { name: "Advisory", attributes: ["- id: int", "- recommendation: string"], methods: ["+ generate(): void"] },
      ],
      relations: [
        { from: "Farmer", to: "Advisory", kind: "association", label: "receives", multiplicityFrom: "1", multiplicityTo: "0..*" },
      ],
    }),
    renderSequencePng({
      title: "Generate Crop Advisory",
      participants: ["Farmer", "Web App", "Advisory API", "Database"],
      steps: [
        { from: "Farmer", to: "Web App", message: "Submit field data", kind: "sync" },
        { from: "Web App", to: "Advisory API", message: "POST /advisory", kind: "sync" },
        { from: "Advisory API", to: "Database", message: "Save & fetch history", kind: "sync" },
        { from: "Database", to: "Advisory API", message: "Record saved", kind: "return" },
        { from: "Advisory API", to: "Web App", message: "Advisory JSON", kind: "return" },
        { from: "Web App", to: "Farmer", message: "Display recommendation", kind: "return" },
      ],
    }),
  ]);

  const pngs = [flow, dfd0, dfd1, erd, uc, cls, seq];
  for (const buf of pngs) {
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
    assert.ok(buf.length > 5000, "PNG should be non-trivial");
  }

  // Also test Full Manuscript DOCX with embedded PNGs + Ch2/Ch3/Defense DOCX
  const sampleInput = {
    title: "AgriSense: Smart Crop Advisory System",
    description: "Smart advisory platform for smallholder farmers in Rizal.",
    client: "Rizal Provincial Agriculture Office",
    users: "Farmers, Agronomists, Administrators",
  };
  const ch1 = {
    introduction: ["Intro 1", "Intro 2", "Intro 3"],
    generalObjective: "The general objective is to build AgriSense.",
    specificObjectives: ["Obj 1", "Obj 2", "Obj 3"],
    scope: ["Scope paragraph."],
    userRoles: [{ role: "Farmer", privileges: "Submits crop logs." }],
    limitations: ["Requires mobile data."],
    significanceIntro: "Benefits the following:",
    significance: [{ beneficiary: "Farmers", details: "Higher yield." }],
    termsIntro: "Key terms:",
    terms: [{ term: "Advisory", definition: "Actionable crop guidance." }],
  };
  const ch2 = {
    citationNotice: "Verify all [Author, Year — verify] citations.",
    themes: [{ heading: "Smart Agriculture", paragraphs: ["Precision farming helps [Author, Year — verify]."] }],
    synthesis: ["Synthesis paragraph."],
    conceptualFramework: {
      intro: "IPO model:",
      inputs: ["Soil data"],
      processes: ["Agile Scrum"],
      outputs: ["AgriSense System"],
      explanation: "Transforms inputs into outputs.",
    },
  };
  const ch3 = {
    intro: "This chapter covers methodology.",
    researchDesign: ["Developmental and descriptive research design."],
    developmentFramework: {
      model: "Agile Scrum",
      rationale: ["Iterative delivery."],
      stages: [{ name: "Sprint Planning", description: "Plan backlog." }],
    },
    locale: ["Rizal Province, Philippines."],
    subjects: {
      samplingMethod: "Purposive Sampling",
      summary: "Evaluated by farmers and IT experts.",
      groups: [
        { group: "Farmers", count: 25, role: "End-users" },
        { group: "IT Experts", count: 5, role: "QA & ISO/IEC 25010 evaluators" },
      ],
    },
    instruments: {
      qaTestPlan: "95% passing rate target.",
      iso25010: "8 software quality characteristics.",
      likertScale: [
        { rating: 5, range: "4.21 – 5.00", interpretation: "Highly Acceptable" },
        { rating: 4, range: "3.41 – 4.20", interpretation: "Acceptable" },
        { rating: 3, range: "2.61 – 3.40", interpretation: "Moderately Acceptable" },
        { rating: 2, range: "1.81 – 2.60", interpretation: "Slightly Acceptable" },
        { rating: 1, range: "1.00 – 1.80", interpretation: "Not Acceptable" },
      ],
    },
    statisticalTreatment: ["Weighted mean and percentage."],
    procedure: {
      intro: "Four phases:",
      phases: [{ phase: "Inception", timeframe: "Months 1–2", description: "Planning." }],
    },
  };
  const defense = {
    options: [
      { title: "AgriSense: Smart Crop Advisory System", rationale: "Clear and memorable." },
      { title: "CropPulse: Precision Farming Platform", rationale: "Modern brand." },
      { title: "AniGuide: Digital Harvest Assistant", rationale: "Filipino-rooted." },
    ],
    recommendedIndex: 0,
    recommendedReason: "Best balance of clarity and impact.",
    panelQuestions: [{ question: "How will you validate advisories?", answer: "With provincial agronomists." }],
    slides: [{ title: "Title Slide", bullets: ["AgriSense", "Team & Client"] }],
  };

  const [d2, d3, dd, full] = await Promise.all([
    buildChapter2Docx(sampleInput, ch2),
    buildChapter3Docx(sampleInput, ch3),
    buildDefensePackDocx(sampleInput, defense),
    buildFullManuscriptDocx(sampleInput, {
      chapter1: ch1,
      chapter2: ch2,
      chapter3: ch3,
      diagrams: [{ title: "System Flowchart", caption: "Flowchart", png: flow }],
    }),
  ]);
  for (const buf of [d2, d3, dd, full]) {
    assert.equal(buf.subarray(0, 2).toString(), "PK");
    assert.ok(buf.length > 4000);
  }
  assert.ok(full.includes(Buffer.from("word/media/")), "Full manuscript should contain embedded PNG");
});

test("admin auth and analytics work cleanly", async () => {
  process.env.ADMIN_PASSWORD = "test-secret-passcode";
  assert.equal(verifyPassword("wrong"), false);
  assert.equal(verifyPassword("test-secret-passcode"), true);

  const token = createSessionToken();
  assert.equal(verifySessionToken(token), true);
  assert.equal(verifySessionToken(token + "tamper"), false);

  clearLoginRateLimit("1.2.3.4");
  for (let i = 0; i < 8; i++) assert.equal(checkLoginRateLimit("1.2.3.4").allowed, true);
  assert.equal(checkLoginRateLimit("1.2.3.4").allowed, false);
  clearLoginRateLimit("1.2.3.4");

  await recordProfile({ userId: 9001, firstName: "Aldrin", username: "devA1drin" });
  await recordEvent({
    userId: 9001,
    feature: "idea",
    status: "success",
    title: "AgriSense: Smart Crop Advisory System",
    industry: "Agriculture",
    projectType: "Web App",
    techStack: "React / Next.js",
  });
  const metrics = await getDashboardMetrics();
  assert.ok(metrics.totalUsers >= 1);
  assert.ok(metrics.totalGenerations >= 1);
  assert.equal(metrics.dailySeries.length, 14);
});
