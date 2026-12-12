"use client";
import MiniSearch from "minisearch";
import { computeRemoteEmbedding } from "@/lib/llm-router";
import { searchNotesContext } from "@/lib/notesRag";
import { scoreHybridChunks } from "@/lib/tutor-math";
import { fetchWikiContext } from "@/lib/wikiContext";
import type { Citation, KnowledgeChunk } from "@/types/tutor";

export function retrieveWorkspaceContext(
  query: string,
  chunks: KnowledgeChunk[],
  topK = 4,
  maxTotalChars = 3200
): { chunks: KnowledgeChunk[]; citations: Citation[]; contextText: string } {
  if (chunks.length === 0) {
    return { chunks: [], citations: [], contextText: "" };
  }

  // Combine MiniSearch exact/fuzzy boost with hybrid vector + keyword scoring
  const ms = new MiniSearch<{ id: string; sectionTitle: string; content: string; keywords: string }>({
    fields: ["sectionTitle", "content", "keywords"],
    storeFields: ["id"],
    searchOptions: { prefix: true, fuzzy: 0.2, boost: { sectionTitle: 2, keywords: 1.5 } },
  });
  ms.addAll(
    chunks.map((c) => ({
      id: c.id,
      sectionTitle: c.sectionTitle,
      content: c.content,
      keywords: c.keywords.join(" "),
    }))
  );
  const msHits = new Set(ms.search(query).slice(0, topK * 2).map((r) => String(r.id)));
  const hybrid = scoreHybridChunks(query, chunks, topK * 2);

  const ranked = hybrid
    .map((h) => ({
      chunk: h.chunk,
      score: h.score + (msHits.has(h.chunk.id) ? 0.25 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((r) => r.chunk);

  const citations: Citation[] = [];
  const blocks: string[] = [];
  let total = 0;

  for (const c of ranked) {
    const tag = `[${c.sourceFileName} p.${c.pageNumber} — ${c.sectionTitle}]`;
    const block = `${tag}\n${c.content}`;
    if (total + block.length > maxTotalChars && blocks.length > 0) break;
    blocks.push(block);
    total += block.length;
    citations.push({
      chunkId: c.id,
      sourceFileName: c.sourceFileName,
      pageNumber: c.pageNumber,
      sectionTitle: c.sectionTitle,
      excerpt: c.content.slice(0, 180),
    });
  }

  return {
    chunks: ranked,
    citations,
    contextText: blocks.join("\n\n---\n\n"),
  };
}

export async function retrieveWithOptionalRemoteEmbedding(
  query: string,
  chunks: KnowledgeChunk[],
  topK = 4
): Promise<{ chunks: KnowledgeChunk[]; citations: Citation[]; contextText: string }> {
  const hasRemoteEmbeddings = chunks.some((c) => (c.embedding?.length ?? 0) > 128);
  if (hasRemoteEmbeddings) {
    const qVec = await computeRemoteEmbedding(query);
    if (qVec) {
      const ranked = scoreHybridChunks(query, chunks, topK, qVec).map((r) => r.chunk);
      return {
        chunks: ranked,
        citations: ranked.map((c) => ({
          chunkId: c.id,
          sourceFileName: c.sourceFileName,
          pageNumber: c.pageNumber,
          sectionTitle: c.sectionTitle,
          excerpt: c.content.slice(0, 180),
        })),
        contextText: ranked
          .map((c) => `[${c.sourceFileName} p.${c.pageNumber} — ${c.sectionTitle}]\n${c.content}`)
          .join("\n\n---\n\n"),
      };
    }
  }
  return retrieveWorkspaceContext(query, chunks, topK);
}

/** Combines workspace chunks with StudyQuest's global `notesRag` and Wikipedia fallback. */
export async function retrieveCombinedContext(
  query: string,
  chunks: KnowledgeChunk[],
  topK = 4
): Promise<{ chunks: KnowledgeChunk[]; citations: Citation[]; contextText: string }> {
  const base = await retrieveWithOptionalRemoteEmbedding(query, chunks, topK);
  const noteHits = await searchNotesContext(query, 2).catch(() => []);
  const extraParts: string[] = [];

  if (noteHits.length > 0) {
    extraParts.push(
      noteHits.map((h) => `[StudyQuest Note: ${h.title}]\n${h.excerpt}`).join("\n\n")
    );
    for (const h of noteHits) {
      base.citations.push({
        chunkId: `note:${h.noteId}`,
        sourceFileName: `${h.title} (Note)`,
        pageNumber: 1,
        sectionTitle: "StudyQuest Notes",
        excerpt: h.excerpt,
      });
    }
  } else if (base.chunks.length === 0) {
    const wiki = await fetchWikiContext(query).catch(() => null);
    if (wiki) {
      extraParts.push(`[Wikipedia: ${wiki.title}]\n${wiki.extract}`);
    }
  }

  const combinedText = [base.contextText, ...extraParts].filter(Boolean).join("\n\n---\n\n");
  return { ...base, contextText: combinedText.slice(0, 3800) };
}
