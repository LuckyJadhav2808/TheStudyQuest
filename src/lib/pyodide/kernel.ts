"use client";
import { create } from "zustand";
import { createStdinReader, normalizePyResult, type PyResult } from "./result";

export type { PyResult };
interface KState {
  status: "idle" | "loading" | "ready" | "busy" | "error";
  message: string;
}
export const useKernel = create<KState>(() => ({ status: "idle", message: "" }));

type PendingCall = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
};

let worker: Worker | null = null;
let booting: Promise<void> | null = null;
let nextId = 1;
const pending = new Map<number, PendingCall>();
const mountedFiles = new Map<string, string | File>();

function resetWorkerState(errMsg?: string): void {
  for (const [, call] of pending) {
    call.reject(new Error(errMsg ?? "Python worker stopped"));
  }
  pending.clear();
  worker?.terminate();
  worker = null;
  booting = null;
}

function ensureWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./pyodide.worker.ts", import.meta.url));
  w.onmessage = (ev: MessageEvent<{ id?: number; ok?: boolean; result?: unknown; error?: string; type?: string; message?: string }>) => {
    const data = ev.data;
    if (!data) return;
    if (data.type === "progress" && typeof data.message === "string") {
      useKernel.setState({ message: data.message });
      return;
    }
    if (typeof data.id === "number") {
      const call = pending.get(data.id);
      if (!call) return;
      pending.delete(data.id);
      if (data.ok) call.resolve(data.result);
      else call.reject(new Error(data.error || "Python worker error"));
    }
  };
  w.onerror = (ev) => {
    const msg = ev.message || (ev.filename ? `Worker error in ${ev.filename}:${ev.lineno}` : "Failed to load Python worker");
    useKernel.setState({ status: "error", message: msg });
    resetWorkerState(msg);
  };
  w.onmessageerror = () => {
    const msg = "Failed to communicate with Python worker";
    useKernel.setState({ status: "error", message: msg });
    resetWorkerState(msg);
  };
  worker = w;
  return w;
}

function callWorker<T>(payload: Record<string, unknown>, transferList?: Transferable[]): Promise<T> {
  const w = ensureWorker();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, {
      resolve: (v) => resolve(v as T),
      reject,
    });
    if (transferList?.length) w.postMessage({ ...payload, id }, transferList);
    else w.postMessage({ ...payload, id });
  });
}

async function pushToWorker(path: string, source: string | File): Promise<void> {
  if (typeof source === "string") {
    await callWorker<void>({ type: "writeFile", path, data: source });
    return;
  }
  const bytes = new Uint8Array(await source.arrayBuffer());
  await callWorker<void>({ type: "writeFile", path, data: bytes }, [bytes.buffer]);
}

export function bootKernel(): Promise<void> {
  if (booting) return booting;
  useKernel.setState({ status: "loading", message: "Starting worker" });
  booting = callWorker<void>({ type: "init" })
    .then(async () => {
      for (const [path, source] of mountedFiles) {
        await pushToWorker(path, source);
      }
      useKernel.setState({ status: "ready", message: "Python ready" });
    })
    .catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : "Failed to load Python";
      resetWorkerState(msg);
      useKernel.setState({ status: "error", message: msg });
      throw e;
    });
  return booting;
}

interface MainPyodide {
  runPythonAsync: (code: string) => Promise<unknown>;
  runPython: (code: string) => unknown;
  loadPackagesFromImports: (code: string) => Promise<void>;
  setStdout: (o: { batched: (s: string) => void }) => void;
  setStderr: (o: { batched: (s: string) => void }) => void;
  setStdin?: (o: { stdin: () => string | null }) => void;
  FS: { writeFile: (p: string, d: string | Uint8Array) => void };
}

