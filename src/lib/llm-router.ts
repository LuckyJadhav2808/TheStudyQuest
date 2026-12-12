"use client";
import { askAI } from "@/lib/aiClient";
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

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 503 || status === 502;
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

async function callProvider(
  slot: ModelSlotConfig,
  cfg: LlmRouterConfig,
  prompt: string,
  system: string,
  jsonMode: boolean
): Promise<string> {
  const provider: ByokProvider = slot.provider;
  if (provider === "studyquest") {
    // Try server /api/ai/chat first if configured in env, otherwise fall back to askAI with a hard timeout race
    try {
      const apiRes = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: prompt }],
          system,
          provider: "google",
          model: "gemini-2.5-flash",
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (apiRes.ok) {
        return await apiRes.text();
      }
    } catch {
      /* fall back to StudyQuest local/Puter AI */
    }
    const timeoutMs = 6000;
    return Promise.race([
      askAI(prompt, system, undefined, AbortSignal.timeout(timeoutMs)),
      new Promise<string>((_, reject) =>
        setTimeout(() => reject(new HttpStatusError(504, "StudyQuest local AI timed out")), timeoutMs)
      ),
    ]);
  }

  if (provider === "puter") {
    const status = await getPuterStatus();
    if (!status.signedIn) {
      throw new HttpStatusError(401, "Puter Cloud AI not signed in");
    }
    return streamPuterChat(
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      { model: slot.model || "gemini-2.5-flash" }
    );
  }

  if (provider === "google") {
    const apiKey = cfg.keys.google.trim();
    if (!apiKey) return askAI(prompt, system);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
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
    return data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  }

  if (provider === "openrouter" || provider === "groq") {
    const apiKey = provider === "openrouter" ? cfg.keys.openrouter.trim() : cfg.keys.groq.trim();
    if (!apiKey) return askAI(prompt, system);
    const endpoint =
      provider === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.groq.com/openai/v1/chat/completions";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: slot.model,
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    if (!res.ok) throw new HttpStatusError(res.status, `${provider} HTTP ${res.status}`);
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? "";
  }

  // Ollama local server
  const base = (cfg.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: slot.model || "llama3.2",
      stream: false,
      ...(jsonMode ? { format: "json" } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new HttpStatusError(res.status, `Ollama HTTP ${res.status}`);
  const data = (await res.json()) as { message?: { content?: string } };
  return data.message?.content ?? "";
}

export async function routeCompletion(opts: {
  tier: "strong" | "fast";
  prompt: string;
  system: string;
  jsonMode?: boolean;
  config?: LlmRouterConfig;
}): Promise<{ text: string; providerUsed: string }> {
  const cfg = opts.config ?? loadLlmRouterConfig();
  const primary = opts.tier === "strong" ? cfg.strong : cfg.fast;
  try {
    const text = await callProvider(primary, cfg, opts.prompt, opts.system, Boolean(opts.jsonMode));
    return { text, providerUsed: `${primary.provider}:${primary.model}` };
  } catch (err) {
    const shouldFallback =
      (err instanceof HttpStatusError && isRetryableStatus(err.status)) ||
      primary.provider !== "studyquest";
    if (!shouldFallback) throw err;
    const text = await callProvider(cfg.fallback, cfg, opts.prompt, opts.system, Boolean(opts.jsonMode));
    return { text, providerUsed: `fallback:${cfg.fallback.provider}` };
  }
}

export async function routeJson<T>(opts: {
  tier: "strong" | "fast";
  prompt: string;
  system: string;
  config?: LlmRouterConfig;
}): Promise<{ data: T | null; raw: string; providerUsed: string }> {
  const { text, providerUsed } = await routeCompletion({ ...opts, jsonMode: true });
  return {
    data: extractJsonBlock<T>(text),
    raw: text,
    providerUsed,
  };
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
