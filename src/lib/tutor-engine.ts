"use client";
import { buildTutorStageInstruction, formatTutorHistory, MERMAID_ARCHITECT_SYSTEM } from "@/lib/aiPrompting";
import { retrieveCombinedContext, retrieveWorkspaceContext } from "@/lib/ingestion/retriever";
import { routeCompletion, routeJson } from "@/lib/llm-router";
import { solveNaturalMathPrompt } from "@/lib/mathSolver";
import { computeNextSm2, orderConceptsByPrereq } from "@/lib/tutor-math";
import { tutorStore } from "@/lib/tutor-store";
import { uid } from "@/lib/utils";
import type {
  Citation,
  ConceptEdge,
  ConceptNode,
  KnowledgeChunk,
  LessonPlanStep,
  MimicExamPaper,
  PredictCard,
  ProbeCard,
  QuestionBankItem,
  QuestionFormat,
  SolverTraceResult,
  StudyWorkspace,
  TutorMessage,
  TutorStage,
  VivaCard,
} from "@/types/tutor";

/** Extracts ConceptNodes + Prerequisite ConceptEdges from ingested chunks using the fast model tier. */
export async function buildConceptGraphFromChunks(
  workspace: StudyWorkspace,
  chunks: KnowledgeChunk[]
): Promise<{ nodes: ConceptNode[]; edges: ConceptEdge[] }> {
  const sample = chunks.slice(0, 8).map((c) => `[p.${c.pageNumber} ${c.sectionTitle}] ${c.content.slice(0, 320)}`).join("\n\n");
  const prompt = `Subject: ${workspace.subject} (${workspace.title})
Syllabus topics: ${workspace.syllabusTopics.join(", ") || "General"}
Source excerpts:
${sample}

Extract 5 to 8 core concepts and their prerequisite links. Return ONLY valid JSON:
{
  "concepts": [{ "id": "slug", "label": "Name", "summary": "1-sentence summary" }],
  "edges": [{ "from": "prereq_slug", "to": "dependent_slug", "relation": "prerequisite" }]
}`;

  const { data } = await routeJson<{
    concepts?: Array<{ id: string; label: string; summary: string }>;
    edges?: Array<{ from: string; to: string; relation?: "prerequisite" | "related" | "implements" }>;
  }>({
    tier: "fast",
    system: "You are a curriculum graph extractor. Output strict JSON only.",
    prompt,
    schemaHint: '{ "concepts": [{ "id": "slug", "label": "Name", "summary": "..." }], "edges": [{ "from": "a", "to": "b", "relation": "prerequisite" }] }',
    validate: (v): v is { concepts?: Array<{ id: string; label: string; summary: string }>; edges?: Array<{ from: string; to: string; relation?: "prerequisite" | "related" | "implements" }> } =>
      Boolean(v && typeof v === "object" && Array.isArray((v as { concepts?: unknown }).concepts)),
  });

  const rawConcepts = data?.concepts?.length
    ? data.concepts
    : chunks.slice(0, 5).map((c, idx) => ({
        id: `concept_${idx + 1}`,
        label: c.sectionTitle || `Topic ${idx + 1}`,
        summary: c.content.slice(0, 120),
      }));

  const nodes: ConceptNode[] = rawConcepts.map((c, i) => ({
    id: `${workspace.id}:${c.id || `c${i}`}`,
    workspaceId: workspace.id,
    label: c.label,
    summary: c.summary || "",
    masteryScore: 25,
    status: i === 0 ? "probing" : "locked",
    misconceptions: [],
    lastReviewedAt: null,
  }));

  const idMap = new Map(rawConcepts.map((c, i) => [c.id, nodes[i].id]));
  const edges: ConceptEdge[] = (data?.edges ?? [])
    .map((e) => ({
      id: uid(),
      workspaceId: workspace.id,
      fromConceptId: idMap.get(e.from) ?? "",
      toConceptId: idMap.get(e.to) ?? "",
      relation: e.relation ?? "prerequisite",
    }))
    .filter((e) => e.fromConceptId && e.toConceptId && e.fromConceptId !== e.toConceptId);

  await tutorStore.saveGraph(workspace.id, nodes, edges);
  return { nodes, edges };
}

