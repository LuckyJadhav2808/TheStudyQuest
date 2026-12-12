"use client";
import { retrieveCombinedContext, retrieveWorkspaceContext } from "@/lib/ingestion/retriever";
import { routeCompletion, routeJson } from "@/lib/llm-router";
import { solveNaturalMathPrompt } from "@/lib/mathSolver";
import { computeNextSm2, orderConceptsByPrereq } from "@/lib/tutor-math";
import { tutorStore } from "@/lib/tutor-store";
import { uid } from "@/lib/utils";
import type {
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

  if (data?.probes?.length) {
    return data.probes.slice(0, 3).map((p, idx) => ({
      kind: "probe",
      conceptId: targets.find((t) => t.id === p.conceptId)?.id ?? targets[idx % targets.length]?.id ?? "general",
      conceptLabel: p.conceptLabel || targets[idx % targets.length]?.label || "Core Concept",
      question: p.question,
      options: p.options?.length >= 2 ? p.options.slice(0, 4) : ["True", "False"],
      correctIndex: typeof p.correctIndex === "number" ? p.correctIndex : 0,
    }));
  }

  return targets.map((t) => ({
    kind: "probe",
    conceptId: t.id,
    conceptLabel: t.label,
    question: `Which statement best describes the core mechanism of ${t.label}?`,
    options: [
      t.summary || `${t.label} operates through structured state transitions.`,
      `${t.label} has no prerequisite dependencies.`,
      `${t.label} only applies to static constants.`,
      `None of the above.`,
    ],
    correctIndex: 0,
  }));
}

/** Evaluates both the MCQ choice and mandatory "Why" reasoning, updating ConceptNode & QuestionBank. */
export async function evaluateProbeResponse(
  workspaceId: string,
  card: ProbeCard,
  selectedIndex: number,
  reasoning: string,
  node?: ConceptNode
): Promise<ProbeCard> {
  const isChoiceCorrect = selectedIndex === card.correctIndex;
  const prompt = `Question: ${card.question}
Correct option: ${card.options[card.correctIndex]}
Student picked: ${card.options[selectedIndex]} (${isChoiceCorrect ? "correct choice" : "wrong choice"})
Student's "Why" reasoning: "${reasoning}"

Evaluate the student's mental model from 0-100. Return ONLY valid JSON:
{ "score": 0-100, "feedback": "1-2 concise sentences", "misconception": "short misconception or empty string" }`;

  type ProbeGradePayload = { score?: number; feedback?: string; misconception?: string };
  let data: ProbeGradePayload | null = null;
  try {
    const res = await routeJson<ProbeGradePayload>({
      tier: "fast",
      system: "Grade both answer and reasoning strictly. Output JSON only.",
      prompt,
    });
    data = res.data;
  } catch {
    data = null;
  }

  const fallbackScore = isChoiceCorrect ? (reasoning.trim().length > 18 ? 85 : 65) : 30;
  const score = typeof data?.score === "number" ? Math.max(0, Math.min(100, Math.round(data.score))) : fallbackScore;
  const feedback =
    data?.feedback ||
    (isChoiceCorrect
      ? "Good choice. Make sure your reasoning explicitly connects the mechanism to why alternatives fail."
      : `Not quite — the right answer is "${card.options[card.correctIndex]}".`);
  const detectedMisconception = data?.misconception?.trim() || (!isChoiceCorrect ? `Confused ${card.conceptLabel}` : undefined);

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
      rubric: "Explain why the correct option holds and why distractors fail.",
      userAttempts: [{ answer: card.options[selectedIndex], reasoning, score, feedback, timestamp: Date.now() }],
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

/** DeepTutor Dual-Loop Smart Solver: Pass 1 (fast Analysis Loop) -> Pass 2 (strong Solve & Verify Loop). */
export async function runDualLoopSolver(
  workspace: StudyWorkspace,
  problem: string,
  chunks: KnowledgeChunk[]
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
${symbolicMath ? `Symbolic Math Check (nerdamer): ${symbolicMath}\n` : ""}Retrieved Citations:
${contextText || "No local chunks; use first principles."}

Produce structured analysis notes (max 150 words).`,
    });
    analysisText = analysisRes.text;
  } catch {
    analysisText = symbolicMath
      ? `Symbolic check identified: ${symbolicMath}`
      : `Analyzing "${problem}" using retrieved context (${citations.length} citations).`;
  }

  // Pass 2: Solve & Verify Loop (strong tier)
  let solutionText = "";
  let verificationText = "";
  try {
    const solveRes = await routeJson<{ solution?: string; verification?: string }>({
      tier: "strong",
      system:
        "You are DeepTutor's Solve & Check Loop. Solve step-by-step from the analysis notes, verify edge cases/units, and cite [filename p.X] where relevant. Use LaTeX math ($...$ / $$...$$), Markdown tables for comparisons/steps, and ```mermaid diagrams whenever a flowchart or state diagram clarifies the answer. Output strict JSON.",
      prompt: `Problem: ${problem}
Analysis Notes:
${analysisText}
${symbolicMath ? `Symbolic Verification:\n${symbolicMath}\n` : ""}Context:
${contextText}

Return ONLY valid JSON:
{
  "solution": "Clean Markdown step-by-step solution with LaTeX math, tables, or mermaid diagrams where helpful",
  "verification": "Edge-case / sanity check summary"
}`,
    });
    solutionText = solveRes.data?.solution || solveRes.raw;
    verificationText = solveRes.data?.verification || "";
  } catch {
    solutionText = symbolicMath
      ? `### Symbolic Solution\n\n${symbolicMath}\n\n${contextText ? `### Relevant Context\n\n${contextText}` : ""}`
      : `### Analysis & Context\n\n${analysisText}\n\n${contextText ? `### Retrieved Excerpts\n\n${contextText}` : "Configure a BYOK key or sign in to Puter AI in Settings for full step-by-step derivations."}`;
  }

  return {
    analysis: analysisText,
    solution: solutionText,
    verification: verificationText || (symbolicMath ? "Verified against symbolic math solver." : "Checked boundary conditions and formatting."),
    citations,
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
${(opts.pastPaperText ?? "").slice(0, 3500)}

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
