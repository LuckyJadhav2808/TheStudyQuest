"use client";
import { useState } from "react";
import { ArrowClockwise, ArrowLeft, ArrowsInLineVertical, ArrowsMerge, FileDoc, FileText, Image as ImageIcon, Scan, Scissors, Stamp, Swap } from "@phosphor-icons/react";
import { BentoCard } from "@/components/shell/BentoCard";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ToolTile } from "@/components/ui/design-primitives";
import { Field } from "@/components/ui/fields";
import { Checkbox } from "@/components/ui/checkbox";
import { DashedDropzone } from "@/components/ui/dropzone";
import { askAI } from "@/lib/aiClient";
import { MarkdownView } from "@/lib/MarkdownView";
import { renderMarkdown } from "@/lib/markdown";
import { strobiSay } from "@/features/strobi/toast";
import { downloadBlob } from "@/lib/utils";
import { compressPdf, pdfText, pptxText, textToDocxBlob } from "./docUtils";

type Tool = "merge" | "split" | "rotate" | "compress" | "text" | "mark" | "convert" | "docx" | "image" | "scan";
const TOOLS: { value: Tool; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: "merge", label: "Merge PDFs", desc: "Combine multiple files", icon: <ArrowsMerge size={18} weight="duotone" /> },
  { value: "split", label: "Split pages", desc: "Extract page range", icon: <Scissors size={18} weight="duotone" /> },
  { value: "rotate", label: "Rotate 90°", desc: "Fix page orientation", icon: <ArrowClockwise size={18} weight="duotone" /> },
  { value: "compress", label: "Compress PDF", desc: "Shrink PDF file size", icon: <ArrowsInLineVertical size={18} weight="duotone" /> },
  { value: "text", label: "Extract text", desc: "Pull plain text", icon: <FileText size={18} weight="duotone" /> },
  { value: "mark", label: "Watermark", desc: "Stamp or redact", icon: <Stamp size={18} weight="duotone" /> },
  { value: "convert", label: "Convert", desc: "PDF to MD / HTML", icon: <Swap size={18} weight="duotone" /> },
  { value: "docx", label: "Export DOCX", desc: "PDF, PPTX, MD to Word", icon: <FileDoc size={18} weight="duotone" /> },
  { value: "image", label: "Compress img", desc: "Shrink image size", icon: <ImageIcon size={18} weight="duotone" /> },
  { value: "scan", label: "OCR scan", desc: "Image to text + AI", icon: <Scan size={18} weight="duotone" /> },
];
const save = (name: string, bytes: Uint8Array) => downloadBlob(name, bytes as BlobPart, "application/pdf");

export type StudioActiveDoc = {
  name: string;
  kind: "pdf" | "docx" | "sheet" | "text" | "pptx";
  text: string;
  buf?: ArrayBuffer;
};

