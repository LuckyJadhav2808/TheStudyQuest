"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { mountMarkmap } from "@/lib/diagramCache";

export function MarkmapModal({
  open,
  onClose,
  title,
  markdown,
  onInsertBlock,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  markdown: string;
  onInsertBlock: (block: string) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [err, setErr] = useState("");
  const effectiveMd = markdown.trim() ? markdown : `# ${title || "Study Note"}\n- Key Idea 1\n- Key Idea 2`;

  useEffect(() => {
    if (!open || !svgRef.current) return;
    let alive = true;
    let destroy: (() => void) | undefined;
    setErr("");
    const dark = document.documentElement.dataset.theme === "obsidian";
    void mountMarkmap(svgRef.current, effectiveMd, dark)
      .then((fn) => {
        if (!alive) fn();
        else destroy = fn;
      })
      .catch((e) => alive && setErr(e instanceof Error ? e.message : "Could not render mind map"));
    return () => {
      alive = false;
      destroy?.();
    };
  }, [open, effectiveMd]);

  return (
    <Modal open={open} onClose={onClose} title="Interactive Mind Map (Markmap)" wide>
      <div className="space-y-3">
        <p className="text-xs text-muted">
          Generated from your note&apos;s headings and bullet points. Drag to pan, scroll to zoom, click nodes to collapse.
        </p>
        <div
          style={{
            backgroundColor:
              typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian"
                ? "#141414"
                : "#ffffff",
          }}
          className="overflow-hidden rounded-2xl border border-line/50 p-2"
        >
          {err ? (
            <p className="p-4 text-xs font-medium text-danger">{err}</p>
          ) : (
            <svg ref={svgRef} className="h-[360px] w-full" />
          )}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-sm">
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onInsertBlock(`\n\`\`\`markmap\n${effectiveMd}\n\`\`\`\n`);
              onClose();
            }}
            className="btn btn-primary btn-sm"
          >
            Insert into note
          </button>
        </div>
      </div>
    </Modal>
  );
}
