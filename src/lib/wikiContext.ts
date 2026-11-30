"use client";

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