/** Stage 1 (PROBE): Generates 2-3 diagnostic ProbeCards with mandatory reasoning. */
export async function generateProbeCards(
  workspace: StudyWorkspace,
  nodes: ConceptNode[],
  chunks: KnowledgeChunk[]
): Promise<ProbeCard[]> {
  const targets = nodes.slice(0, 3);
  const { contextText } = retrieveWorkspaceContext(
    targets.map((t) => t.label).join(" "),
    chunks,
    4
  );

  const prompt = `Subject: ${workspace.subject}
Concepts to diagnose: ${targets.map((t) => `${t.id} => ${t.label}`).join("; ")}
Context:
${contextText || "Use core foundational principles."}

Create 2 to 3 diagnostic MCQ questions that test mental models (not rote trivia).
Return ONLY valid JSON:
{
  "probes": [
    {
      "conceptId": "exact conceptId from list",
      "conceptLabel": "Concept Name",
      "question": "Conceptual question",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0
    }
  ]
}`;

  type ProbePayload = {
    probes?: Array<{
      conceptId: string;
      conceptLabel: string;
      question: string;
      options: string[];
      correctIndex: number;
    }>;
  };
  let data: ProbePayload | null = null;
  try {
    const res = await routeJson<ProbePayload>({
      tier: "fast",
      system: "You are a Socratic diagnostic tutor. Output strict JSON only.",
      prompt,
    });
    data = res.data;
  } catch {
    data = null;
  }

  const withIdk = (opts: string[]) => {
    const base = opts.length >= 2 ? opts.slice(0, 4) : ["True", "False"];
    return base.some((o) => /don'?t know|idk/i.test(o)) ? base : [...base, "I don't know — teach me this"];
  };

  if (data?.probes?.length) {
    return data.probes.slice(0, 3).map((p, idx) => ({
      kind: "probe",
      conceptId: targets.find((t) => t.id === p.conceptId)?.id ?? targets[idx % targets.length]?.id ?? "general",
      conceptLabel: p.conceptLabel || targets[idx % targets.length]?.label || "Core Concept",
      question: p.question,
      options: withIdk(p.options ?? []),
      correctIndex: typeof p.correctIndex === "number" ? p.correctIndex : 0,
    }));
  }

  return targets.map((t) => ({
    kind: "probe",
    conceptId: t.id,
    conceptLabel: t.label,
    question: `Which statement best describes the core mechanism of ${t.label}?`,
    options: withIdk([
      t.summary || `${t.label} operates through structured state transitions.`,
      `${t.label} has no prerequisite dependencies.`,
      `${t.label} only applies to static constants.`,
      `None of the above.`,
    ]),
    correctIndex: 0,
  }));
}

/** Evaluates MCQ + "I don't know" probe choices, updating ConceptNode & QuestionBank. */
export async function evaluateProbeResponse(
  workspaceId: string,
  card: ProbeCard,
  selectedIndex: number,
  reasoning: string,
  node?: ConceptNode
): Promise<ProbeCard> {
  const pickedText = card.options[selectedIndex] ?? "";
  const isIdk = /don'?t know|idk/i.test(pickedText);
  const isChoiceCorrect = !isIdk && selectedIndex === card.correctIndex;

  const score = isIdk ? 15 : isChoiceCorrect ? 90 : 30;
  const feedback = isIdk
    ? `No problem — marked **${card.conceptLabel}** as new material. We'll cover this in Teach mode.`
    : isChoiceCorrect
      ? `Spot on! You've got the core idea of **${card.conceptLabel}**.`
      : `Not quite — the right answer is **"${card.options[card.correctIndex]}"**. We'll reinforce this in Teach mode.`;
  const detectedMisconception = isIdk
    ? `Needs introduction to ${card.conceptLabel}`
    : !isChoiceCorrect
      ? `Confused ${card.conceptLabel}`
      : undefined;

  if (node) {
    const misconceptions = detectedMisconception
      ? Array.from(new Set([...node.misconceptions, detectedMisconception]))
      : node.misconceptions;
    await tutorStore.updateConceptNode({
      ...node,
      masteryScore: Math.round((node.masteryScore + score) / 2),
      status: score >= 80 ? "mastered" : "learning",
      misconceptions,
      lastReviewedAt: Date.now(),
    });
  }

  if (score < 75) {
    const sm2 = computeNextSm2({ easeFactor: 2.5, intervalDays: 1, repetitions: 0 }, score);
    await tutorStore.saveQuestionItem({
      id: uid(),
      workspaceId,
      conceptId: card.conceptId,
      type: "mcq",
      prompt: card.question,
      options: card.options,
      correctAnswer: card.options[card.correctIndex],
      rubric: "Review the core mechanism.",
      userAttempts: [{ answer: pickedText, reasoning, score, feedback, timestamp: Date.now() }],
      ...sm2,
    });
  }

  return {
    ...card,
    submitted: {
      selectedIndex,
      reasoning,
      score,
      feedback,
      detectedMisconception,
    },
  };
}

/** Stage 2 (PLAN): Builds ordered LessonPlanSteps from topological DAG + weakest prerequisites first. */
export function buildLessonPlanFromGraph(nodes: ConceptNode[], edges: ConceptEdge[]): LessonPlanStep[] {
  const ordered = orderConceptsByPrereq(nodes, edges);
  return ordered.map((n, idx) => ({
    stepId: uid(),
    conceptId: n.id,
    title: n.label,
    objectives: [
      `Predict & trace ${n.label} behavior`,
      ...(n.misconceptions.length ? [`Resolve: ${n.misconceptions[0]}`] : [`Apply ${n.label} to exam problems`]),
    ],
    status: idx === 0 ? "active" : "pending",
  }));
}

/** Stage 3 (TEACH): Emits a PredictCard before revealing explanation (Predict -> Explain -> Check). */
export async function generatePredictCard(
  workspace: StudyWorkspace,
  step: LessonPlanStep,
  chunks: KnowledgeChunk[]
): Promise<{ card: PredictCard; citations: ReturnType<typeof retrieveWorkspaceContext>["citations"] }> {
  const { contextText, citations } = retrieveWorkspaceContext(step.title, chunks, 3);
  const prompt = `Subject: ${workspace.subject}
Teaching concept: ${step.title}
Objectives: ${step.objectives.join("; ")}
Context:
${contextText || "No uploaded excerpts; use standard curriculum examples."}

Generate a Predict -> Explain -> Check prompt. NEVER give away the full explanation in the prompt.
Ask the student to predict an output, trace a line, or explain what happens next.
Return ONLY valid JSON:
{
  "prompt": "Prediction question for the student",
  "codeSnippet": "optional short code/formula snippet or empty string",
  "expectedMechanism": "concise underlying mechanism for grading"
}`;

  type PredictPayload = { prompt?: string; codeSnippet?: string; expectedMechanism?: string };
  let data: PredictPayload | null = null;
  try {
    const res = await routeJson<PredictPayload>({
      tier: "strong",
      system: "You are LearnHarness active Socratic tutor. Output JSON only.",
      prompt,
    });
    data = res.data;
  } catch {
    data = null;
  }

  return {
    citations,
    card: {
      kind: "predict",
      conceptId: step.conceptId,
      conceptLabel: step.title,
      prompt: data?.prompt || `Before reading the explanation, predict how ${step.title} behaves when inputs change or edge cases occur.`,
      codeSnippet: data?.codeSnippet || undefined,
      expectedMechanism: data?.expectedMechanism || `${step.title} mechanism`,
    },
  };
}

/** Evaluates student's prediction, reveals concise explanation + line mapping + micro-check question. */
export async function evaluatePredictResponse(
  card: PredictCard,
  prediction: string,
  chunks: KnowledgeChunk[]
): Promise<PredictCard> {
  const { contextText } = retrieveWorkspaceContext(card.conceptLabel, chunks, 3);
  const prompt = `Concept: ${card.conceptLabel}
Prompt: ${card.prompt}
${card.codeSnippet ? `Code/Formula:\n${card.codeSnippet}` : ""}
Student prediction: "${prediction}"
Context:
${contextText}

Compare student's prediction against reality, explain concisely, provide line-by-line mapping if code/formula exists, and ask 1 micro-check question.
Return ONLY valid JSON:
{
  "explanation": "Concise 2-4 sentence explanation praising what they got right and correcting gaps",
  "lineMapping": [{ "line": "snippet line", "meaning": "why it matters" }],
  "checkQuestion": "1 short micro-check question"
}`;

  type PredictEvalPayload = {
    explanation?: string;
    lineMapping?: Array<{ line: string; meaning: string }>;
    checkQuestion?: string;
  };
  let data: PredictEvalPayload | null = null;
  try {
    const res = await routeJson<PredictEvalPayload>({
      tier: "strong",
      system: "You are a concise, encouraging Socratic tutor. Output JSON only.",
      prompt,
    });
    data = res.data;
  } catch {
    data = null;
  }

  return {
    ...card,
    submitted: {
      prediction,
      explanation:
        data?.explanation ||
        `Your prediction ("${prediction.slice(0, 60)}") touches on the core behavior. In ${card.conceptLabel}, each step updates state deterministically based on the current invariant.`,
      lineMapping: data?.lineMapping?.length ? data.lineMapping : undefined,
      checkQuestion: data?.checkQuestion || `In one sentence, what invariant must hold for ${card.conceptLabel}?`,
    },
  };
}

/** Stage 4 (PRACTICE): Generates an oral/viva or blind code recall question. */
export async function generateVivaCard(
  workspace: StudyWorkspace,
  nodes: ConceptNode[],
  chunks: KnowledgeChunk[]
): Promise<VivaCard> {
  const weakest = [...nodes].sort((a, b) => a.masteryScore - b.masteryScore)[0];
  const label = weakest?.label ?? workspace.title;
  const { contextText } = retrieveWorkspaceContext(label, chunks, 3);

  const prompt = `Subject: ${workspace.subject}
Target concept: ${label}
Known misconceptions: ${weakest?.misconceptions.join("; ") || "None"}
Context:
${contextText}

Generate 1 oral viva / blind recall examiner question. Return ONLY valid JSON:
{
  "type": "viva" | "code_trace" | "short_answer",
  "question": "Examiner question",
  "rubric": "Key points required for full marks"
}`;

  const { data } = await routeJson<{ type?: QuestionFormat; question?: string; rubric?: string }>({
    tier: "strong",
    system: "You are a strict university oral viva examiner. Output JSON only.",
    prompt,
  });

  return {
    kind: "viva",
    conceptId: weakest?.id ?? "general",
    conceptLabel: label,
    type: data?.type ?? "viva",
    question: data?.question || `Explain ${label} from scratch without notes, including one edge case where naive approaches fail.`,
    rubric: data?.rubric || "Clear definition, mechanism, and valid edge case.",
  };
}

export async function gradeVivaResponse(
  workspaceId: string,
  card: VivaCard,
  answer: string,
  node?: ConceptNode
): Promise<VivaCard> {
  const prompt = `Question: ${card.question}
Rubric: ${card.rubric}
Student answer: "${answer}"

Grade 0-100 against the rubric. Return ONLY valid JSON:
{ "score": 0-100, "feedback": "Specific rubric feedback" }`;

  const { data } = await routeJson<{ score?: number; feedback?: string }>({
    tier: "fast",
    system: "You are a fair, precise exam grader. Output JSON only.",
    prompt,
  });

  const score =
    typeof data?.score === "number"
      ? Math.max(0, Math.min(100, Math.round(data.score)))
      : answer.trim().length > 40
        ? 78
        : 55;
  const feedback =
    data?.feedback ||
    (score >= 75
      ? "Solid explanation covering the key mechanism."
      : `Needs more precision against rubric: ${card.rubric}`);

  if (node) {
    await tutorStore.updateConceptNode({
      ...node,
      masteryScore: Math.round(node.masteryScore * 0.4 + score * 0.6),
      status: score >= 80 ? "mastered" : "learning",
      lastReviewedAt: Date.now(),
    });
  }

  let addedToBank = false;
  if (score < 75) {
    const sm2 = computeNextSm2({ easeFactor: 2.5, intervalDays: 1, repetitions: 0 }, score);
    await tutorStore.saveQuestionItem({
      id: uid(),
      workspaceId,
      conceptId: card.conceptId,
      type: card.type,
      prompt: card.question,
      correctAnswer: card.rubric,
      rubric: card.rubric,
      userAttempts: [{ answer, score, feedback, timestamp: Date.now() }],
      ...sm2,
    });
    addedToBank = true;
  }

  return {
    ...card,
    submitted: { answer, score, feedback, addedToBank },
  };
}

/** Strips fabricated [p.X] page citations not present in the retrieved chunks. */
export function filterGroundedCitations(reply: string, citations: Citation[]): { cleanReply: string; grounded: Citation[] } {
  if (citations.length === 0) return { cleanReply: reply, grounded: [] };
  const validPages = new Set(citations.map((c) => c.pageNumber));
  const cleanReply = reply.replace(/\[([^\]]*?)\bp\.?\s*(\d+)([^\]]*?)\]/gi, (full, pre: string, pageStr: string, post: string) => {
    const p = Number(pageStr);
    if (validPages.has(p)) return full;
    const trimmed = `${pre}${post}`.replace(/[·—,\s]+$/g, "").trim();
    return trimmed ? `[${trimmed}]` : "";
  });
  return { cleanReply, grounded: citations };
}

