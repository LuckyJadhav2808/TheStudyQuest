"use client";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { askAI } from "@/lib/aiClient";
import {
  buildDiagramPrompt,
  DIAGRAM_TYPE_OPTIONS,
  MERMAID_ARCHITECT_SYSTEM,
  sanitizeMermaidCode,
  type MermaidDiagramType,
} from "@/lib/aiPrompting";
import { renderCachedDiagramSvg } from "@/lib/diagramCache";
import { convertMermaidToExcalidraw } from "@/lib/mermaidToExcalidraw";
import { SketchPanel } from "./SketchModal";

const MERMAID_TEMPLATES: { label: string; code: string }[] = [
  {
    label: "Flowchart",
    code: 'graph TD\n  A["Read Chapter<br/>Highlight Key Terms"] --> B{Understood?}\n  B -- Yes --> C["Solve Practice<br/>Problems"]\n  B -- No --> D["Review Summary<br/>& Examples"]\n  D --> B',
  },
  {
    label: "Mindmap",
    code: "mindmap\n  root((Study Topic))\n    Core Concepts\n      Definition\n      Key Formula\n    Examples\n      Case A\n      Case B\n    Exam Tips",
  },
  {
    label: "Timeline",
    code: "timeline\n  title Study & Revision Plan\n  Week 1 : Read Chapters 1-3 : Make Summary\n  Week 2 : Practice Past Papers : Flashcards\n  Week 3 : Timed Mock Exam : Final Review",
  },
  {
    label: "Sequence",
    code: "sequenceDiagram\n  participant Client\n  participant Server\n  participant DB\n  Client->>Server: Request data\n  Server->>DB: Query records\n  DB-->>Server: Rows\n  Server-->>Client: JSON Response",
  },
  {
    label: "ER Diagram",
    code: "erDiagram\n  STUDENT ||--o{ ENROLLMENT : registers\n  COURSE ||--o{ ENROLLMENT : contains\n  STUDENT {\n    string name\n    int id\n  }",
  },
  {
    label: "Class",
    code: "classDiagram\n  class Animal {\n    +String name\n    +speak()\n  }\n  class Dog {\n    +bark()\n  }\n  Animal <|-- Dog",
  },
  {
    label: "Pie Chart",
    code: 'pie title Weekly Study Time\n  "Problem Solving" : 45\n  "Reading & Notes" : 30\n  "Flashcards" : 25',
  },
];

type ExcalidrawModule = typeof import("@excalidraw/excalidraw");

