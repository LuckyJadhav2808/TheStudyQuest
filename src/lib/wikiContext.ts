"use client";
import { extractKeySentences, formatExtractiveNotes, type TextSection } from "./textRank";

export interface WikiSummary {
  title: string;
  extract: string;
  url: string;
}

const QUESTION_PREFIX_RE =
  /^(?:hey\s+|hi\s+|please\s+|can you\s+|could you\s+)?(?:what\s+(?:is|are|was|were)|define|definition\s+of|explain(?:\s+me)?|tell\s+me\s+about|how\s+(?:does|do|is|are)|why\s+(?:does|do|is|are)|who\s+(?:is|was|are)|meaning\s+of)\s+(?:a\s+|an\s+|the\s+)?/i;

const TRAILING_STYLE_RE =
  /\s+(?:in\s+(?:simple|easy|plain)\s+(?:language|words|terms)|like\s+i'?m\s+(?:five|5)|eli5|simply|for\s+beginners|with\s+an?\s+example)\s*[?.!]*$/i;

/** Extracts a clean concept query if the prompt looks like a definition or concept question. */
export function extractConceptQuery(prompt: string): string | null {
  const trimmed = prompt.trim().replace(/[?!.]+$/, "");
  if (!trimmed || trimmed.length > 140) return null;

  const isQuestion =
    QUESTION_PREFIX_RE.test(trimmed) ||
    prompt.trim().endsWith("?") ||
    trimmed.split(/\s+/).length <= 4;
  if (!isQuestion) return null;

  const cleaned = trimmed
    .replace(QUESTION_PREFIX_RE, "")
    .replace(TRAILING_STYLE_RE, "")
    .replace(/["'`]/g, "")
    .trim();

  if (cleaned.length < 2 || cleaned.length > 80) return null;
  return cleaned;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 3500): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface WikiRestResponse {
  type?: string;
  title?: string;
  extract?: string;
  content_urls?: { desktop?: { page?: string } };
}

async function fetchSummaryByTitle(title: string): Promise<WikiSummary | null> {
  const slug = encodeURIComponent(title.replace(/\s+/g, "_"));
  const data = await fetchJsonWithTimeout<WikiRestResponse>(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`
  );
  if (!data?.extract || data.type === "disambiguation") return null;

  // Keep the first 2-3 sentences (~420 chars max) so T5 context stays focused and fast
  const sentences = data.extract.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s+/);
  const shortExtract = sentences.slice(0, 3).join(" ").slice(0, 480);
  return {
    title: data.title ?? title,
    extract: shortExtract,
    url: data.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${slug}`,
  };
}

/**
 * Fetches a concise Wikipedia summary for a concept/definition question.
 * Returns null immediately when offline or if no clean article matches.
 */
export async function fetchWikiContext(prompt: string): Promise<WikiSummary | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const query = extractConceptQuery(prompt);
  if (!query) return null;

  const direct = await fetchSummaryByTitle(query);
  if (direct) return direct;

  // Fallback: resolve canonical article title via Wikipedia OpenSearch
  const search = await fetchJsonWithTimeout<[string, string[]]>(
    `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=2&namespace=0&format=json&origin=*`
  );
  const candidate = search?.[1]?.[0];
  if (!candidate) return null;
  return fetchSummaryByTitle(candidate);
}

/** Splits a multi-topic syllabus unit string into clean topic queries (max 6). */
export function splitSyllabusTopics(raw: string): string[] {
  const cleaned = raw
    .replace(/^(?:unit|module|chapter)\s+[ivx\d]+\s*[:\-–]\s*/gim, "")
    .replace(/\(\s*\d+\s*(?:hrs?|hours?)\s*\)/gi, "")
    .replace(/\r?\n/g, ", ");
  const items = cleaned
    .split(/[,;]/)
    .map((s) => s.replace(/\([^)]*\)/g, "").trim())
    .filter((s) => s.length >= 3 && s.length <= 70);
  return Array.from(new Set(items)).slice(0, 6);
}

interface WikiExtractResponse {
  query?: {
    pages?: Record<string, { title?: string; extract?: string; missing?: string }>;
  };
}

async function fetchTopicExtract(topic: string): Promise<{ title: string; sections: TextSection[]; url: string } | null> {
  const search = await fetchJsonWithTimeout<[string, string[]]>(
    `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=1&namespace=0&format=json&origin=*`,
    4500
  );
  const resolved = search?.[1]?.[0] ?? topic;
  const data = await fetchJsonWithTimeout<WikiExtractResponse>(
    `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&titles=${encodeURIComponent(resolved)}&format=json&origin=*`,
    5000
  );
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  const page = pages.find((p) => !p.missing && p.extract);
  if (!page?.extract) return null;

  const rawText = page.extract;
  const parts = rawText.split(/\n==\s*([^=]+?)\s*==\n/);
  const sections: TextSection[] = [];
  if (parts[0]?.trim()) sections.push({ heading: "Overview", text: parts[0].trim() });
  for (let i = 1; i + 1 < parts.length && sections.length < 4; i += 2) {
    const h = parts[i]?.trim() ?? "";
    const body = parts[i + 1]?.trim() ?? "";
    if (!h || /^(see also|references|external links|further reading|notes)$/i.test(h)) continue;
    if (body.length >= 60) sections.push({ heading: h, text: body });
  }
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent((page.title ?? resolved).replace(/\s+/g, "_"))}`;
  return { title: page.title ?? resolved, sections, url };
}

/**
 * Generates zero-API-key, zero-LLM structured Markdown notes from a topic name or syllabus list
 * using Wikipedia REST/Query extracts + TextRank sentence extraction.
 */
export async function fetchWikiTopicNotes(rawInput: string): Promise<string | null> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const topics = splitSyllabusTopics(rawInput);
  if (topics.length === 0) return null;

  if (topics.length === 1) {
    const res = await fetchTopicExtract(topics[0]);
    if (!res) return null;
    const body = formatExtractiveNotes(res.sections, 3);
    return body ? `## ${res.title}\n\n${body}\n_Source: [Wikipedia](${res.url})_\n` : null;
  }

  const blocks: string[] = [];
  for (const t of topics) {
    const res = await fetchTopicExtract(t);
    if (!res) continue;
    const overview = res.sections[0]?.text ?? "";
    const bullets = extractKeySentences(overview, 2).map((s) => `- ${s}`).join("\n");
    if (bullets) {
      blocks.push(`### ${res.title}\n\n${bullets}\n\n_Source: [Wikipedia](${res.url})_`);
    }
  }
  return blocks.length > 0 ? blocks.join("\n\n") : null;
}
