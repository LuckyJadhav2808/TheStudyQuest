"use client";
import { downloadBlob } from "@/lib/utils";
import type {
  ConceptNode,
  QuestionBankItem,
  StudyWorkspace,
  TutorSession,
} from "@/types/tutor";

function escapeTsvCell(v: string): string {
  return v.replace(/\t/g, "  ").replace(/\r?\n/g, "<br>");
}

/** Exports QuestionBankItems + ConceptNodes into an Anki-importable TSV file (front, back, tags). */
export function exportAnkiTsv(
  workspace: StudyWorkspace,
  nodes: ConceptNode[],
  bank: QuestionBankItem[]
): void {
  const rows: string[] = [];
  const tag = workspace.subject.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "studyquest";

  for (const q of bank) {
    const front = `${q.prompt}${q.options?.length ? `<br><br>${q.options.map((o, i) => `${i + 1}. ${o}`).join("<br>")}` : ""}`;
    const back = `<b>Answer:</b> ${q.correctAnswer}<br><br><i>Rubric:</i> ${q.rubric}`;
    rows.push(`${escapeTsvCell(front)}\t${escapeTsvCell(back)}\t${tag} ${q.type}`);
  }

  for (const n of nodes) {
    const traps = n.misconceptions.length ? `<br><br><b>Watch out:</b> ${n.misconceptions.join("; ")}` : "";
    rows.push(`${escapeTsvCell(`Define & explain: ${n.label}`)}\t${escapeTsvCell(`${n.summary}${traps}`)}\t${tag} concept`);
  }

  const filename = `${workspace.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-anki.tsv`;
  downloadBlob(filename, rows.join("\n"), "text/tab-separated-values;charset=utf-8");
}

/** Compiles mastered concepts, recorded misconceptions ("Common Traps"), and Q&A into clean StudyQuest Markdown. */
export function buildRevisionMarkdown(
  workspace: StudyWorkspace,
  nodes: ConceptNode[],
  session: TutorSession | undefined,
  bank: QuestionBankItem[]
): string {
  const lines: string[] = [
    `# ${workspace.title} — Revision & Viva Cheat-Sheet`,
    `> Subject: **${workspace.subject}** | Concepts: **${nodes.length}** | Bank items: **${bank.length}**`,
    "",
    "## 1. Concept Mastery Map",
    "| Concept | Mastery | Status | Summary |",
    "|---|---:|---|---|",
    ...nodes.map((n) => `| ${n.label} | ${n.masteryScore}% | ${n.status} | ${n.summary.replace(/\|/g, "\\|")} |`),
    "",
  ];

  const traps = nodes.flatMap((n) => n.misconceptions.map((m) => `- **${n.label}:** ${m}`));
  if (traps.length > 0) {
    lines.push("## 2. Common Traps to Avoid", ...traps, "");
  }

  if (bank.length > 0) {
    lines.push("## 3. Spaced-Repetition Question Bank");
    bank.forEach((q, idx) => {
      lines.push(`### Q${idx + 1}. ${q.prompt}`);
      if (q.options?.length) lines.push(...q.options.map((o, i) => `- ${i + 1}. ${o}`));
      lines.push(`- **Answer:** ${q.correctAnswer}`);
      lines.push(`- **Rubric:** ${q.rubric}`, "");
    });
  }

  const solvedTraces = (session?.messages ?? []).filter((m) => m.loopTrace);
  if (solvedTraces.length > 0) {
    lines.push("## 4. Dual-Loop Solver Notes");
    for (const m of solvedTraces) {
      lines.push(`- **Solution:** ${m.content.slice(0, 500)}`);
      if (m.loopTrace?.verification) lines.push(`  - *Verification:* ${m.loopTrace.verification}`);
    }
  }

  return lines.join("\n");
}

export function exportRevisionMarkdownFile(
  workspace: StudyWorkspace,
  nodes: ConceptNode[],
  session: TutorSession | undefined,
  bank: QuestionBankItem[]
): void {
  const md = buildRevisionMarkdown(workspace, nodes, session, bank);
  const filename = `${workspace.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-revision.md`;
  downloadBlob(filename, md, "text/markdown;charset=utf-8");
}
