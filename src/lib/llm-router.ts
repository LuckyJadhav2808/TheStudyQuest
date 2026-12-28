"use client";
import { streamAI } from "@/lib/aiClient";
import { getPuterStatus, streamPuterChat } from "@/lib/puterAi";
import type { ByokProvider, LlmRouterConfig, ModelSlotConfig } from "@/types/tutor";

const STORAGE_KEY = "sq-tutor-llm-config-v1";

export const DEFAULT_LLM_ROUTER_CONFIG: LlmRouterConfig = {
  strong: { provider: "studyquest", model: "gemini-2.5-flash" },
  fast: { provider: "studyquest", model: "gemini-2.5-flash-lite" },
  embedding: { provider: "ollama", model: "nomic-embed-text" },
  fallback: { provider: "studyquest", model: "default" },
  keys: {
    google: "",
    openrouter: "",
    groq: "",
  },
  ollamaUrl: "http://localhost:11434",
  ollamaNumCtx: 8192,
};

export function loadLlmRouterConfig(): LlmRouterConfig {
  if (typeof window === "undefined") return DEFAULT_LLM_ROUTER_CONFIG;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LLM_ROUTER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<LlmRouterConfig>;
    return {
      ...DEFAULT_LLM_ROUTER_CONFIG,
      ...parsed,
      keys: {
        ...DEFAULT_LLM_ROUTER_CONFIG.keys,
        ...(parsed.keys ?? {}),
      },
    };
  } catch {
    return DEFAULT_LLM_ROUTER_CONFIG;
  }
}

export function saveLlmRouterConfig(cfg: LlmRouterConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore quota errors */
  }
}

export class HttpStatusError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const COOLDOWN_MS = 60_000;
const providerCooldowns = new Map<string, number>();

function slotKey(slot: ModelSlotConfig): string {
  return `${slot.provider}:${slot.model}`;
}

export function isSlotCoolingDown(slot: ModelSlotConfig): boolean {
  const until = providerCooldowns.get(slotKey(slot));
  if (!until) return false;
  if (Date.now() >= until) {
    providerCooldowns.delete(slotKey(slot));
    return false;
  }
  return true;
}

function markSlotCooldown(slot: ModelSlotConfig): void {
  providerCooldowns.set(slotKey(slot), Date.now() + COOLDOWN_MS);
}

function combineSignals(a?: AbortSignal, b?: AbortSignal): AbortSignal | undefined {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal !== "undefined" && "any" in AbortSignal) {
    return (AbortSignal as unknown as { any: (signals: AbortSignal[]) => AbortSignal }).any([a, b]);
  }
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (a.aborted || b.aborted) ctrl.abort();
  else {
    a.addEventListener("abort", abort, { once: true });
    b.addEventListener("abort", abort, { once: true });
  }
  return ctrl.signal;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException ? err.name === "AbortError" : err instanceof Error && err.name === "AbortError";
}

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 502 || status === 504;
}

export function extractJsonBlock<T>(text: string): T | null {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstObj = candidate.indexOf("{");
    const lastObj = candidate.lastIndexOf("}");
    const firstArr = candidate.indexOf("[");
    const lastArr = candidate.lastIndexOf("]");
    const start =
      firstArr !== -1 && (firstObj === -1 || firstArr < firstObj) ? firstArr : firstObj;
    const end =
      start === firstArr && lastArr > firstArr ? lastArr : lastObj;
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function readOllamaNdjson(
  res: Response,
  onToken: (partial: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let full = "";
  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as { message?: { content?: string }; done?: boolean };
        const chunk = parsed.message?.content;
        if (chunk) {
          full += chunk;
          onToken(full);
        }
        if (parsed.done) return full;
      } catch {
        /* ignore partial NDJSON lines */
      }
    }
  }
  return full;
}

async function readOpenAiSse(
  res: Response,
  onToken: (partial: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let full = "";
  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return full;
      try {
        const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
        const chunk = parsed.choices?.[0]?.delta?.content;
        if (chunk) {
          full += chunk;
          onToken(full);
        }
      } catch {
        /* ignore partial SSE frames */
      }
    }
  }
  return full;
}

