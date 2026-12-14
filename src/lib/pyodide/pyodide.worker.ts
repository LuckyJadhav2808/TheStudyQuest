/// <reference lib="webworker" />
import { createStdinReader, type PyResult } from "./result";

export type { PyResult };

interface PyodideLike {
  runPythonAsync: (code: string) => Promise<unknown>;
  runPython: (code: string) => unknown;
  loadPackagesFromImports: (code: string) => Promise<void>;
  setStdout: (o: { batched: (s: string) => void }) => void;
  setStderr: (o: { batched: (s: string) => void }) => void;
  setStdin?: (o: { stdin: () => string | null }) => void;
  FS: { writeFile: (p: string, d: string | Uint8Array) => void; unlink: (p: string) => void };
}

type WorkerReq =
  | { id: number; type: "init" }
  | { id: number; type: "run"; code: string; stdin?: string }
  | { id: number; type: "writeFile"; path: string; data: string | Uint8Array }
  | { id: number; type: "removeFile"; path: string };

const CDNS = [
  "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/",
  "https://unpkg.com/pyodide@0.26.4/",
];
let py: PyodideLike | null = null;

const FIGS = `
import sys, io, base64
def __sq_figs():
    if 'matplotlib.pyplot' not in sys.modules:
        return []
    import matplotlib.pyplot as plt
    out = []
    for n in plt.get_fignums():
        b = io.BytesIO()
        plt.figure(n).savefig(b, format='png', bbox_inches='tight')
        out.append(base64.b64encode(b.getvalue()).decode())
    plt.close('all')
    return out
`;

async function loadFromCdn(cdn: string): Promise<PyodideLike> {
  const g = globalThis as typeof globalThis & {
    importScripts?: (...urls: string[]) => void;
    loadPyodide?: (o: { indexURL: string }) => Promise<PyodideLike>;
  };
  let importScriptsErr = "";
  if (typeof g.loadPyodide !== "function" && typeof g.importScripts === "function") {
    try {
      g.importScripts(cdn + "pyodide.js");
    } catch (e) {
      importScriptsErr = e instanceof Error ? e.message || e.name : String(e);
    }
  }
  if (typeof g.loadPyodide === "function") {
    return g.loadPyodide({ indexURL: cdn });
  }
  const url = cdn + "pyodide.mjs";
  try {
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as {
      loadPyodide: (o: { indexURL: string }) => Promise<PyodideLike>;
    };
    return await mod.loadPyodide({ indexURL: cdn });
  } catch (e) {
    const esmErr = e instanceof Error ? e.message || e.name : String(e);
    throw new Error(`${cdn}: ${esmErr}${importScriptsErr ? ` / ${importScriptsErr}` : ""}`);
  }
}

async function loadPyodideRuntime(): Promise<PyodideLike> {
  const errors: string[] = [];
  for (const cdn of CDNS) {
    try {
      return await loadFromCdn(cdn);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  throw new Error(
    `Could not load Python runtime from CDN (check network/adblocker or offline cache). Details: ${errors.join(" | ")}`
  );
}

async function initRuntime(): Promise<void> {
  if (py) return;
  self.postMessage({ type: "progress", message: "Downloading Python runtime" });
  py = await loadPyodideRuntime();
  self.postMessage({ type: "progress", message: "Preparing environment" });
  py.runPython("import os; os.environ['MPLBACKEND']='AGG'");
  py.runPython(FIGS);
  self.postMessage({ type: "progress", message: "Ready" });
}

async function runCode(code: string, stdin?: string): Promise<PyResult> {
  if (!py) throw new Error("Python is not loaded yet");
  let stdout = "";
  let stderr = "";
  py.setStdout({ batched: (s) => { stdout += s + "\n"; } });
  py.setStderr({ batched: (s) => { stderr += s + "\n"; } });
  try {
    py.setStdin?.({ stdin: createStdinReader(stdin) });
  } catch {
    /* ignore if setStdin is unsupported */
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
  try {
    const figs = py.runPython("__sq_figs()") as { toJs?: () => string[]; destroy?: () => void } | string[];
    res.images = Array.isArray(figs) ? figs : figs.toJs?.() ?? [];
  } catch {
    /* no figures */
  }
  res.stdout = stdout;
  res.stderr = stderr;
  return res;
}

self.onmessage = async (ev: MessageEvent<WorkerReq>) => {
  const msg = ev.data;
  if (!msg || typeof msg.id !== "number") return;
  try {
    if (msg.type === "init") {
      await initRuntime();
      self.postMessage({ id: msg.id, ok: true, result: null });
    } else if (msg.type === "run") {
      const result = await runCode(msg.code, msg.stdin);
      self.postMessage({ id: msg.id, ok: true, result });
    } else if (msg.type === "writeFile") {
      py?.FS.writeFile(msg.path, msg.data);
      self.postMessage({ id: msg.id, ok: true, result: null });
    } else if (msg.type === "removeFile") {
      try {
        py?.FS.unlink(msg.path);
      } catch {
        /* ignore missing file */
      }
      self.postMessage({ id: msg.id, ok: true, result: null });
    }
  } catch (err) {
    const detail =
      err instanceof Error
        ? err.message || err.name
        : typeof err === "string" && err
          ? err
          : "Unknown Python worker error";
    self.postMessage({
      id: msg.id,
      ok: false,
      error: `[${msg.type}] ${detail}`,
    });
  }
};