export function MermaidModal({
  open,
  onClose,
  onInsert,
  onInsertImage,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (block: string) => void;
  onInsertImage?: (dataUrl: string, alt: string) => void;
}) {
  const [tab, setTab] = useState<"ai" | "sketch" | "excalidraw" | "mermaid">("ai");
  const [code, setCode] = useState(MERMAID_TEMPLATES[0].code);
  const [aiDesc, setAiDesc] = useState("");
  const [diagramType, setDiagramType] = useState<MermaidDiagramType>("auto");
  const [aiBusy, setAiBusy] = useState(false);
  const [err, setErr] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const [exMod, setExMod] = useState<ExcalidrawModule | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const pendingSceneRef = useRef<{ elements: readonly Record<string, unknown>[]; files?: Record<string, unknown> } | null>(null);
  const [canvasBusy, setCanvasBusy] = useState(false);
  const sketchBlockRef = useRef<(() => string) | null>(null);

  useEffect(() => {
    if (!open || tab !== "excalidraw" || exMod) return;
    let cancelled = false;
    void import("@excalidraw/excalidraw").then((m) => {
      if (!cancelled) setExMod(m);
    });
    return () => {
      cancelled = true;
    };
  }, [open, tab, exMod]);

  useEffect(() => {
    if (!open || (tab !== "mermaid" && tab !== "ai")) return;
    let alive = true;
    const t = setTimeout(() => {
      if (!host.current) return;
      const dark = typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian";
      void renderCachedDiagramSvg("mermaid", code, dark, "classic")
        .then((svg) => {
          if (!alive || !host.current) return;
          host.current.innerHTML = svg;
          setErr("");
        })
        .catch((e: unknown) => {
          if (!alive) return;
          setErr(e instanceof Error ? e.message.slice(0, 140) : "Syntax error");
        });
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [code, open, tab]);

  const handleGenerateAiDiagram = async () => {
    const prompt = aiDesc.trim();
    if (!prompt || aiBusy) return;
    setAiBusy(true);
    setErr("");
    try {
      const raw = await askAI(
        buildDiagramPrompt(prompt, diagramType),
        MERMAID_ARCHITECT_SYSTEM,
        undefined,
        undefined,
        { contextMode: "open", includeRefs: false }
      );
      let cleaned = sanitizeMermaidCode(raw);
      if (!cleaned) {
        setErr("AI returned an empty diagram. Try being more specific.");
        return;
      }

      // 1-shot silent Mermaid parse check + automatic self-repair if syntax has an error
      try {
        const mermaid = (await import("mermaid")).default;
        await mermaid.parse(cleaned);
      } catch (parseErr) {
        const msg = parseErr instanceof Error ? parseErr.message.slice(0, 160) : "Syntax error";
        const repairedRaw = await askAI(
          `Fix the syntax error in this Mermaid diagram while keeping all concepts and labels.\nError: ${msg}\n\n\`\`\`mermaid\n${cleaned}\n\`\`\``,
          MERMAID_ARCHITECT_SYSTEM,
          undefined,
          undefined,
          { contextMode: "open", includeRefs: false }
        ).catch(() => "");
        const repaired = sanitizeMermaidCode(repairedRaw);
        if (repaired) cleaned = repaired;
      }

      setCode(cleaned);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to generate diagram.");
    } finally {
      setAiBusy(false);
    }
  };

  const handleFixWithAi = async () => {
    if (aiBusy || !err) return;
    setAiBusy(true);
    try {
      const raw = await askAI(
        `Fix the syntax error in this Mermaid diagram while keeping all concepts and labels.\nError: ${err}\n\n\`\`\`mermaid\n${code}\n\`\`\``,
        MERMAID_ARCHITECT_SYSTEM,
        undefined,
        undefined,
        { contextMode: "open", includeRefs: false }
      );
      const cleaned = sanitizeMermaidCode(raw);
      if (cleaned) {
        setCode(cleaned);
        setErr("");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not auto-fix diagram.");
    } finally {
      setAiBusy(false);
    }
  };

  const handleInsertExcalidraw = async () => {
    const api = apiRef.current;
    if (!api || !exMod) return;
    const elements = api.getSceneElements().filter((el) => !el.isDeleted);
    if (!elements.length) return;
    const svg = await exMod.exportToSvg({
      elements,
      appState: {
        ...api.getAppState(),
        exportWithDarkMode: false,
        exportBackground: true,
        viewBackgroundColor: "#ffffff",
      },
      files: api.getFiles(),
    });
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const xml = new XMLSerializer().serializeToString(svg);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    if (onInsertImage) {
      onInsertImage(dataUrl, "Diagram");
    } else {
      onInsert(`\n![Diagram](${dataUrl})\n`);
    }
    onClose();
  };

  const handleEditInCanvas = async () => {
    if (canvasBusy) return;
    setCanvasBusy(true);
    setErr("");
    try {
      const scene = await convertMermaidToExcalidraw(code);
      pendingSceneRef.current = { elements: scene.elements, files: scene.files };
      setTab("excalidraw");
      if (apiRef.current) {
        apiRef.current.updateScene({
          elements: scene.elements as never,
        });
        if (scene.files) {
          apiRef.current.addFiles(Object.values(scene.files) as never);
        }
        apiRef.current.scrollToContent(scene.elements as never, { fitToContent: true });
        pendingSceneRef.current = null;
      }
    } catch (e) {
      setErr(
        e instanceof Error
          ? `Could not convert to Excalidraw: ${e.message.slice(0, 140)}`
          : "This Mermaid diagram type cannot be converted to Excalidraw yet."
      );
    } finally {
      setCanvasBusy(false);
    }
  };

  const handleInsertMermaid = () => {
    onInsert("\n```mermaid\n" + sanitizeMermaidCode(code) + "\n```\n");
    onClose();
  };

  const ExcalidrawComp = exMod?.Excalidraw;

  return (
    <Modal open={open} onClose={onClose} title="Diagram builder" wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={tab}
            onChange={(v) => setTab(v as "ai" | "sketch" | "excalidraw" | "mermaid")}
            options={[
              { value: "ai", label: "AI Generate" },
              { value: "sketch", label: "Quick Sketch" },
              { value: "excalidraw", label: "Excalidraw" },
              { value: "mermaid", label: "Mermaid Code" },
            ]}
          />
          {tab === "excalidraw" && (
            <span className="text-xs text-muted">
              Draw flowcharts, mind maps, Venn diagrams, or labeled sketches
            </span>
          )}
        </div>

        {tab === "ai" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {DIAGRAM_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDiagramType(opt.id)}
                  className={`chip !min-h-7 !px-2.5 text-xs font-bold transition ${
                    diagramType === opt.id
                      ? "border-border-strong bg-primary text-on-primary"
                      : "bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                className="input flex-1 text-xs"
                value={aiDesc}
                onChange={(e) => setAiDesc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleGenerateAiDiagram();
                  }
                }}
                placeholder="Describe any diagram (e.g. OAuth2 PKCE login flow, TCP 3-way handshake, B-Tree split)…"
              />
              <button
                type="button"
                disabled={aiBusy || !aiDesc.trim()}
                onClick={() => void handleGenerateAiDiagram()}
                className="btn btn-lime btn-sm shrink-0"
              >
                {aiBusy ? "Generating…" : "Generate"}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <textarea
                  className="input !min-h-60 font-mono text-xs"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-label="Generated Mermaid source"
                />
                {err && (
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleFixWithAi()}
                    className="btn btn-sm self-start border-danger/40 text-danger"
                  >
                    {aiBusy ? "Fixing…" : "Auto-fix syntax with AI"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={canvasBusy || !code.trim()}
                  onClick={() => void handleEditInCanvas()}
                  className="btn btn-sm self-start bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                >
                  {canvasBusy ? "Converting…" : "Edit in Canvas (Excalidraw)"}
                </button>
              </div>
              <div className="min-h-60 overflow-auto rounded-[24px] border border-line/30 bg-white p-3 text-ink">
                <div ref={host} />
                {err && <p className="mt-2 text-xs text-[var(--danger-text)]">{err}</p>}
              </div>
            </div>
          </div>
        ) : tab === "sketch" ? (
          <SketchPanel open={open} getBlockRef={sketchBlockRef} />
        ) : tab === "excalidraw" ? (
          <div className="h-[420px] w-full overflow-hidden rounded-2xl border border-line/40 bg-white text-ink">
            {ExcalidrawComp ? (
              <ExcalidrawComp
                excalidrawAPI={(api) => {
                  apiRef.current = api;
                  const pending = pendingSceneRef.current;
                  if (pending) {
                    setTimeout(() => {
                      api.updateScene({ elements: pending.elements as never });
                      if (pending.files) api.addFiles(Object.values(pending.files) as never);
                      api.scrollToContent(pending.elements as never, { fitToContent: true });
                      pendingSceneRef.current = null;
                    }, 80);
                  }
                }}
                UIOptions={{
                  canvasActions: {
                    loadScene: false,
                    saveToActiveFile: false,
                    export: false,
                    toggleTheme: true,
                  },
                }}
              />
            ) : (
              <div className="grid h-full place-items-center text-xs text-muted">
                Loading diagram canvas...
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {MERMAID_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => setCode(tpl.code)}
                  className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <textarea
                  className="input !min-h-64 font-mono text-xs"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-label="Mermaid source"
                />
                <p className="text-[11px] text-muted">
                  Tip: Use <code className="font-mono">&lt;br/&gt;</code> inside quotes for multiline node labels.
                </p>
                <button
                  type="button"
                  disabled={canvasBusy || !code.trim()}
                  onClick={() => void handleEditInCanvas()}
                  className="btn btn-sm self-start bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                >
                  {canvasBusy ? "Converting…" : "Edit in Canvas (Excalidraw)"}
                </button>
              </div>
              <div className="min-h-64 overflow-auto rounded-[24px] border border-line/30 bg-white p-3 text-ink">
                <div ref={host} />
                {err && <p className="text-xs text-[var(--danger-text)]">{err}</p>}
              </div>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-lime btn-sm"
            onClick={() => {
              if (tab === "sketch") {
                const block = sketchBlockRef.current?.();
                if (block) onInsert(block);
                onClose();
              } else if (tab === "excalidraw") void handleInsertExcalidraw();
              else handleInsertMermaid();
            }}
          >
            Insert diagram
          </button>
        </div>
      </div>
    </Modal>
  );
}
