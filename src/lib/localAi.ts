"use client";
import { loadLlmRouterConfig } from "./llm-router";
import { extractTopics } from "./localNlp";

function summarizeWithSentences(text: string, maxSentences = 3): string {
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
  summarize: "Summarize this concisely into crisp bullet points for quick revision.",
  short_notes: "Turn this into clean Markdown short study notes with key headings and bullets.",
  qa: "Answer the question clearly and accurately in clean Markdown.",
  eli5: "Explain this in simple, intuitive language with an everyday analogy.",
  quiz: "Write 3 concise active-recall quiz questions with answers based on this text.",
  diagram: "Create a concise Mermaid flowchart (```mermaid graph TD ... ```) representing this text.",
  rewrite: "Rewrite this text to be clearer, tighter, and easier to study. Return ONLY the rewritten text.",
  ghost: "Continue the sentence naturally in 4 to 10 words. Return ONLY the continuation.",
};

function getOllamaTarget(): { baseUrl: string; model: string } {
  const cfg = loadLlmRouterConfig();
  const baseUrl = (cfg.ollamaUrl || "http://localhost:11434").replace(/\/+$/, "");
  const model =
    cfg.strong.provider === "ollama" && cfg.strong.model.trim()
      ? cfg.strong.model.trim()
      : cfg.fast.provider === "ollama" && cfg.fast.model.trim()
        ? cfg.fast.model.trim()
        : "qwen2.5:1.5b";
  return { baseUrl, model };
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

export async function runLocalAi(
  text: string,
  mode: LocalAiMode = "summarize",
  onProgress?: (pct: number, status?: string) => void
): Promise<string> {
  if (mode === "warmup") {
    const check = await testOllamaConnection();
    onProgress?.(100, check.ok ? "Ollama connected" : "Ollama offline");
    return check.ok ? "Ollama ready" : "Ollama offline";
  }

  const clean = text.trim();
  if (!clean) return "";

  const { baseUrl, model } = getOllamaTarget();
  onProgress?.(20, `Asking Ollama (${model})…`);

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: "5m",
        options: { num_ctx: 4096, temperature: 0.3 },
        messages: [
          {
            role: "system",
            content: `You are StudyQuest's local study assistant. ${MODE_PROMPTS[mode]}`,
          },
          { role: "user", content: clean.slice(0, 6000) },
        ],
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { message?: { content?: string } };
      const out = data.message?.content?.trim();
      if (out) {
        onProgress?.(100, "Done");
        return out;
      }
    }
  } catch {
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
  return summarizeWithSentences(clean, mode === "short_notes" ? 5 : 3);
}

export function summarizeWithLocalAi(
  text: string,
  onProgress?: (pct: number, status?: string) => void
): Promise<string> {
  return runLocalAi(text, "summarize", onProgress);
}

export async function suggestGhostCompletion(contextBefore: string): Promise<string> {
  const snippet = contextBefore.trim().slice(-240);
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
        options: { num_predict: 20, temperature: 0.2 },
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
