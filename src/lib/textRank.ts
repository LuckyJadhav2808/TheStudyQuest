import { extractTopics } from "./localNlp";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "he",
  "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were", "will",
  "with", "this", "these", "those", "they", "their", "which", "who", "when", "where",
  "how", "what", "why", "can", "could", "should", "would", "may", "might", "also", "such",
  "into", "about", "more", "most", "some", "other", "than", "then", "there", "been", "being",
]);

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24 && s.length <= 420);
}

/**
 * Pure-TS TextRank extractive sentence ranker.
 * Scores sentences by normalized word-overlap graph + PageRank damping,
 * returning top `count` sentences in their original order.
 */
export function extractKeySentences(text: string, count = 4): string[] {
  const sentences = splitSentences(text);
  if (sentences.length <= count) return sentences;

  const tokensList = sentences.map((s) => new Set(tokenize(s)));
  const n = sentences.length;
  const weights: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));

  for (let i = 0; i < n; i++) {
    const a = tokensList[i];
    if (a.size === 0) continue;
    for (let j = i + 1; j < n; j++) {
      const b = tokensList[j];
      if (b.size === 0) continue;
      let overlap = 0;
      for (const w of a) {
        if (b.has(w)) overlap += 1;
      }
      if (overlap > 0) {
        const sim = overlap / (Math.log(a.size + 1) + Math.log(b.size + 1) + 1);
        weights[i][j] = sim;
        weights[j][i] = sim;
      }
    }
  }

  let scores = Array<number>(n).fill(1 / n);
  const d = 0.85;
  for (let iter = 0; iter < 18; iter++) {
    const next = Array<number>(n).fill((1 - d) / n);
    for (let i = 0; i < n; i++) {
      let rowSum = 0;
      for (let k = 0; k < n; k++) rowSum += weights[i][k];
      if (rowSum <= 0) continue;
      for (let j = 0; j < n; j++) {
        if (weights[i][j] > 0) {
          next[j] += d * scores[i] * (weights[i][j] / rowSum);
        }
      }
    }
    scores = next;
  }

  const ranked = scores
    .map((score, idx) => ({ idx, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.idx - b.idx);

  return ranked.map((r) => sentences[r.idx]);
}

function boldKeyTerms(sentence: string, terms: string[]): string {
  let out = sentence;
  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b(${escaped})\\b`, "i");
    if (re.test(out) && !out.includes(`**${term}**`)) {
      out = out.replace(re, "**$1**");
      break;
    }
  }
  return out;
}

export interface TextSection {
  heading: string;
  text: string;
}

/** Formats extracted sections into clean Markdown headings, bullets, and a Remember This callout. */
export function formatExtractiveNotes(
  sections: TextSection[],
  perSection = 3
): string {
  const parts: string[] = [];
  let topHighlight = "";

  for (const sec of sections) {
    const picked = extractKeySentences(sec.text, perSection);
    if (picked.length === 0) continue;
    if (!topHighlight) topHighlight = picked[0];
    const terms = extractTopics(sec.text, 4);
    const bullets = picked.map((s) => `- ${boldKeyTerms(s, terms)}`).join("\n");
    if (sec.heading.trim()) {
      parts.push(`### ${sec.heading.trim()}\n\n${bullets}`);
    } else {
      parts.push(bullets);
    }
  }

  if (parts.length === 0) return "";
  const remember = topHighlight ? `\n\n> [!NOTE]\n> **Remember This:** ${topHighlight}` : "";
  return `${parts.join("\n\n")}${remember}\n`;
}
