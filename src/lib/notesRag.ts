"use client";
import MiniSearch from "minisearch";
import { db } from "@/core/db";

export interface NoteHit {
  title: string;
  excerpt: string;
}

/** Searches local IndexedDB notes for relevant paragraphs/excerpts for offline RAG. */
export async function searchNotesContext(query: string, limit = 3): Promise<NoteHit[]> {
  const clean = query
    .replace(/^(what did my notes say about|from my notes|in my notes|search notes for|what is|what are|explain|in easy language|in simple words)\b/gi, "")
    .trim();
  const q = clean || query.trim();
  if (!q) return [];

  const notes = await db.notes.toArray();
  const active = notes.filter((n) => !n.deletedAt && (n.title.trim() || n.content.trim()));
  if (!active.length) return [];

  const ms = new MiniSearch<{ id: string; title: string; content: string; tags: string }>({
    fields: ["title", "content", "tags"],
    storeFields: ["id"],
    searchOptions: { prefix: true, fuzzy: 0.25, boost: { title: 2.5, tags: 2 } },
  });
  ms.addAll(
    active.map((n) => ({
      id: n.id,
      title: n.title,
      content: n.content,
      tags: n.tags.join(" "),
    }))
  );

  const hits = ms.search(q).slice(0, limit);
  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  return hits
    .map((h) => {
      const note = active.find((n) => n.id === String(h.id));
      if (!note) return null;
      const blocks = note.content
        .split(/\n{2,}/)
        .map((b) => b.replace(/[#>*_`]/g, "").trim())
        .filter(Boolean);
      const best =
        blocks.find((b) => terms.some((t) => b.toLowerCase().includes(t))) ??
        blocks[0] ??
        "";
      return {
        title: note.title || "Untitled note",
        excerpt: best.slice(0, 320),
      };
    })
    .filter((x): x is NoteHit => Boolean(x && x.excerpt));
}
