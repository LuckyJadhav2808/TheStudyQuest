"use client";
import { useEffect, useRef, useState } from "react";
import { FileArrowUp, Pause, Play, SpeakerHigh, Clock, Copy, NotePencil, Sparkle, X, PencilSimple, Check, DownloadSimple, Wrench } from "@phosphor-icons/react";
import { HeroCard } from "@/components/ui/design-primitives";
import { Illustration } from "@/components/illustrations/Illustration";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DashedDropzone } from "@/components/ui/dropzone";
import { PageFrame, Segmented } from "@/components/ui/misc";
import { Select } from "@/components/ui/fields";
import { Slider } from "@/components/ui/slider";
import { notesRepo } from "@/core/repos";
import { askAI } from "@/lib/aiClient";
import { strobiSay } from "@/features/strobi/toast";
import { downloadBlob } from "@/lib/utils";
import { bionic, docxToHtml, epubText, htmlToDocxBlob, ocrPdfPages, pdfText, pptxText, renderPdf, renderPptx, rowsToCsv, rowsToXlsxBlob, sheetRows, textToDocxBlob, textToPptxBlob } from "./docUtils";
import { ReaderRichEditor, triggerWordPrint } from "./ReaderRichEditor";
import { applyReadModePagination, PAGE_MARGINS, PAGE_SIZES, type PageMargin, type PageSize } from "./WordPagination";
import { StudioTools } from "./StudioTools";

type Doc = { name: string; kind: "pdf" | "docx" | "sheet" | "text" | "pptx"; text: string; html?: string; rows?: string[][]; buf?: ArrayBuffer };

type ReadSurface = "paper" | "sepia" | "sky" | "ink";
const READ_SURFACE: Record<ReadSurface, { label: string; cls: string; swatch: string }> = {
  paper: { label: "Paper", cls: "bg-surface text-fg", swatch: "bg-surface text-fg" },
  sepia: { label: "Warm", cls: "bg-[var(--domain-quests-tint)] text-on-primary", swatch: "bg-[var(--domain-quests-tint)] text-on-primary" },
  sky: { label: "Sky", cls: "bg-[var(--domain-tools-tint)] text-on-primary", swatch: "bg-[var(--domain-tools-tint)] text-on-primary" },
  ink: { label: "Ink", cls: "bg-surface-inverse text-on-inverse", swatch: "bg-surface-inverse text-on-inverse" },
};

