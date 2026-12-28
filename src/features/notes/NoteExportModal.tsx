"use client";
import { useMemo, useState } from "react";
import { CircleNotch, Copy, DownloadSimple, Printer } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/modal";
import { strobiSay } from "@/features/strobi/toast";
import { MarkdownView } from "@/lib/MarkdownView";
import type { Note } from "@/core/types";
import {
  computeReadingStats,
  DEFAULT_EXPORT_OPTIONS,
  extractTocHeadings,
  isDarkExportTheme,
  type ExportDensity,
  type ExportMargins,
  type ExportOptions,
  type ExportPaper,
} from "./exportHelpers";
import { copyCleanHtml, EXPORT_THEMES } from "./noteActions";

export type ExportFormat = "html" | "print" | "docx" | "pptx" | "md" | "txt";

const FORMATS: Array<{ id: ExportFormat; label: string }> = [
  { id: "print", label: "Print / PDF" },
  { id: "html", label: "HTML (.html)" },
  { id: "docx", label: "Word (.docx)" },
  { id: "pptx", label: "PowerPoint (.pptx)" },
  { id: "md", label: "Markdown (.md)" },
  { id: "txt", label: "Plain Text (.txt)" },
];

export function NoteExportModal({
  open,
  onClose,
  note,
  content,
  folderName,
  onExport,
}: {
  open: boolean;
  onClose: () => void;
  note: Note;
  content: string;
  folderName?: string;
  onExport: (kind: ExportFormat, opts: ExportOptions) => Promise<void> | void;
}) {
  const [exportFmt, setExportFmt] = useState<ExportFormat>("print");
  const [busy, setBusy] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [opts, setOpts] = useState<ExportOptions>(() => ({
    ...DEFAULT_EXPORT_OPTIONS,
    theme:
      typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian"
        ? "obsidian"
        : "white",
  }));

  const isVisual = exportFmt === "html" || exportFmt === "print";
  const activeTheme = EXPORT_THEMES.find((t) => t.id === opts.theme) ?? EXPORT_THEMES[0];
  const darkPreview = isDarkExportTheme(opts.theme);
  const stats = useMemo(() => computeReadingStats(content), [content]);
  const toc = useMemo(() => (opts.includeToc ? extractTocHeadings(content) : []), [content, opts.includeToc]);

  const runExport = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onExport(exportFmt, opts);
    } catch (e) {
      strobiSay(e instanceof Error ? e.message : "Export failed. Try another format.", "error");
    } finally {
      setBusy(false);
    }
  };

  const runCopyHtml = async () => {
    if (copyBusy) return;
    setCopyBusy(true);
    try {
      await copyCleanHtml({ ...note, content });
      onClose();
      strobiSay("Copied clean HTML for Docs / Notion", "tip");
    } catch {
      strobiSay("Clipboard access denied — try downloading .html instead.", "error");
    } finally {
      setCopyBusy(false);
    }
  };

  const patchOpts = (partial: Partial<ExportOptions>) => setOpts((prev) => ({ ...prev, ...partial }));

  const previewDensityClass =
    opts.density === "compact"
      ? "text-[10px] leading-[1.38]"
      : opts.density === "spacious"
        ? "text-[12px] leading-[1.72]"
        : "text-[11px] leading-[1.52]";

  return (
    <Modal open={open} onClose={onClose} title="Export Studio" wide>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        {/* Left column: Controls */}
        <div className="flex flex-col gap-3.5">
          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">Format</p>
            <div className="grid grid-cols-2 gap-1.5">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setExportFmt(f.id)}
                  className={`min-h-9 rounded-full border-[1.5px] px-2.5 text-xs font-bold transition cursor-pointer ${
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

          {isVisual && (
            <>
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">Theme</p>
                <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Export theme">
                  {EXPORT_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={opts.theme === t.id}
                      onClick={() => patchOpts({ theme: t.id })}
                      className={`flex min-h-9 items-center gap-2 rounded-full border-[1.5px] px-2.5 text-[11px] font-bold transition cursor-pointer ${
                        opts.theme === t.id
                          ? "border-border-strong bg-primary text-on-primary shadow-xs"
                          : "border-line bg-surface text-fg hover:border-border-strong"
                      }`}
                    >
                      <span
                        className="grid size-4.5 shrink-0 place-items-center rounded-full border border-border-strong/50 text-[8px] font-black"
                        style={{ background: t.bg, color: t.fg, fontFamily: t.font }}
                      >
                        A
                      </span>
                      <span className="truncate">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-[11px] font-bold text-muted">
                  <span>Density</span>
                  <select
                    value={opts.density}
                    onChange={(e) => patchOpts({ density: e.target.value as ExportDensity })}
                    className="input !min-h-8 text-xs text-fg"
                  >
                    <option value="compact">Compact</option>
                    <option value="normal">Normal</option>
                    <option value="spacious">Spacious</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-bold text-muted">
                  <span>Columns</span>
                  <select
                    value={String(opts.columns)}
                    onChange={(e) => patchOpts({ columns: Number(e.target.value) === 2 ? 2 : 1 })}
                    className="input !min-h-8 text-xs text-fg"
                  >
                    <option value="1">1 Column</option>
                    <option value="2">2 Columns</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-bold text-muted">
                  <span>Paper</span>
                  <select
                    value={opts.paper}
                    onChange={(e) => patchOpts({ paper: e.target.value as ExportPaper })}
                    className="input !min-h-8 text-xs text-fg"
                  >
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-bold text-muted">
                  <span>Margins</span>
                  <select
                    value={opts.margins}
                    onChange={(e) => patchOpts({ margins: e.target.value as ExportMargins })}
                    className="input !min-h-8 text-xs text-fg"
                  >
                    <option value="narrow">Narrow (8mm)</option>
                    <option value="normal">Normal (14mm)</option>
                    <option value="wide">Wide (20mm)</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: "includeHeader", label: "Header & tags" },
                    { key: "includeToc", label: "TOC" },
                    { key: "includeFooter", label: "Footer & page #" },
                    { key: "includeMarginNotes", label: "Margin notes" },
                  ] as const
                ).map((item) => {
                  const on = opts[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => patchOpts({ [item.key]: !on })}
                      aria-pressed={on}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                        on
                          ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                          : "border-line bg-surface text-muted hover:text-fg"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="mt-auto flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              className="btn btn-lime w-full gap-1.5"
              onClick={() => void runExport()}
            >
              {busy ? (
                <>
                  <CircleNotch size={15} className="animate-spin" /> Preparing…
                </>
              ) : exportFmt === "print" ? (
                <>
                  <Printer size={15} weight="bold" /> Print / Save PDF
                </>
              ) : (
                <>
                  <DownloadSimple size={15} weight="bold" /> Download .{exportFmt}
                </>
              )}
            </button>
            <button
              type="button"
              disabled={copyBusy}
              className="btn w-full gap-1.5 text-xs"
              onClick={() => void runCopyHtml()}
            >
              <Copy size={13} /> {copyBusy ? "Copying…" : "Copy as Clean HTML"}
            </button>
          </div>
        </div>

        {/* Right column: Live Scaled Paper Preview */}
        <div className="hidden lg:flex min-h-[420px] flex-col gap-2 rounded-2xl border border-line/50 bg-surface-2/80 p-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-muted">
            <span>Live {opts.paper.toUpperCase()} preview · {activeTheme.label}</span>
            <span className="num">{stats.words} words · ~{stats.readMinutes} min</span>
          </div>
          <div
            style={{
              backgroundColor: activeTheme.bg,
              color: activeTheme.fg,
              fontFamily: activeTheme.font,
            }}
            className={`scroll-thin max-h-[420px] flex-1 overflow-y-auto rounded-xl border border-border-strong/25 shadow-sm transition-colors ${
              opts.margins === "narrow" ? "p-3.5" : opts.margins === "wide" ? "p-7" : "p-5"
            } ${opts.includeMarginNotes ? "" : "[&_.margin-note]:hidden"}`}
          >
            {opts.includeHeader && (
              <header className="mb-3 border-b border-current/15 pb-2.5">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[9px] opacity-75">
                  <span
                    className="rounded-full border border-current/25 px-2 py-0.5 font-extrabold uppercase tracking-wider"
                    style={{ backgroundColor: activeTheme.accent }}
                  >
                    {folderName || "StudyQuest Note"}
                  </span>
                  <span>{stats.words} words · ~{stats.readMinutes} min</span>
                  {note.tags.slice(0, 4).map((tag) => (
                    <span key={tag} className="rounded-full border border-current/20 px-1.5 py-px font-semibold">
                      #{tag}
                    </span>
                  ))}
                </div>
                <h1 className="text-lg font-extrabold leading-tight tracking-tight">
                  {note.title || "Untitled note"}
                </h1>
              </header>
            )}

            {opts.includeToc && toc.length > 0 && (
              <nav className="mb-3 rounded-lg border border-current/15 bg-current/[0.04] px-3 py-2 text-[10px]">
                <p className="font-extrabold uppercase tracking-wider opacity-70">Contents</p>
                <ul className="mt-1 space-y-0.5">
                  {toc.slice(0, 12).map((h) => (
                    <li key={h.id} className={h.level === 3 ? "pl-3 opacity-80" : "font-semibold"}>
                      {h.text}
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <div className={`${previewDensityClass} ${opts.columns === 2 ? "columns-2 gap-4" : ""}`}>
              <MarkdownView
                source={content || "_Empty note — start writing to preview._"}
                dark={darkPreview}
                className="!text-[length:inherit] !leading-[inherit]"
              />
            </div>

            {opts.includeFooter && (
              <footer className="mt-4 border-t border-current/15 pt-2 text-center text-[9px] opacity-55">
                Made with StudyQuest Notes · Page 1
              </footer>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
