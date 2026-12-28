"use client";
import { db } from "@/core/db";
import { getCachedAiProvider, getCachedPuterModel } from "@/core/settings";
import {
  buildContextualPrompt,
  DEFAULT_CHAT_SYSTEM,
  formatSourceReferences,
  selectActiveMessages,
  type AiContextMode,
  type ChatTurn,
  type PromptNoteHit,
  type PromptWikiRef,
} from "@/lib/aiPrompting";
import { loadLlmRouterConfig } from "@/lib/llm-router";
import { runLocalAi, streamLocalAi, testOllamaConnection, type LocalAiMode } from "@/lib/localAi";
import { extractTopics, generateLocalStudyQuestion } from "@/lib/localNlp";
import { solveNaturalMathPrompt } from "@/lib/mathSolver";
import { searchNotesContext } from "@/lib/notesRag";
import { getPuterStatus, streamPuterChat } from "@/lib/puterAi";
import { fetchWikiContext } from "@/lib/wikiContext";

export type { AiContextMode } from "@/lib/aiPrompting";

export class AiError extends Error {
  constructor(public code: "failed" | "offline", message: string) {
    super(message);
  }
}

export interface StreamAiOptions {
  system?: string;
  signal?: AbortSignal;
  onChunk?: (full: string) => void;
  onProgress?: (pct: number, status?: string) => void;
  /** Default "open": full LLM knowledge with no forced RAG or Wikipedia injection. */
  contextMode?: AiContextMode;
  /** When true, appends **From your notes:** / **Reference:** links to the output. Default false. */
  includeRefs?: boolean;
  /** Optional explicit note text (e.g. current note being edited). */
  currentNote?: string;
  /** Only intercept math prompts symbolically when explicitly opted in. Default false. */
  allowMathShortcut?: boolean;
  numCtx?: number;
  temperature?: number;
}

const COUNTER = "sq-ai-usage";
let lastAiEngine = "";

/** Returns the engine identifier used by the most recent streamAI/askAI call (e.g. "puter:gpt-4o-mini"). */
export function getLastAiEngine(): string {
  return lastAiEngine;
}

export function aiUsage(): { calls: number; chars: number } {
  try {
    return JSON.parse(localStorage.getItem(COUNTER) ?? '{"calls":0,"chars":0}') as { calls: number; chars: number };
  } catch {
    return { calls: 0, chars: 0 };
  }
}

function pickMode(prompt: string, system?: string): LocalAiMode {
  const combined = `${system ?? ""} ${prompt}`.toLowerCase();
  if (/\b(mermaid|diagram|flowchart|sequence diagram|er diagram|mindmap)\b/.test(combined)) return "diagram";
  if (/\b(short notes|revision notes|cheat sheet)\b/.test(combined)) return "short_notes";
  if (/\b(rewrite|rephrase|sharper)\b/.test(combined)) return "rewrite";
  if (/\b(eli5|like i'm five|simple|analogy|easy language|easy words|plain english|beginner)\b/.test(combined)) return "eli5";
  if (/\b(quiz|question|test me)\b/.test(combined)) return "quiz";
  return "qa";
}

async function resolveCloudProvider(): Promise<{ provider: "local" | "puter"; model: string }> {
  try {
    const row = await db.settings.get("main");
    return {
      provider: row?.aiProvider ?? getCachedAiProvider(),
      model: row?.puterModel ?? getCachedPuterModel(),
    };
  } catch {
    return { provider: getCachedAiProvider(), model: getCachedPuterModel() };
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException ? err.name === "AbortError" : err instanceof Error && err.name === "AbortError";
}

async function readTextStream(
  res: Response,
  onChunk?: (full: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!res.body) {
    const text = await res.text();
    if (text.trim()) onChunk?.(text);
    return text.trim();
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  while (true) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    if (full) onChunk?.(full);
  }
  return full.trim();
}

async function tryOllama(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  opts: StreamAiOptions
): Promise<string | null> {
  const check = await testOllamaConnection();
  if (!check.ok) return null;
  try {
    const out = await streamLocalAi(messages, {
      signal: opts.signal,
      onChunk: opts.onChunk,
      onProgress: opts.onProgress,
      numCtx: opts.numCtx,
      temperature: opts.temperature,
    });
    return out.trim() ? out : null;
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn("[StudyQuest AI] Native Ollama stream failed:", err);
    return null;
  }
}

async function tryPuter(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  model: string,
  opts: StreamAiOptions
): Promise<string | null> {
  if (typeof navigator === "undefined" || !navigator.onLine) return null;
  try {
    const status = await getPuterStatus();
    if (!status.signedIn) return null;
    const out = await streamPuterChat(messages, {
      model,
      signal: opts.signal,
      onChunk: opts.onChunk,
      temperature: opts.temperature,
    });
    return out.trim() ? out : null;
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn("[StudyQuest AI] Puter Cloud AI unavailable:", err);
    return null;
  }
}

async function tryServerApi(
  messages: ChatTurn[],
  system: string,
  opts: StreamAiOptions
): Promise<string | null> {
  if (typeof navigator === "undefined" || !navigator.onLine) return null;
  try {
    const apiRes = await fetch("/api/ai/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages,
        system,
        provider: "nvidia",
        model: "deepseek-ai/deepseek-v4-flash-0731",
      }),
      signal: opts.signal,
    });
    if (!apiRes.ok) return null;
    const out = await readTextStream(apiRes, opts.onChunk, opts.signal);
    return out.trim() ? out : null;
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn("[StudyQuest AI] Server /api/ai/chat fallback unavailable:", err);
    return null;
  }
}

