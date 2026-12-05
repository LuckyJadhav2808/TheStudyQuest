"use client";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { Check, Code, Copy, Graph } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { mountMarkmap, normalizeDiagramLang, renderCachedDiagramSvg } from "@/lib/diagramCache";

function RichCodeBlockView({ node }: NodeViewProps) {
  const language = (node.attrs.language as string | undefined) ?? "";
  const diagKind = normalizeDiagramLang(language);
  const code = node.textContent;
  const [showCode, setShowCode] = useState(false);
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

    void renderCachedDiagramSvg(diagKind, code, isDark)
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
  }, [diagKind, code, isDark, showCode]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  if (diagKind) {
    return (
      <NodeViewWrapper className="my-3 overflow-hidden rounded-2xl border border-line/50 bg-surface">
        <div
          contentEditable={false}
          className="flex items-center justify-between gap-2 border-b border-line/35 bg-surface-2 px-3 py-1.5 text-[11px] font-bold text-muted select-none"
        >
          <span className="inline-flex items-center gap-1.5 uppercase tracking-wider text-fg">
            <Graph size={13} className="text-[var(--domain-notes-text)]" />
            {diagKind}
          </span>
          <div className="flex items-center gap-1.5">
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
              <p className="text-xs font-medium text-danger">{err}</p>
            ) : diagKind === "markmap" ? (
              <svg ref={mmRef} className="h-[260px] w-full" />
            ) : svg ? (
              <div className="flex justify-center [&>svg]:max-w-full [&>svg]:h-auto" dangerouslySetInnerHTML={{ __html: svg }} />
            ) : (
              <p className="text-xs text-muted">Rendering {diagKind}…</p>
            )}
          </div>
        )}

        <pre className={showCode ? "!my-0 !rounded-none" : "sr-only"} aria-hidden={!showCode}>
          <NodeViewContent as="div" className="font-mono text-xs" />
        </pre>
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
