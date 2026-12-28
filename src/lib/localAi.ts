"use client";
import { DEFAULT_CHAT_SYSTEM, detectRepetitionLoop, NOTE_AUTHOR_SYSTEM, trimRepetitionTail } from "./aiPrompting";
import { loadLlmRouterConfig } from "./llm-router";
import { extractTopics } from "./localNlp";

function summarizeWithSentences(text: string, maxSentences = 4): string {
  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
  if (sentences.length === 0) return text.slice(0, 240);
  return sentences.slice(0, maxSentences).map((s) => `- ${s}`).join("\n");
}

export type LocalAiMode =
  | "summarize"
  | "short_notes"
  | "qa"
  | "eli5"
  | "quiz"
  | "diagram"
  | "rewrite"
  | "ghost"
  | "warmup";

export type LocalAiTier = "compact" | "high";

const MODE_PROMPTS: Record<Exclude<LocalAiMode, "warmup">, string> = {
  summarize: "Summarize the content clearly into well-structured Markdown bullet points with **bold** key terms.",
  short_notes: "Turn this into clean, revision-ready Markdown study notes with headings, bullets, **bold** terms, and a quick takeaway table if helpful.",
  qa: DEFAULT_CHAT_SYSTEM,
  eli5: "Explain this clearly in intuitive, plain language with a memorable everyday analogy, step-by-step intuition, and an example.",
  quiz: "Write 5 active-recall study questions (numbered list) followed by a `### Answers` section with clear, complete answers.",
  diagram: "Create a complete, accurate Mermaid diagram inside a ```mermaid block (flowchart TD, sequenceDiagram, stateDiagram-v2, or erDiagram). Quote node labels with special characters like `A[\"Label\"]`. Output ONLY the ```mermaid block.",
  rewrite: "Rewrite this text to be clearer, better structured, and easier to study while preserving every important fact. Return ONLY the rewritten text.",
  ghost: "Continue the sentence naturally in 4 to 10 words. Return ONLY the continuation.",
};

export const MODE_SYSTEM_PROMPTS = MODE_PROMPTS;

export function getOllamaTarget(): { baseUrl: string; model: string; numCtx: number } {
  const cfg = loadLlmRouterConfig();
  const baseUrl = (cfg.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const model =
    cfg.strong.provider === "ollama" && cfg.strong.model.trim()
      ? cfg.strong.model.trim()
      : cfg.fast.provider === "ollama" && cfg.fast.model.trim()
        ? cfg.fast.model.trim()
        : "qwen2.5:1.5b";
  return { baseUrl, model, numCtx: cfg.ollamaNumCtx ?? 8192 };
}

export async function testOllamaConnection(
  customUrl?: string
): Promise<{ ok: boolean; models: string[]; error?: string }> {
  const baseUrl = (customUrl || getOllamaTarget().baseUrl).replace(/\/+$/, "");
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { ok: false, models: [], error: `HTTP ${res.status}` };
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const models = (data.models ?? []).map((m) => m.name || "").filter(Boolean);
    return { ok: true, models };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not reach Ollama";
    const corsHint =
      typeof window !== "undefined" && window.location.protocol === "https:" && /fetch|network/i.test(msg)
        ? "Ensure Ollama is running and OLLAMA_ORIGINS allows this site."
        : msg;
    return { ok: false, models: [], error: corsHint };
  }
}

export async function streamLocalAi(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  opts: {
    signal?: AbortSignal;
    onChunk?: (full: string) => void;
    onProgress?: (pct: number, status?: string) => void;
    numCtx?: number;
    temperature?: number;
  } = {}
): Promise<string> {
  const { baseUrl, model, numCtx } = getOllamaTarget();
  opts.onProgress?.(15, `Connecting to Ollama (${model})…`);

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model,
      stream: true,
      keep_alive: "10m",
      options: {
        num_ctx: opts.numCtx ?? numCtx,
        temperature: opts.temperature ?? 0.5,
        top_p: 0.9,
        repeat_penalty: 1.18,
        repeat_last_n: 128,
        num_predict: 2048,
      },
      messages,
    }),
  });

  if (!res.ok) {
    throw new Error(`Ollama HTTP ${res.status}`);
  }
  if (!res.body) {
    const data = (await res.json()) as { message?: { content?: string } };
    const out = (data.message?.content ?? "").trim();
    if (out) opts.onChunk?.(out);
    opts.onProgress?.(100, "Done");
    return out;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let full = "";
  while (true) {
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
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
        const piece = parsed.message?.content;
        if (piece) {
          full += piece;
          if (full.length > 180 && detectRepetitionLoop(full)) {
            await reader.cancel().catch(() => undefined);
            const cleaned = trimRepetitionTail(full);
            opts.onChunk?.(cleaned);
            opts.onProgress?.(100, "Stopped repetition loop");
            return cleaned;
          }
          opts.onChunk?.(full);
        }
        if (parsed.done) {
          opts.onProgress?.(100, "Done");
          return full.trim();
        }
      } catch {
        /* ignore partial NDJSON chunk */
      }
    }
  }
  opts.onProgress?.(100, "Done");
  return full.trim();
}

export async function runLocalAi(
  text: string,
  mode: LocalAiMode = "summarize",
  onProgress?: (pct: number, status?: string) => void,
  opts: { system?: string; signal?: AbortSignal; onChunk?: (full: string) => void; numCtx?: number } = {}
): Promise<string> {
  if (mode === "warmup") {
    const check = await testOllamaConnection();
    onProgress?.(100, check.ok ? "Ollama connected" : "Ollama offline");
    return check.ok ? "Ollama ready" : "Ollama offline";
  }

  const clean = text.trim();
  if (!clean) return "";

  const systemContent = opts.system?.trim() || MODE_PROMPTS[mode] || NOTE_AUTHOR_SYSTEM;
  try {
    const out = await streamLocalAi(
      [
        { role: "system", content: systemContent },
        { role: "user", content: clean },
      ],
      {
        signal: opts.signal,
        onChunk: opts.onChunk,
        onProgress,
        numCtx: opts.numCtx,
      }
    );
    if (out) return out;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    /* fall through to instant local NLP */
  }

  onProgress?.(100, "Local NLP summary");
  if (mode === "ghost") return "";
  if (mode === "diagram") {
    const topics = extractTopics(clean, 4);
    if (topics.length >= 2) {
      return `\`\`\`mermaid\ngraph TD\n${topics.map((t, i) => `  N${i}["${t.replace(/"/g, "'")}"]`).join("\n")}\n${topics.slice(0, -1).map((_, i) => `  N${i} --> N${i + 1}`).join("\n")}\n\`\`\``;
    }
  }
  return summarizeWithSentences(clean, mode === "short_notes" ? 5 : 4);
}

export function summarizeWithLocalAi(
  text: string,
  onProgress?: (pct: number, status?: string) => void
): Promise<string> {
  return runLocalAi(text, "summarize", onProgress);
}

export async function suggestGhostCompletion(contextBefore: string): Promise<string> {
  const snippet = contextBefore.trim().slice(-320);
  if (snippet.length < 16) return "";
  try {
    const { baseUrl, model } = getOllamaTarget();
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(3500),
      body: JSON.stringify({
        model,
        stream: false,
        options: { num_predict: 24, temperature: 0.2 },
        messages: [
          { role: "system", content: MODE_PROMPTS.ghost },
          { role: "user", content: snippet },
        ],
      }),
    });
    if (!res.ok) return "";
    const data = (await res.json()) as { message?: { content?: string } };
    return (data.message?.content ?? "").split("\n")[0]?.trim() ?? "";
  } catch {
    return "";
  }
}
