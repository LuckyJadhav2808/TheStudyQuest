"use client";
import "@excalidraw/excalidraw/index.css";
import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { renderMermaid } from "@/lib/markdown";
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
  const [tab, setTab] = useState<"sketch" | "excalidraw" | "mermaid">("sketch");
  const [code, setCode] = useState(MERMAID_TEMPLATES[0].code);
  const [err, setErr] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const [exMod, setExMod] = useState<ExcalidrawModule | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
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
    if (!open || tab !== "mermaid") return;
    const t = setTimeout(() => {
      if (!host.current) return;
      renderMermaid(host.current, code, "mm" + Math.random().toString(36).slice(2))
        .then(() => setErr(""))
        .catch((e: unknown) => setErr(e instanceof Error ? e.message.slice(0, 120) : "Syntax error"));
    }, 300);
    return () => clearTimeout(t);
  }, [code, open, tab]);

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

  const handleInsertMermaid = () => {
    onInsert("\n```mermaid\n" + code + "\n```\n");
    onClose();
  };

  const ExcalidrawComp = exMod?.Excalidraw;

  return (
    <Modal open={open} onClose={onClose} title="Diagram builder" wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={tab}
            onChange={(v) => setTab(v as "sketch" | "excalidraw" | "mermaid")}
            options={[
              { value: "sketch", label: "Quick Sketch (SVG)" },
              { value: "excalidraw", label: "Visual Canvas (Excalidraw)" },
              { value: "mermaid", label: "Mermaid Templates" },
            ]}
          />
          {tab === "excalidraw" && (
            <span className="text-xs text-muted">
              Draw flowcharts, mind maps, Venn diagrams, or labeled sketches
            </span>
          )}
        </div>

        {tab === "sketch" ? (
          <SketchPanel open={open} getBlockRef={sketchBlockRef} />
        ) : tab === "excalidraw" ? (
          <div className="h-[420px] w-full overflow-hidden rounded-2xl border border-line/40 bg-white text-ink">
            {ExcalidrawComp ? (
              <ExcalidrawComp
                excalidrawAPI={(api) => {
                  apiRef.current = api;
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
