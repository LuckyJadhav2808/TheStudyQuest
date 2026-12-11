"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { strobiSay } from "@/features/strobi/toast";
import type { Note } from "@/core/types";
import { copyCleanHtml, EXPORT_THEMES, type ExportTheme } from "./noteActions";

export type ExportFormat = "html" | "print" | "docx" | "pptx" | "md" | "txt";

export function NoteExportModal({
  open,
  onClose,
  note,
  content,
  onExport,
}: {
  open: boolean;
  onClose: () => void;
  note: Note;
  content: string;
  onExport: (kind: ExportFormat, theme: ExportTheme) => Promise<void> | void;
}) {
  const [exportFmt, setExportFmt] = useState<ExportFormat>("html");
  const [exportTheme, setExportTheme] = useState<ExportTheme>(() =>
    typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian" ? "obsidian" : "white"
  );

  return (
    <Modal open={open} onClose={onClose} title="Export note">
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted mb-2">Format</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "html", label: "HTML (.html)" },
                { id: "print", label: "Print / PDF" },
                { id: "docx", label: "Word (.docx)" },
                { id: "pptx", label: "PowerPoint (.pptx)" },
                { id: "md", label: "Markdown (.md)" },
                { id: "txt", label: "Plain Text (.txt)" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setExportFmt(f.id)}
                className={`min-h-10 rounded-full border-[1.5px] px-3 text-xs font-bold transition cursor-pointer ${
                  exportFmt === f.id
                    ? "border-border-strong bg-primary text-on-primary shadow-xs"
                    : "border-line bg-surface text-fg hover:border-border-strong"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {(exportFmt === "html" || exportFmt === "print") && (
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted mb-2">Export theme</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Export theme">
              {EXPORT_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={exportTheme === t.id}
                  onClick={() => setExportTheme(t.id)}
                  className={`flex min-h-11 items-center gap-2.5 rounded-full border-[1.5px] px-3 text-xs font-bold transition cursor-pointer ${
                    exportTheme === t.id
                      ? "border-border-strong bg-primary text-on-primary shadow-xs"
                      : "border-line bg-surface text-fg hover:border-border-strong"
                  }`}
                >
                  <span
                    className="grid size-5 shrink-0 place-items-center rounded-full border border-border-strong/50 text-[9px] font-black"
                    style={{ background: t.bg, color: t.fg }}
                  >
                    A
                  </span>
                  <span className="truncate">{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="btn btn-lime w-full"
            onClick={() => void onExport(exportFmt, exportTheme)}
          >
            {exportFmt === "print" ? "Print / Save PDF" : `Download .${exportFmt}`}
          </button>
          <button
            type="button"
            className="btn w-full text-xs"
            onClick={async () => {
              await copyCleanHtml({ ...note, content });
              onClose();
              strobiSay("Copied clean HTML for Docs / Notion", "tip");
            }}
          >
            Copy as Clean HTML
          </button>
        </div>
      </div>
    </Modal>
  );
}
