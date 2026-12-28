export type TutorStage = "FREE" | "PROBE" | "TEACH" | "PRACTICE" | "TEST" | "PLAN";
export type ConceptStatus = "locked" | "probing" | "learning" | "mastered";
export type EdgeRelation = "prerequisite" | "related" | "implements";
export type QuestionFormat = "mcq" | "short_answer" | "code_trace" | "viva";

export interface StudyWorkspace {
  id: string;
  subject: string;
  title: string;
  syllabusTopics: string[];
  sourceNoteId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface KnowledgeChunk {
  id: string;
  workspaceId: string;
  sourceFileName: string;
  pageNumber: number;
  sectionTitle: string;
  content: string;
  keywords: string[];
  embedding?: number[];
}

export interface ConceptNode {
  id: string;
  workspaceId: string;
  label: string;
  summary: string;
  masteryScore: number; // 0-100
  status: ConceptStatus;
  misconceptions: string[];
  lastReviewedAt: number | null;
}

export interface ConceptEdge {
  id: string;
  workspaceId: string;
  fromConceptId: string;
  toConceptId: string;
  relation: EdgeRelation;
}

export interface LessonPlanStep {
  stepId: string;
  conceptId: string;
  title: string;
  objectives: string[];
  status: "pending" | "active" | "completed";
}

export interface Citation {
  chunkId: string;
  sourceFileName: string;
  pageNumber: number;
  sectionTitle: string;
  excerpt: string;
}

export interface ProbeCard {
  kind: "probe";
  conceptId: string;
  conceptLabel: string;
  question: string;
  options: string[];
  correctIndex: number;
  submitted?: {
    selectedIndex: number;
    reasoning: string;
    score: number;
    feedback: string;
    detectedMisconception?: string;
  };
}

export interface PredictCard {
  kind: "predict";
  conceptId: string;
  conceptLabel: string;
  prompt: string;
  codeSnippet?: string;
  expectedMechanism: string;
  submitted?: {
    prediction: string;
    explanation: string;
    lineMapping?: Array<{ line: string; meaning: string }>;
    checkQuestion: string;
    checkPassed?: boolean;
  };
}

export interface VivaCard {
  kind: "viva";
  conceptId: string;
  conceptLabel: string;
  question: string;
  rubric: string;
  type: QuestionFormat;
  submitted?: {
    answer: string;
    score: number;
    feedback: string;
    addedToBank: boolean;
  };
}

export type InteractiveCard = ProbeCard | PredictCard | VivaCard;

export interface TutorMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  interactiveCard?: InteractiveCard;
  citations?: Citation[];
  loopTrace?: {
    analysis: string;
    verification: string;
  };
}

export interface TutorSession {
  id: string;
  workspaceId: string;
  stage: TutorStage;
  lessonPlan: LessonPlanStep[];
  messages: TutorMessage[];
  summary?: string;
  summarizedCount?: number;
  updatedAt: number;
}

export interface QuestionAttempt {
  answer: string;
  reasoning?: string;
  score: number;
  feedback: string;
  timestamp: number;
}

export interface QuestionBankItem {
  id: string;
  workspaceId: string;
  conceptId: string;
  type: QuestionFormat;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  rubric: string;
  userAttempts: QuestionAttempt[];
  nextReviewDate: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export type ByokProvider = "google" | "openrouter" | "groq" | "ollama" | "puter" | "studyquest";

export interface ModelSlotConfig {
  provider: ByokProvider;
  model: string;
}

export interface LlmRouterConfig {
  strong: ModelSlotConfig;
  fast: ModelSlotConfig;
  embedding: ModelSlotConfig;
  fallback: ModelSlotConfig;
  keys: {
    google: string;
    openrouter: string;
    groq: string;
  };
  ollamaUrl: string;
  ollamaNumCtx?: number;
}

export interface SolverTraceResult {
  analysis: string;
  solution: string;
  verification: string;
  citations: Citation[];
}

export interface MimicExamQuestion {
  id: string;
  section: string;
  marks: number;
  type: QuestionFormat;
  prompt: string;
  options?: string[];
  answerKey: string;
  rubric: string;
}

export interface MimicExamPaper {
  title: string;
  totalMarks: number;
  styleSummary: string;
  questions: MimicExamQuestion[];
}
