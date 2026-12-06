"use client";
import { getCachedLocalAiTier } from "@/core/settings";
import { db } from "@/core/db";
import type { LocalAiMode, LocalAiTier } from "./localAiWorker";

export type { LocalAiMode, LocalAiTier };

const COMPACT_IDLE_MS = 5 * 60 * 1000;
const HIGH_IDLE_MS = 90 * 1000;
const HIDDEN_UNLOAD_MS = 45 * 1000;

let worker: Worker | null = null;
let loadedTier: LocalAiTier | null = null;
let activeJobs = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
let visBound = false;

function bindVisibilityUnload(): void {
  if (visBound || typeof document === "undefined") return;
  visBound = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      hiddenTimer = setTimeout(() => {
        if (document.hidden && activeJobs === 0 && worker) {
          unloadLocalAi();
        }
      }, HIDDEN_UNLOAD_MS);
    } else if (hiddenTimer) {
      clearTimeout(hiddenTimer);
      hiddenTimer = undefined;
    }
  });
}

function getWorker(tier: LocalAiTier): Worker {
  bindVisibilityUnload();
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  if (worker && loadedTier && loadedTier !== tier) {
    worker.terminate();
    worker = null;
    loadedTier = null;
  }
  if (!worker) {
    worker = new Worker(new URL("./localAiWorker.ts", import.meta.url));
    loadedTier = tier;
  }
  return worker;
}

function scheduleUnload(): void {
  if (activeJobs > 0) return;
  if (idleTimer) clearTimeout(idleTimer);
  const delay = loadedTier === "high" ? HIGH_IDLE_MS : COMPACT_IDLE_MS;
  idleTimer = setTimeout(() => {
    if (activeJobs === 0 && worker) {
      unloadLocalAi();
    }
  }, delay);
}

/** Terminates the AI Web Worker immediately to free RAM/VRAM. */
export function unloadLocalAi(): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
  if (worker) {
    worker.terminate();
    worker = null;
  }
  loadedTier = null;
}

/** Reports whether a local AI model is currently resident in Worker RAM. */
export function isLocalAiLoaded(): { loaded: boolean; tier: LocalAiTier | null } {
  return { loaded: worker !== null, tier: loadedTier };
}

