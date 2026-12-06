import { env, pipeline } from "@huggingface/transformers";

env.allowLocalModels = false;
env.useBrowserCache = true;

export type LocalAiMode = "summarize" | "short_notes" | "qa" | "eli5" | "quiz" | "diagram" | "rewrite" | "ghost" | "warmup";
export type LocalAiTier = "compact" | "high";

interface ChatMsg {
  role: "system" | "user";
  content: string;
}

type ChatRunner = (
  messages: ChatMsg[],
  opts?: { max_new_tokens?: number; return_full_text?: boolean; do_sample?: boolean; repetition_penalty?: number }
) => Promise<Array<{ generated_text?: string | Array<{ role?: string; content?: string }> }>>;

interface LoadedModel {
  tier: LocalAiTier;
  modelId: string;
  run: ChatRunner;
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
  return tier === "high" ? /gemma-3-270m/i : /smollm2-135m/i;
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

function withActivityTimeout<T>(
  factory: (touch: () => void) => Promise<T>,
  stallMs: number,
  label: string
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      if (settled) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(label));
      }, stallMs);
    };
    reset();
    factory(reset).then(
      (v) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        reject(e);
      }
    );
  });
}

const WEIGHT_BYTES_THRESHOLD = 2 * 1024 * 1024;
const isWeightFile = (name: string, totalBytes?: number): boolean =>
  /\.onnx_data$/i.test(name) || (/\.onnx$/i.test(name) && (totalBytes === undefined || totalBytes >= WEIGHT_BYTES_THRESHOLD));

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
    const tierLabel = tier === "high" ? "Gemma-3-270M" : "SmolLM2-135M";
    let maxPct = cached ? 50 : 1;
    let touchTimeout: () => void = () => {};
    const emitPct = (pct: number, status?: string) => {
      maxPct = Math.max(maxPct, Math.min(99, pct));
      onProgress?.(maxPct, status);
    };
    emitPct(maxPct, cached ? `Loading ${tierLabel} from offline cache…` : `Connecting to HuggingFace (${tierLabel})…`);

    const progress_callback = (info: unknown) => {
      touchTimeout();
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
        let weightLoaded = 0;
        let weightTotal = 0;
        let smallLoaded = 0;
        let smallTotal = 0;
        for (const [name, f] of files.entries()) {
          if (isWeightFile(name, f.total)) {
            weightLoaded += f.loaded;
            weightTotal += f.total;
          } else {
            smallLoaded += f.loaded;
            smallTotal += f.total;
          }
        }
        if (weightTotal > 0) {
          const ratio = Math.min(1, weightLoaded / weightTotal);
          const pct = Math.min(97, Math.max(5, Math.round(5 + ratio * 92)));
          const mbDone = (weightLoaded / 1048576).toFixed(1);
          const mbAll = (weightTotal / 1048576).toFixed(0);
          emitPct(pct, `Downloading ${fileName ?? tierLabel} (${mbDone} / ${mbAll} MB)…`);
        } else {
          const ratio = smallTotal > 0 ? Math.min(1, smallLoaded / smallTotal) : 0;
          const pct = Math.min(5, Math.max(2, Math.round(2 + ratio * 3)));
          emitPct(pct, fileName ? `Fetching ${fileName}…` : `Fetching ${tierLabel}…`);
        }
      } else if (typeof rec.progress === "number") {
        const isLarge = Boolean(rec.file && /\.onnx_data$/i.test(rec.file));
        const pct = isLarge
          ? Math.min(97, Math.max(5, Math.round(5 + (rec.progress / 100) * 92)))
          : Math.min(5, Math.max(2, Math.round(2 + (rec.progress / 100) * 3)));
        emitPct(pct, fileName ? `Downloading ${fileName}…` : undefined);
      }
    };

    modelPromise = (async (): Promise<LoadedModel> => {
      const device = pickDevice(tier);

      const loadCompact = async (allowRemote: boolean): Promise<LoadedModel> => {
        env.allowRemoteModels = allowRemote;
        const compactCached = await hasOfflineCache("compact");
        const stallMs = allowRemote && !compactCached ? 60000 : 45000;
        const runner = (await withActivityTimeout(
          (touch) => {
            touchTimeout = touch;
            return pipeline("text-generation", "HuggingFaceTB/SmolLM2-135M-Instruct", {
              device: "wasm",
              dtype: "q8",
              progress_callback,
            });
          },
          stallMs,
          "Compact model download/init stalled"
        )) as unknown as ChatRunner;
        return { tier: "compact", modelId: "SmolLM2-135M", run: runner };
      };

      if (tier === "compact") {
        try {
          return await loadCompact(!cached);
        } catch {
          return await loadCompact(true);
        } finally {
          env.allowRemoteModels = true;
        }
      }

      // High tier: onnx-community/gemma-3-270m-it-ONNX (WebGPU q4f16, then q4).
      // Falls back to Compact (SmolLM2-135M on WASM) when WebGPU is unavailable or fails init.
      if (device !== "webgpu") {
        onProgress?.(5, "WebGPU unavailable — using fast SmolLM2-135M…");
        try {
          return await loadCompact(true);
        } finally {
          env.allowRemoteModels = true;
        }
      }

      const loadHigh = async (dtype: "q4f16" | "q4", allowRemote: boolean): Promise<LoadedModel> => {
        env.allowRemoteModels = allowRemote;
        const stallMs = cached ? 45000 : 60000;
        const runner = (await withActivityTimeout(
          (touch) => {
            touchTimeout = touch;
            return pipeline("text-generation", "onnx-community/gemma-3-270m-it-ONNX", {
              device: "webgpu",
              dtype,
              progress_callback,
            });
          },
          stallMs,
          "WebGPU initialization stalled"
        )) as unknown as ChatRunner;
        return { tier: "high", modelId: "Gemma-3-270M", run: runner };
      };

      try {
        return await loadHigh("q4f16", true);
      } catch {
        try {
          return await loadHigh("q4", true);
        } catch {
          /* fall through to SmolLM2-135M WASM */
        }
        webgpuDisabled = true;
        files.clear();
        maxPct = 5;
        onProgress?.(5, "WebGPU unavailable — switching to SmolLM2-135M…");
        return await loadCompact(true);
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

function buildChatMessages(text: string, mode: LocalAiMode): ChatMsg[] {
  const sysBase =
    "You are StudyQuest's concise offline study assistant. Return clean Markdown directly without wrapping code fences, --- dividers, or filler.";
  const prompts: Record<Exclude<LocalAiMode, "warmup">, string> = {
    summarize: "Summarize the following study material into 3–5 crisp Markdown bullet points with **bold** key terms.",
    short_notes: "Turn this into compact revision short notes: a short ### Key takeaways heading, concise bullet points, and **bold** terms.",
    eli5: "Explain this simply for a student in plain language, followed by a 1-sentence concrete analogy.",
    quiz: "Write 3 active-recall study questions as a numbered list, followed by a ### Answers numbered list.",
    rewrite: "Rewrite this excerpt to be clearer, sharper, and easier to study. Return ONLY the rewritten text.",
    diagram:
      "Convert this into a valid Mermaid flowchart inside a ```mermaid code block using `flowchart TD`. Quote node labels like A[\"Step Name\"] and avoid HTML tags. Output ONLY the ```mermaid block.",
    qa: "Answer the student's question clearly and concisely using Markdown bullets where helpful.",
    ghost: "Continue the student's sentence naturally with 3 to 8 concise words only. No quotes, no explanation.",
  };
  return [
    { role: "system", content: `${sysBase} ${prompts[mode === "warmup" ? "summarize" : mode]}` },
    { role: "user", content: text },
  ];
}

function cleanOutput(raw: string, mode: LocalAiMode): string {
  const out = raw
    .replace(/<\|im_end\|>|<\|endoftext\|>|<end_of_turn>|<eos>/g, "")
    .trim();

  if (mode === "diagram") {
    const fenced = /```mermaid\s*([\s\S]*?)```/i.exec(out);
    let body = (fenced ? fenced[1] : out).trim();
    if (!/^(flowchart|graph|sequenceDiagram|stateDiagram|classDiagram|erDiagram)\b/i.test(body)) {
      body = `flowchart TD\n  A["Core Concept"] --> B["Key Mechanism"]\n  B --> C["Outcome"]`;
    }
    body = body.replace(/(\b[A-Za-z0-9_]+)\[([^"\]]+)\]/g, (_m, id: string, lbl: string) => `${id}["${lbl.replace(/"/g, "'")}"]`);
    return `\`\`\`mermaid\n${body}\n\`\`\``;
  }

  const fencedMd = /```(?:markdown|md)?\s*\n([\s\S]*?)(?:```|$)/i.exec(out);
  const unwrapped = (fencedMd ? fencedMd[1] : out)
    .replace(/^(?:---+\s*\n)+/, "")
    .replace(/(?:\n---+)+\s*$/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return unwrapped;
}

const pickChatText = (out: Array<{ generated_text?: string | Array<{ role?: string; content?: string }> }>) => {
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

    if (mode === "warmup") {
      self.postMessage({ id, type: "done", summary: "ready", tier: loaded.tier });
      return;
    }

    const maxChars = loaded.tier === "high" ? CHUNK_CHARS_HIGH : CHUNK_CHARS_COMPACT;
    const chunks = chunkText(text, maxChars);
    if (chunks.length === 0) {
      self.postMessage({ id, type: "done", summary: "" });
      return;
    }

    if (mode !== "summarize" || chunks.length === 1) {
      self.postMessage({
        id,
        type: "progress",
        progress: 99,
        status: mode === "diagram" ? "Building diagram…" : `Generating with ${loaded.modelId}…`,
      });
      const out = await loaded.run(buildChatMessages(chunks[0], mode), {
        max_new_tokens: mode === "ghost" ? 16 : mode === "diagram" ? 200 : loaded.tier === "high" ? 260 : 180,
        return_full_text: false,
        do_sample: false,
        repetition_penalty: 1.15,
      });
      self.postMessage({ id, type: "done", summary: cleanOutput(pickChatText(out), mode) });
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
      const res = await loaded.run(buildChatMessages(chunks[i], "summarize"), {
        max_new_tokens: loaded.tier === "high" ? 160 : 120,
        return_full_text: false,
        do_sample: false,
        repetition_penalty: 1.15,
      });
      const part = cleanOutput(pickChatText(res), "summarize");
      if (part) partials.push(part);
    }

    self.postMessage({ id, type: "done", summary: partials.join("\n") });
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      error: err instanceof Error ? err.message : "Local Transformer failed",
    });
  }
};