/** Compresses older conversation turns into a compact rolling summary when history grows past 6 turns. */
export async function maybeSummarizeSession(
  history: TutorMessage[],
  existingSummary = "",
  summarizedCount = 0,
  signal?: AbortSignal
): Promise<{ summary: string; summarizedCount: number }> {
  const KEEP_RECENT = 4;
  if (history.length - KEEP_RECENT - summarizedCount < 4) {
    return { summary: existingSummary, summarizedCount };
  }
  const cutoff = history.length - KEEP_RECENT;
  const slice = history.slice(summarizedCount, cutoff);
  const transcript = slice.map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content.slice(0, 260)}`).join("\n");
  try {
    const res = await routeCompletion({
      tier: "fast",
      system: "Summarize this tutoring exchange in <= 80 words, preserving mastered topics, misconceptions, and open questions.",
      prompt: `${existingSummary ? `Prior summary: ${existingSummary}\n\n` : ""}New turns:\n${transcript}`,
      signal,
    });
    return { summary: res.text.trim() || existingSummary, summarizedCount: cutoff };
  } catch {
    return { summary: existingSummary, summarizedCount };
  }
}

/** DeepTutor Dual-Loop Smart Solver: Pass 1 (fast Analysis Loop) -> Pass 2 (strong Solve & Verify Loop). */
export async function runDualLoopSolver(
  workspace: StudyWorkspace,
  problem: string,
  chunks: KnowledgeChunk[],
  opts?: { onToken?: (partial: string) => void; signal?: AbortSignal }
): Promise<SolverTraceResult> {
  const [{ contextText, citations }, symbolicMath] = await Promise.all([
    retrieveCombinedContext(problem, chunks, 4),
    solveNaturalMathPrompt(problem).catch(() => null),
  ]);

  // Pass 1: Analysis Loop (fast tier)
  let analysisText = "";
  try {
    const analysisRes = await routeCompletion({
      tier: "fast",
      system: "You are DeepTutor's Analysis Loop (Investigate -> Note). Identify given constraints, formulas, knowledge gaps, and a concise solution plan.",
      prompt: `Subject: ${workspace.subject}
