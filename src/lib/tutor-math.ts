import type { ConceptEdge, ConceptNode, KnowledgeChunk } from "@/types/tutor";

const DIM = 128;

export function computeLocalVector(text: string): number[] {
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

export function cosineSimilarity(a: number[], b: number[]): number {
  let sum = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

export function computeNextSm2(
  prev: { easeFactor: number; intervalDays: number; repetitions: number },
  score0to100: number,
  now = Date.now()
): { easeFactor: number; intervalDays: number; repetitions: number; nextReviewDate: number } {
  const q = Math.max(0, Math.min(5, Math.round((score0to100 / 100) * 5)));
  let { easeFactor, intervalDays, repetitions } = prev;

  if (score0to100 < 75 || q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 6;
    else intervalDays = Math.round(intervalDays * easeFactor);
    repetitions += 1;
  }

  easeFactor = Math.max(1.3, Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)));
  const dayMs = 24 * 60 * 60 * 1000;
  return {
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewDate: now + intervalDays * dayMs,
  };
}

/** Topological sort over prerequisite edges, breaking ties by lowest masteryScore first. */
export function orderConceptsByPrereq(nodes: ConceptNode[], edges: ConceptEdge[]): ConceptNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (e.relation !== "prerequisite") continue;
    if (!byId.has(e.fromConceptId) || !byId.has(e.toConceptId)) continue;
    adj.get(e.fromConceptId)!.push(e.toConceptId);
    inDegree.set(e.toConceptId, (inDegree.get(e.toConceptId) ?? 0) + 1);
  }

  const ready = nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.masteryScore - b.masteryScore);
  const result: ConceptNode[] = [];
  const visited = new Set<string>();

  while (ready.length > 0) {
    const cur = ready.shift()!;
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    result.push(cur);

    for (const nxtId of adj.get(cur.id) ?? []) {
      const nextDeg = (inDegree.get(nxtId) ?? 0) - 1;
      inDegree.set(nxtId, nextDeg);
      if (nextDeg <= 0 && !visited.has(nxtId)) {
        const nxtNode = byId.get(nxtId);
        if (nxtNode) {
          ready.push(nxtNode);
          ready.sort((a, b) => a.masteryScore - b.masteryScore);
        }
      }
    }
  }

  // Append any cyclic/remaining nodes ordered by weakest mastery
  const remaining = nodes.filter((n) => !visited.has(n.id)).sort((a, b) => a.masteryScore - b.masteryScore);
  return [...result, ...remaining];
}

export function scoreHybridChunks(
  query: string,
  chunks: KnowledgeChunk[],
  topK = 5,
  queryEmbedding?: number[]
): Array<{ chunk: KnowledgeChunk; score: number }> {
  if (chunks.length === 0) return [];
  const terms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const qVec = queryEmbedding ?? computeLocalVector(query);

  const scored = chunks.map((chunk) => {
    const hay = `${chunk.sectionTitle} ${chunk.keywords.join(" ")} ${chunk.content}`.toLowerCase();
    let bm25Hits = 0;
    for (const term of terms) {
      if (hay.includes(term)) bm25Hits += 1;
      if (chunk.sectionTitle.toLowerCase().includes(term)) bm25Hits += 0.5;
    }
    const keywordScore = terms.length > 0 ? bm25Hits / terms.length : 0;
    const vecScore = chunk.embedding?.length ? Math.max(0, cosineSimilarity(qVec, chunk.embedding)) : 0;
    const score = 0.55 * keywordScore + 0.45 * vecScore;
    return { chunk, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
