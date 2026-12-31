export interface CapstoneInput {
  title: string;
  description: string;
  client: string;
  users: string;
}

export interface Chapter {
  introduction: string[];
  /** Retained for backward compatibility with previously saved Chapter 1 drafts. */
  background?: string[];
  generalProblem?: string;
  specificProblems?: string[];
  generalObjective: string;
  specificObjectives: string[];
  scope: string[];
  userRoles?: { role: string; privileges: string }[];
  limitations: string[];
  significanceIntro: string;
  significance: { beneficiary: string; details: string }[];
  termsIntro?: string;
  terms: { term: string; conceptual?: string; operational?: string; definition?: string }[];
}

export interface Chapter2 {
  citationNotice: string;
  themes: { heading: string; paragraphs: string[] }[];
  synthesis: string[];
  conceptualFramework: {
    intro: string;
    inputs: string[];
    processes: string[];
    outputs: string[];
    explanation: string;
  };
}

export interface Chapter3 {
  intro: string;
  researchDesign: string[];
  developmentFramework: {
    model: string;
    rationale: string[];
    stages: { name: string; description: string }[];
  };
  locale: string[];
  subjects: {
    samplingMethod: string;
    summary: string;
    groups: { group: string; count: number; role: string }[];
  };
  instruments: {
    qaTestPlan: string;
    iso25010: string;
    likertScale: { rating: number; range: string; interpretation: string }[];
  };
  statisticalTreatment: string[];
  procedure: {
    intro: string;
    phases: { phase: string; timeframe: string; description: string }[];
  };
  /** Recommended technical requirements; filled from the idea's recommended stack when available. */
  technicalRequirements?: RecommendedTechStack;
}

export interface DefensePack {
  options: { title: string; rationale: string }[];
  recommendedIndex: number;
  recommendedReason: string;
  panelQuestions: { question: string; answer: string }[];
  slides: { title: string; bullets: string[] }[];
}

export interface IdeaSelection {
  industry: string;
  projectType: string;
  techStack: string;
}

export interface DatabaseColumn {
  name: string;
  type: string;
  primaryKey: boolean;
  references: string;
}

export interface DatabaseTable {
  table: string;
  columns: DatabaseColumn[];
}

export interface TechStackLayer {
  layer: string;
  recommendation: string;
  reason: string;
}

export interface RecommendedTechStack {
  /** The stack the user selected in step 3 (or "Random"). */
  selectedStack?: string;
  overview: string;
  layers: TechStackLayer[];
  developmentHardware: string[];
  developmentSoftware: string[];
  userHardware: string[];
  userSoftware: string[];
}

export interface Idea extends CapstoneInput {
  sector: string;
  features: string[];
  technologies: string[];
  projectType?: string;
  problems?: string[];
  objectives?: string[];
  sdgs?: { number: number; relevance: string }[];
  chapterStarter?: string[];
  database?: DatabaseTable[];
  /** One or two sentences describing the core problem, beneficiary, and technique; used for uniqueness checks. */
  conceptSummary?: string;
  recommendedStack?: RecommendedTechStack;
}

export type FlowchartNodeType = "terminator" | "process" | "decision" | "io" | "database";

export interface FlowchartSpec {
  title: string;
  nodes: { id: string; label: string; type: FlowchartNodeType }[];
  edges: { from: string; to: string; label?: string }[];
}

export interface DfdContextSpec {
  systemName: string;
  entities: { id: string; name: string }[];
  flows: { from: string; to: string; label: string }[];
}

export interface DfdLevel1Spec {
  title: string;
  entities: { id: string; name: string }[];
  processes: { id: string; number: string; name: string }[];
  stores: { id: string; code: string; name: string }[];
  flows: { from: string; to: string; label: string }[];
}

export interface UseCaseSpec {
  systemName: string;
  actors: { id: string; name: string }[];
  useCases: { id: string; name: string }[];
  associations: { actorId: string; useCaseId: string }[];
  relations: { from: string; to: string; kind: "include" | "extend" }[];
}

export interface ClassDiagramSpec {
  classes: { name: string; attributes: string[]; methods: string[] }[];
  relations: {
    from: string;
    to: string;
    kind: "association" | "composition" | "aggregation" | "inheritance";
    label?: string;
    multiplicityFrom?: string;
    multiplicityTo?: string;
  }[];
}

export interface SequenceSpec {
  title: string;
  participants: string[];
  steps: { from: string; to: string; message: string; kind: "sync" | "return" }[];
}

export type DiagramKind =
  | "flowchart"
  | "dfd0"
  | "dfd1"
  | "erd"
  | "usecase"
  | "class"
  | "sequence";

export interface DiagramSpecs {
  flowchart?: FlowchartSpec;
  dfd0?: DfdContextSpec;
  dfd1?: DfdLevel1Spec;
  erd?: DatabaseTable[];
  usecase?: UseCaseSpec;
  class?: ClassDiagramSpec;
  sequence?: SequenceSpec;
}

export interface ChapterDraft {
  id: string;
  input: CapstoneInput;
  target?: "chapter1" | "chapter2" | "chapter3" | "manuscript" | "defense";
}

export type AnalyticsFeature =
  | "idea"
  | "chapter1"
  | "chapter2"
  | "chapter3"
  | "manuscript"
  | "defense_pack"
  | "diagrams";

export interface UserState {
  step?: number;
  answers: string[];
  prefilled?: CapstoneInput;
  input?: CapstoneInput;
  chapter?: Chapter;
  chapterInput?: CapstoneInput;
  chapter2?: Chapter2;
  chapter3?: Chapter3;
  defensePack?: DefensePack;
  diagramSpecs?: DiagramSpecs;
  idea?: Idea & { id: string };
  lastSector?: string;
  lastSelection?: IdeaSelection;
  customStack?: { industry: number; projectType: number };
  chapterDraft?: ChapterDraft;
  recentTitles: string[];
  lastRequest: number;
  day: string;
  dailyCount: number;
  job?: { id: string; until: number };
  updatedAt: number;
}

export const sdgNames = [
  "No Poverty",
  "Zero Hunger",
  "Good Health and Well-being",
  "Quality Education",
  "Gender Equality",
  "Clean Water and Sanitation",
  "Affordable and Clean Energy",
  "Decent Work and Economic Growth",
  "Industry, Innovation and Infrastructure",
  "Reduced Inequalities",
  "Sustainable Cities and Communities",
  "Responsible Consumption and Production",
  "Climate Action",
  "Life Below Water",
  "Life on Land",
  "Peace, Justice and Strong Institutions",
  "Partnerships for the Goals",
];