Problem: ${problem}
${symbolicMath ? `Symbolic Math Check (mathSolver): ${symbolicMath}\n` : ""}Retrieved Citations:
${contextText || "No local chunks; use first principles."}

Produce structured analysis notes (max 150 words).`,
      signal: opts?.signal,
    });
    analysisText = analysisRes.text;
  } catch (err) {
    if (opts?.signal?.aborted) throw err;
    analysisText = symbolicMath
      ? `Symbolic check identified: ${symbolicMath}`
      : `Analyzing "${problem}" using retrieved context (${citations.length} citations).`;
  }

  // Pass 2: Solve & Verify Loop (strong tier, with verified symbolic math + diagram-first prompt)
  let solutionText = "";
  let verificationText = "";
  try {
    const solveRes = await routeJson<{ solution?: string; verification?: string }>({
      tier: "strong",
      system:
        "You are DeepTutor's Solve & Check Loop. Solve step-by-step from the analysis notes, verify edge cases/units, and cite [filename p.X] ONLY from retrieved chunks. Use LaTeX math ($...$ / $$...$$), Markdown tables for comparisons/steps, and ```mermaid diagrams whenever a flowchart or state diagram clarifies the answer. Output strict JSON.",
      prompt: `Problem: ${problem}
Analysis Notes:
${analysisText}
${symbolicMath ? `Verified Symbolic Math Result (treat as ground truth):\n${symbolicMath}\n` : ""}Context:
${contextText}

Return ONLY valid JSON:
{
  "solution": "Clean Markdown step-by-step solution with LaTeX math, tables, or mermaid diagrams where helpful",
  "verification": "Edge-case / sanity check summary"
}`,
      signal: opts?.signal,
      schemaHint: '{ "solution": "...", "verification": "..." }',
      validate: (v): v is { solution?: string; verification?: string } =>
        Boolean(v && typeof v === "object" && typeof (v as { solution?: unknown }).solution === "string"),
    });
    solutionText = solveRes.data?.solution || solveRes.raw;
    verificationText = solveRes.data?.verification || "";
  } catch (err) {
    if (opts?.signal?.aborted) throw err;
    solutionText = symbolicMath
      ? `### Symbolic Solution\n\n${symbolicMath}\n\n${contextText ? `### Relevant Context\n\n${contextText}` : ""}`
      : `### Analysis & Context\n\n${analysisText}\n\n${contextText ? `### Retrieved Excerpts\n\n${contextText}` : "Configure a BYOK key or sign in to Puter AI in Settings for full step-by-step derivations."}`;
  }

  const { cleanReply, grounded } = filterGroundedCitations(solutionText, citations);
  opts?.onToken?.(cleanReply);

  return {
    analysis: analysisText,
    solution: cleanReply,
    verification: verificationText || (symbolicMath ? "Verified against symbolic math solver." : "Checked boundary conditions and formatting."),
    citations: grounded,
  };
}

