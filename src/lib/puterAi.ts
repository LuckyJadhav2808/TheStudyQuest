"use client";

export interface PuterStatus {
  signedIn: boolean;
  username?: string;
}

export const PUTER_MODELS: { id: string; label: string }[] = [
  { id: "gpt-4o-mini", label: "GPT-4o mini (Fast)" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  { id: "claude-sonnet-4", label: "Claude Sonnet 4" },
  { id: "deepseek-chat", label: "DeepSeek Chat" },
];

async function loadPuter() {
  const mod = await import("@heyputer/puter.js");
  return mod.puter ?? mod.default;
}

export async function getPuterStatus(): Promise<PuterStatus> {
  if (typeof window === "undefined") return { signedIn: false };
  try {
    const puter = await loadPuter();
    if (!puter.auth.isSignedIn()) return { signedIn: false };
    const user = await puter.auth.getUser().catch(() => null);
    return { signedIn: Boolean(user), username: user?.username };
  } catch {
    return { signedIn: false };
  }
}

export async function signInPuter(): Promise<PuterStatus> {
  const puter = await loadPuter();
  await puter.auth.signIn();
  const user = await puter.auth.getUser().catch(() => null);
  return { signedIn: puter.auth.isSignedIn(), username: user?.username };
}

export async function signOutPuter(): Promise<void> {
  try {
    const puter = await loadPuter();
    puter.auth.signOut();
  } catch {
    /* ignore */
  }
}

export async function streamPuterChat(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  opts: { model?: string; signal?: AbortSignal; onChunk?: (full: string) => void; temperature?: number } = {}
): Promise<string> {
  const puter = await loadPuter();
  if (!puter.auth.isSignedIn()) {
    throw new Error("Sign in to Puter in Settings → AI first.");
  }

  const stream = (await puter.ai.chat(messages, {
    model: opts.model || "gpt-4o-mini",
    stream: true,
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    signal: opts.signal,
  })) as unknown as AsyncIterable<{ text?: string }> | string;

  if (typeof stream === "string") {
    opts.onChunk?.(stream);
    return stream.trim();
  }

  let full = "";
  for await (const part of stream) {
    if (opts.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const piece = typeof part?.text === "string" ? part.text : "";
    if (piece) {
      full += piece;
      opts.onChunk?.(full);
    }
  }
  return full.trim();
}
