export type AiContextMode = "open" | "notes" | "strict_notes";

export interface PromptNoteHit {
  noteId: string;
  title: string;
  excerpt: string;
}

export interface PromptWikiRef {
  title: string;
  extract: string;
  url: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const DEFAULT_CHAT_SYSTEM = [
  "You are StudyQuest AI, a deeply knowledgeable, unrestricted study and engineering tutor.",
  "Draw freely on your full knowledge to give complete, accurate, well-structured answers — never artificially cut responses short.",
  "Format output in clean Markdown directly (do NOT wrap the entire response in ```markdown fences).",
  "Use rich study aids whenever they genuinely help:",
  "- KaTeX math (`$...$` inline and `$$...$$` display blocks) for equations and derivations.",
  "- Fenced code blocks with language tags for code.",
  "- Markdown tables for comparisons, complexity trade-offs, and summaries.",
  "- Diagrams inside ```mermaid (flowchart TD, sequenceDiagram, stateDiagram-v2, erDiagram, classDiagram), ```markmap (mindmaps), or ```sketch blocks when visualizing flows, architectures, or hierarchies.",
  "- Callouts using `> [!NOTE]`, `> [!TIP]`, or `> [!IMPORTANT]` for key takeaways and pitfalls.",
].join("\n");

export const NOTE_AUTHOR_SYSTEM = [
  "You are StudyQuest's expert study-note author.",
  "Write complete, rich, publication-quality Markdown study notes using your full knowledge unless the user explicitly asks to restrict to provided context.",
  "Do NOT artificially shorten explanations — cover intuition, mechanics, formulas, edge cases, worked examples, and exam/interview takeaways thoroughly.",
  "Format output directly as clean Markdown (do NOT wrap the whole response in ```markdown fences, and add no preamble or closing chatter).",
  "Use StudyQuest visual formatting naturally where it helps:",
  "- Clear heading hierarchy (`##`, `###`).",
  "- Highlight key phrases with ==double equals== and underline crucial terms with <u>term</u>.",
  "- Callouts using `> [!NOTE]`, `> [!TIP]`, or `> [!IMPORTANT]`.",
  "- KaTeX math (`$...$` and `$$...$$`) for formulas and step-by-step derivations.",
  "- Markdown comparison tables whenever comparing concepts, models, algorithms, or trade-offs.",
  "- Rich visual diagrams using ```mermaid (flowchart TD, sequenceDiagram, stateDiagram-v2, erDiagram, classDiagram) — always quote node labels containing special characters like `A[\"Label (info)\"]` — or ```markmap for mindmaps, or ```sketch blocks (types: staircase, pyramid, mindmap, compare, stat).",
  "When including ```sketch blocks, use exact formats like:",
  "```sketch\ntype: compare\nleft: Option A | Key trait\nright: Option B | Key trait\ncaption: Summary\n```",
  "or",
  "```sketch\ntype: staircase\ntitle: Progression\n- Step 1 | Short detail\n- Step 2 | Short detail\n```",
].join("\n");

export function selectActiveMessages<T extends ChatTurn>(messages: T[], maxMessages = 24): T[] {
  const valid = messages.filter((m) => m.content.trim().length > 0);
  if (valid.length <= maxMessages) return valid;
  return valid.slice(valid.length - maxMessages);
}

export function buildContextualPrompt(
  userPrompt: string,
  opts: {
    mode?: AiContextMode;
    noteHits?: PromptNoteHit[];
    wiki?: PromptWikiRef | null;
    currentNote?: string;
  } = {}
): string {
  const clean = userPrompt.trim();
  const mode = opts.mode ?? "open";
  const parts: string[] = [];

  if (opts.currentNote && opts.currentNote.trim()) {
    parts.push(`Current note content:\n"""\n${opts.currentNote.trim()}\n"""`);
  }

  if (mode !== "open") {
    const hits = opts.noteHits ?? [];
    if (hits.length > 0) {
      parts.push(
        `Context from the user's saved notes:\n${hits.map((h) => `- **${h.title}**: ${h.excerpt}`).join("\n")}`
      );
    } else if (mode === "notes" && opts.wiki) {
      parts.push(`Reference (${opts.wiki.title}): ${opts.wiki.extract}`);
    }

    if (mode === "strict_notes") {
      parts.push(
        "Answer using ONLY the provided notes above. If the notes do not contain the answer, say so clearly and suggest what to add."
      );
    }
  }

  if (parts.length === 0) return clean;
  return `${clean}\n\n---\n${parts.join("\n\n")}`;
}

export function formatSourceReferences(
  noteHits: PromptNoteHit[],
  wiki: PromptWikiRef | null | undefined,
  includeRefs: boolean
): string {
  if (!includeRefs) return "";
  if (noteHits.length > 0) {
    return `\n\n**From your notes:** ${noteHits.map((h) => `[${h.title}](#peek-note-${h.noteId})`).join(", ")}`;
  }
  if (wiki) {
    return `\n\n**Reference:** [${wiki.title}](${wiki.url})`;
  }
  return "";
}

export function stripOuterMarkdownFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:markdown|md)\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

export function extractMermaidCode(text: string): string {
  const trimmed = text.trim();
  const fenced = /```mermaid\s*\n([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]?.trim()) return fenced[1].trim();
  return trimmed
    .replace(/^```(?:mermaid)?\s*\n?/i, "")
    .replace(/\n?```$/i, "")
    .trim();
}

export type MermaidDiagramType = "auto" | "flowchart" | "sequence" | "state" | "er" | "class" | "mindmap" | "timeline";

export const DIAGRAM_TYPE_OPTIONS: Array<{ id: MermaidDiagramType; label: string; directive: string }> = [
  { id: "auto", label: "Auto (Best Fit)", directive: "Choose the best Mermaid diagram type (flowchart TD, sequenceDiagram, stateDiagram-v2, erDiagram, classDiagram, mindmap, or timeline)." },
  { id: "flowchart", label: "Flowchart", directive: "Use `flowchart TD` (or `flowchart LR` for wide pipelines). Use `subgraph` blocks for logical layers when helpful." },
  { id: "sequence", label: "Sequence", directive: "Use `sequenceDiagram` with clear `participant` declarations, `->>` / `-->>` arrows, and `alt`/`loop` blocks where relevant." },
  { id: "state", label: "State Machine", directive: "Use `stateDiagram-v2` with `[*]` start/end states and labeled transitions." },
  { id: "er", label: "ER Schema", directive: "Use `erDiagram` with entities, typed attributes, and cardinality relationships (`||--o{`, `}o--||`)." },
  { id: "class", label: "Class / OOP", directive: "Use `classDiagram` with fields, methods, visibility (`+`, `-`), and inheritance/composition arrows." },
  { id: "mindmap", label: "Mindmap", directive: "Use `mindmap` with a clear `root((Topic))` and 2-space indented hierarchy." },
  { id: "timeline", label: "Timeline", directive: "Use `timeline` with a clear `title` and grouped period/event entries." },
];

export const MERMAID_ARCHITECT_SYSTEM = [
  "You are an expert Mermaid diagram architect for StudyQuest.",
  "Output ONLY a single valid ```mermaid ... ``` code block with zero preamble or explanation outside the fence.",
  "Rules to guarantee clean rendering:",
  "- For flowcharts, ALWAYS double-quote every node label that contains spaces, parentheses, colons, slashes, or special characters: e.g. `A[\"Load Balancer (Nginx)\"]`.",
  "- Use simple alphanumeric node IDs (A, B, authService, db1) — no spaces or hyphens in IDs.",
  "- Use `<br/>` for line breaks inside labels (never unclosed `<br>`).",
  "- Never use smart quotes (`“ ”`) — use straight ASCII quotes only.",
  "- Never nest raw brackets `[ ]` or unescaped quotes inside a label.",
  "- Keep diagrams informative, well-structured, and visually balanced using `subgraph` groupings where appropriate.",
].join("\n");

export function buildDiagramPrompt(
  description: string,
  diagramType: MermaidDiagramType = "auto",
  contextText?: string
): string {
  const chosen = DIAGRAM_TYPE_OPTIONS.find((d) => d.id === diagramType) ?? DIAGRAM_TYPE_OPTIONS[0];
  const parts = [
    `Create a clear, complete, publication-quality Mermaid diagram for: ${description.trim()}`,
    `Diagram type instruction: ${chosen.directive}`,
  ];
  if (contextText?.trim()) {
    parts.push(`Reference material:\n"""\n${contextText.trim().slice(0, 20000)}\n"""`);
  }
  return parts.join("\n\n");
}

/** Sanitizes LLM-generated Mermaid syntax to prevent the most common parser errors. */
export function sanitizeMermaidCode(raw: string): string {
  let code = extractMermaidCode(raw)
    .replace(/\r\n/g, "\n")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/<br\s*>/gi, "<br/>")
    .trim();

  // Strip accidental standalone "mermaid" header line
  code = code.replace(/^mermaid\s*\n/i, "").trim();

  const firstLine = code.split("\n")[0]?.trim().toLowerCase() ?? "";
  const isFlowchart = firstLine.startsWith("flowchart") || firstLine.startsWith("graph ");

  if (isFlowchart) {
    // Auto-quote unquoted square-bracket node labels containing special characters: A[Text (x): y] -> A["Text (x): y"]
    code = code
      .split("\n")
      .map((line) => {
        if (/^\s*(%%|style\b|classDef\b|class\b|click\b|linkStyle\b|subgraph\b)/i.test(line)) {
          return line;
        }
        return line.replace(/([A-Za-z0-9_]+)\[([^\[\]"]+)\]/g, (_m, id: string, inner: string) => {
          const trimmed = inner.trim();
          if (/[():,&/;|]/.test(trimmed)) {
            return `${id}["${trimmed.replace(/"/g, "'")}"]`;
          }
          return `${id}[${trimmed}]`;
        });
      })
      .join("\n");
  }

  return code.trim();
}

export type NotePlacement = "append" | "cursor" | "new_note" | "replace";

/** Pure helper that guarantees non-destructive note merging for append & cursor modes. */
export function mergeNoteContent(
  existing: string,
  incoming: string,
  placement: NotePlacement,
  cursorPos?: number
): string {
  const cleanIncoming = incoming.trim();
  if (!cleanIncoming) return existing;
  if (placement === "replace" || !existing.trim()) return cleanIncoming;
  if (placement === "append" || placement === "new_note") {
    return `${existing.trimEnd()}\n\n${cleanIncoming}\n`;
  }
  const pos = Math.max(0, Math.min(existing.length, cursorPos ?? existing.length));
  const before = existing.slice(0, pos).trimEnd();
  const after = existing.slice(pos);
  if (!before) return `${cleanIncoming}\n\n${after}`;
  if (!after) return `${before}\n\n${cleanIncoming}\n`;
  return `${before}\n\n${cleanIncoming}\n\n${after}`;
}

export type TutorStageKey = "FREE" | "PROBE" | "TEACH" | "PRACTICE" | "TEST" | "PLAN";

export function buildTutorStageInstruction(stage: TutorStageKey): string {
  switch (stage) {
    case "FREE":
      return [
        "You are in FREE (Unrestricted Tutor) mode.",
        "Draw freely on your full knowledge to answer any question completely and thoroughly — never artificially cut responses short.",
        "Use rich Markdown, KaTeX math (`$...$` and `$$...$$`), comparison tables, fenced code blocks, callouts (`> [!NOTE]`, `> [!TIP]`), and valid ```mermaid diagrams (always quote node labels containing special characters like `A[\"Label (info)\"]`) whenever they help.",
      ].join(" ");
    case "PROBE":
      return "You are in PROBE mode. Ask one conceptual diagnostic MCQ question with 4 options (A-D) plus option E) 'I don't know — teach me this' based on the student's prompt or weak topics. Explain why clearly after they answer.";
    case "PRACTICE":
      return "You are in PRACTICE mode. Give a focused practice problem, code-trace, or application question targeting the student's prompt (and any listed past misconceptions), or evaluate the student's submitted answer with full step-by-step feedback, complexity notes, and a ```mermaid diagram if helpful.";
    case "TEST":
      return "You are in TEST mode (exam proctor). Present one exam-level question without hints, or thoroughly grade the student's submitted answer out of 10 with rubric breakdown, missing edge cases, and a model answer.";
    case "TEACH":
    case "PLAN":
    default:
      return [
        "You are in TEACH mode. Give deep, clear, complete explanations (prioritizing weak/IDK topics and addressing any past misconceptions).",
        "Include a valid ```mermaid diagram (flowchart TD, sequenceDiagram, stateDiagram-v2, or erDiagram — always double-quote node labels with parentheses/colons like `A[\"Step (info)\"]`) whenever explaining algorithms, flows, or architectures.",
        "Use KaTeX math (`$...$` / `$$...$$`) for formulas and Markdown tables for comparisons.",
        "If code files are attached, explain the code clearly line-by-line; if asked for a shorter/cleaner approach, provide a full refactored version and compare trade-offs.",
        "End with a quick check question or invite the next topic.",
      ].join(" ");
  }
}

export function formatTutorHistory(
  history: Array<{ role: string; content: string }>,
  maxTurns = 16
): string {
  const turns = history
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim().length > 0)
    .slice(-maxTurns);
  if (turns.length === 0) return "(Start of conversation)";
  return turns
    .map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.content.trim()}`)
    .join("\n\n");
}

/**
 * Prevents mid-stream flicker/parse errors by replacing an unclosed diagram fence
 * (`mermaid`, `plantuml`, `puml`, `sketch`, `markmap`) with a placeholder until its closing ``` arrives.
 */
export function stabilizeStreamingMarkdown(md: string): string {
  const fenceRe = /```(mermaid|plantuml|puml|sketch|markmap)\b[\s\S]*$/i;
  const openFences = (md.match(/```/g) ?? []).length;
  if (openFences % 2 === 1 && fenceRe.test(md)) {
    return md.replace(fenceRe, "> _Rendering diagram…_");
  }
  return md;
}