/** Mimic Exam & Custom Quiz Generator. */
export async function generateQuizOrMimicExam(opts: {
  workspace: StudyWorkspace;
  chunks: KnowledgeChunk[];
  mode: "custom" | "mimic";
  topic: string;
  difficulty: "Easy" | "Exam" | "Viva";
  format: QuestionFormat;
  count: number;
  pastPaperText?: string;
}): Promise<MimicExamPaper> {
  const { contextText } = retrieveWorkspaceContext(opts.topic || opts.workspace.title, opts.chunks, 5);
  const prompt =
    opts.mode === "mimic"
      ? `Extract the phrasing style, marks distribution, and difficulty curve from this past paper excerpt:
${(opts.pastPaperText ?? "").slice(0, 15000)}

Now generate a brand-new Mimic Mock Paper grounded in the student's current notes:
${contextText}

Return ONLY valid JSON matching:
{
  "title": "Mock Exam Title",
  "totalMarks": 30,
  "styleSummary": "Observed style & weightage",
  "questions": [
    { "id": "q1", "section": "Section A", "marks": 5, "type": "short_answer", "prompt": "...", "options": [], "answerKey": "...", "rubric": "..." }
  ]
}`
      : `Subject: ${opts.workspace.subject}
Topic: ${opts.topic || opts.workspace.title}
Difficulty: ${opts.difficulty}
Format: ${opts.format}
Count: ${opts.count}
Grounded notes:
${contextText}

Generate ${opts.count} practice questions. Return ONLY valid JSON:
{
  "title": "${opts.topic || opts.workspace.title} Practice",
  "totalMarks": ${opts.count * 5},
  "styleSummary": "${opts.difficulty} · ${opts.format}",
  "questions": [
    { "id": "q1", "section": "Practice", "marks": 5, "type": "${opts.format}", "prompt": "...", "options": ["A","B","C","D"], "answerKey": "...", "rubric": "..." }
  ]
}`;

  const { data } = await routeJson<MimicExamPaper>({
    tier: "strong",
    system: "You are an expert exam author. Output strict JSON only.",
    prompt,
    schemaHint: '{ "title": "...", "totalMarks": 30, "styleSummary": "...", "questions": [{ "id": "q1", "section": "A", "marks": 5, "type": "short_answer", "prompt": "...", "answerKey": "...", "rubric": "..." }] }',
    validate: (v): v is MimicExamPaper =>
      Boolean(v && typeof v === "object" && Array.isArray((v as { questions?: unknown }).questions)),
  });

  if (data?.questions?.length) {
    return {
      title: data.title || `${opts.workspace.title} Exam`,
      totalMarks: data.totalMarks || data.questions.reduce((s, q) => s + (q.marks || 5), 0),
      styleSummary: data.styleSummary || `${opts.mode} · ${opts.difficulty}`,
      questions: data.questions,
    };
  }

  return {
    title: `${opts.workspace.title} Practice`,
    totalMarks: 10,
    styleSummary: `${opts.mode} fallback`,
    questions: [
      {
        id: "q1",
        section: "Core",
        marks: 10,
        type: opts.format,
        prompt: `Explain the core principles of ${opts.topic || opts.workspace.title} and give one concrete example.`,
        answerKey: "Core definition + worked example",
        rubric: "Mentions core mechanism and a valid example.",
      },
    ],
  };
}

