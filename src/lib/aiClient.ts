"use client";
import { db } from "@/core/db";
import { getCachedAiProvider, getCachedPuterModel } from "@/core/settings";
import { runLocalAi, testOllamaConnection, type LocalAiMode } from "@/lib/localAi";
import { getPuterStatus, streamPuterChat } from "@/lib/puterAi";
import { extractTopics, generateLocalStudyQuestion } from "@/lib/localNlp";
import { solveNaturalMathPrompt } from "@/lib/mathSolver";
import { searchNotesContext } from "@/lib/notesRag";
import { fetchWikiContext } from "@/lib/wikiContext";

export class AiError extends Error {
  constructor(public code: "failed" | "offline", message: string) {
    super(message);
  }
}

const COUNTER = "sq-ai-usage";
export function aiUsage(): { calls: number; chars: number } {
  try {
    return JSON.parse(localStorage.getItem(COUNTER) ?? '{"calls":0,"chars":0}') as { calls: number; chars: number };
  } catch {
    return { calls: 0, chars: 0 };
  }
}

function pickMode(prompt: string, system?: string): LocalAiMode {
  const combined = `${system ?? ""} ${prompt}`.toLowerCase();
  if (/\b(mermaid|diagram|flowchart)\b/.test(combined)) return "diagram";
  if (/\b(short notes|revision notes|cheat sheet)\b/.test(combined)) return "short_notes";
  if (/\b(rewrite|rephrase|sharper)\b/.test(combined)) return "rewrite";
  if (/\b(eli5|like i'm five|simple|analogy|easy language|easy words|plain english|beginner|what is|what are|explain)\b/.test(combined)) return "eli5";
  if (/\b(quiz|question|test me)\b/.test(combined)) return "quiz";
  if (prompt.trim().length >= 160 && !prompt.trim().endsWith("?")) return "summarize";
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

async function buildTransformerReply(
  prompt: string,
  system?: string,
  onProgress?: (pct: number, status?: string) => void,
  onChunk?: (full: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const clean = prompt.trim();
  if (!clean) return "Share a topic, excerpt, or question and the local transformer will analyse it.";

  // 1. Offline symbolic math / calculus solver (instant, exact, zero API keys)
  const mathReply = await solveNaturalMathPrompt(clean);
  if (mathReply) return mathReply;

  // 2. Offline "Ask My Notes" RAG context lookup
  const noteHits = await searchNotesContext(clean, 2).catch(() => []);
  // 3. Free Wikipedia REST summary lookup when notes have no match (0 KB, no API key)
  const wiki = noteHits.length === 0 ? await fetchWikiContext(clean).catch(() => null) : null;

  const contextBlock = noteHits.length
    ? `\n\nContext from user's notes:\n${noteHits.map((h) => `- ${h.title}: ${h.excerpt}`).join("\n")}`
    : wiki
      ? `\n\nReference (${wiki.title}): ${wiki.extract}`
      : "";

  const topics = extractTopics(clean, 4);
  const mode = pickMode(clean, system);

  const { provider, model } = await resolveCloudProvider();
  // When user prefers Local Ollama first, check if Ollama is reachable before cloud fallbacks
  if (provider === "local") {
    const check = await testOllamaConnection();
    if (check.ok) {
      try {
        const out = await runLocalAi(
          contextBlock ? `Question: ${clean}${contextBlock}` : clean,
          mode,
          onProgress
        );
        if (out.trim()) {
          const refs = noteHits.length
            ? `\n\n**From your notes:** ${noteHits.map((h) => `[${h.title}](#peek-note-${h.noteId})`).join(", ")}`
            : wiki
              ? `\n\n**Reference:** [${wiki.title}](${wiki.url})`
              : "";
          return `${out}${refs}`;
        }
      } catch {
        /* fall through to cloud/local fallback */
      }
    }
  }

  if (provider === "puter" && typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const status = await getPuterStatus();
      if (status.signedIn) {
        const sysPrompt =
          system ||
          "You are StudyQuest's concise study assistant. Format output in clean Markdown directly (no wrapping ```markdown fences).";
        const userPrompt = contextBlock ? `${clean}${contextBlock}` : clean;
        const out = await streamPuterChat(
          [
            { role: "system", content: sysPrompt },
            { role: "user", content: userPrompt },
          ],
          { model, signal, onChunk }
        );
        if (out.trim()) {
          const refs = noteHits.length
            ? `\n\n**From your notes:** ${noteHits.map((h) => `[${h.title}](#peek-note-${h.noteId})`).join(", ")}`
            : wiki
              ? `\n\n**Reference:** [${wiki.title}](${wiki.url})`
              : "";
          return `${out}${refs}`;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      console.warn("[StudyQuest AI] Puter Cloud AI unavailable, falling back to local model:", err);
    }
  }

  // Cloud fallback via server /api/ai/chat (NVIDIA NIM deepseek-ai/deepseek-v4-flash-0731) when online
  if (typeof navigator !== "undefined" && navigator.onLine) {
    try {
      const sysPrompt =
        system ||
        "You are StudyQuest's concise study assistant. Format output in clean Markdown directly (no wrapping ```markdown fences).";
      const userPrompt = contextBlock ? `${clean}${contextBlock}` : clean;
      const apiRes = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: userPrompt }],
          system: sysPrompt,
          provider: "nvidia",
          model: "deepseek-ai/deepseek-v4-flash-0731",
        }),
        signal,
      });
      if (apiRes.ok) {
        const out = await apiRes.text();
        if (out.trim()) {
          onChunk?.(out);
          const refs = noteHits.length
            ? `\n\n**From your notes:** ${noteHits.map((h) => `[${h.title}](#peek-note-${h.noteId})`).join(", ")}`
            : wiki
              ? `\n\n**Reference:** [${wiki.title}](${wiki.url})`
              : "";
          return `${out}${refs}`;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      console.warn("[StudyQuest AI] NVIDIA NIM fallback unavailable, using local model:", err);
    }
  }

  try {
    const out = await runLocalAi(
      contextBlock ? `Question: ${clean}${contextBlock}` : clean,
      mode,
      onProgress
    );
    const refs = noteHits.length
      ? `\n\n**From your notes:** ${noteHits.map((h) => `[${h.title}](#peek-note-${h.noteId})`).join(", ")}`
      : wiki
        ? `\n\n**Reference:** [${wiki.title}](${wiki.url})`
        : "";
    const topicLine = topics.length ? `\n\n**Key concepts:** ${topics.map((t) => `\`${t}\``).join(", ")}` : "";
    return `${out}${refs}${topicLine}`;
  } catch (err) {
    console.warn("[StudyQuest AI] Native Ollama / local fallback failed:", err);
    if (noteHits.length) {
      const lines = noteHits.map((h) => `**From _${h.title}_:** ${h.excerpt}`).join("\n\n");
      return `Here is what your notes say in plain terms:\n\n${lines}`;
    }
    if (wiki) {
      const question = generateLocalStudyQuestion(wiki.title, wiki.extract);
      return `**${wiki.title}**\n\n${wiki.extract}\n\n**Quick check:** ${question}\n\n**Reference:** [${wiki.title}](${wiki.url})`;
    }
    const question = generateLocalStudyQuestion(topics[0] ?? "this topic", clean);
    if (mode === "eli5" && topics.length) {
      return `**${topics[0]} (Simple Breakdown):**\n\n- **Core idea:** Break **${topics[0]}** into its inputs, what happens step by step, and what output it produces.\n- **Quick check:** ${question}`;
    }
    return topics.length
      ? `**Key concepts detected:** ${topics.join(", ")}\n\n- Focus on defining **${topics[0]}** in your own words.\n- ${question}`
      : `**Local Study Assistant:** ${question}`;
  }
}

/** Runs on-device transformer + compromise NLP inference (no API keys required). */
export async function streamAI(
  messages: { role: "user" | "assistant"; content: string }[],
  opts: { system?: string; signal?: AbortSignal; onChunk?: (full: string) => void; onProgress?: (pct: number) => void } = {}
): Promise<string> {
  if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const last = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  try {
    opts.onChunk?.("Thinking...");
    const full = await buildTransformerReply(
      last,
      opts.system,
      (pct, status) => {
        opts.onProgress?.(pct);
        if (pct < 100) opts.onChunk?.(status ? `${status} (${pct}%)` : `Loading local AI… ${pct}%`);
      },
      opts.onChunk,
      opts.signal
    );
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
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new AiError("failed", err instanceof Error ? err.message : "Local transformer failed.");
  }
}

export const askAI = (
  prompt: string,
  system?: string,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<string> => streamAI([{ role: "user", content: prompt }], { system, onProgress, signal });