async function callProvider(
  slot: ModelSlotConfig,
  cfg: LlmRouterConfig,
  prompt: string,
  system: string,
  jsonMode: boolean,
  onToken?: (partial: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const provider: ByokProvider = slot.provider;
  if (provider === "studyquest") {
    // Try server /api/ai/chat (NVIDIA NIM deepseek-ai/deepseek-v4-flash-0731 fallback) first, streaming text chunks
    try {
      const apiRes = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: prompt }],
          system,
          provider: "nvidia",
          model: "deepseek-ai/deepseek-v4-flash-0731",
        }),
        signal,
      });
      if (apiRes.ok) {
        if (onToken && apiRes.body) {
          const reader = apiRes.body.getReader();
          const decoder = new TextDecoder();
          let full = "";
          while (true) {
            if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
            const { done, value } = await reader.read();
            if (done) break;
            full += decoder.decode(value, { stream: true });
            onToken(full);
          }
          if (full.trim()) return full;
        } else {
          const txt = await apiRes.text();
          onToken?.(txt);
          if (txt.trim()) return txt;
        }
      }
    } catch (err) {
      if (isAbortError(err) && signal?.aborted) throw err;
      /* fall back to StudyQuest local/Puter AI */
    }
    const out = await streamAI([{ role: "user", content: prompt }], {
      system,
      signal,
      onChunk: onToken,
      contextMode: "open",
      includeRefs: false,
    });
    return out;
  }

  if (provider === "puter") {
    const status = await getPuterStatus();
    if (!status.signedIn) {
      throw new HttpStatusError(401, "Puter Cloud AI not signed in");
    }
    const out = await streamPuterChat(
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      { model: slot.model || "gemini-2.5-flash", signal, onChunk: onToken }
    );
    return out;
  }

  if (provider === "google") {
    const apiKey = cfg.keys.google.trim();
    if (!apiKey) {
      return streamAI([{ role: "user", content: prompt }], {
        system,
        signal,
        onChunk: onToken,
        contextMode: "open",
        includeRefs: false,
      });
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          ...(jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });
    if (!res.ok) throw new HttpStatusError(res.status, `Google AI Studio HTTP ${res.status}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    onToken?.(out);
    return out;
  }

  if (provider === "openrouter" || provider === "groq") {
    const apiKey = provider === "openrouter" ? cfg.keys.openrouter.trim() : cfg.keys.groq.trim();
    if (!apiKey) {
      return streamAI([{ role: "user", content: prompt }], {
        system,
        signal,
        onChunk: onToken,
        contextMode: "open",
        includeRefs: false,
      });
    }
    const endpoint =
      provider === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.groq.com/openai/v1/chat/completions";
    const wantsStream = Boolean(onToken && !jsonMode);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      signal,
      body: JSON.stringify({
        model: slot.model,
        temperature: 0.3,
        stream: wantsStream,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    if (!res.ok) throw new HttpStatusError(res.status, `${provider} HTTP ${res.status}`);
    if (wantsStream && res.headers.get("content-type")?.includes("text/event-stream")) {
      return readOpenAiSse(res, onToken!, signal);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const out = data.choices?.[0]?.message?.content ?? "";
    onToken?.(out);
    return out;
  }

  // Ollama local server (supports NDJSON streaming, configurable num_ctx, and 10m keep_alive)
  const base = (cfg.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const wantsStream = Boolean(onToken && !jsonMode);
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      model: slot.model || "qwen2.5:1.5b",
      stream: wantsStream,
      keep_alive: "10m",
      options: {
        num_ctx: cfg.ollamaNumCtx ?? 8192,
        temperature: jsonMode ? 0.2 : 0.5,
        top_p: 0.9,
        repeat_penalty: 1.18,
        repeat_last_n: 128,
        num_predict: 2048,
      },
      ...(jsonMode ? { format: "json" } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new HttpStatusError(res.status, `Ollama HTTP ${res.status}`);
  if (wantsStream) {
    return readOllamaNdjson(res, onToken!, signal);
  }
  const data = (await res.json()) as { message?: { content?: string } };
  const out = data.message?.content ?? "";
  onToken?.(out);
  return out;
}

export async function routeCompletion(opts: {
  tier: "strong" | "fast";
  prompt: string;
  system: string;
  jsonMode?: boolean;
  config?: LlmRouterConfig;
  onToken?: (partial: string) => void;
  signal?: AbortSignal;
}): Promise<{ text: string; providerUsed: string }> {
  const cfg = opts.config ?? loadLlmRouterConfig();
  const primary = opts.tier === "strong" ? cfg.strong : cfg.fast;

  if (isSlotCoolingDown(primary) && primary.provider !== cfg.fallback.provider) {
    const text = await callProvider(cfg.fallback, cfg, opts.prompt, opts.system, Boolean(opts.jsonMode), opts.onToken, opts.signal);
    return { text, providerUsed: `fallback:${cfg.fallback.provider}` };
  }

  try {
    const text = await callProvider(primary, cfg, opts.prompt, opts.system, Boolean(opts.jsonMode), opts.onToken, opts.signal);
    return { text, providerUsed: `${primary.provider}:${primary.model}` };
  } catch (err) {
    if (isAbortError(err) && opts.signal?.aborted) throw err;
    if (err instanceof HttpStatusError && isRetryableStatus(err.status)) {
      markSlotCooldown(primary);
    }
    const shouldFallback =
      (err instanceof HttpStatusError && isRetryableStatus(err.status)) ||
      primary.provider !== "studyquest";
    if (!shouldFallback) throw err;
    const text = await callProvider(cfg.fallback, cfg, opts.prompt, opts.system, Boolean(opts.jsonMode), opts.onToken, opts.signal);
    return { text, providerUsed: `fallback:${cfg.fallback.provider}` };
  }
}

export async function routeJson<T>(opts: {
  tier: "strong" | "fast";
  prompt: string;
  system: string;
  config?: LlmRouterConfig;
  signal?: AbortSignal;
  validate?: (val: unknown) => val is T;
  schemaHint?: string;
}): Promise<{ data: T | null; raw: string; providerUsed: string }> {
  const { text, providerUsed } = await routeCompletion({ ...opts, jsonMode: true });
  const parsed = extractJsonBlock<unknown>(text);
  const valid = parsed !== null && (!opts.validate || opts.validate(parsed));
  if (valid) {
    return { data: parsed as T, raw: text, providerUsed };
  }

  // 1-shot fast repair pass before falling back
  if (!opts.signal?.aborted && text.trim().length > 0) {
    try {
      const repairPrompt = `Fix ONLY the JSON syntax and structure so it is strictly valid JSON${
        opts.schemaHint ? ` matching:\n${opts.schemaHint}` : ""
      }.\nReturn ONLY valid JSON.\n\nMalformed output:\n${text.slice(0, 2600)}`;
      const repaired = await routeCompletion({
        tier: "fast",
        system: "You are a strict JSON repair utility. Output valid JSON only.",
        prompt: repairPrompt,
        jsonMode: true,
        config: opts.config,
        signal: opts.signal,
      });
      const repairedParsed = extractJsonBlock<unknown>(repaired.text);
      const repairedValid = repairedParsed !== null && (!opts.validate || opts.validate(repairedParsed));
      if (repairedValid) {
        return { data: repairedParsed as T, raw: repaired.text, providerUsed: `${repaired.providerUsed}+repaired` };
      }
    } catch {
      /* ignore repair failure and return null */
    }
  }

  return { data: null, raw: text, providerUsed };
}

/** Optional client-side embedding via Google or Ollama; returns undefined when offline/unconfigured (falls back to 128-dim local hashing). */
export async function computeRemoteEmbedding(
  text: string,
  config?: LlmRouterConfig
): Promise<number[] | undefined> {
  const cfg = config ?? loadLlmRouterConfig();
  const slot = cfg.embedding;
  try {
    if (slot.provider === "google" && cfg.keys.google.trim()) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model || "gemini-embedding-001")}:embedContent?key=${encodeURIComponent(cfg.keys.google.trim())}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: { parts: [{ text: text.slice(0, 2000) }] } }),
      });
      if (!res.ok) return undefined;
      const data = (await res.json()) as { embedding?: { values?: number[] } };
      return data.embedding?.values;
    }
    if (slot.provider === "ollama") {
      const base = (cfg.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
      const res = await fetch(`${base}/api/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: slot.model || "nomic-embed-text", prompt: text.slice(0, 2000) }),
      });
      if (!res.ok) return undefined;
      const data = (await res.json()) as { embedding?: number[] };
      return data.embedding;
    }
  } catch {
    return undefined;
  }
  return undefined;
}
