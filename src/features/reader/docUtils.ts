"use client";
export async function pdfjs() {
  const lib = await import("pdfjs-dist");
  lib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return lib;
}
export async function pdfText(buf: ArrayBuffer): Promise<string> {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const pageStr = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ").trim();
    if (pageStr) out.push(pageStr);
  }
  return out.join("\n\n");
}
export async function renderPdf(
  buf: ArrayBuffer,
  host: HTMLElement,
  scale = 1.3,
  max = 40,
  isCancelled?: () => boolean
): Promise<void> {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
  if (isCancelled?.()) return;
  host.innerHTML = "";
  for (let i = 1; i <= Math.min(doc.numPages, max); i++) {
    if (isCancelled?.()) return;
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = vp.width; canvas.height = vp.height;
    canvas.className = "mb-3 max-w-full rounded-xl bg-white shadow";
    host.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (ctx) await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
  }
}
export async function docxToHtml(buf: ArrayBuffer): Promise<{ html: string; text: string }> {
  const mammoth = await import("mammoth");
  const [h, t] = await Promise.all([mammoth.convertToHtml({ arrayBuffer: buf }), mammoth.extractRawText({ arrayBuffer: buf })]);
  return { html: h.value, text: t.value };
}
export async function sheetRows(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name)) {
    const Papa = (await import("papaparse")).default;
    return Papa.parse<string[]>(await file.text(), { skipEmptyLines: true }).data.slice(0, 500);
  }
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer());
  return (XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" }) as unknown[][]).slice(0, 500).map((r) => r.map(String));
}
export async function epubText(buf: ArrayBuffer): Promise<string> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => /\.(xhtml|html|htm)$/i.test(n)).sort();
  const parts: string[] = [];
  for (const n of names) parts.push(new DOMParser().parseFromString(await zip.files[n].async("string"), "text/html").body.textContent ?? "");
  return parts.join("\n\n").replace(/\n{3,}/g, "\n\n");
}
export function bionic(text: string): { b: string; r: string }[] {
  return text.split(/(\s+)/).map((w) => { const n = Math.ceil(w.length / 2); return /\S/.test(w) ? { b: w.slice(0, n), r: w.slice(n) } : { b: "", r: w }; });
}
export async function pptxText(buf: ArrayBuffer): Promise<string> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf.slice(0));
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
    .sort((a, b) => parseInt(a.replace(/\D/g, ""), 10) - parseInt(b.replace(/\D/g, ""), 10));
  const slides: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async("string");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const runs = Array.from(doc.getElementsByTagName("a:t")).map((n) => n.textContent ?? "").filter(Boolean);
    if (runs.length) slides.push(runs.join(" "));
  }
  return slides.join("\n\n");
}
export async function renderPptx(buf: ArrayBuffer, host: HTMLElement): Promise<() => void> {
  const { init } = await import("pptx-preview");
  host.innerHTML = "";
  const w = Math.max(420, Math.min(820, (host.clientWidth || 640) - 8));
  const previewer = init(host, { width: w, height: Math.round(w * 0.58), mode: "list" });
  await previewer.preview(buf.slice(0));
  return () => previewer.destroy();
}
export async function compressPdf(buf: ArrayBuffer, quality = 0.68, scale = 1.25): Promise<Uint8Array> {
  const lib = await pdfjs();
  const { PDFDocument } = await import("pdf-lib");
  const src = await lib.getDocument({ data: buf.slice(0) }).promise;
  const out = await PDFDocument.create();
  for (let i = 1; i <= src.numPages; i++) {
    const page = await src.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    const jpgBytes = await fetch(canvas.toDataURL("image/jpeg", quality)).then((r) => r.arrayBuffer());
    const jpg = await out.embedJpg(jpgBytes);
    const outPage = out.addPage([baseVp.width, baseVp.height]);
    outPage.drawImage(jpg, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
  }
  return out.save();
}
export async function textToDocxBlob(title: string, text: string): Promise<Blob> {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
  const lines = text.split(/\r?\n/);
  const children = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
    ...lines.map((line) => {
      const m = /^(#{1,3})\s+(.+)$/.exec(line.trim());
      if (m) {
        const heading = m[1].length === 1 ? HeadingLevel.HEADING_1 : m[1].length === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
        return new Paragraph({ text: m[2], heading });
      }
      return new Paragraph({ children: [new TextRun(line)] });
    }),
  ];
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}
export async function htmlToDocxBlob(title: string, html: string): Promise<Blob> {
  const { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  const collectRuns = (node: Node, style: { bold?: boolean; italics?: boolean } = {}): InstanceType<typeof TextRun>[] => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent ?? "";
      return txt ? [new TextRun({ text: txt, bold: style.bold, italics: style.italics })] : [];
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return [new TextRun({ text: "", break: 1 })];
    const nextStyle = {
      bold: style.bold || tag === "strong" || tag === "b",
      italics: style.italics || tag === "em" || tag === "i",
    };
    return Array.from(el.childNodes).flatMap((child) => collectRuns(child, nextStyle));
  };

  const firstHeading = parsed.body.querySelector("h1");
  if (!firstHeading && title.trim()) {
    children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }));
  }

  for (const el of Array.from(parsed.body.children)) {
    const tag = el.tagName.toLowerCase();
    if (tag === "h1") {
      children.push(new Paragraph({ children: collectRuns(el), heading: HeadingLevel.HEADING_1 }));
    } else if (tag === "h2") {
      children.push(new Paragraph({ children: collectRuns(el), heading: HeadingLevel.HEADING_2 }));
    } else if (tag === "h3") {
      children.push(new Paragraph({ children: collectRuns(el), heading: HeadingLevel.HEADING_3 }));
    } else if (tag === "ul" || tag === "ol") {
      const items = Array.from(el.querySelectorAll(":scope > li"));
      items.forEach((li, idx) => {
        const prefix = tag === "ol" ? `${idx + 1}. ` : "";
        const runs = collectRuns(li);
        children.push(
          new Paragraph({
            children: prefix ? [new TextRun(prefix), ...runs] : runs,
            ...(tag === "ul" ? { bullet: { level: 0 } } : {}),
          })
        );
      });
    } else if (tag === "table") {
      const rows = Array.from(el.querySelectorAll("tr")).map(
        (tr) =>
          new TableRow({
            children: Array.from(tr.children).map(
              (cell) =>
                new TableCell({
                  children: [new Paragraph({ children: collectRuns(cell) })],
                })
            ),
          })
      );
      if (rows.length > 0) {
        children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
      }
    } else {
      children.push(new Paragraph({ children: collectRuns(el) }));
    }
  }

  if (children.length === 0) {
    children.push(new Paragraph({ text: title || "Document" }));
  }
  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}
export async function rowsToXlsxBlob(rows: string[][], sheetName = "Sheet1"): Promise<Blob> {
  const XLSX = await import("xlsx");
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || "Sheet1");
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  return new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
export async function rowsToCsv(rows: string[][]): Promise<string> {
  const Papa = (await import("papaparse")).default;
  return Papa.unparse(rows);
}
