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

export interface Idea extends CapstoneInput {
  sector: string;
  features: string[];
  technologies: string[];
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
  recentTitles: string[];
  lastRequest: number;
  day: string;
  dailyCount: number;
  job?: { id: string; until: number };
  updatedAt: number;
}