async function tryByokCloud(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  opts: StreamAiOptions
): Promise<string | null> {
  if (typeof navigator === "undefined" || !navigator.onLine) return null;
  const cfg = loadLlmRouterConfig();
  const candidates = [cfg.strong, cfg.fast].filter(
    (s) => s.provider === "google" || s.provider === "openrouter" || s.provider === "groq"
  );
  for (const slot of candidates) {
    try {
      if (slot.provider === "google" && cfg.keys.google.trim()) {
        const systemParts = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
        const contents = messages
          .filter((m) => m.role !== "system")
          .map((m) => ({
            role: m.role === "assistant" ? "model" : "user",
            parts: [{ text: m.content }],
          }));
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(slot.model || "gemini-2.5-flash")}:generateContent?key=${encodeURIComponent(cfg.keys.google.trim())}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: opts.signal,
          body: JSON.stringify({
            ...(systemParts ? { systemInstruction: { parts: [{ text: systemParts }] } } : {}),
            contents,
            generationConfig: { temperature: opts.temperature ?? 0.4 },
          }),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
        if (out) {
          opts.onChunk?.(out);
          return out;
        }
      }

      if (slot.provider === "openrouter" || slot.provider === "groq") {
        const apiKey = slot.provider === "openrouter" ? cfg.keys.openrouter.trim() : cfg.keys.groq.trim();
        if (!apiKey) continue;
        const endpoint =
          slot.provider === "openrouter"
            ? "https://openrouter.ai/api/v1/chat/completions"
            : "https://api.groq.com/openai/v1/chat/completions";
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
          signal: opts.signal,
          body: JSON.stringify({
            model: slot.model,
            temperature: opts.temperature ?? 0.4,
            stream: true,
            messages,
          }),
        });
        if (!res.ok || !res.body) continue;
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
            if (!trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (payload === "[DONE]") break;
            try {
              const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
              const chunk = parsed.choices?.[0]?.delta?.content;
              if (chunk) {
                full += chunk;
                opts.onChunk?.(full);
              }
            } catch {
              /* ignore partial SSE line */
            }
          }
        }
        if (full.trim()) return full.trim();
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
    }
  }
  return null;
}

