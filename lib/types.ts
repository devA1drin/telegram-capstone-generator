export interface CapstoneInput {
  title: string;
  description: string;
  client: string;
  users: string;
}

export interface Chapter {
  introduction: string[];
  background: string[];
  generalProblem: string;
  specificProblems: string[];
  generalObjective: string;
  specificObjectives: string[];
  significanceIntro: string;
  significance: { beneficiary: string; details: string }[];
  scope: string[];
  limitations: string[];
  terms: { term: string; conceptual: string; operational: string }[];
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

export interface Idea extends CapstoneInput {
  sector: string;
  features: string[];
  technologies: string[];
  projectType?: string;
  problems?: string[];
  objectives?: string[];
  sdgs?: { number: number; relevance: string }[];
  chapterStarter?: string[];
  database?: { table: string; columns: DatabaseColumn[] }[];
}

export interface ChapterDraft {
  id: string;
  input: CapstoneInput;
}

export interface UserState {
  step?: number;
  answers: string[];
  prefilled?: CapstoneInput;
  input?: CapstoneInput;
  chapter?: Chapter;
  chapterInput?: CapstoneInput;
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
