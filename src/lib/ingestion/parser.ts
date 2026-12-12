"use client";
import { docxToHtml, pdfjs } from "@/features/reader/docUtils";
import { computeLocalVector } from "@/lib/tutor-math";
import { uid } from "@/lib/utils";
import type { KnowledgeChunk } from "@/types/tutor";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "will", "have",
  "has", "had", "not", "but", "can", "into", "about", "which", "their", "there", "these", "those",
  "been", "being", "also", "such", "when", "where", "what", "how", "why", "then", "than",
]);

function extractKeywords(text: string, limit = 8): string[] {
  const counts = new Map<string, number>();
  const words = text.toLowerCase().replace(/[^a-z0-9\s_-]/g, " ").split(/\s+/);
  for (const w of words) {
    if (w.length < 3 || STOPWORDS.has(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k]) => k);
}

function splitIntoChunks(
  workspaceId: string,
  sourceFileName: string,
  pageNumber: number,
  sectionTitle: string,
  rawText: string,
  maxChars = 1100
): KnowledgeChunk[] {
  const clean = rawText.replace(/\s+\n/g, "\n").trim();
  if (!clean) return [];

  const chunks: KnowledgeChunk[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(clean.length, cursor + maxChars);
    if (end < clean.length) {
      const breakAt = clean.lastIndexOf("\n", end);
      if (breakAt > cursor + 350) end = breakAt;
    }
    const slice = clean.slice(cursor, end).trim();
    if (slice.length >= 25) {
      chunks.push({
        id: uid(),
        workspaceId,
        sourceFileName,
        pageNumber,
        sectionTitle: sectionTitle || `Page ${pageNumber}`,
        content: slice,
        keywords: extractKeywords(slice),
        embedding: computeLocalVector(`${sectionTitle} ${slice}`),
      });
    }
    cursor = end;
  }
  return chunks;
}

export async function parsePdfToChunks(
  workspaceId: string,
  file: File,
  maxPages = 60
): Promise<{ chunks: KnowledgeChunk[]; pageCount: number }> {
  const lib = await pdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data }).promise;
  const pageCount = Math.min(doc.numPages, maxPages);
  const chunks: KnowledgeChunk[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = "";

    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      const s = item.str ?? "";
      currentLine += s;
      if (item.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = "";
      } else if (s && !s.endsWith(" ")) {
        currentLine += " ";
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = lines.join("\n").trim();
    const firstHeading = lines.find((l) => l.length >= 4 && l.length <= 80) ?? `Page ${p}`;
    chunks.push(...splitIntoChunks(workspaceId, file.name, p, firstHeading, pageText));
  }

  return { chunks, pageCount };
}

export function parseTextToChunks(
  workspaceId: string,
  sourceFileName: string,
  text: string
): KnowledgeChunk[] {
  const sections = text.split(/(?=^#{1,3}\s+)/m);
  const chunks: KnowledgeChunk[] = [];
  let page = 1;

  for (const sec of sections) {
    const trimmed = sec.trim();
    if (!trimmed) continue;
    const firstLine = trimmed.split("\n")[0] ?? "";
    const heading = firstLine.startsWith("#")
      ? firstLine.replace(/^#+\s*/, "").trim()
      : sourceFileName;
    chunks.push(...splitIntoChunks(workspaceId, sourceFileName, page, heading, trimmed));
    page += 1;
  }

  return chunks;
}

export async function ingestFileToChunks(
  workspaceId: string,
  file: File
): Promise<{ chunks: KnowledgeChunk[]; summary: string }> {
  if (/\.pdf$/i.test(file.name)) {
    const { chunks, pageCount } = await parsePdfToChunks(workspaceId, file);
    return { chunks, summary: `Parsed ${pageCount} PDF pages into ${chunks.length} chunks` };
  }
  if (/\.docx$/i.test(file.name)) {
    const parsed = await docxToHtml(await file.arrayBuffer());
    const chunks = parseTextToChunks(workspaceId, file.name, parsed.text);
    return { chunks, summary: `Parsed DOCX ${file.name} into ${chunks.length} chunks` };
  }
  const text = await file.text();
  const chunks = parseTextToChunks(workspaceId, file.name, text);
  return { chunks, summary: `Parsed ${file.name} into ${chunks.length} chunks` };
}
