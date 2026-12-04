import { env, pipeline } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

export type LocalAiMode = "summarize" | "short_notes" | "qa" | "eli5" | "quiz" | "diagram" | "rewrite";
export type LocalAiTier = "compact" | "high";

interface ChatMsg {
  role: "system" | "user";
  content: string;
}

type CompactRunner = (
  text: string,
  opts?: { max_new_tokens?: number; min_length?: number }
) => Promise<Array<{ generated_text?: string; summary_text?: string }>>;

type HighRunner = (
  messages: ChatMsg[],
  opts?: { max_new_tokens?: number; return_full_text?: boolean; do_sample?: boolean }
) => Promise<Array<{ generated_text?: string | Array<{ role?: string; content?: string }> }>>;

interface LoadedModel {
  tier: LocalAiTier;
  runCompact?: CompactRunner;
  runHigh?: HighRunner;
}

let modelPromise: Promise<LoadedModel> | null = null;
let loadedTier: LocalAiTier | null = null;
let webgpuDisabled = false;

function pickDevice(tier: LocalAiTier): "webgpu" | "wasm" {
  if (tier === "compact" || webgpuDisabled) return "wasm";
  if (typeof navigator !== "undefined" && "gpu" in navigator) return "webgpu";
  return "wasm";
}

function cacheRegexForTier(tier: LocalAiTier): RegExp {
  return tier === "high" ? /qwen2\.5|qwen2/i : /lamini|flan-t5|xenova/i;
}

