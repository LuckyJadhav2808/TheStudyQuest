export type ExportTheme = "white" | "academic" | "sepia" | "pastel" | "black" | "obsidian";
export type ExportDensity = "compact" | "normal" | "spacious";
export type ExportMargins = "narrow" | "normal" | "wide";
export type ExportPaper = "a4" | "letter";

export interface ExportOptions {
  theme: ExportTheme;
  density: ExportDensity;
  columns: 1 | 2;
  margins: ExportMargins;
  paper: ExportPaper;
  includeHeader: boolean;
  includeToc: boolean;
  includeFooter: boolean;
  includeMarginNotes: boolean;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  theme: "white",
  density: "normal",
  columns: 1,
  margins: "normal",
  paper: "a4",
  includeHeader: true,
  includeToc: false,
  includeFooter: true,
  includeMarginNotes: true,
};

export const EXPORT_MARGIN_MM: Record<ExportMargins, string> = {
  narrow: "8mm",
  normal: "14mm",
  wide: "20mm",
};

export const EXPORT_THEME_BG: Record<ExportTheme, string> = {
  white: "#ffffff",
  academic: "#ffffff",
  sepia: "#f4ecd8",
  pastel: "#f6f6f4",
  black: "#000000",
  obsidian: "#141414",
};

export function isDarkExportTheme(theme: ExportTheme): boolean {
  return theme === "black" || theme === "obsidian";
}

export interface TocHeading {
  level: 2 | 3;
  text: string;
  id: string;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** Extracts `##` and `###` headings outside fenced code blocks for export TOC generation. */
export function extractTocHeadings(markdown: string): TocHeading[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: TocHeading[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[1].length as 2 | 3;
    const cleanText = match[2].replace(/[*_`~]/g, "").trim();
    if (!cleanText) continue;
    out.push({ level, text: cleanText, id: slugifyHeading(cleanText) || `section-${out.length + 1}` });
  }
  return out;
}

export function computeReadingStats(markdown: string): { words: number; readMinutes: number } {
  const clean = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~\[\]()$]/g, " ")
    .trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  return { words, readMinutes: Math.max(1, Math.ceil(words / 200)) };
}

export function buildPrintPageCss(opts: ExportOptions): string {
  const margin = EXPORT_MARGIN_MM[opts.margins] ?? "14mm";
  const bg = EXPORT_THEME_BG[opts.theme] ?? "#ffffff";
  const fg = isDarkExportTheme(opts.theme) ? "#fafafa" : "#141416";
  const footerRule = opts.includeFooter
    ? `@bottom-center { content: "Page " counter(page) " of " counter(pages); font-size: 9px; color: ${fg}; opacity: 0.55; }`
    : "";
  return [
    `@page { size: ${opts.paper}; margin: ${margin}; background: ${bg}; ${footerRule} }`,
    `@media print { html, body { background: ${bg} !important; color: ${fg} !important; } }`,
  ].join("\n");
}
