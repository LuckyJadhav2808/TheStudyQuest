"use client";
import { streamAI } from "./aiClient";
import { NOTE_AUTHOR_SYSTEM, stripOuterMarkdownFence } from "./aiPrompting";

/** Splits pasted syllabus text into individual topic strings without dropping items. */
export function splitSyllabusTopics(raw: string): string[] {
  const clean = raw.replace(/\r\n/g, "\n").trim();
  if (!clean) return [];

  const lines = clean
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);

  // If user pasted a single comma-separated syllabus line (e.g. "PAN, LAN, MAN, WAN")
  if (lines.length === 1 && lines[0].includes(",")) {
    const parts = lines[0]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (parts.length >= 2) return parts;
  }

  return lines;
}

/**
 * Extracts only newly added syllabus topics when a note already has generated `##` sections,
 * so running "Topic / Syllabus -> Notes" multiple times appends new notes without re-generating old ones.
 */
export function extractPendingTopics(fullNoteMd: string): { topics: string[]; isIncremental: boolean } {
  const clean = fullNoteMd.replace(/\r\n/g, "\n").trim();
  if (!clean) return { topics: [], isIncremental: false };

  const headingMatches = Array.from(clean.matchAll(/^##\s+(.+)$/gm));
  if (headingMatches.length === 0) {
    return { topics: splitSyllabusTopics(clean), isIncremental: false };
  }

  // Collect existing section titles (lowercased) so we never duplicate already-generated topics
  const existingTitles = headingMatches.map((m) => m[1].trim().toLowerCase());

  // Look after the last `---` separator or after the last blank-line-separated trailing paragraph/lines
  const lastSepIdx = clean.lastIndexOf("\n---\n");
  const tailSlice = lastSepIdx !== -1 ? clean.slice(lastSepIdx + 5).trim() : "";

  const candidateText =
    tailSlice && !/^##\s+/m.test(tailSlice)
      ? tailSlice
      : (() => {
          // Check if user pasted plain lines at the very end after the last double-newline
          const blocks = clean.split(/\n{2,}/);
          const trailing: string[] = [];
          for (let i = blocks.length - 1; i >= 0; i--) {
            const b = blocks[i].trim();
            if (!b) continue;
            // Stop as soon as we hit generated Markdown structures (headings, fenced diagrams, tables, callouts, lists)
            if (/^(?:#{1,6}\s|```|\||>|[-*]\s|\d+\.\s|Expected Exam|Example:)/i.test(b)) break;
            trailing.unshift(b);
          }
          return trailing.join("\n");
        })();

  const rawTopics = splitSyllabusTopics(candidateText);
  const topics = rawTopics.filter(
    (t) => !existingTitles.some((h) => h === t.toLowerCase() || h.includes(t.toLowerCase()))
  );

  return { topics, isIncremental: true };
}

export function batchItems<T>(items: T[], batchSize = 2): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    out.push(items.slice(i, i + batchSize));
  }
  return out;
}

/** Generates complete, visual StudyQuest notes for all syllabus topics in batches via any active AI engine. */
export async function generateSyllabusNotesWithCloud(
  topics: string[],
  noteTitle: string,
  onProgress?: (pct: number, status?: string) => void,
  signal?: AbortSignal,
  onChunk?: (partial: string) => void
): Promise<{ markdown: string; aborted: boolean; completedBatches: number; totalBatches: number }> {
  const batches = batchItems(topics, 2);
  const sections: string[] = [];
  let aborted = false;

  for (let i = 0; i < batches.length; i++) {
    if (signal?.aborted) {
      aborted = true;
      break;
    }
    const batch = batches[i];
    const pct = Math.round(10 + (i / batches.length) * 85);
    onProgress?.(pct, `Batch ${i + 1}/${batches.length} · Topics ${i * 2 + 1}–${i * 2 + batch.length} of ${topics.length}…`);

    const topicList = batch.map((t, idx) => `${i * 2 + idx + 1}. ${t}`).join("\n");
    const prompt = [
      noteTitle ? `Course / Note Title: ${noteTitle}` : "",
      `Generate comprehensive, well-structured study notes covering ALL of the following syllabus topics (do not omit any point):`,
      topicList,
      "",
      "For each topic include: clear definition, full mechanism/intuition, bulleted characteristics/steps, real-life example, ==highlights==, <u>underlines</u>, at least one Markdown comparison table or ```sketch / ```mermaid diagram across this batch, and Expected Exam Questions with <span class=\"margin-note\">← Exam Q!</span>.",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      const prior = sections.join("\n\n---\n\n");
      const raw = await streamAI([{ role: "user", content: prompt }], {
        system: NOTE_AUTHOR_SYSTEM,
        contextMode: "open",
        includeRefs: false,
        signal,
        onChunk: onChunk
          ? (partial) => {
              const body = stripOuterMarkdownFence(partial);
              onChunk(prior ? `${prior}\n\n---\n\n${body}` : body);
            }
          : undefined,
      });
      const cleaned = stripOuterMarkdownFence(raw);
      if (cleaned) sections.push(cleaned);
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        aborted = true;
        break;
      }
      throw err;
    }
  }

  onProgress?.(98, aborted ? "Stopping…" : "Formatting notes…");
  return {
    markdown: sections.join("\n\n---\n\n"),
    aborted,
    completedBatches: sections.length,
    totalBatches: batches.length,
  };
}