async function hasOfflineCache(tier: LocalAiTier): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    const re = cacheRegexForTier(tier);
    return keys.some((req) => /\.onnx/i.test(req.url) && re.test(req.url));
  } catch {
    return false;
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function getModel(
  tier: LocalAiTier,
  onProgress?: (pct: number, status?: string) => void
): Promise<LoadedModel> {
  if (loadedTier !== tier) {
    modelPromise = null;
    loadedTier = tier;
  }

  if (!modelPromise) {
    const files = new Map<string, { loaded: number; total: number }>();
    const cached = await hasOfflineCache(tier);
    const tierLabel = tier === "high" ? "Qwen2.5-0.5B" : "LaMini-Flan-T5";
    let maxPct = cached ? 50 : 1;
    const emitPct = (pct: number, status?: string) => {
      maxPct = Math.max(maxPct, Math.min(99, pct));
      onProgress?.(maxPct, status);
    };
    emitPct(maxPct, cached ? `Loading ${tierLabel} from offline cache…` : `Connecting to HuggingFace (${tierLabel})…`);

    const progress_callback = (info: unknown) => {
      const rec = info as { status?: string; file?: string; progress?: number; loaded?: number; total?: number };
      const fileName = rec.file ? rec.file.split("/").pop() : undefined;
      if (rec.status === "initiate" || rec.status === "download") {
        emitPct(cached ? 55 : 2, fileName ? `Fetching ${fileName}…` : "Fetching model files…");
        return;
      }
      if (rec.status === "ready") {
        emitPct(98, `Warming up ${tierLabel}…`);
        return;
      }
      if (rec.file && typeof rec.loaded === "number" && typeof rec.total === "number" && rec.total > 0) {
        files.set(rec.file, { loaded: rec.loaded, total: rec.total });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        const pct = total > 0 ? Math.min(97, Math.max(2, Math.round((loaded / total) * 100))) : 2;
        emitPct(pct, fileName ? `Downloading ${fileName}…` : `Downloading ${tierLabel}…`);
      } else if (typeof rec.progress === "number") {
        emitPct(Math.min(97, Math.max(2, Math.round(rec.progress))), fileName ? `Downloading ${fileName}…` : undefined);
      }
    };

    modelPromise = (async (): Promise<LoadedModel> => {
      const device = pickDevice(tier);

      if (tier === "compact") {
        const loadCompact = async (allowRemote: boolean): Promise<LoadedModel> => {
          env.allowRemoteModels = allowRemote;
          const runner = (await withTimeout(
            pipeline("text2text-generation", "Xenova/LaMini-Flan-T5-77M", {
              device: "wasm",
              progress_callback,
            }),
            120000,
            "Model initialization timed out"
          )) as unknown as CompactRunner;
          return { tier: "compact", runCompact: runner };
        };

        try {
          return await loadCompact(!cached);
        } catch {
          return await loadCompact(true);
        } finally {
          env.allowRemoteModels = true;
        }
      }

      // High tier: onnx-community/Qwen2.5-0.5B-Instruct (q4f16 on WebGPU -> q4 on WebGPU -> q4 on WASM)
      // Use a generous timeout while downloading, then a tight 30s timeout once weights are fetched/cached
      // so a stalled WebGPU shader compile falls back cleanly to WASM.
      const loadHigh = async (targetDevice: "webgpu" | "wasm", dtype: "q4f16" | "q4", allowRemote: boolean): Promise<LoadedModel> => {
        env.allowRemoteModels = allowRemote;
        const timeoutMs = allowRemote && !cached ? 300000 : targetDevice === "webgpu" ? 30000 : 120000;
        const runner = (await withTimeout(
          pipeline("text-generation", "onnx-community/Qwen2.5-0.5B-Instruct", {
            device: targetDevice,
            dtype,
            progress_callback,
          }),
          timeoutMs,
          targetDevice === "webgpu" ? "WebGPU initialization timed out" : "High model initialization timed out"
        )) as unknown as HighRunner;
        return { tier: "high", runHigh: runner };
      };

      try {
        return await loadHigh(device, device === "webgpu" ? "q4f16" : "q4", !cached);
      } catch {
        if (cached) {
          onProgress?.(55, "Completing cached model files…");
          try {
            return await loadHigh(device, device === "webgpu" ? "q4f16" : "q4", true);
          } catch {
            /* fall through to dtype/device fallback */
          }
        }
        if (device === "webgpu") {
          webgpuDisabled = true;
          onProgress?.(70, "Switching to WASM runtime…");
          return await loadHigh("wasm", "q4", !cached).catch(() => loadHigh("wasm", "q4", true));
        }
        return await loadHigh("wasm", "q4", true);
      } finally {
        env.allowRemoteModels = true;
      }
    })().catch((err) => {
      modelPromise = null;
      loadedTier = null;
      throw err;
    });
  }

  return modelPromise;
}

const CHUNK_CHARS_COMPACT = 1600;
const CHUNK_CHARS_HIGH = 3200;
const MAX_CHUNKS = 8;

function chunkText(input: string, maxChars: number): string[] {
  const clean = input.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buf = "";

  for (const s of sentences) {
    if (s.length > maxChars) {
      if (buf) {
        chunks.push(buf);
        buf = "";
      }
      for (let i = 0; i < s.length && chunks.length < MAX_CHUNKS; i += maxChars) {
        chunks.push(s.slice(i, i + maxChars));
      }
      continue;
    }
    const next = buf ? `${buf} ${s}` : s;
    if (next.length > maxChars) {
      if (buf) chunks.push(buf);
      buf = s;
      if (chunks.length >= MAX_CHUNKS) break;
    } else {
      buf = next;
    }
  }
  if (buf && chunks.length < MAX_CHUNKS) chunks.push(buf);
  return chunks.slice(0, MAX_CHUNKS);
}

function formatCompactPrompt(text: string, mode: LocalAiMode): string {
  const hasRef = text.includes("Context from user's notes:") || text.includes("Reference (");
  if (mode === "qa") {
    return hasRef
      ? `Using the reference below, answer the question clearly and concisely:\n\n${text}`
      : `Answer clearly and concisely:\n\n${text}`;
  }
  if (mode === "eli5") {
    return hasRef
      ? `Using the reference below, explain the concept in simple, easy-to-understand language for a student:\n\n${text}`
      : `Explain this simply in plain language with a short analogy:\n\n${text}`;
  }
  if (mode === "short_notes") return `Write crisp bullet-point revision notes for:\n\n${text}`;
  if (mode === "quiz") return `Write 3 short study quiz questions and answers for:\n\n${text}`;
  if (mode === "rewrite") return `Rewrite clearly and concisely for studying:\n\n${text}`;
  if (mode === "diagram") return `List the key steps or relationships as A -> B -> C:\n\n${text}`;
  return `Summarize the following notes concisely:\n\n${text}`;
}

function buildHighMessages(text: string, mode: LocalAiMode): ChatMsg[] {
  const sysBase = "You are StudyQuest's concise offline study assistant. Format output in clean Markdown without filler.";
  const prompts: Record<LocalAiMode, string> = {
    summarize: "Summarize the following study material into 3–5 crisp Markdown bullet points with **bold** key terms.",
    short_notes: "Turn this into compact revision short notes: a short ### Key takeaways heading, concise bullet points, and **bold** terms.",
    eli5: "Explain this simply for a student in plain language, followed by a 1-sentence concrete analogy.",
    quiz: "Write 3 active-recall study questions as a numbered list, followed by a ### Answers numbered list.",
    rewrite: "Rewrite this excerpt to be clearer, sharper, and easier to study. Return ONLY the rewritten text.",
    diagram:
      "Convert this into a valid Mermaid flowchart inside a ```mermaid code block using `flowchart TD`. Quote node labels like A[\"Step Name\"] and avoid HTML tags. Output ONLY the ```mermaid block.",
    qa: "Answer the student's question clearly and concisely using Markdown bullets where helpful.",
  };
  return [
    { role: "system", content: `${sysBase} ${prompts[mode]}` },
    { role: "user", content: text },
  ];
}

function cleanHighOutput(raw: string, mode: LocalAiMode): string {
  let out = raw
    .replace(/<\|im_end\|>|<\|endoftext\|>/g, "")
    .trim();

  if (mode === "diagram") {
    const fenced = /```mermaid\s*([\s\S]*?)```/i.exec(out);
    let body = (fenced ? fenced[1] : out).trim();
    if (!/^(flowchart|graph|sequenceDiagram|stateDiagram|classDiagram|erDiagram)\b/i.test(body)) {
      body = `flowchart TD\n  A["Core Concept"] --> B["Key Mechanism"]\n  B --> C["Outcome"]`;
    }
    // Quote unquoted node labels containing parentheses or brackets
    body = body.replace(/(\b[A-Za-z0-9_]+)\[([^"\]]+)\]/g, (_m, id: string, lbl: string) => `${id}["${lbl.replace(/"/g, "'")}"]`);
    return `\`\`\`mermaid\n${body}\n\`\`\``;
  }

  return out;
}

const pickCompactText = (out: Array<{ generated_text?: string; summary_text?: string }>) =>
  (out[0]?.generated_text ?? out[0]?.summary_text ?? "").trim();

const pickHighText = (out: Array<{ generated_text?: string | Array<{ role?: string; content?: string }> }>) => {
  const val = out[0]?.generated_text;
  if (typeof val === "string") return val.trim();
  if (Array.isArray(val)) {
    const last = val[val.length - 1];
    return (last?.content ?? "").trim();
  }
  return "";
};

self.onmessage = async (event: MessageEvent<{ id: string; text: string; mode?: LocalAiMode; tier?: LocalAiTier }>) => {
  const { id, text, mode = "summarize", tier = "compact" } = event.data;
  try {
    const loaded = await getModel(tier, (pct, status) => {
      self.postMessage({ id, type: "progress", progress: pct, status });
    });

    if (loaded.tier === "high" && loaded.runHigh) {
      const run = loaded.runHigh;
      const chunks = chunkText(text, CHUNK_CHARS_HIGH);
      if (chunks.length === 0) {
        self.postMessage({ id, type: "done", summary: "" });
        return;
      }

      if (mode !== "summarize" || chunks.length === 1) {
        self.postMessage({ id, type: "progress", progress: 99, status: mode === "diagram" ? "Building diagram…" : "Generating with Qwen2.5…" });
        const out = await run(buildHighMessages(chunks[0], mode), {
          max_new_tokens: mode === "diagram" ? 240 : 340,
          return_full_text: false,
          do_sample: false,
        });
        self.postMessage({ id, type: "done", summary: cleanHighOutput(pickHighText(out), mode) });
        return;
      }

      const partials: string[] = [];
      for (let i = 0; i < chunks.length; i++) {
        self.postMessage({
          id,
          type: "progress",
          progress: Math.min(98, 90 + Math.round(((i + 1) / (chunks.length + 1)) * 9)),
          status: `Summarizing section ${i + 1}/${chunks.length}…`,
        });
        const res = await run(buildHighMessages(chunks[i], "summarize"), {
          max_new_tokens: 180,
          return_full_text: false,
          do_sample: false,
        });
        const part = cleanHighOutput(pickHighText(res), "summarize");
        if (part) partials.push(part);
      }

      const combined = partials.join("\n");
      self.postMessage({ id, type: "done", summary: combined });
      return;
    }

    const run = loaded.runCompact!;
    if (mode !== "summarize") {
      self.postMessage({ id, type: "progress", progress: 99, status: "Thinking…" });
      const out = await run(formatCompactPrompt(text.slice(0, CHUNK_CHARS_COMPACT), mode), { max_new_tokens: 160, min_length: 15 });
      self.postMessage({ id, type: "done", summary: pickCompactText(out) });
      return;
    }

    const chunks = chunkText(text, CHUNK_CHARS_COMPACT);
    if (chunks.length === 0) {
      self.postMessage({ id, type: "done", summary: "" });
      return;
    }
    if (chunks.length === 1) {
      self.postMessage({ id, type: "progress", progress: 99, status: "Summarizing…" });
      const out = await run(formatCompactPrompt(chunks[0], "summarize"), { max_new_tokens: 130, min_length: 20 });
      self.postMessage({ id, type: "done", summary: pickCompactText(out) });
      return;
    }

    const partials: string[] = [];
    for (let i = 0; i < chunks.length; i++) {
      self.postMessage({
        id,
        type: "progress",
        progress: Math.min(98, 90 + Math.round(((i + 1) / (chunks.length + 1)) * 9)),
        status: `Summarizing section ${i + 1}/${chunks.length}…`,
      });
      const res = await run(formatCompactPrompt(chunks[i], "summarize"), { max_new_tokens: 90, min_length: 15 });
      const part = pickCompactText(res);
      if (part) partials.push(part);
    }

    const combined = partials.join(" ");
    if (partials.length <= 1 || combined.length <= 420) {
      self.postMessage({ id, type: "done", summary: combined });
      return;
    }

    self.postMessage({ id, type: "progress", progress: 99, status: "Combining sections…" });
    const merged = await run(formatCompactPrompt(combined.slice(0, CHUNK_CHARS_COMPACT), "summarize"), { max_new_tokens: 140, min_length: 20 });
    self.postMessage({ id, type: "done", summary: pickCompactText(merged) || combined });
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err instanceof Error ? err.message : "Local Transformer failed",
    });
  }
};