/** Returns whether WebGPU is available in this browser for accelerated inference. */
export function hasWebGpuSupport(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

async function resolveActiveTier(explicit?: LocalAiTier): Promise<LocalAiTier> {
  if (explicit) return explicit;
  try {
    const row = await db.settings.get("main");
    if (row?.localAiTier === "high" || row?.localAiTier === "compact") return row.localAiTier;
  } catch {
    /* ignore */
  }
  return getCachedLocalAiTier();
}

/** Inspects CacheStorage ("transformers-cache") directly per tier without re-downloading. */
export async function verifyLocalAiCache(
  tier?: LocalAiTier
): Promise<{ cached: boolean; fileCount: number; mb: number; tier: LocalAiTier }> {
  const targetTier = await resolveActiveTier(tier);
  const re = targetTier === "high" ? /gemma-3-270m/i : /smollm2-135m/i;
  try {
    if (typeof caches === "undefined") return { cached: false, fileCount: 0, mb: 0, tier: targetTier };
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    const matched = keys.filter((req) => re.test(req.url));
    if (matched.length === 0) return { cached: false, fileCount: 0, mb: 0, tier: targetTier };
    let bytes = 0;
    for (const req of matched) {
      const res = await cache.match(req);
      const len = Number(res?.headers.get("content-length") ?? 0);
      if (len > 0) bytes += len;
      else if (res) bytes += (await res.clone().arrayBuffer()).byteLength;
    }
    const hasOnnx = matched.some((r) => /\.onnx/i.test(r.url));
    return {
      cached: hasOnnx,
      fileCount: matched.length,
      mb: Number((bytes / 1048576).toFixed(1)),
      tier: targetTier,
    };
  } catch {
    return { cached: false, fileCount: 0, mb: 0, tier: targetTier };
  }
}

/** Checks CacheStorage ("transformers-cache") to see if the selected tier is cached offline. */
export async function isLocalAiCached(tier?: LocalAiTier): Promise<boolean> {
  const info = await verifyLocalAiCache(tier);
  return info.cached;
}

/** Requests persistent browser storage so cached model weights are not silently evicted. */
export async function ensurePersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** Pre-downloads and warms up the quantized Transformer model for the selected tier. */
export async function preloadLocalAi(
  onProgress?: (pct: number, status?: string) => void,
  tier?: LocalAiTier
): Promise<{ tier: LocalAiTier; persisted: boolean }> {
  const targetTier = await resolveActiveTier(tier);
  const [persisted, res] = await Promise.all([
    ensurePersistentStorage(),
    runLocalAiRaw("", "warmup", onProgress, targetTier),
  ]);
  return { tier: res.tier, persisted };
}

/** Runs quantized in-browser Transformer inference inside a lazy, auto-unloading Web Worker. */
export async function runLocalAi(
  text: string,
  mode: LocalAiMode = "summarize",
  onProgress?: (pct: number, status?: string) => void,
  tier?: LocalAiTier
): Promise<string> {
  const res = await runLocalAiRaw(text, mode, onProgress, tier);
  return res.summary;
}

async function runLocalAiRaw(
  text: string,
  mode: LocalAiMode = "summarize",
  onProgress?: (pct: number, status?: string) => void,
  tier?: LocalAiTier
): Promise<{ summary: string; tier: LocalAiTier }> {
  const targetTier = await resolveActiveTier(tier);
  return new Promise((resolve, reject) => {
    const w = getWorker(targetTier);
    activeJobs += 1;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanup = () => {
      w.removeEventListener("message", handle);
      w.removeEventListener("error", onErr);
      w.removeEventListener("messageerror", onErr);
      activeJobs = Math.max(0, activeJobs - 1);
      scheduleUnload();
    };
    const onErr = (ev: Event) => {
      cleanup();
      unloadLocalAi();
      const msg = ev instanceof ErrorEvent && ev.message ? ev.message : "Local AI worker failed to load";
      reject(new Error(msg));
    };
    const handle = (
      e: MessageEvent<{ id: string; type: string; progress?: number; status?: string; summary?: string; tier?: LocalAiTier; error?: string }>
    ) => {
      if (e.data.id !== id) return;
      if (e.data.type === "progress" && typeof e.data.progress === "number") {
        onProgress?.(e.data.progress, e.data.status);
      } else if (e.data.type === "done") {
        const actualTier = e.data.tier ?? targetTier;
        loadedTier = actualTier;
        cleanup();
        resolve({ summary: e.data.summary ?? "", tier: actualTier });
      } else if (e.data.type === "error") {
        cleanup();
        reject(new Error(e.data.error || "Local AI error"));
      }
    };
    w.addEventListener("message", handle);
    w.addEventListener("error", onErr);
    w.addEventListener("messageerror", onErr);
    w.postMessage({ id, text, mode, tier: targetTier });
  });
}

export function summarizeWithLocalAi(
  text: string,
  onProgress?: (pct: number, status?: string) => void,
  tier?: LocalAiTier
): Promise<string> {
  return runLocalAi(text, "summarize", onProgress, tier);
}

/** Suggests a short inline continuation only when a model is already resident in Worker RAM. */
export async function suggestGhostCompletion(contextBefore: string): Promise<string> {
  if (!worker || activeJobs > 0 || contextBefore.trim().length < 15) return "";
  try {
    const out = await runLocalAi(contextBefore.slice(-280), "ghost");
    const line = out.split(/\r?\n/)[0]?.trim() ?? "";
    return line.length > 0 && line.length <= 72 ? line : "";
  } catch {
    return "";
  }
}
