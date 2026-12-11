export interface PyResult {
  stdout: string;
  stderr: string;
  error?: string;
  images: string[];
  value?: string;
}

export function createStdinReader(stdin?: string): () => string | null {
  if (!stdin) return () => null;
  const lines = stdin.replace(/\r\n/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  let idx = 0;
  return () => (idx < lines.length ? lines[idx++] : null);
}

export function normalizePyResult(raw: unknown): PyResult {
  if (!raw || typeof raw !== "object") {
    return {
      stdout: "",
      stderr: "",
      error: "Python runner returned no result. Please try again.",
      images: [],
    };
  }
  const r = raw as Partial<PyResult>;
  const out: PyResult = {
    stdout: typeof r.stdout === "string" ? r.stdout : "",
    stderr: typeof r.stderr === "string" ? r.stderr : "",
    images: Array.isArray(r.images) ? r.images.filter((x): x is string => typeof x === "string") : [],
  };
  if (typeof r.error === "string") out.error = r.error;
  if (typeof r.value === "string") out.value = r.value;
  return out;
}