async function runUnifiedCompletion(
  rawMessages: ChatTurn[],
  opts: StreamAiOptions
): Promise<string> {
  const activeMessages = selectActiveMessages(rawMessages, 24);
  const lastUser = [...activeMessages].reverse().find((m) => m.role === "user")?.content.trim() ?? "";
  if (!lastUser) {
    return "Share a topic, excerpt, or question and StudyQuest AI will respond.";
  }

  // Optional symbolic math shortcut (disabled by default so full LLM answers aren't hijacked)
  if (opts.allowMathShortcut) {
    const mathReply = await solveNaturalMathPrompt(lastUser);
    if (mathReply) return mathReply;
  }

  const contextMode: AiContextMode = opts.contextMode ?? "open";
  const includeRefs = Boolean(opts.includeRefs);

  // Only perform RAG / Wikipedia lookup when the caller explicitly requests note grounding
  let noteHits: PromptNoteHit[] = [];
  let wiki: PromptWikiRef | null = null;
  if (contextMode !== "open") {
    noteHits = await searchNotesContext(lastUser, 4).catch(() => []);
    if (contextMode === "notes" && noteHits.length === 0) {
      wiki = await fetchWikiContext(lastUser).catch(() => null);
    }
  }

  const contextualLastUser = buildContextualPrompt(lastUser, {
    mode: contextMode,
    noteHits,
    wiki,
    currentNote: opts.currentNote,
  });

  const lastUserIdx = activeMessages.map((m) => m.role).lastIndexOf("user");
  const preparedTurns: ChatTurn[] = activeMessages.map((m, idx) =>
    idx === lastUserIdx ? { role: "user", content: contextualLastUser } : m
  );

  const systemPrompt = opts.system?.trim() || DEFAULT_CHAT_SYSTEM;
  const fullMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    ...preparedTurns,
  ];

  const refs = formatSourceReferences(noteHits, wiki, includeRefs);
  const { provider, model } = await resolveCloudProvider();

  // Preferred provider order: respects user's Settings choice, falls through seamlessly
  const attemptOrder: Array<{ label: string; run: () => Promise<string | null> }> =
    provider === "local"
      ? [
          { label: `ollama:${loadLlmRouterConfig().strong.model || "local"}`, run: () => tryOllama(fullMessages, opts) },
          { label: `puter:${model}`, run: () => tryPuter(fullMessages, model, opts) },
          { label: "nvidia:deepseek-v4-flash", run: () => tryServerApi(preparedTurns, systemPrompt, opts) },
          { label: "byok-cloud", run: () => tryByokCloud(fullMessages, opts) },
        ]
      : [
          { label: `puter:${model}`, run: () => tryPuter(fullMessages, model, opts) },
          { label: "nvidia:deepseek-v4-flash", run: () => tryServerApi(preparedTurns, systemPrompt, opts) },
          { label: `ollama:${loadLlmRouterConfig().strong.model || "local"}`, run: () => tryOllama(fullMessages, opts) },
          { label: "byok-cloud", run: () => tryByokCloud(fullMessages, opts) },
        ];

  for (const attempt of attemptOrder) {
    const out = await attempt.run();
    if (out) {
      lastAiEngine = attempt.label;
      return `${out}${refs}`;
    }
  }

  // Offline / no-provider graceful fallback
  const mode = pickMode(lastUser, systemPrompt);
  try {
    const fallbackOut = await runLocalAi(contextualLastUser, mode, opts.onProgress, {
      system: systemPrompt,
      signal: opts.signal,
      onChunk: opts.onChunk,
      numCtx: opts.numCtx,
    });
    if (fallbackOut.trim()) {
      lastAiEngine = "offline-nlp";
      return `${fallbackOut}${refs}`;
    }
  } catch (err) {
    if (isAbortError(err)) throw err;
    console.warn("[StudyQuest AI] Local NLP fallback failed:", err);
  }
  lastAiEngine = "offline-fallback";

  const topics = extractTopics(lastUser, 4);
  if (noteHits.length) {
    const lines = noteHits.map((h) => `**From _${h.title}_:** ${h.excerpt}`).join("\n\n");
    return `Here is what your notes say:\n\n${lines}`;
  }
  const question = generateLocalStudyQuestion(topics[0] ?? "this topic", lastUser);
  return topics.length
    ? `**Key concepts detected:** ${topics.join(", ")}\n\n- Connect an AI engine in **Settings → AI** (Puter Cloud or Native Ollama) for full unrestricted responses and diagrams.\n- **Quick check:** ${question}`
    : `**Offline Study Assistant:** Connect Puter Cloud or Native Ollama in **Settings → AI** for full responses.\n\n**Quick check:** ${question}`;
}

/** Runs the full StudyQuest AI provider chain with multi-turn history and streaming. */
export async function streamAI(
  messages: ChatTurn[],
  opts: StreamAiOptions = {}
): Promise<string> {
  if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    opts.onChunk?.("Thinking...");
    const full = await runUnifiedCompletion(messages, opts);
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    opts.onChunk?.(full);
    try {
      const u = aiUsage();
      localStorage.setItem(COUNTER, JSON.stringify({ calls: u.calls + 1, chars: u.chars + full.length }));
    } catch {
      /* ignore */
    }
    return full;
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new AiError("failed", err instanceof Error ? err.message : "AI request failed.");
  }
}

export const askAI = (
  prompt: string,
  system?: string,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  extra?: Omit<StreamAiOptions, "system" | "onProgress" | "signal">
): Promise<string> =>
  streamAI([{ role: "user", content: prompt }], { system, onProgress, signal, ...extra });
