"use client";
import { create } from "zustand";
import { normalizePyResult, type PyResult } from "./result";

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

export async function runPython(code: string, stdin?: string): Promise<PyResult> {
  await bootKernel();
  useKernel.setState({ status: "busy", message: "Running" });
  try {
    const raw = await callWorker<PyResult>({ type: "run", code, stdin });
    return normalizePyResult(raw);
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
