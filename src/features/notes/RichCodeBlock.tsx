"use client";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useRouter } from "next/navigation";
import { ArrowsOutSimple, Check, Code, Copy, Graph, PencilSimple, Sparkle, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { whiteboardsRepo } from "@/core/repos";
import { strobiSay } from "@/features/strobi/toast";
import { askAI } from "@/lib/aiClient";
import { MERMAID_ARCHITECT_SYSTEM, sanitizeMermaidCode } from "@/lib/aiPrompting";
import { mountMarkmap, normalizeDiagramLang, renderCachedDiagramSvg, type MermaidLook } from "@/lib/diagramCache";
import { convertMermaidToExcalidraw } from "@/lib/mermaidToExcalidraw";

function RichCodeBlockView({ node, editor, getPos }: NodeViewProps) {
  const router = useRouter();
  const language = (node.attrs.language as string | undefined) ?? "";
  const diagKind = normalizeDiagramLang(language);
  const code = node.textContent;
  const [showCode, setShowCode] = useState(false);
  const [look, setLook] = useState<MermaidLook>("classic");
  const [expanded, setExpanded] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [canvasBusy, setCanvasBusy] = useState(false);
  const [svg, setSvg] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const mmRef = useRef<SVGSVGElement>(null);

  const isDark =
    typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian";

  useEffect(() => {
    if (!diagKind || showCode) return;
    let alive = true;
    if (diagKind === "markmap") {
      let destroy: (() => void) | undefined;
      const svgEl = mmRef.current;
      if (svgEl) {
        void mountMarkmap(svgEl, code, isDark)
          .then((fn) => {
            if (!alive) fn();
            else {
              setErr("");
              destroy = fn;
            }
          })
          .catch((e) => alive && setErr(e instanceof Error ? e.message : "Could not render Markmap"));
      }
      return () => {
        alive = false;
        destroy?.();
      };
    }

    void renderCachedDiagramSvg(diagKind, code, isDark, look)
      .then((out) => {
        if (alive) {
          setErr("");
          setSvg(out);
        }
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : "Diagram syntax error"));
    return () => {
      alive = false;
    };
  }, [diagKind, code, isDark, showCode, look]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleRepairWithAi = async () => {
    if (repairing || diagKind !== "mermaid") return;
    setRepairing(true);
    try {
      const raw = await askAI(
        `Fix the syntax error in this Mermaid diagram while keeping all concepts, labels, and relationships intact.\n\nError:\n${err}\n\nBroken Mermaid:\n\`\`\`mermaid\n${code}\n\`\`\``,
        MERMAID_ARCHITECT_SYSTEM,
        undefined,
        undefined,
        { contextMode: "open", includeRefs: false }
      );
      const fixed = sanitizeMermaidCode(raw);
      if (!fixed) throw new Error("Empty repair");
      const pos = typeof getPos === "function" ? getPos() : null;
      if (typeof pos === "number" && editor && !editor.isDestroyed) {
        const from = pos + 1;
        const to = pos + node.nodeSize - 1;
        editor.view.dispatch(editor.state.tr.insertText(fixed, from, to));
        setErr("");
      }
    } catch (e) {
      setErr(e instanceof Error ? `Repair failed: ${e.message}` : "Could not repair diagram automatically.");
    } finally {
      setRepairing(false);
    }
  };

  const handleEditInCanvas = async () => {
    if (canvasBusy || diagKind !== "mermaid") return;
    setCanvasBusy(true);
    try {
      const scene = await convertMermaidToExcalidraw(code);
      const firstLine = code.trim().split("\n")[0]?.slice(0, 28) || "Diagram";
      const created = await whiteboardsRepo.add({
        name: `Canvas: ${firstLine}`,
        data: scene.json,
      });
      strobiSay("Converted diagram to editable Excalidraw board", "tip");
      router.push(`/whiteboard?id=${encodeURIComponent(created.id)}`);
    } catch (e) {
      strobiSay(
        e instanceof Error
          ? `Could not convert to Excalidraw: ${e.message.slice(0, 80)}`
          : "This Mermaid type cannot be converted to Excalidraw yet.",
        "error"
      );
    } finally {
      setCanvasBusy(false);
    }
  };

  if (diagKind) {
    return (
      <NodeViewWrapper className="my-3 overflow-hidden rounded-2xl border border-line/50 bg-surface">
        <div
          contentEditable={false}
          className="flex flex-wrap items-center justify-between gap-2 border-b border-line/35 bg-surface-2 px-3 py-1.5 text-[11px] font-bold text-muted select-none"
        >
          <span className="inline-flex items-center gap-1.5 uppercase tracking-wider text-fg">
            <Graph size={13} className="text-[var(--domain-notes-text)]" />
            {diagKind}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {diagKind === "mermaid" && !showCode && (
              <>
                <button
                  type="button"
                  disabled={canvasBusy}
                  onClick={() => void handleEditInCanvas()}
                  title="Convert this Mermaid diagram into an editable Excalidraw whiteboard"
                  className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-[var(--domain-notes-tint)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--domain-notes-text)] hover:border-border-strong transition disabled:opacity-50"
                >
                  <PencilSimple size={11} />
                  {canvasBusy ? "Converting…" : "Edit in Canvas"}
                </button>
                <button
                  type="button"
                  onClick={() => setLook((v) => (v === "classic" ? "handDrawn" : "classic"))}
                  title="Switch diagram style between crisp Classic and hand-drawn Sketch"
                  className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
                >
                  {look === "classic" ? "Sketch" : "Classic"}
                </button>
              </>
            )}
            {svg && !showCode && diagKind !== "markmap" && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label="Expand diagram"
                className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface px-2 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
              >
                <ArrowsOutSimple size={11} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
            >
              {showCode ? <Graph size={11} /> : <Code size={11} />}
              {showCode ? "Diagram" : "Code"}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
            >
              {copied ? <Check size={11} /> : <Copy size={11} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        {!showCode && (
          <div
            contentEditable={false}
            style={{ backgroundColor: isDark ? "#141414" : "#ffffff" }}
            className="overflow-x-auto p-3"
          >
            {err ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/5 p-2.5 text-xs">
                <span className="font-medium text-danger truncate max-w-full">{err}</span>
                {diagKind === "mermaid" && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={repairing}
                      onClick={() => void handleRepairWithAi()}
                      className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-bold text-on-primary transition hover:opacity-90"
                    >
                      <Sparkle size={11} weight="fill" /> {repairing ? "Fixing…" : "Fix with AI"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCode(true)}
                      className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold text-fg"
                    >
                      Edit Code
                    </button>
                  </div>
                )}
              </div>
            ) : diagKind === "markmap" ? (
              <svg ref={mmRef} className="h-[260px] w-full" />
            ) : svg ? (
              <div
                className="flex justify-center [&>svg]:max-w-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <p className="text-xs text-muted">Rendering {diagKind}…</p>
            )}
          </div>
        )}

        <pre className={showCode ? "!my-0 !rounded-none" : "sr-only"} aria-hidden={!showCode}>
          <NodeViewContent as="div" className="font-mono text-xs" />
        </pre>

        {expanded && svg && (
          <div
            contentEditable={false}
            role="dialog"
            aria-label="Expanded diagram view"
            onClick={() => setExpanded(false)}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ backgroundColor: isDark ? "#141414" : "#ffffff" }}
              className="relative max-h-[90vh] max-w-[95vw] overflow-auto rounded-2xl border-[1.5px] border-border-strong p-6 shadow-2xl"
            >
              <button
                type="button"
                aria-label="Close expanded diagram"
                onClick={() => setExpanded(false)}
                className="absolute right-3 top-3 grid size-8 place-items-center rounded-full border border-line bg-surface text-fg hover:border-border-strong"
              >
                <X size={14} weight="bold" />
              </button>
              <div className="min-w-[320px] [&>svg]:max-w-none" dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
          </div>
        )}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper className="group relative my-3">
      <div
        contentEditable={false}
        className="absolute right-2 top-2 z-10 flex items-center gap-1.5 opacity-80 group-hover:opacity-100 transition select-none"
      >
        {language && (
          <span className="rounded-full bg-surface/85 px-2 py-0.5 text-[10px] font-bold uppercase text-muted border border-line/40">
            {language}
          </span>
        )}
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code block"
          className="inline-flex items-center gap-1 rounded-full border border-line/60 bg-surface/95 px-2.5 py-0.5 text-[11px] font-bold text-fg shadow-xs hover:border-border-strong transition"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="!pr-20">
        <NodeViewContent as="div" />
      </pre>
    </NodeViewWrapper>
  );
}

export function createRichCodeBlock(lowlight: unknown) {
  return CodeBlockLowlight.extend({
    addNodeView() {
      return ReactNodeViewRenderer(RichCodeBlockView);
    },
  }).configure({ lowlight });
}