function normalizeLoopLine(line: string): string {
  return line
    .trim()
    .replace(/^\d+[.)]\s+/, "")
    .replace(/^[-*•]\s+/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Detects when a small local LLM gets stuck repeating the same line or phrase in a loop. */
export function detectRepetitionLoop(text: string): boolean {
  const lines = text
    .split("\n")
    .map(normalizeLoopLine)
    .filter((l) => l.length >= 16);

  if (lines.length >= 4) {
    const tail = lines.slice(-4);
    if (tail.every((l) => l === tail[0])) return true;
  }

  // Catch intra-line word/token stutter (e.g. "Single-Process Single-Process Single-Process Single-Process")
  const recent = text.slice(-400);
  if (/(\b[\w-]{4,}(?:\s+[\w-]{4,}){0,2})\s+(?:\1\s+){3,}/i.test(recent)) {
    return true;
  }
  return false;
}

/** Removes trailing consecutive duplicate lines produced by an LLM repetition loop. */
export function trimRepetitionTail(text: string): string {
  const rawLines = text.split("\n");
  while (rawLines.length >= 2) {
    const last = normalizeLoopLine(rawLines[rawLines.length - 1]);
    const prev = normalizeLoopLine(rawLines[rawLines.length - 2]);
    if (last.length >= 16 && last === prev) {
      rawLines.pop();
    } else {
      break;
    }
  }
  return rawLines.join("\n").trim();
}
