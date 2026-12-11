"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowsClockwise, Check, Copy, CopySimple, DownloadSimple, Eye, FilePlus, FloppyDisk, PencilSimple, Play, Robot, TerminalWindow, Trash, X } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import { Panels } from "@/components/shell/Panels";
import { BentoCard } from "@/components/shell/BentoCard";
import { Card, Segmented, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/fields";
import { db } from "@/core/db";
import { emit } from "@/core/events";
import { codeFilesRepo } from "@/core/repos";
import { deleteWithUndo } from "@/features/shared/hooks";
import { streamAI } from "@/lib/aiClient";
import { MarkdownView } from "@/lib/MarkdownView";
import { restartKernel, runPython, useKernel } from "@/lib/pyodide/kernel";
import { strobiSay } from "@/features/strobi/toast";
import { downloadBlob } from "@/lib/utils";
import { RUNNABLE_NOTE, jsDoc, langOf, syntaxCheck, toJs, webDoc } from "./runners";
import type { CmTheme } from "./CodeEditor";

const CodeEditor = dynamic(() => import("./CodeEditor"), { ssr: false, loading: () => <Skeleton className="h-full" /> });
type Project = "code" | "ide";
type OutputTab = "console" | "preview" | "ai";
type ConsoleLine = { level: string; text: string };

const SEED: Record<Project, [string, string][]> = {
  code: [
    ["index.html", "<main>\n  <h1>Hello, StudyQuest</h1>\n  <button id=\"b\">Click me</button>\n</main>"],
    ["style.css", "body { font-family: system-ui; padding: 24px; }\nbutton { padding: 8px 16px; border-radius: 99px; }"],
    ["script.js", "document.getElementById('b').onclick = () => console.log('clicked at', new Date().toLocaleTimeString());\nconsole.log('ready');"],
    ["main.py", "def fib(n):\n    a, b = 0, 1\n    for _ in range(n):\n        a, b = b, a + b\n    return a\n\nprint([fib(i) for i in range(10)])"],
  ],
  ide: [
    ["main.py", "print('Hello from the IDE')"],
    ["utils.js", "export const add = (a, b) => a + b;\nconsole.log(add(2, 3));"],
    ["README.md", "# Project\n\nNotes for this workspace."],
  ],
};

const AI_ACTIONS = [
  ["Explain", "Explain what this code does, step by step."],
  ["Fix", "Find bugs in this code and give a corrected version."],
  ["Complexity", "Analyse time and space complexity."],
  ["Generate tests", "Write unit tests for this code."],
] as const;

export function CodeWorkspace({ project }: { project: Project }) {
  const files = useLiveQuery(
    () => db.codeFiles.where("project").equals(project).filter((f) => !f.deletedAt).toArray(),
    [project],
    undefined
  );
  const [open, setOpen] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [theme, setTheme] = useState<CmTheme>("one-dark");
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [images, setImages] = useState<string[]>([]);
  const [preview, setPreview] = useState("");
  const [stdin, setStdin] = useState("");
  const [stdinOpen, setStdinOpen] = useState(false);
  const [outputTab, setOutputTab] = useState<OutputTab>("console");
  const [running, setRunning] = useState(false);
  const [runMs, setRunMs] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [addingFile, setAddingFile] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);
  const [ai, setAi] = useState({ out: "", busy: false });
  const frame = useRef<HTMLIFrameElement>(null);
  const kernel = useKernel();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (files && files.length === 0) {
      SEED[project].forEach(([name, content]) => void codeFilesRepo.add({ project, name, content, language: langOf(name) }));
    }
  }, [files, project]);

  useEffect(() => {
    const h = (e: MessageEvent) => {
      const d = e.data as { __sq?: number; level: string; text: string } | null;
      if (d?.__sq && e.source === frame.current?.contentWindow) {
        setLines((l) => [...l.slice(-200), { level: d.level, text: d.text }]);
      }
    };
    window.addEventListener("message", h);
    return () => window.removeEventListener("message", h);
  }, []);

  useEffect(() => {
    if (files?.length && !active) {
      setActive(files[0].id);
      setOpen([files[0].id]);
    }
  }, [files, active]);

  const cur = files?.find((f) => f.id === active);
  const [draft, setDraft] = useState<{ id: string; v: string } | null>(null);
  const value = draft && draft.id === cur?.id ? draft.v : cur?.content ?? "";
  const edit = (v: string) => {
    if (!cur) return;
    setDraft({ id: cur.id, v });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void codeFilesRepo.update(cur.id, { content: v }), 400);
  };

  const lang = cur ? langOf(cur.name) : "javascript";
  const isWeb = lang === "html" || lang === "css" || lang === "javascript" || lang === "typescript";
  const hasInputCall = lang === "python" && /\binput\s*\(/.test(value);
  const issue = useMemo(() => (cur && project === "ide" ? syntaxCheck(cur.name, value) : null), [cur, value, project]);

  const run = useCallback(async () => {
    if (!cur) return;
    setRunning(true);
    setLines([]);
    setImages([]);
    setRunMs(null);
    emit("code.ran", { lang });
    const started = performance.now();
    const all = (files ?? []).map((f) => (f.id === cur.id ? { ...f, content: value } : f));
    try {
      if (lang === "python") {
        setOutputTab("console");
        const r = await runPython(value, stdin);
        const outLines: ConsoleLine[] = [
          ...(r?.stdout ? [{ level: "log", text: r.stdout }] : []),
          ...(r?.stderr ? [{ level: "error", text: r.stderr }] : []),
          ...(r?.error ? [{ level: "error", text: r.error }] : []),
          ...(r?.value ? [{ level: "info", text: `=> ${r.value}` }] : []),
        ];
        setImages(r?.images ?? []);
        setLines(outLines.length > 0 ? outLines : r?.images?.length ? [] : [{ level: "info", text: "(no output)" }]);
      } else if (lang === "javascript" || lang === "typescript") {
        setPreview(jsDoc(await toJs(value, cur.name)));
        setOutputTab("console");
      } else if (lang === "html" || lang === "css") {
        setPreview(webDoc(all));
        setOutputTab("preview");
      } else {
        setOutputTab("console");
        setLines([{ level: "warn", text: RUNNABLE_NOTE[lang] ?? "No runner for this file type." }]);
      }
      setRunMs(Math.round(performance.now() - started));
    } catch (e) {
      setOutputTab("console");
      setLines([{ level: "error", text: e instanceof Error ? e.message : "Run failed" }]);
    } finally {
      setRunning(false);
    }
  }, [cur, files, lang, stdin, value]);

  async function ask(prompt: string) {
    setOutputTab("ai");
    setAi({ out: "", busy: true });
    try {
      await streamAI(
        [{ role: "user", content: `${prompt}\n\nFile ${cur?.name}:\n\`\`\`${lang}\n${value.slice(0, 8000)}\n\`\`\`` }],
        {
          system: "You are a concise coding assistant. Use Markdown.",
          onChunk: (t) => setAi({ out: t, busy: true }),
        }
      );
      setAi((a) => ({ ...a, busy: false }));
    } catch (e) {
      setAi({ out: "", busy: false });
      strobiSay(e instanceof Error ? e.message : "AI failed", "error");
    }
  }

  const commitNewFile = async () => {
    const name = newFileName.trim();
    if (!name) {
      setAddingFile(false);
      return;
    }
    const f = await codeFilesRepo.add({ project, name, content: "", language: langOf(name) });
    setActive(f.id);
    setOpen((o) => [...o, f.id]);
    setNewFileName("");
    setAddingFile(false);
  };

  const saveNow = useCallback(async () => {
    if (!cur) return;
    clearTimeout(timer.current);
    await codeFilesRepo.update(cur.id, { content: value });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1400);
  }, [cur, value]);

  const commitRename = async (id: string) => {
    const nextName = renameDraft.trim();
    setRenamingId(null);
    if (!nextName) return;
    await codeFilesRepo.update(id, { name: nextName, language: langOf(nextName) });
    strobiSay(`Renamed to ${nextName}`, "tip");
  };

  const duplicateFile = async (f: { name: string; content: string }) => {
    const dot = f.name.lastIndexOf(".");
    const copyName = dot > 0 ? `${f.name.slice(0, dot)}-copy${f.name.slice(dot)}` : `${f.name}-copy`;
    const created = await codeFilesRepo.add({ project, name: copyName, content: f.content, language: langOf(copyName) });
    setActive(created.id);
    setOpen((o) => [...o, created.id]);
    strobiSay(`Duplicated as ${copyName}`, "tip");
  };

  const copyOutput = async () => {
    const text = lines.map((l) => l.text).join("\n");
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!files) return <Card><Skeleton className="h-full" /></Card>;

  const tree = (
    <BentoCard
      title={project === "ide" ? "Project" : "Files"}
      action={
        <button
          type="button"
          className="btn btn-sm btn-icon"
          aria-label="New file"
          title="New file"
          onClick={() => setAddingFile(true)}
        >
          <FilePlus size={16} />
        </button>
      }
      className="h-full bg-lavender/20"
    >
      <div className="flex h-full min-h-0 flex-col justify-between gap-2">
        <div className="scroll-thin min-h-0 flex-1 space-y-1">
          {addingFile && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitNewFile();
              }}
              className="mb-1.5 flex items-center gap-1"
            >
              <input
                autoFocus
                aria-label="New file name"
                placeholder="e.g. app.py"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setAddingFile(false);
                    setNewFileName("");
                  }
                }}
                className="min-w-0 flex-1 rounded-full border border-border-strong bg-surface px-3 py-1 font-mono text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
              />
              <button type="submit" aria-label="Create file" className="grid size-7 shrink-0 place-items-center rounded-full bg-lime text-ink">
                <Check size={13} weight="bold" />
              </button>
            </form>
          )}
          {files.map((f) =>
            renamingId === f.id ? (
              <form
                key={f.id}
                onSubmit={(e) => {
                  e.preventDefault();
                  void commitRename(f.id);
                }}
                className="flex items-center gap-1"
              >
                <input
                  autoFocus
                  aria-label="Rename file"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => void commitRename(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  className="min-w-0 flex-1 rounded-full border border-border-strong bg-surface px-3 py-1 font-mono text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
                />
              </form>
            ) : (
              <div key={f.id} className={`group flex items-center rounded-full ${f.id === active ? "bg-lime text-ink" : "hover:bg-soft"}`}>
                <button
                  type="button"
                  title="Double-click to rename"
                  className="min-h-9 flex-1 truncate px-3 text-left font-mono text-xs font-bold"
                  onClick={() => {
                    setActive(f.id);
                    setOpen((o) => (o.includes(f.id) ? o : [...o, f.id]));
                  }}
                  onDoubleClick={() => {
                    setRenamingId(f.id);
                    setRenameDraft(f.name);
                  }}
                >
                  {f.name}
                </button>
                <div className={`flex items-center pr-1.5 ${f.id === active ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"} transition-opacity`}>
                  <button
                    type="button"
                    aria-label={`Rename ${f.name}`}
                    title="Rename"
                    className="p-1 text-current/70 hover:text-current transition-colors"
                    onClick={() => {
                      setRenamingId(f.id);
                      setRenameDraft(f.name);
                    }}
                  >
                    <PencilSimple size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Duplicate ${f.name}`}
                    title="Duplicate"
                    className="p-1 text-current/70 hover:text-current transition-colors"
                    onClick={() => void duplicateFile(f)}
                  >
                    <CopySimple size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${f.name}`}
                    title="Delete"
                    className="p-1 text-current/70 hover:text-danger transition-colors"
                    onClick={() => {
                      void deleteWithUndo(codeFilesRepo, f.id, f.name);
                      setOpen((o) => o.filter((x) => x !== f.id));
                      if (active === f.id) setActive(null);
                    }}
                  >
                    <Trash size={13} />
                  </button>
                </div>
              </div>
            )
          )}
        </div>
        <div className="shrink-0 pt-1">
          <Select
            value={theme}
            onChange={(v) => setTheme(v as CmTheme)}
            options={[
              { value: "one-dark", label: "One Dark" },
              { value: "nord", label: "Nord" },
              { value: "dracula", label: "Dracula" },
            ]}
          />
        </div>
      </div>
    </BentoCard>
  );

  const editor = (
    <BentoCard className="h-full !bg-ink !text-paper border-ink" lift={false}>
      <div
        className="flex h-full min-h-0 flex-col gap-2"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            if (cur && !running && kernel.status !== "busy") void run();
          } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void saveNow();
          }
        }}
      >
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto no-scrollbar">
          {open.map((id) => {
            const f = files.find((x) => x.id === id);
            return f ? (
              <span key={id} className={`flex items-center rounded-full border border-white/20 ${id === active ? "bg-paper text-ink" : "text-paper/80 hover:bg-white/10"}`}>
                <button type="button" className="min-h-8 px-3 font-mono text-xs font-bold" onClick={() => setActive(id)}>
                  {f.name}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${f.name}`}
                  className="pr-2.5"
                  onClick={() => {
                    setOpen((o) => o.filter((x) => x !== id));
                    if (active === id) setActive(open.find((x) => x !== id) ?? null);
                  }}
                >
                  <X size={12} />
                </button>
              </span>
            ) : null;
          })}

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {cur && (
              <span className="hidden sm:inline-flex rounded-full border border-white/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-paper/70">
                {lang}
              </span>
            )}
            {cur && (
              <>
                <button
                  type="button"
                  title="Save file (Ctrl+S)"
                  aria-label="Save file"
                  onClick={() => void saveNow()}
                  className="grid size-8 place-items-center rounded-full border border-white/20 text-paper/80 hover:bg-white/10 hover:text-paper transition"
                >
                  {savedNotice ? <Check size={14} weight="bold" className="text-lime" /> : <FloppyDisk size={14} />}
                </button>
                <button
                  type="button"
                  title="Download file"
                  aria-label="Download file"
                  onClick={() => downloadBlob(cur.name, value)}
                  className="grid size-8 place-items-center rounded-full border border-white/20 text-paper/80 hover:bg-white/10 hover:text-paper transition"
                >
                  <DownloadSimple size={14} />
                </button>
              </>
            )}
            {lang === "python" && (kernel.status === "ready" || kernel.status === "busy" || kernel.status === "error") && (
              <button
                type="button"
                title="Restart Python kernel"
                aria-label="Restart Python kernel"
                onClick={() => restartKernel()}
                className="grid size-8 place-items-center rounded-full border border-white/20 text-paper/80 hover:bg-white/10 hover:text-paper transition"
              >
                <ArrowsClockwise size={14} />
              </button>
            )}
            <button
              type="button"
              title="Run (Ctrl+Enter)"
              className="btn btn-lime btn-sm shrink-0"
              onClick={() => void run()}
              disabled={!cur || running || kernel.status === "busy"}
            >
              <Play size={14} weight="fill" />
              {running || kernel.status === "busy" ? "Running…" : "Run"}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden rounded-[20px] border border-white/10">
          {cur ? (
            <CodeEditor value={value} onChange={edit} language={lang} theme={theme} />
          ) : (
            <p className="p-4 text-sm text-paper/60">Open a file from the tree.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2">
            {issue && (
              <p className="font-bold text-[var(--danger)]" role="alert">
                Syntax: {issue}
              </p>
            )}
            {lang === "python" && kernel.status === "loading" && (
              <p className="text-paper/75">{kernel.message}…</p>
            )}
            {lang === "python" && kernel.status === "error" && (
              <p className="text-[var(--danger)]">{kernel.message}</p>
            )}
          </div>
          <span className="text-paper/50 font-mono hidden sm:inline">
            {savedNotice ? "Saved ✓" : "Ctrl+S save · Ctrl+Enter run"}
          </span>
        </div>
      </div>
    </BentoCard>
  );

  const tabOptions: { value: OutputTab; label: string }[] = isWeb
    ? [
        { value: "console", label: "Console" },
        { value: "preview", label: "Preview" },
        { value: "ai", label: "AI" },
      ]
    : [
        { value: "console", label: "Console" },
        { value: "ai", label: "AI" },
      ];

  const activeTab: OutputTab = !isWeb && outputTab === "preview" ? "console" : outputTab;

  const out = (
    <BentoCard
      title={activeTab === "preview" ? "Preview" : activeTab === "ai" ? "AI Copilot" : "Console"}
      action={
        <div className="flex items-center gap-1.5">
          <Segmented<OutputTab> value={activeTab} onChange={setOutputTab} options={tabOptions} />
        </div>
      }
      className="h-full"
    >
      <div className="flex h-full min-h-0 flex-col gap-2">
        {/* Quick AI actions + Console controls */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            {AI_ACTIONS.map(([l, p]) => (
              <button
                key={l}
                type="button"
                className="chip !min-h-7 !px-2.5 text-[11px] font-bold hover:bg-lavender/50"
                disabled={ai.busy || !cur}
                onClick={() => void ask(p)}
              >
                {l}
              </button>
            ))}
          </div>

          {activeTab === "console" && (
            <div className="flex items-center gap-1 ml-auto">
              {lang === "python" && (
                <button
                  type="button"
                  onClick={() => setStdinOpen((v) => !v)}
                  aria-expanded={stdinOpen || hasInputCall}
                  className={`chip !min-h-7 !px-2.5 text-[11px] font-bold ${
                    stdinOpen || stdin.trim() || hasInputCall
                      ? "bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)] border-border-strong"
                      : "bg-surface text-muted hover:text-fg"
                  }`}
                >
                  Stdin{stdin.trim() ? ` (${stdin.trim().split("\n").length})` : ""}
                </button>
              )}
              {lines.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-label="Copy console output"
                    title="Copy output"
                    onClick={() => void copyOutput()}
                    className="grid size-7 place-items-center rounded-full border border-line bg-surface text-muted hover:text-fg transition"
                  >
                    {copied ? <Check size={13} weight="bold" /> : <Copy size={13} />}
                  </button>
                  <button
                    type="button"
                    aria-label="Clear console"
                    title="Clear console"
                    onClick={() => {
                      setLines([]);
                      setImages([]);
                      setRunMs(null);
                    }}
                    className="grid size-7 place-items-center rounded-full border border-line bg-surface text-muted hover:text-fg transition"
                  >
                    <Trash size={13} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Optional Stdin input for Python input() */}
        {activeTab === "console" && lang === "python" && (stdinOpen || hasInputCall || stdin.length > 0) && (
          <div className="rounded-[16px] border border-line/50 bg-surface-2/80 p-2 shrink-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="sq-stdin" className="text-[11px] font-bold text-fg">
                Program Input (stdin) — one line per <code className="font-mono">input()</code>
              </label>
              {stdin && (
                <button type="button" onClick={() => setStdin("")} className="text-[10px] font-bold text-muted hover:text-fg">
                  Clear
                </button>
              )}
            </div>
            <textarea
              id="sq-stdin"
              rows={2}
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              placeholder={"Alice\n42"}
              spellCheck={false}
              className="w-full resize-y rounded-xl border border-line/60 bg-surface px-2.5 py-1.5 font-mono text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
            />
          </div>
        )}

        {/* Active Output Tab Body */}
        {activeTab === "console" && (
          <div className="flex min-h-0 flex-1 flex-col gap-1.5">
            <div className="scroll-thin min-h-0 flex-1 rounded-[18px] bg-ink p-3.5 font-mono text-xs text-paper" role="log" aria-label="Console">
              {lines.length === 0 && images.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-1 text-center opacity-60">
                  <TerminalWindow size={22} />
                  <span>Press Run or Ctrl+Enter to execute {cur?.name ?? "code"}.</span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {lines.map((l, i) => (
                    <pre
                      key={i}
                      className={`whitespace-pre-wrap break-words leading-relaxed ${
                        l.level === "error"
                          ? "text-[var(--danger)]"
                          : l.level === "warn"
                            ? "text-[var(--warning)]"
                            : l.level === "info"
                              ? "text-paper/70"
                              : ""
                      }`}
                    >
                      {l.text}
                    </pre>
                  ))}
                  {images.map((b, i) => (
                    <img key={i} alt={`Plot output ${i + 1}`} src={`data:image/png;base64,${b}`} className="mt-2 max-w-full rounded-xl bg-white p-1" />
                  ))}
                </div>
              )}
            </div>
            {runMs !== null && (
              <p className="text-right font-mono text-[10px] text-muted shrink-0">Ran in {runMs} ms</p>
            )}
          </div>
        )}

        {/* Keep web sandbox iframe mounted when preview exists so JS/TS console.log runs even on the Console tab */}
        {isWeb && preview && (
          <iframe
            ref={frame}
            title="Live preview"
            sandbox="allow-scripts"
            srcDoc={preview}
            className={
              activeTab === "preview"
                ? "min-h-0 flex-1 w-full rounded-[18px] border border-line/20 bg-white"
                : "hidden"
            }
          />
        )}

        {activeTab === "preview" && !preview && (
          <div className="min-h-0 flex-1">
            <div className="grid h-full place-items-center rounded-[18px] border border-dashed border-line/40 bg-soft/40 p-4 text-center">
              <div className="flex flex-col items-center gap-1.5 text-muted">
                <Eye size={22} />
                <p className="text-xs font-semibold">
                  Click <span className="font-bold text-fg">Run</span> to render HTML/CSS/JS preview
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === "ai" && (
          <div className="scroll-thin min-h-0 flex-1 rounded-[18px] border border-line/20 bg-lavender/25 p-3.5">
            {ai.out ? (
              <MarkdownView source={ai.out} className="!text-xs" />
            ) : ai.busy ? (
              <div className="flex items-center gap-2 text-xs font-bold text-muted">
                <Robot size={16} className="text-violet animate-pulse" />
                Thinking…
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-xs text-muted">
                <Robot size={22} className="text-violet" />
                <span>Pick Explain, Fix, Complexity, or Generate tests above.</span>
              </div>
            )}
          </div>
        )}
      </div>
    </BentoCard>
  );

  return (
    <Panels
      className="lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] sm:grid-cols-2"
      panels={[
        { id: "files", label: "Files", className: "lg:col-span-2 sm:col-span-2", node: tree },
        { id: "editor", label: "Editor", className: "lg:col-span-6", node: editor },
        { id: "out", label: "Output", className: "lg:col-span-4", node: out },
      ]}
    />
  );
}