export function ReaderPage() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [mode, setMode] = useState<"page" | "text">("page");
  const [bio, setBio] = useState(false);
  const [surface, setSurface] = useState<ReadSurface>("paper");
  const [fontSize, setFontSize] = useState<"sm" | "md" | "lg">("md");
  const [fontFamily, setFontFamily] = useState<"sans" | "serif" | "mono">("sans");
  const [lineSpacing, setLineSpacing] = useState<"tight" | "normal" | "airy">("normal");
  const [selText, setSelText] = useState("");
  const [aiExplain, setAiExplain] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [tts, setTts] = useState({ rate: 1, pitch: 1, voice: "" });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [recent, setRecent] = useState<{ name: string; kind: string }[]>([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [zoom, setZoom] = useState<85 | 100 | 125>(100);
  const [pageSize, setPageSize] = useState<PageSize>("letter");
  const [pageMargin, setPageMargin] = useState<PageMargin>("normal");
  const [pageInfo, setPageInfo] = useState({ pageCount: 1, activePage: 1 });
  const host = useRef<HTMLDivElement>(null);
  const pptxHost = useRef<HTMLDivElement>(null);
  const readSheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("sq-recent-docs");
      if (raw) setRecent(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStudioOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const l = () => setVoices(window.speechSynthesis?.getVoices() ?? []);
    l();
    window.speechSynthesis?.addEventListener?.("voiceschanged", l);
    return () => {
      window.speechSynthesis?.cancel();
    };
  }, []);

  useEffect(() => {
    if (editing || !doc) return;
    if ((doc.kind === "pdf" || doc.kind === "pptx") && mode === "page") return;
    if (doc.kind === "sheet") return;
    const raf = requestAnimationFrame(() => {
      const count = applyReadModePagination(readSheetRef.current, pageSize, pageMargin);
      setPageInfo((prev) => (prev.pageCount === count && prev.activePage === 1 ? prev : { pageCount: count, activePage: 1 }));
    });
    return () => cancelAnimationFrame(raf);
  }, [doc, mode, editing, bio, fontSize, fontFamily, lineSpacing, pageSize, pageMargin]);

  useEffect(() => {
    if (editing) return;
    let cancelled = false;
    if (doc?.kind === "pdf" && doc.buf && mode === "page" && host.current) {
      void renderPdf(doc.buf, host.current, 1.3, 40, () => cancelled).catch(() => {
        if (!cancelled) strobiSay("Could not render that PDF.", "error");
      });
      return () => {
        cancelled = true;
      };
    }
    if (doc?.kind === "pptx" && doc.buf && mode === "page" && pptxHost.current) {
      let destroy: (() => void) | undefined;
      void renderPptx(doc.buf, pptxHost.current)
        .then((fn) => {
          if (cancelled) fn();
          else destroy = fn;
        })
        .catch(() => {
          if (!cancelled) strobiSay("Could not preview that PPTX.", "error");
        });
      return () => {
        cancelled = true;
        destroy?.();
      };
    }
  }, [doc, mode, editing]);

  async function open(f: File) {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setSelText("");
    setAiExplain(null);
    setEditing(false);
    try {
      const n = f.name.toLowerCase();
      if (n.endsWith(".pdf")) {
        const buf = await f.arrayBuffer();
        const text = await pdfText(buf).catch(() => "");
        setMode("page");
        setDoc({ name: f.name, kind: "pdf", buf, text });
      } else if (n.endsWith(".docx")) {
        const r = await docxToHtml(await f.arrayBuffer());
        setDoc({ name: f.name, kind: "docx", html: r.html, text: r.text });
      } else if (/\.(xlsx|xls|csv)$/.test(n)) {
        setDoc({ name: f.name, kind: "sheet", rows: await sheetRows(f), text: "" });
      } else if (n.endsWith(".epub")) {
        setDoc({ name: f.name, kind: "text", text: await epubText(await f.arrayBuffer()) });
      } else if (n.endsWith(".pptx")) {
        const buf = await f.arrayBuffer();
        const text = await pptxText(buf).catch(() => "");
        setMode("page");
        setDoc({ name: f.name, kind: "pptx", buf, text });
      } else {
        setDoc({ name: f.name, kind: "text", text: await f.text() });
      }
      setRecent((prev) => {
        const next = [{ name: f.name, kind: f.name.split(".").pop()?.toUpperCase() || "DOC" }, ...prev.filter((r) => r.name !== f.name)].slice(0, 4);
        try { localStorage.setItem("sq-recent-docs", JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    } catch (err) {
      strobiSay(err instanceof Error ? err.message : "That file could not be opened.", "error");
    }
  }

  async function exportDoc(fmt: "docx" | "pptx" | "html" | "txt" | "md" | "xlsx" | "csv" | "notes") {
    if (!doc) return;
    const base = doc.name.replace(/\.\w+$/, "") || "document";
    try {
      if (fmt === "notes") {
        const body = doc.kind === "sheet" && doc.rows
          ? doc.rows.map((r) => `| ${r.join(" | ")} |`).join("\n")
          : doc.text;
        await notesRepo.add({ title: base, content: body, tags: ["reader"] });
        strobiSay(`Saved "${base}" to Notes`, "tip");
        return;
      }
      if (fmt === "xlsx" && doc.rows) {
        const blob = await rowsToXlsxBlob(doc.rows, base);
        downloadBlob(`${base}.xlsx`, blob, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        strobiSay(`Exported ${base}.xlsx`, "tip");
        return;
      }
      if (fmt === "csv" && doc.rows) {
        downloadBlob(`${base}.csv`, await rowsToCsv(doc.rows), "text/csv;charset=utf-8");
        strobiSay(`Exported ${base}.csv`, "tip");
        return;
      }
      if (fmt === "html") {
        const htmlBody = doc.html || `<pre>${doc.text.replace(/</g, "&lt;")}</pre>`;
        const fullHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${base}</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.6;color:#141416}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d4d4d8;padding:8px;text-align:left}</style></head><body>${htmlBody}</body></html>`;
        downloadBlob(`${base}.html`, fullHtml, "text/html;charset=utf-8");
        strobiSay(`Exported ${base}.html`, "tip");
        return;
      }
      const textBody = doc.kind === "sheet" && doc.rows ? await rowsToCsv(doc.rows) : doc.text;
      if (fmt === "docx") {
        const blob = doc.html
          ? await htmlToDocxBlob(base, doc.html)
          : await textToDocxBlob(base, textBody);
        downloadBlob(`${base}.docx`, blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        strobiSay(`Exported ${base}.docx`, "tip");
      } else if (fmt === "pptx") {
        const blob = await textToPptxBlob(base, textBody);
        downloadBlob(`${base}.pptx`, blob, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
        strobiSay(`Exported ${base}.pptx`, "tip");
      } else if (fmt === "md") {
        downloadBlob(`${base}.md`, textBody, "text/markdown;charset=utf-8");
      } else {
        downloadBlob(`${base}.txt`, textBody, "text/plain;charset=utf-8");
      }
    } catch {
      strobiSay("Export failed for this document.", "error");
    }
  }

  const speak = () => {
    const s = window.speechSynthesis;
    if (!s || !doc?.text) return strobiSay("Speech is not supported in this browser.", "error");
    if (speaking) {
      s.cancel();
      setSpeaking(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(doc.text.slice(0, 20000));
    u.rate = tts.rate;
    u.pitch = tts.pitch;
    const v = voices.find((x) => x.name === tts.voice);
    if (v) u.voice = v;
    u.onend = () => setSpeaking(false);
    s.speak(u);
    setSpeaking(true);
  };

  const sizeCls = fontSize === "sm" ? "text-xs" : fontSize === "lg" ? "text-base" : "text-sm";
  const familyCls = fontFamily === "serif" ? "font-serif" : fontFamily === "mono" ? "font-mono" : "font-sans";
  const leadingCls = lineSpacing === "tight" ? "leading-snug" : lineSpacing === "airy" ? "leading-loose" : "leading-relaxed";
  const textSizeCls = `${sizeCls} ${familyCls} ${leadingCls}`;

  const captureSelection = () => {
    const s = window.getSelection()?.toString().trim() ?? "";
    if (s.length >= 3) {
      setSelText(s.slice(0, 600));
    } else {
      setSelText("");
    }
  };

  const explainSelection = async () => {
    if (!selText || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await askAI(`Explain this excerpt clearly in 2-3 sentences:\n\n"${selText}"`);
      setAiExplain(res);
    } catch {
      strobiSay("Could not explain selection right now.", "error");
    }
    setAiBusy(false);
  };

  const runPdfOcr = async () => {
    if (!doc?.buf || ocrBusy) return;
    setOcrBusy(true);
    try {
      const txt = await ocrPdfPages(doc.buf);
      if (txt.trim()) {
        setDoc((d) => (d ? { ...d, text: txt } : d));
        strobiSay("OCR complete", "tip");
      } else {
        strobiSay("OCR found no readable text on the first 5 pages.", "error");
      }
    } catch {
      strobiSay("OCR failed for this PDF.", "error");
    }
    setOcrBusy(false);
  };

  const textView =
    doc &&
    (!doc.text.trim() ? (
      <div className="space-y-3">
        <p className="text-sm text-muted italic">
          No selectable text found in this document (it may be a scanned/image-only file). Click <b>Edit</b> to add notes, or run OCR.
        </p>
        {doc.kind === "pdf" && doc.buf && (
          <button
            type="button"
            disabled={ocrBusy}
            onClick={() => void runPdfOcr()}
            className="btn btn-lime btn-sm"
          >
            {ocrBusy ? "Running OCR..." : "Run OCR on pages"}
          </button>
        )}
      </div>
    ) : bio ? (
      <p className={`prose-sq whitespace-pre-wrap ${textSizeCls}`}>
        {bionic(doc.text).map((w, i) => (
          <span key={i}>
            <b>{w.b}</b>
            {w.r}
          </span>
        ))}
      </p>
    ) : (
      <p className={`prose-sq whitespace-pre-wrap ${textSizeCls}`}>{doc.text}</p>
    ));

  const viewer = (
    <HeroCard
      tint="tools"
      hardShadow
      title="Reader"
      subtitle={doc?.name ?? "PDF, DOCX, XLSX, CSV, TXT, EPUB"}
      action={
        <div className="flex flex-wrap items-center gap-1.5">
          {doc && (
            <>
              <button
                type="button"
                onClick={() => {
                  if ((doc.kind === "pdf" || doc.kind === "pptx") && !editing) setMode("text");
                  setEditing((v) => !v);
                }}
                className={`btn btn-sm gap-1.5 ${editing ? "btn-lime" : ""}`}
              >
                {editing ? <Check size={14} weight="bold" /> : <PencilSimple size={14} weight="duotone" />}
                <span>{editing ? "Done" : "Edit"}</span>
              </button>
              <div className="relative inline-flex items-center">
                <select
                  aria-label="Export document"
                  value=""
                  onChange={(e) => {
                    const v = e.target.value as "docx" | "pptx" | "html" | "txt" | "md" | "xlsx" | "csv" | "notes" | "";
                    if (v) void exportDoc(v);
                  }}
                  className="btn btn-sm appearance-none pr-7 cursor-pointer"
                >
                  <option value="">Export</option>
                  {doc.kind === "sheet" ? (
                    <>
                      <option value="xlsx">Excel (.xlsx)</option>
                      <option value="csv">CSV (.csv)</option>
                      <option value="notes">Save to Notes</option>
                    </>
                  ) : (
                    <>
                      <option value="docx">Word (.docx)</option>
                      <option value="pptx">PowerPoint (.pptx)</option>
                      <option value="html">HTML (.html)</option>
                      <option value="md">Markdown (.md)</option>
                      <option value="txt">Plain Text (.txt)</option>
                      <option value="notes">Save to Notes</option>
                    </>
                  )}
                </select>
                <DownloadSimple size={13} className="pointer-events-none absolute right-2.5 text-muted" />
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setStudioOpen(true)}
            className="btn btn-sm gap-1.5"
          >
            <Wrench size={14} weight="duotone" />
            <span>Studio Tools</span>
          </button>
          <label className="btn btn-lime btn-sm cursor-pointer shadow-xs">
            <FileArrowUp size={16} weight="bold" />
            <span>Open</span>
            <input
              type="file"
              hidden
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.epub,.pptx"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void open(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      }
      className="gap-2.5 h-full"
    >
      {doc && (doc.kind === "pdf" || doc.kind === "docx" || doc.kind === "text" || doc.kind === "pptx") && (
        <div className="flex flex-wrap items-center gap-2 text-xs border-b border-line/40 pb-2 shrink-0">
          {(doc.kind === "pdf" || doc.kind === "pptx") && (
            <Segmented
              value={mode}
              onChange={(next) => {
                setEditing(false);
                setMode(next);
              }}
              options={[
                { value: "page", label: doc.kind === "pptx" ? "Slides" : "Pages" },
                { value: "text", label: "Text" },
              ]}
            />
          )}
          <button
            className={`chip ${bio ? "bg-primary text-on-primary font-bold" : ""}`}
            aria-pressed={bio}
            onClick={() => {
              setBio(!bio);
              if (doc.kind === "pdf" || doc.kind === "pptx") setMode("text");
            }}
          >
            Bionic reading
          </button>
          <button className="chip" onClick={speak}>
            {speaking ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
            {speaking ? "Stop" : "Read aloud"}
          </button>
          {/* Aa Reading Surface Swatches & Size */}
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Reading surface">
            {(Object.keys(READ_SURFACE) as ReadSurface[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={surface === k}
                title={READ_SURFACE[k].label}
                onClick={() => setSurface(k)}
                className={`grid size-7 place-items-center rounded-lg border text-[11px] font-extrabold transition ${READ_SURFACE[k].swatch} ${
                  surface === k ? "border-border-strong ring-2 ring-primary" : "border-line opacity-75 hover:opacity-100"
                }`}
              >
                Aa
              </button>
            ))}
          </div>
          <Segmented
            size="xs"
            ariaLabel="Font size"
            value={fontSize}
            onChange={setFontSize}
            options={[
              { value: "sm", label: "SM" },
              { value: "md", label: "MD" },
              { value: "lg", label: "LG" },
            ]}
          />
          <Segmented
            size="xs"
            ariaLabel="Font family"
            value={fontFamily}
            onChange={setFontFamily}
            options={[
              { value: "sans", label: "Sans", className: "font-sans" },
              { value: "serif", label: "Serif", className: "font-serif" },
              { value: "mono", label: "Mono", className: "font-mono" },
            ]}
          />
          <Segmented
            size="xs"
            ariaLabel="Line spacing"
            value={lineSpacing}
            onChange={setLineSpacing}
            options={[
              { value: "tight", label: "1.3×", className: "num" },
              { value: "normal", label: "1.6×", className: "num" },
              { value: "airy", label: "2.0×", className: "num" },
            ]}
          />
          <div className="flex items-center gap-1.5 ml-auto">
            <SpeakerHigh size={14} className="text-muted" aria-hidden />
            <div className="w-16">
              <Slider
                min={0.5}
                max={2}
                step={0.1}
                value={tts.rate}
                onChange={(e) => setTts({ ...tts, rate: +e.target.value })}
                aria-label="Speech speed"
              />
            </div>
            {voices.length > 0 && (
              <div className="max-w-32">
                <Select
                  value={tts.voice}
                  onChange={(v) => setTts({ ...tts, voice: v })}
                  options={[{ value: "", label: "Default voice" }, ...voices.map((v) => ({ value: v.name, label: v.name }))]}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {!doc ? (
        <div className="flex h-full min-h-0 flex-1 flex-col gap-3">
          <div className="relative flex-1 min-h-0 flex flex-col">
            <DashedDropzone
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.epub,.pptx"
              files={[]}
              onFilesChange={(fl) => {
                if (fl[0]) void open(fl[0]);
              }}
              title="Drop a PDF, DOCX, XLSX or TXT here"
              subtitle="Parsed 100% locally in your browser. Nothing uploads."
              className="flex-1 min-h-0 justify-center bg-surface/75"
            />
            <Illustration name="open-book" tone="tools" className="hidden sm:block pointer-events-none absolute right-6 bottom-5 w-20 h-16 opacity-75 animate-blob" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap gap-1.5">
              {["PDF", "DOCX", "PPTX", "XLSX", "EPUB", "TXT"].map((fmt) => (
                <span key={fmt} className="chip !min-h-6 !px-2.5 text-[11px] font-bold bg-surface/90">
                  {fmt}
                </span>
              ))}
            </div>
            {recent.length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] text-muted overflow-hidden">
                <Clock size={13} className="shrink-0" />
                <span className="truncate font-semibold">Recent: {recent.map((r) => r.name).join(" · ")}</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col gap-2">
          {selText && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-full border border-border-strong bg-surface-inverse px-3 py-1.5 text-on-inverse shadow-md shrink-0">
              <span className="text-[11px] font-bold truncate max-w-44 opacity-80">&ldquo;{selText}&rdquo;</span>
              <button
                type="button"
                className="rounded-full bg-soft px-2.5 py-0.5 text-[11px] font-bold hover:bg-primary hover:text-on-primary transition inline-flex items-center gap-1"
                onClick={() => {
                  void navigator.clipboard?.writeText(selText);
                  strobiSay("Copied selection", "tip");
                }}
              >
                <Copy size={12} /> Copy
              </button>
              <button
                type="button"
                className="rounded-full bg-soft px-2.5 py-0.5 text-[11px] font-bold hover:bg-primary hover:text-on-primary transition inline-flex items-center gap-1"
                onClick={() => {
                  void notesRepo.add({ title: `Clip: ${doc.name}`, content: `> ${selText}\n\n`, tags: ["reader"] });
                  strobiSay("Clipped to Notes", "tip");
                }}
              >
                <NotePencil size={12} /> Clip to Notes
              </button>
              <button
                type="button"
                disabled={aiBusy}
                className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-extrabold text-on-primary inline-flex items-center gap-1"
                onClick={() => void explainSelection()}
              >
                <Sparkle size={12} weight="fill" /> {aiBusy ? "Thinking..." : "Explain"}
              </button>
              <button type="button" aria-label="Clear selection" className="ml-auto opacity-70 hover:opacity-100" onClick={() => { setSelText(""); setAiExplain(null); }}>
                <X size={13} />
              </button>
            </div>
          )}
          {aiExplain && (
            <div className="rounded-2xl border border-border-strong/30 bg-surface p-3 text-xs text-fg shadow-xs shrink-0 flex items-start justify-between gap-2">
              <p className="leading-relaxed">{aiExplain}</p>
              <button type="button" aria-label="Dismiss explanation" onClick={() => setAiExplain(null)}><X size={14} /></button>
            </div>
          )}
          {editing && doc.kind !== "sheet" ? (
            <ReaderRichEditor
              key={`${doc.name}-edit`}
              initialHtml={doc.html}
              initialText={doc.text}
              textClassName={textSizeCls}
              surfaceClassName={READ_SURFACE[surface].cls}
              zoom={zoom}
              pageSize={pageSize}
              pageMargin={pageMargin}
              onPageSizeChange={setPageSize}
              onPageMarginChange={setPageMargin}
              onPaginationChange={setPageInfo}
              onChange={({ html, text }) => {
                setDoc((d) => (d ? { ...d, html, text } : d));
              }}
            />
          ) : (
            <ScrollArea
              onMouseUp={captureSelection}
              onKeyUp={captureSelection}
              style={{ "--sq-desk-bg": "color-mix(in srgb, var(--bg) 82%, black 6%)" } as React.CSSProperties}
              className="select-text flex-1 min-h-0 rounded-[20px] border border-line/30 bg-soft/80 px-3 py-5 sm:px-8 sm:py-8"
            >
              {doc.kind === "pdf" && mode === "page" ? (
                <div ref={host} style={{ zoom: zoom / 100 }} className="flex flex-col items-center gap-6" />
              ) : doc.kind === "pptx" && mode === "page" ? (
                <div
                  ref={pptxHost}
                  style={{ zoom: zoom / 100 }}
                  className="mx-auto flex w-full max-w-[920px] flex-col items-center [&_.pptx-preview-wrapper]:!bg-transparent [&_.pptx-preview-slide]:rounded-md [&_.pptx-preview-slide]:border [&_.pptx-preview-slide]:border-black/10 [&_.pptx-preview-slide]:shadow-[0_4px_18px_rgba(0,0,0,0.12)]"
                />
              ) : doc.kind === "sheet" && doc.rows ? (
                <div className="mx-auto w-full rounded-xl border border-line/40 bg-surface p-4 shadow-sm space-y-2">
                  {editing && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="chip text-xs"
                        onClick={() =>
                          setDoc((d) =>
                            d && d.rows
                              ? { ...d, rows: [...d.rows, Array(d.rows[0]?.length || 1).fill("")] }
                              : d
                          )
                        }
                      >
                        + Row
                      </button>
                      <button
                        type="button"
                        className="chip text-xs"
                        onClick={() =>
                          setDoc((d) =>
                            d && d.rows ? { ...d, rows: d.rows.map((r) => [...r, ""]) } : d
                          )
                        }
                      >
                        + Col
                      </button>
                    </div>
                  )}
                  <table className="w-full text-left text-xs">
                    <tbody>
                      {doc.rows.map((r, i) => (
                        <tr key={i} className={i === 0 ? "font-bold bg-surface/50" : "border-t border-line/10"}>
                          {r.map((c, j) => (
                            <td key={j} className="num px-2 py-1.5 align-top whitespace-pre-wrap">
                              {editing ? (
                                <textarea
                                  rows={Math.max(1, c.split("\n").length)}
                                  className="w-full min-w-16 resize-y rounded border border-line/50 bg-surface/70 px-1.5 py-0.5 text-xs outline-none focus:border-border-strong"
                                  value={c}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setDoc((d) =>
                                      d && d.rows
                                        ? {
                                            ...d,
                                            rows: d.rows.map((row, ri) =>
                                              ri === i ? row.map((cell, ci) => (ci === j ? val : cell)) : row
                                            ),
                                          }
                                        : d
                                    );
                                  }}
                                />
                              ) : (
                                c
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div
                  ref={readSheetRef}
                  style={{
                    zoom: zoom / 100,
                    maxWidth: `${PAGE_SIZES[pageSize].width}px`,
                    minHeight: `${PAGE_SIZES[pageSize].height}px`,
                    paddingTop: `${PAGE_MARGINS[pageMargin].top}px`,
                    paddingBottom: `${PAGE_MARGINS[pageMargin].bottom}px`,
                    paddingLeft: `${PAGE_MARGINS[pageMargin].x}px`,
                    paddingRight: `${PAGE_MARGINS[pageMargin].x}px`,
                  }}
                  className={`sq-print-sheet mx-auto w-full rounded-[4px] border border-line/40 shadow-[0_4px_20px_rgba(0,0,0,0.08)] transition-colors ${READ_SURFACE[surface].cls}`}
                >
                  {doc.kind === "docx" && !bio && doc.html ? (
                    <div className={`prose-sq ${textSizeCls}`} dangerouslySetInnerHTML={{ __html: doc.html }} />
                  ) : (
                    textView
                  )}
                </div>
              )}
            </ScrollArea>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/30 bg-surface/80 px-3 py-1.5 text-[11px] font-medium text-muted shrink-0">
            <div className="flex flex-wrap items-center gap-3 num">
              <span className="uppercase font-bold text-fg">{doc.kind}</span>
              {doc.kind === "sheet" && doc.rows ? (
                <span>{doc.rows.length} rows × {doc.rows[0]?.length ?? 0} cols</span>
              ) : (
                <>
                  <span>Page {pageInfo.activePage} of {pageInfo.pageCount}</span>
                  <span>{doc.text.trim() ? doc.text.trim().split(/\s+/).length : 0} words</span>
                  <span>{doc.text.length} chars</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {doc.kind !== "sheet" && !editing && (
                <>
                  <select
                    aria-label="Paper size"
                    value={pageSize}
                    onChange={(e) => setPageSize(e.target.value as PageSize)}
                    className="rounded-full border border-line/50 bg-surface px-2 py-0.5 text-[11px] font-semibold text-fg outline-none cursor-pointer"
                  >
                    <option value="letter">Letter</option>
                    <option value="a4">A4</option>
                  </select>
                  <select
                    aria-label="Page margins"
                    value={pageMargin}
                    onChange={(e) => setPageMargin(e.target.value as PageMargin)}
                    className="rounded-full border border-line/50 bg-surface px-2 py-0.5 text-[11px] font-semibold text-fg outline-none cursor-pointer"
                  >
                    <option value="normal">Normal</option>
                    <option value="narrow">Narrow</option>
                    <option value="wide">Wide</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => triggerWordPrint(pageSize, pageMargin)}
                    className="rounded-full border border-line/50 bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-fg hover:border-border-strong"
                  >
                    Print / PDF
                  </button>
                </>
              )}
              <div className="flex items-center gap-1" role="group" aria-label="Page zoom">
                {([85, 100, 125] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold transition ${
                      zoom === z ? "bg-surface-inverse text-on-inverse" : "hover:bg-soft text-muted"
                    }`}
                  >
                    {z}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </HeroCard>
  );

  return (
    <PageFrame title="Reader" subtitle="Read, listen, and edit documents without leaving the app.">
      <div className="h-full min-h-0 w-full">{viewer}</div>

      {studioOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/35 transition-opacity"
          onClick={() => setStudioOpen(false)}
          aria-hidden
        />
      )}
      <aside
        aria-label="Studio Tools"
        aria-hidden={!studioOpen}
        className={`fixed inset-y-0 right-0 z-50 flex w-[min(92vw,420px)] flex-col bg-canvas p-3 shadow-2xl border-l border-line transition-transform duration-200 ease-out ${
          studioOpen ? "translate-x-0 visible" : "translate-x-full pointer-events-none invisible"
        }`}
      >
        <div className="mb-2 flex items-center justify-between px-1 shrink-0">
          <span className="font-display text-sm font-extrabold">Studio Tools</span>
          <button
            type="button"
            onClick={() => setStudioOpen(false)}
            aria-label="Close Studio Tools"
            className="btn btn-icon btn-sm btn-ghost"
          >
            <X size={16} weight="bold" />
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <StudioTools activeDoc={doc} />
        </div>
      </aside>
    </PageFrame>
  );
}