let mainThreadPy: Promise<MainPyodide> | null = null;
let useMainThreadFallback = false;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function getMainThreadPyodide(): Promise<MainPyodide> {
  if (mainThreadPy) return mainThreadPy;
  mainThreadPy = (async () => {
    const g = globalThis as typeof globalThis & {
      loadPyodide?: (o: { indexURL: string }) => Promise<MainPyodide>;
    };
    const cdns = [
      "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/",
      "https://unpkg.com/pyodide@0.26.4/",
    ];
    let loadedCdn = cdns[0];
    if (typeof g.loadPyodide !== "function") {
      let lastErr: unknown;
      for (const cdn of cdns) {
        try {
          await loadScript(cdn + "pyodide.js");
          if (typeof g.loadPyodide === "function") {
            loadedCdn = cdn;
            break;
          }
        } catch (e) {
          lastErr = e;
        }
      }
      if (typeof g.loadPyodide !== "function") {
        throw lastErr instanceof Error ? lastErr : new Error("Failed to load Pyodide");
      }
    }
    const py = await g.loadPyodide({ indexURL: loadedCdn });
    for (const [path, source] of mountedFiles) {
      if (typeof source === "string") py.FS.writeFile(path, source);
      else py.FS.writeFile(path, new Uint8Array(await source.arrayBuffer()));
    }
    return py;
  })().catch((e) => {
    mainThreadPy = null;
    throw e;
  });
  return mainThreadPy;
}

async function runOnMainThread(code: string, stdin?: string): Promise<PyResult> {
  useKernel.setState({ status: "loading", message: "Using main-thread Python fallback" });
  const py = await getMainThreadPyodide();
  useKernel.setState({ status: "busy", message: "Running" });
  let stdout = "";
  let stderr = "";
  py.setStdout({ batched: (s) => { stdout += s + "\n"; } });
  py.setStderr({ batched: (s) => { stderr += s + "\n"; } });
  try {
    py.setStdin?.({ stdin: createStdinReader(stdin) });
  } catch {
    /* ignore */
  }
  const res: PyResult = { stdout: "", stderr: "", images: [] };
  try {
    await py.loadPackagesFromImports(code);
    const v = await py.runPythonAsync(code);
    if (v !== undefined && v !== null) res.value = String(v);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    res.error = /EOFError|Errno 29|I\/O error/i.test(msg)
      ? `${msg}\n\nTip: Your code called input(). Add one value per line in the Stdin box and click Run.`
      : msg;
  }
  res.stdout = stdout;
  res.stderr = stderr;
  useKernel.setState({ status: "ready", message: "Python ready" });
  return res;
}

export async function runPython(code: string, stdin?: string): Promise<PyResult> {
  if (useMainThreadFallback) {
    return runOnMainThread(code, stdin);
  }
  try {
    await bootKernel();
    useKernel.setState({ status: "busy", message: "Running" });
    const raw = await callWorker<PyResult>({ type: "run", code, stdin });
    return normalizePyResult(raw);
  } catch {
    // If Web Worker fails (stale SW chunk, extension/CSP interference, or CDN issue),
    // automatically fall back to main-thread Pyodide so Python code still runs.
    useMainThreadFallback = true;
    return runOnMainThread(code, stdin);
  } finally {
    if (useKernel.getState().status === "busy") {
      useKernel.setState({ status: "ready", message: "Python ready" });
    }
  }
}

/** Stage a dataset/text file lazily; zero-copy transferred to the worker if booted, or on first Python run. */
export async function writePyFile(path: string, data: string | File): Promise<void> {
  mountedFiles.set(path, data);
  if (worker && useKernel.getState().status === "ready") {
    await pushToWorker(path, data);
  }
}

export async function removePyFile(path: string): Promise<void> {
  mountedFiles.delete(path);
  if (worker && useKernel.getState().status === "ready") {
    await callWorker<void>({ type: "removeFile", path });
  }
}

/** Interrupt = terminate the worker. State is lost, like restarting a kernel. */
export function restartKernel(): void {
  resetWorkerState("Kernel restarted");
  useKernel.setState({ status: "idle", message: "Kernel restarted" });
}
