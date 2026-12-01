"use client";
import MiniSearch from "minisearch";
import { db } from "@/core/db";
import type { Note, NoteEmbedding } from "@/core/types";

export interface NoteHit {
  noteId: string;
  title: string;
  excerpt: string;
  score: number;
}

const DIM = 128;

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Computes a compact 128-dim L2-normalized semantic hashing vector from word tokens
 * and character trigrams. Deterministic, <1ms per note, zero model download.
 */
function computeTextVector(text: string): number[] {
  const vec = new Array<number>(DIM).fill(0);
  const clean = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").trim();
  if (!clean) return vec;

  const words = clean.split(/\s+/).filter((w) => w.length >= 2);
  for (const w of words) {
    let hw = 2166136261;
    for (let i = 0; i < w.length; i++) {
      hw ^= w.charCodeAt(i);
      hw = Math.imul(hw, 16777619);
    }
    vec[(hw >>> 0) % DIM] += 2.0;

    if (w.length >= 3) {
      const padded = `_${w}_`;
      for (let i = 0; i <= padded.length - 3; i++) {
        const tri = padded.slice(i, i + 3);
        let ht = 2166136261;
        for (let j = 0; j < 3; j++) {
          ht ^= tri.charCodeAt(j);
          ht = Math.imul(ht, 16777619);
        }
        vec[(ht >>> 0) % DIM] += 0.65;
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < DIM; i++) vec[i] = Number((vec[i] / norm).toFixed(4));
  }
  return vec;
}

function cosineSim(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

function extractLeadExcerpt(content: string): string {
  const first = content
    .split(/\n{2,}/)
    .map((b) => b.replace(/[#>*_`]/g, "").trim())
    .find(Boolean);
  return (first ?? "").slice(0, 320);
}

/**
 * Incrementally updates `db.noteEmbeddings` only for notes whose contentHash changed,
 * and removes embeddings for deleted notes.
 */
export async function syncNoteEmbeddings(activeNotes: Note[]): Promise<NoteEmbedding[]> {
  const existing = await db.noteEmbeddings.toArray();
  const byId = new Map(existing.map((e) => [e.id, e]));
  const activeIds = new Set(activeNotes.map((n) => n.id));

  const staleIds = existing.filter((e) => !activeIds.has(e.id)).map((e) => e.id);
  if (staleIds.length) {
    await db.noteEmbeddings.bulkDelete(staleIds).catch(() => undefined);
  }

  const toUpsert: NoteEmbedding[] = [];
  const results: NoteEmbedding[] = [];

  for (const note of activeNotes) {
    const raw = `${note.title}\n${note.tags.join(" ")}\n${note.content}`;
    const contentHash = fnv1a(raw);
    const cached = byId.get(note.id);
    if (cached && cached.contentHash === contentHash) {
      results.push(cached);
      continue;
    }
    const row: NoteEmbedding = {
      id: note.id,
      contentHash,
      title: note.title || "Untitled note",
      excerpt: extractLeadExcerpt(note.content),
      vector: computeTextVector(raw),
      updatedAt: Date.now(),
    };
    toUpsert.push(row);
    results.push(row);
  }

  if (toUpsert.length) {
    await db.noteEmbeddings.bulkPut(toUpsert).catch(() => undefined);
  }
  return results;
}

/** Searches local IndexedDB notes using incremental persistent embeddings + MiniSearch boost. */
export async function searchNotesContext(query: string, limit = 3): Promise<NoteHit[]> {
  const clean = query
    .replace(/^(what did my notes say about|from my notes|in my notes|search notes for|what is|what are|explain|in easy language|in simple words)\b/gi, "")
    .trim();
  const q = clean || query.trim();
  if (!q) return [];

  const notes = await db.notes.toArray();
  const active = notes.filter((n) => !n.deletedAt && (n.title.trim() || n.content.trim()));
  if (!active.length) return [];

  const [embeddings] = await Promise.all([syncNoteEmbeddings(active)]);
  const queryVec = computeTextVector(q);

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

  const lexicalScores = new Map<string, number>();
  for (const h of ms.search(q)) {
    lexicalScores.set(String(h.id), h.score);
  }

  const terms = q
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const ranked = embeddings
    .map((emb) => {
      const sem = cosineSim(queryVec, emb.vector);
      const lex = lexicalScores.get(emb.id) ?? 0;
      const score = sem * 3.0 + Math.min(2.5, lex * 0.4);
      return { emb, score, sem, lex };
    })
    .filter((r) => r.lex > 0 || r.sem >= 0.22)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return ranked
    .map(({ emb, score }) => {
      const note = active.find((n) => n.id === emb.id);
      if (!note) return null;
      const blocks = note.content
        .split(/\n{2,}/)
        .map((b) => b.replace(/[#>*_`]/g, "").trim())
        .filter(Boolean);
      const best =
        blocks.find((b) => terms.some((t) => b.toLowerCase().includes(t))) ??
        blocks[0] ??
        emb.excerpt;
      return {
        noteId: note.id,
        title: note.title || "Untitled note",
        excerpt: best.slice(0, 320),
        score,
      };
    })
    .filter((x): x is NoteHit => Boolean(x && x.excerpt));
}