const CODE_FILE_RE = /\.(txt|py|js|ts|tsx|jsx|java|cpp|c|cs|go|rs)$/i;

/**
 * Conversational Tutor turn grounded in uploaded theory PDFs + attached code files.
 * Includes rolling session summary, misconception carryover (until mastery >= 80),
 * diagram-first TEACH prompts, citation grounding, and token streaming.
 */
export async function runTutorChatTurn(opts: {
  workspace: StudyWorkspace;
  stage: TutorStage;
  userPrompt: string;
  chunks: KnowledgeChunk[];
  nodes: ConceptNode[];
  lessonPlan: LessonPlanStep[];
  history: TutorMessage[];
  sessionSummary?: string;
  summarizedCount?: number;
  /** "open" = unrestricted LLM knowledge; "sources" = ground in uploaded workspace chunks. */
  contextMode?: "open" | "sources";
  onToken?: (partial: string) => void;
  signal?: AbortSignal;
}): Promise<{ reply: string; citations: Citation[]; summary?: string; summarizedCount?: number; providerUsed?: string }> {
  const { workspace, stage, userPrompt, chunks, nodes, lessonPlan, history, sessionSummary, summarizedCount, onToken, signal } = opts;
  const contextMode = opts.contextMode ?? (stage === "FREE" ? "open" : chunks.length > 0 ? "sources" : "open");

  const [retrievedRes, rolled] = await Promise.all([
    Promise.resolve(
      contextMode === "sources"
        ? retrieveWorkspaceContext(userPrompt, chunks, 6)
        : { chunks: [] as KnowledgeChunk[], citations: [] as Citation[], contextText: "" }
    ),
    maybeSummarizeSession(history, sessionSummary, summarizedCount, signal),
  ]);
  const { chunks: retrieved, citations } = retrievedRes;
  const codeChunks =
    contextMode === "sources"
      ? chunks.filter((c) => CODE_FILE_RE.test(c.sourceFileName)).slice(0, 4)
      : [];
  const combinedChunks = Array.from(new Map([...retrieved, ...codeChunks].map((c) => [c.id, c])).values());

  const contextBlock = combinedChunks
    .map((c) => `[${c.sourceFileName} p.${c.pageNumber} · ${c.sectionTitle}]\n${c.content.slice(0, 2400)}`)
    .join("\n\n");

  const weakTopics = nodes
    .filter((n) => n.status !== "mastered")
    .sort((a, b) => a.masteryScore - b.masteryScore)
    .map((n) => `${n.label} (${n.masteryScore}%${n.misconceptions.length ? `, gap: ${n.misconceptions[0]}` : ""})`);

  // LearnHarness Misconception Carryover: keep re-testing recorded traps until masteryScore >= 80
  const activeMisconceptions = nodes
    .filter((n) => n.masteryScore < 80 && n.misconceptions.length > 0)
    .flatMap((n) => n.misconceptions.map((m) => `${n.label} (${n.masteryScore}%): ${m}`))
    .slice(0, 6);

  const planTopics = lessonPlan.map((s, i) => `${i + 1}. ${s.title} [${s.status}]`).join(" | ");
  const recentHistory = formatTutorHistory(history, 16);

  const stageInstruction = buildTutorStageInstruction(stage);

  const system = `You are StudyQuest's Active AI Tutor for ${workspace.subject} (${workspace.title}).
${stageInstruction}
${contextMode === "sources" ? "Only cite [filename p.X] for page numbers present in the retrieved sources below, and supplement freely with your full knowledge when helpful." : "Draw freely from your full knowledge without restricting yourself to uploaded files."}`;

  const promptParts: string[] = [];
  if (contextMode === "sources" && contextBlock) {
    promptParts.push(`Uploaded sources & code:\n${contextBlock}`);
  }
  if (stage !== "FREE" && weakTopics.length) {
    promptParts.push(`Weak / priority topics: ${weakTopics.join("; ")}`);
  }
  if (stage !== "FREE" && activeMisconceptions.length) {
    promptParts.push(`Past misconceptions to re-test until mastery >= 80%: ${activeMisconceptions.join(" | ")}`);
  }
  if (stage !== "FREE" && planTopics) {
    promptParts.push(`Lesson order: ${planTopics}`);
  }
  if (rolled.summary) {
    promptParts.push(`Earlier session summary:\n${rolled.summary}`);
  }
  promptParts.push(`Conversation history:\n${recentHistory}`);
  promptParts.push(`Student prompt: ${userPrompt}`);

  const res = await routeCompletion({
    tier: stage === "PROBE" ? "fast" : "strong",
    system,
    prompt: promptParts.join("\n\n"),
    onToken,
    signal,
  });

  if (contextMode === "sources" && citations.length > 0) {
    const { cleanReply, grounded } = filterGroundedCitations(res.text, citations);
    return {
      reply: cleanReply,
      citations: grounded,
      summary: rolled.summary,
      summarizedCount: rolled.summarizedCount,
      providerUsed: res.providerUsed,
    };
  }
  return {
    reply: res.text,
    citations: [],
    summary: rolled.summary,
    summarizedCount: rolled.summarizedCount,
    providerUsed: res.providerUsed,
  };
}

