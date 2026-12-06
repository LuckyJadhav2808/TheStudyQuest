"use client";
import { pdfjs } from "@/features/reader/docUtils";
import { formatExtractiveNotes, type TextSection } from "./textRank";

interface PdfTextItem {
  str?: string;
  transform?: number[];
  fontName?: string;
  hasEOL?: boolean;
}

interface PdfLine {
  text: string;
  height: number;
  mono: boolean;
}

async function extractPdfLines(file: File, maxPages = 40): Promise<{ lines: PdfLine[]; medianH: number }> {
  const lib = await pdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data }).promise;
  const pageCount = Math.min(doc.numPages, maxPages);

  const lines: PdfLine[] = [];
  const heights: number[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const styles = (content.styles ?? {}) as Record<string, { fontFamily?: string }>;
    let curLine = "";
    let curH = 0;
    let monoCount = 0;
    let totalCount = 0;

    const flush = () => {
      const trimmed = curLine.trim();
      if (trimmed) {
        lines.push({
          text: trimmed,
          height: curH || 11,
          mono: totalCount > 0 && monoCount / totalCount >= 0.7,
        });
      }
      curLine = "";
      curH = 0;
      monoCount = 0;
      totalCount = 0;
    };

    for (const raw of content.items) {
      const item = raw as PdfTextItem;
      const str = item.str ?? "";
      const h = item.transform ? Math.abs(item.transform[3] ?? item.transform[0] ?? 11) : 11;
      const fontFam = (item.fontName ? styles[item.fontName]?.fontFamily : "") ?? "";
      const isMono = /mono|courier|consolas|menlo|code/i.test(`${item.fontName ?? ""} ${fontFam}`);

      if (str.trim()) {
        curLine += (curLine ? " " : "") + str.trim();
        curH = Math.max(curH, h);
        heights.push(h);
        totalCount += 1;
        if (isMono) monoCount += 1;
      }
      if (item.hasEOL) flush();
    }
    flush();
  }

  const sorted = [...heights].sort((a, b) => a - b);
  const medianH = sorted[Math.floor(sorted.length / 2)] || 11;
  return { lines, medianH };
}

/** Extracts heading-grouped text sections from a PDF File using pdfjs-dist font heights. */
export async function extractPdfSections(file: File, maxPages = 40): Promise<TextSection[]> {
  const { lines, medianH } = await extractPdfLines(file, maxPages);
  if (lines.length === 0) return [];

  const sections: TextSection[] = [];
  let curHeading = "Key Points";
  let curBuf: string[] = [];

  for (const line of lines) {
    const looksLikeHeading =
      !line.mono &&
      line.height >= medianH * 1.18 &&
      line.text.length >= 3 &&
      line.text.length <= 85 &&
      !/[.,;]$/.test(line.text);

    if (looksLikeHeading) {
      const joined = curBuf.join(" ").trim();
      if (joined.length >= 40) {
        sections.push({ heading: curHeading, text: joined });
      }
      curHeading = line.text;
      curBuf = [];
    } else {
      curBuf.push(line.text);
    }
  }

  const tail = curBuf.join(" ").trim();
  if (tail.length >= 24) {
    sections.push({ heading: curHeading, text: tail });
  }

  if (sections.length === 0) {
    const fallback = lines.map((l) => l.text).join(" ").trim();
    if (fallback) sections.push({ heading: "Summary", text: fallback });
  }

  return sections.slice(0, 12);
}

/** Direct 1:1 PDF to Markdown converter (headings, bullets, broken-line healing, code blocks). */
export async function pdfToFullMarkdown(file: File): Promise<{ title: string; markdown: string }> {
  const title = file.name.replace(/\.pdf$/i, "").trim() || "PDF Document";
  const { lines, medianH } = await extractPdfLines(file, 60);
  if (lines.length === 0) {
    return {
      title,
      markdown: `# ${title}\n\n> Could not extract selectable text from this PDF (it may be a scanned image).\n`,
    };
  }

  const out: string[] = [];
  let paraBuf = "";
  let codeBuf: string[] = [];

  const flushPara = () => {
    const clean = paraBuf.replace(/-\s+/g, "").replace(/\s+/g, " ").trim();
    if (clean) out.push(clean);
    paraBuf = "";
  };
  const flushCode = () => {
    if (codeBuf.length > 0) {
      out.push(`\`\`\`\n${codeBuf.join("\n")}\n\`\`\``);
      codeBuf = [];
    }
  };

  for (const line of lines) {
    if (line.mono && !/^[•▪◦‣-]\s+/.test(line.text)) {
      flushPara();
      codeBuf.push(line.text);
      continue;
    }
    flushCode();

    const isH1 = line.height >= medianH * 1.38 && line.text.length <= 90 && !/[.,;]$/.test(line.text);
    const isH2 = !isH1 && line.height >= medianH * 1.18 && line.text.length <= 90 && !/[.,;]$/.test(line.text);
    if (isH1 || isH2) {
      flushPara();
      out.push(`${isH1 ? "#" : "##"} ${line.text}`);
      continue;
    }

    const bulletMatch = /^[•▪◦‣–—-]\s+(.+)$/.exec(line.text);
    const numMatch = /^(\d+)[.)]\s+(.+)$/.exec(line.text);
    if (bulletMatch) {
      flushPara();
      out.push(`- ${bulletMatch[1]}`);
      continue;
    }
    if (numMatch) {
      flushPara();
      out.push(`${numMatch[1]}. ${numMatch[2]}`);
      continue;
    }

    if (paraBuf.endsWith("-")) {
      paraBuf = paraBuf.slice(0, -1) + line.text;
    } else {
      paraBuf += (paraBuf ? " " : "") + line.text;
    }
    if (/[.!?]$/.test(line.text) && paraBuf.length >= 260) {
      flushPara();
    }
  }
  flushCode();
  flushPara();

  return { title, markdown: out.join("\n\n") };
}

/** Parses a PDF into sections and extracts TextRank Markdown notes in milliseconds. */
export async function summarizePdfToMarkdown(file: File): Promise<{ title: string; markdown: string }> {
  const title = file.name.replace(/\.pdf$/i, "").trim() || "PDF Notes";
  const sections = await extractPdfSections(file);
  const body = formatExtractiveNotes(sections, 3);
  const markdown = body
    ? `# ${title}\n\n${body}`
    : `# ${title}\n\n> Could not extract selectable text from this PDF (it may be a scanned image).\n`;
  return { title, markdown };
}