export function StudioTools({ activeDoc }: { activeDoc?: StudioActiveDoc | null }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [range, setRange] = useState("1-1");
  const [mark, setMark] = useState("CONFIDENTIAL");
  const [redact, setRedact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState("");
  const [info, setInfo] = useState("");
  const activeTool = TOOLS.find((t) => t.value === tool);
  const accept =
    tool === "image" || tool === "scan"
      ? "image/*"
      : tool === "convert"
      ? ".pdf,.md,.markdown,.txt"
      : tool === "docx"
      ? ".pdf,.pptx,.md,.markdown,.txt"
      : ".pdf";

  async function go() {
    if (!files.length) return;
    setBusy(true);
    setOut("");
    setInfo("");
    try {
      const { PDFDocument, degrees, rgb, StandardFonts } = await import("pdf-lib");
      const f = files[0];
      if (tool === "merge") {
        if (files.length < 2) throw new Error("Add at least 2 PDF files to merge.");
        const m = await PDFDocument.create();
        for (const x of files) {
          const d = await PDFDocument.load(await x.arrayBuffer());
          (await m.copyPages(d, d.getPageIndices())).forEach((p) => m.addPage(p));
        }
        save("merged.pdf", await m.save());
        setInfo(`Merged ${files.length} PDFs into merged.pdf`);
      }
      if (tool === "split") {
        const [a, b] = range.split("-").map((n) => parseInt(n, 10));
        const d = await PDFDocument.load(await f.arrayBuffer());
        const n = d.getPageCount();
        if (n === 0) throw new Error("PDF has no pages.");
        const rawA = Math.max(1, Math.min(n, a || 1));
        const rawB = Math.max(1, Math.min(n, b || rawA));
        const [s, e] = rawA <= rawB ? [rawA, rawB] : [rawB, rawA];
        const o = await PDFDocument.create();
        (await o.copyPages(d, Array.from({ length: e - s + 1 }, (_, i) => s - 1 + i))).forEach((p) => o.addPage(p));
        save(`pages-${s}-${e}.pdf`, await o.save());
      }
      if (tool === "rotate") {
        const d = await PDFDocument.load(await f.arrayBuffer());
        d.getPages().forEach((p) => p.setRotation(degrees((p.getRotation().angle + 90) % 360)));
        save("rotated.pdf", await d.save());
      }
      if (tool === "compress") {
        const outBytes = await compressPdf(await f.arrayBuffer());
        setInfo(`${(f.size / 1024).toFixed(0)} KB to ${(outBytes.byteLength / 1024).toFixed(0)} KB`);
        save(`compressed-${f.name}`, outBytes);
      }
      if (tool === "docx") {
        const n = f.name.toLowerCase();
        const text = n.endsWith(".pdf")
          ? await pdfText(await f.arrayBuffer())
          : n.endsWith(".pptx")
          ? await pptxText(await f.arrayBuffer())
          : await f.text();
        const title = f.name.replace(/\.\w+$/, "") || "Document";
        if (!text.trim()) throw new Error("No selectable text found in that file.");
        const blob = await textToDocxBlob(title, text);
        setInfo(`Exported ${title}.docx (${(blob.size / 1024).toFixed(0)} KB)`);
        downloadBlob(`${title}.docx`, blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      }
      if (tool === "text") {
        const t = await pdfText(await f.arrayBuffer());
        if (!t.trim()) {
          setInfo("No selectable text found (scanned PDF). Use OCR in the Reader or upload an image to OCR scan.");
          return;
        }
        setOut(t);
        downloadBlob("extracted.txt", t);
        setInfo(`Extracted ${t.trim().split(/\s+/).length} words to extracted.txt`);
      }
      if (tool === "mark") {
        const d = await PDFDocument.load(await f.arrayBuffer());
        const font = await d.embedFont(StandardFonts.HelveticaBold);
        d.getPages().forEach((p) => {
          const { width, height } = p.getSize();
          if (redact)
            p.drawRectangle({
              x: width * 0.1,
              y: height * 0.75,
              width: width * 0.8,
              height: 28,
              color: rgb(0, 0, 0),
            });
          else
            p.drawText(mark, {
              x: width * 0.12,
              y: height * 0.4,
              size: 56,
              font,
              color: rgb(0.8, 0.1, 0.1),
              opacity: 0.25,
              rotate: degrees(35),
            });
        });
        save(redact ? "redacted.pdf" : "watermarked.pdf", await d.save());
      }
      if (tool === "convert") {
        if (/\.pdf$/i.test(f.name)) {
          const t = await pdfText(await f.arrayBuffer());
          const md = t
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean)
            .join("\n\n");
          setOut(md);
          downloadBlob("converted.md", md, "text/markdown");
          downloadBlob("converted.html", await renderMarkdown(md), "text/html");
          setInfo("Best effort: layout and tables are not preserved.");
        } else {
          const d = await PDFDocument.create();
          const font = await d.embedFont(StandardFonts.Helvetica);
          const lines = (await f.text())
            .replace(/[^\x20-\x7E\n]/g, "?")
            .split("\n")
            .flatMap((l) => l.match(/.{1,90}/g) ?? [""]);
          let p = d.addPage();
          let y = 800;
          for (const l of lines) {
            if (y < 50) {
              p = d.addPage();
              y = 800;
            }
            p.drawText(l, { x: 50, y, size: 11, font });
            y -= 15;
          }
          save("converted.pdf", await d.save());
          setInfo("Plain-text rendering. Non-ASCII characters are replaced.");
        }
      }
      if (tool === "image") {
        const c = (await import("browser-image-compression")).default;
        const r = await c(f, { maxSizeMB: 1, maxWidthOrHeight: 1920, useWebWorker: true });
        setInfo(`${(f.size / 1024).toFixed(0)} KB to ${(r.size / 1024).toFixed(0)} KB`);
        downloadBlob(`optimised-${f.name}`, r, r.type);
      }
      if (tool === "scan") {
        const { createWorker } = await import("tesseract.js");
        const w = await createWorker("eng");
        let ocrText = "";
        try {
          const { data } = await w.recognize(f);
          ocrText = data.text;
        } finally {
          await w.terminate();
        }
        setOut(ocrText);
        if (!ocrText.trim()) {
          setInfo("No readable text detected in that image.");
          return;
        }
        try {
          setInfo(
            await askAI(
              `Explain this homework problem step by step:\n\n${ocrText}`,
              "You are a patient tutor. Use Markdown."
            )
          );
        } catch {
          setInfo("OCR complete.");
        }
      }
    } catch (e) {
      strobiSay(e instanceof Error ? e.message : "Tool failed", "error");
    }
    setBusy(false);
  }

  return (
    <BentoCard
      title={activeTool ? activeTool.label : "Document studio"}
      subtitle={activeTool ? activeTool.desc : "Local processing, files never upload."}
      action={
        activeTool ? (
          <button
            type="button"
            className="btn btn-sm !min-h-8 !px-3 text-xs"
            onClick={() => {
              setTool(null);
              setFiles([]);
              setOut("");
              setInfo("");
            }}
          >
            <ArrowLeft size={14} weight="bold" /> All tools
          </button>
        ) : undefined
      }
      className="gap-2.5 h-full"
    >
      {!tool ? (
        <ScrollArea className="flex-1 min-h-0 pr-1">
          <div className="flex flex-col gap-3 pb-2">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted mb-2">PDF Studio</p>
              <div className="grid grid-cols-2 gap-2.5">
                {TOOLS.slice(0, 4).map((t) => (
                  <ToolTile
                    key={t.value}
                    icon={t.icon}
                    label={t.label}
                    desc={t.desc}
                    onClick={() => {
                      setTool(t.value);
                      setFiles([]);
                      setOut("");
                      setInfo("");
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="border-t border-dashed border-line pt-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-muted mb-2">Extract &amp; OCR</p>
              <div className="grid grid-cols-2 gap-2.5">
                {TOOLS.slice(4).map((t) => (
                  <ToolTile
                    key={t.value}
                    icon={t.icon}
                    label={t.label}
                    desc={t.desc}
                    onClick={() => {
                      setTool(t.value);
                      setFiles([]);
                      setOut("");
                      setInfo("");
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </ScrollArea>
      ) : (
        <ScrollArea className="flex-1 min-h-0 pr-1">
          <div className="flex flex-col gap-3 pb-2">
            {activeDoc && tool !== "image" && tool !== "scan" && (
              (() => {
                const canUse =
                  (activeDoc.kind === "pdf" && Boolean(activeDoc.buf)) ||
                  (tool === "docx" && (activeDoc.kind === "pptx" ? Boolean(activeDoc.buf) : Boolean(activeDoc.text.trim()))) ||
                  (tool === "convert" && activeDoc.kind === "text" && Boolean(activeDoc.text.trim()));
                if (!canUse) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      const blob = activeDoc.buf
                        ? new Blob([activeDoc.buf], {
                            type: activeDoc.kind === "pdf" ? "application/pdf" : "application/octet-stream",
                          })
                        : new Blob([activeDoc.text], { type: "text/plain;charset=utf-8" });
                      const file = new File([blob], activeDoc.name, { type: blob.type });
                      setFiles((prev) => (tool === "merge" ? [...prev, file] : [file]));
                      strobiSay(`Loaded "${activeDoc.name}" into ${activeTool?.label ?? "tool"}`, "tip");
                    }}
                    className="chip !min-h-8 self-start text-xs font-bold bg-[var(--domain-tools-tint)] text-on-primary hover:border-border-strong"
                  >
                    Use open document: {activeDoc.name}
                  </button>
                );
              })()
            )}

            <DashedDropzone
              accept={accept}
              multiple={tool === "merge"}
              files={files}
              onFilesChange={(next) => setFiles((prev) => (tool === "merge" ? [...prev, ...next] : next))}
              title={tool === "merge" ? "Drop PDF files (or click to add more)" : "Drop document here or click to browse"}
              subtitle="Processed entirely in-browser with WebAssembly"
            />
            {tool === "merge" && files.length > 0 && (
              <div className="flex items-center justify-between text-xs text-muted">
                <span>{files.length} PDF{files.length === 1 ? "" : "s"} queued</span>
                <button type="button" onClick={() => setFiles([])} className="font-bold text-[var(--danger-text)] hover:underline">
                  Clear list
                </button>
              </div>
            )}

            {tool === "split" && (
              <Field label="Page range (e.g. 1-3)">
                <input
                  className="input !min-h-9 text-xs"
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                  placeholder="1-3"
                />
              </Field>
            )}

            {tool === "mark" && (
              <div className="flex flex-col gap-2 rounded-2xl border border-line bg-soft/30 p-3">
                <label className="flex items-center gap-2.5 text-xs font-bold cursor-pointer">
                  <Checkbox checked={redact} onCheckedChange={(c) => setRedact(Boolean(c))} />
                  <span>Redact mode (black bar near top)</span>
                </label>
                {!redact && (
                  <Field label="Watermark text">
                    <input
                      className="input !min-h-9 text-xs"
                      value={mark}
                      onChange={(e) => setMark(e.target.value)}
                    />
                  </Field>
                )}
              </div>
            )}

            <button
              className="btn btn-lime self-start px-5 py-2 text-xs font-bold shadow-xs hover:scale-105 active:scale-95 transition"
              onClick={() => void go()}
              disabled={busy || !files.length}
            >
              {busy ? "Processing..." : "Run tool"}
            </button>

            {info && (
              <div className="tile p-3 text-xs">
                {tool === "scan" ? (
                  <MarkdownView source={info} className="!text-xs" />
                ) : (
                  <p className="text-xs text-muted" role="status">{info}</p>
                )}
              </div>
            )}

            {out && (
              <textarea
                readOnly
                className="input !min-h-32 font-mono text-xs rounded-2xl bg-surface border border-line p-3"
                value={out}
                aria-label="Tool output"
              />
            )}
          </div>
        </ScrollArea>
      )}
    </BentoCard>
  );
}