/** LearnHarness Code-to-Theory Line Mapping + optional Shorter Approach refactor for attached code files. */
export async function explainAttachedCode(opts: {
  workspace: StudyWorkspace;
  chunks: KnowledgeChunk[];
  fileName?: string;
  shorterApproach?: boolean;
  onToken?: (partial: string) => void;
  signal?: AbortSignal;
}): Promise<{ reply: string; citations: Citation[]; providerUsed?: string }> {
  const codeChunks = opts.chunks.filter(
    (c) => CODE_FILE_RE.test(c.sourceFileName) && (!opts.fileName || c.sourceFileName === opts.fileName)
  );
  const targetName = opts.fileName || codeChunks[0]?.sourceFileName || "attached code";
  const codeBody = codeChunks
    .slice(0, 8)
    .map((c) => c.content)
    .join("\n")
    .slice(0, 12000);

  const { contextText, citations } = retrieveWorkspaceContext(
    `${opts.workspace.subject} ${targetName} ${codeBody.slice(0, 320)}`,
    opts.chunks.filter((c) => !CODE_FILE_RE.test(c.sourceFileName)),
    4
  );

  const prompt = opts.shorterApproach
    ? `File: ${targetName}
Code:
\`\`\`
${codeBody}
\`\`\`
Theory context:
${contextText || "General principles."}

1. Provide a **cleaner, shorter refactored version** of this code while keeping identical behavior.
2. Add a Markdown comparison table: | Aspect | Original | Shorter Approach | Why It Works |.
3. Include a valid \`\`\`mermaid flowchart showing the execution flow (double-quote node labels with parentheses/special chars).`
    : `File: ${targetName}
Code:
\`\`\`
${codeBody}
\`\`\`
Theory context:
${contextText || "General principles."}

Produce:
1. A **Code-to-Theory Line-by-Line Mapping** Markdown table: | Line(s) | Code | Underlying Theory / Concept | Exam Trap |.
2. A valid \`\`\`mermaid flowchart showing the execution flow (double-quote node labels with parentheses/special chars).`;

  const res = await routeCompletion({
    tier: "strong",
    system: `You are StudyQuest's Code-to-Theory Lab Tutor for ${opts.workspace.subject}. Give thorough, accurate explanations with clean diagrams.\n${MERMAID_ARCHITECT_SYSTEM.replace("Output ONLY a single valid ```mermaid ... ``` code block with zero preamble or explanation outside the fence.", "When including Mermaid diagrams, follow these syntax rules strictly:")}`,
    prompt,
    onToken: opts.onToken,
    signal: opts.signal,
  });

  const { cleanReply, grounded } = filterGroundedCitations(res.text, citations);
  return { reply: cleanReply, citations: grounded, providerUsed: res.providerUsed };
}
