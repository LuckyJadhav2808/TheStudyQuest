"use client";
import { emit } from "@/core/events";
import { db } from "@/core/db";
import { getCachedAiProvider } from "@/core/settings";
import { flashcardsRepo, notesRepo } from "@/core/repos";
import type { Note } from "@/core/types";
import { askAI } from "@/lib/aiClient";
import { getPuterStatus } from "@/lib/puterAi";
import { runLocalAi } from "@/lib/localAi";
import { extractTopics } from "@/lib/localNlp";
import { renderCachedDiagramSvg, normalizeDiagramLang } from "@/lib/diagramCache";
import { renderMarkdown, mdToText } from "@/lib/markdown";
import { pdfToFullMarkdown, summarizePdfToMarkdown } from "@/lib/pdfSections";
import { formatExtractiveNotes } from "@/lib/textRank";
import { extractPendingTopics, generateSyllabusNotesWithCloud, splitSyllabusTopics } from "@/lib/syllabusNotes";
import { fetchWikiTopicNotes } from "@/lib/wikiContext";
import { downloadBlob } from "@/lib/utils";

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

function isSafeUrl(url: string, allowDataImage = false): boolean {
  const clean = url.trim().toLowerCase();
  if (!clean) return false;
  if (clean.startsWith("http://") || clean.startsWith("https://") || clean.startsWith("mailto:") || clean.startsWith("#") || clean.startsWith("/")) {
    return true;
  }
  if (allowDataImage && clean.startsWith("data:image/")) return true;
  return false;
}

function domToMd(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(/\s+/g, " ");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const kids = () => Array.from(el.childNodes).map(domToMd).join("");

  if (tag === "br") return "\n";
  if (tag === "hr") return "\n---\n\n";
  if (/^h[1-6]$/.test(tag)) {
    const lvl = "#".repeat(Number(tag[1]));
    const txt = kids().trim();
    return txt ? `\n${lvl} ${txt}\n\n` : "";
  }
  if (tag === "p") {
    const txt = kids().trim();
    return txt ? `${txt}\n\n` : "";
  }
  if (tag === "strong" || tag === "b") {
    const txt = kids().trim();
    return txt ? `**${txt}**` : "";
  }
  if (tag === "em" || tag === "i") {
    const txt = kids().trim();
    return txt ? `*${txt}*` : "";
  }
  if (tag === "del" || tag === "s") {
    const txt = kids().trim();
    return txt ? `~~${txt}~~` : "";
  }
  if (tag === "code") {
    if (el.parentElement?.tagName.toLowerCase() === "pre") return el.textContent ?? "";
    const txt = (el.textContent ?? "").trim();
    return txt ? `\`${txt}\`` : "";
  }
  if (tag === "pre") {
    const codeEl = el.querySelector("code");
    const cls = codeEl?.className ?? "";
    const lang = /language-([a-z0-9_-]+)/i.exec(cls)?.[1] ?? "";
    const raw = (codeEl?.textContent ?? el.textContent ?? "").replace(/\n+$/, "");
    return `\n\`\`\`${lang}\n${raw}\n\`\`\`\n\n`;
  }
  if (tag === "a") {
    const href = el.getAttribute("href") ?? "";
    const label = kids().trim() || href;
    return isSafeUrl(href) ? `[${label}](${href})` : label;
  }
  if (tag === "img") {
    const src = el.getAttribute("src") ?? "";
    const alt = (el.getAttribute("alt") ?? "image").replace(/[\[\]]/g, "");
    return isSafeUrl(src, true) ? `\n![${alt}](${src})\n\n` : "";
  }
  if (tag === "div" && el.classList.contains("callout")) {
    const kind = (el.getAttribute("data-callout") || "note").toUpperCase();
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelector(".callout-title")?.remove();
    const lines = domToMd(clone)
      .trim()
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    return `\n> [!${kind}]\n${lines}\n\n`;
  }
  if (tag === "blockquote") {
    const lines = kids()
      .trim()
      .split("\n")
      .map((l) => `> ${l}`)
      .join("\n");
    return lines ? `\n${lines}\n\n` : "";
  }
  if (tag === "ul" || tag === "ol") {
    const items = Array.from(el.children)
      .filter((c) => c.tagName.toLowerCase() === "li")
      .map((li, idx) => {
        const cb = li.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
        const prefix = cb ? (cb.checked ? "- [x] " : "- [ ] ") : tag === "ol" ? `${idx + 1}. ` : "- ";
        const text = Array.from(li.childNodes)
          .filter((n) => !(n instanceof HTMLElement && n.tagName.toLowerCase() === "input"))
          .map(domToMd)
          .join("")
          .trim()
          .replace(/\n+/g, " ");
        return `${prefix}${text}`;
      })
      .join("\n");
    return items ? `\n${items}\n\n` : "";
  }
  if (tag === "table") {
    const rows = Array.from(el.querySelectorAll("tr")).map((tr) =>
      Array.from(tr.children).map((cell) => domToMd(cell).trim().replace(/\|/g, "\\|").replace(/\n+/g, "<br>"))
    );
    if (rows.length === 0) return "";
    const cols = Math.max(...rows.map((r) => r.length));
    const norm = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? "").join(" | ")} |`;
    const head = norm(rows[0]);
    const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
    const body = rows.slice(1).map(norm).join("\n");
    return `\n${head}\n${sep}${body ? `\n${body}` : ""}\n\n`;
  }
  return kids();
}

/** Sanitizes an HTML string/document and converts it to clean StudyQuest Markdown. */
export function htmlToStudyMarkdown(rawHtml: string, fallbackTitle = "Imported HTML"): { title: string; markdown: string } {
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  doc.querySelectorAll("script, style, noscript, iframe, object, embed, link, meta").forEach((el) => el.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith("on")) el.removeAttribute(attr.name);
    }
  });
  const title =
    doc.querySelector("h1")?.textContent?.trim() ||
    doc.querySelector("title")?.textContent?.trim() ||
    fallbackTitle;
  const markdown = domToMd(doc.body)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, markdown };
}

function parseFrontMatter(raw: string): { title?: string; tags: string[]; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n*/.exec(raw);
  if (!m) return { tags: [], body: raw };
  const meta = m[1];
  const body = raw.slice(m[0].length);
  const titleMatch = /^title:\s*(.+)$/m.exec(meta);
  const title = titleMatch ? titleMatch[1].trim().replace(/^["']|["']$/g, "") : undefined;
  const tagsMatch = /^tags:\s*\[([^\]]*)\]/m.exec(meta);
  const tags = tagsMatch
    ? tagsMatch[1]
        .split(",")
        .map((t) => t.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean)
    : [];
  return { title, tags, body };
}

function serializeNoteMarkdown(note: Note): string {
  const body = note.content ?? "";
  if (/^---\r?\n/.test(body)) return body;
  const title = (note.title || "").trim();
  const tags = note.tags ?? [];
  if (!title && tags.length === 0) return body;
  const lines = ["---"];
  if (title) lines.push(`title: "${title.replace(/"/g, '\\"')}"`);
  if (tags.length > 0) lines.push(`tags: [${tags.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(", ")}]`);
  lines.push("---", "");
  return `${lines.join("\n")}\n${body}`;
}

function safeFileBase(title?: string): string {
  const cleaned = (title || "")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[_.\s]+|[_.\s]+$/g, "")
    .slice(0, 180);
  return cleaned || "note";
}

function sanitizeSvgForExport(rawSvg: string): string {
  const doc = new DOMParser().parseFromString(rawSvg, "image/svg+xml");
  const svg = doc.querySelector("svg");
  if (!svg) return "";
  svg.querySelectorAll("script, foreignObject").forEach((el) => el.remove());
  svg.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith("on")) el.removeAttribute(attr.name);
    }
  });
  return new XMLSerializer().serializeToString(svg);
}

/** Renders Markdown to HTML and replaces Mermaid/PlantUML blocks with sanitized inline SVGs. */
export async function renderExportHtmlBody(markdown: string, dark: boolean): Promise<string> {
  const rawHtml = await renderMarkdown(markdown);
  if (typeof DOMParser === "undefined") return rawHtml;
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  const pres = Array.from(doc.querySelectorAll("pre"));
  for (const pre of pres) {
    const code = pre.querySelector("code");
    if (!code) continue;
    const langClass = Array.from(code.classList).find((c) => c.startsWith("language-"));
    const kind = normalizeDiagramLang(langClass ? langClass.slice("language-".length) : "");
    if (kind !== "mermaid" && kind !== "plantuml" && kind !== "sketch") continue;
    try {
      const svgRaw = await renderCachedDiagramSvg(kind, code.textContent ?? "", dark);
      const cleanSvg = sanitizeSvgForExport(svgRaw);
      if (cleanSvg) {
        const wrap = doc.createElement("div");
        wrap.className = "diagram-export";
        wrap.innerHTML = cleanSvg;
        pre.replaceWith(wrap);
      }
    } catch {
      /* keep code block if diagram fails */
    }
  }
  return doc.body.innerHTML;
}

/** Copies clean, unstyled semantic HTML (plus plain text) for pasting into Docs/Notion/Word. */
export async function copyCleanHtml(note: Note): Promise<void> {
  const raw = await renderExportHtmlBody(note.content ?? "", false);
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc.querySelectorAll("*").forEach((el) => {
    el.removeAttribute("class");
    el.removeAttribute("style");
    el.removeAttribute("id");
  });
  const html = `<h1>${escapeHtml(note.title || "Untitled note")}</h1>${doc.body.innerHTML}`;
  const plain = `${note.title || "Untitled note"}\n\n${mdToText(note.content ?? "")}`;
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
  } else {
    await navigator.clipboard.writeText(html);
  }
}

/** Returns true when a note has no meaningful custom title yet. */
export function isUntitledTitle(title?: string): boolean {
  const clean = (title ?? "").trim();
  return !clean || /^untitled(?:\s+note)?$/i.test(clean);
}

/** Extracts a concise note title from the first Markdown heading or non-empty line. */
export function extractAutoTitle(md: string, fallback = "Study Notes"): string {
  const heading = /^#{1,3}\s+(.+)$/m.exec(md);
  if (heading?.[1]?.trim()) return heading[1].trim().slice(0, 72);
  const firstLine = md
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s\-*•\d.)]+/, "").trim())
    .find((l) => l.length >= 2);
  return (firstLine || fallback).slice(0, 72);
}

/** Creates a new note from raw Markdown text (with optional YAML front-matter). */
export async function importMarkdownText(raw: string, fallbackTitle = "Imported Note"): Promise<string | null> {
  if (!raw.trim()) return null;
  const parsed = parseFrontMatter(raw);
  const h1 = /^#\s+(.+)$/m.exec(parsed.body);
  const title = parsed.title || (h1 ? h1[1].trim() : extractAutoTitle(parsed.body, fallbackTitle));
  const tags = parsed.tags.length > 0 ? parsed.tags : ["imported"];
  const n = await notesRepo.add({ title, content: parsed.body, tags });
  emit("note.created", { title });
  return n.id;
}

export async function importMarkdownFiles(
  files: FileList | File[],
  pdfMode: "full" | "summary" = "summary"
): Promise<string | null> {
  let lastId: string | null = null;
  for (const f of Array.from(files)) {
    const isPdf = /\.pdf$/i.test(f.name);
    if (f.size > (isPdf ? 15 * 1024 * 1024 : MAX_IMPORT_BYTES)) continue;
    if (isPdf) {
      const { title, markdown } =
        pdfMode === "full" ? await pdfToFullMarkdown(f) : await summarizePdfToMarkdown(f);
      const n = await notesRepo.add({ title, content: markdown, tags: ["imported", "pdf"] });
      emit("note.created", { title });
      lastId = n.id;
      continue;
    }
    const isHtml = /\.(html?|xhtml)$/i.test(f.name);
    const isMd = /\.(md|markdown|txt)$/i.test(f.name);
    if (!isHtml && !isMd) continue;

    const raw = await f.text();
    if (!raw.trim()) continue;

    if (isHtml) {
      const baseName = f.name.replace(/\.\w+$/, "") || "Imported HTML";
      const { title, markdown } = htmlToStudyMarkdown(raw, baseName);
      if (!markdown.trim()) continue;
      const n = await notesRepo.add({ title, content: markdown, tags: ["imported", "html"] });
      emit("note.created", { title });
      lastId = n.id;
    } else {
      const nid = await importMarkdownText(raw, f.name.replace(/\.\w+$/, ""));
      if (nid) lastId = nid;
    }
  }
  return lastId;
}
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

export type ExportTheme = "white" | "black" | "pastel" | "obsidian";

export const EXPORT_THEMES: { id: ExportTheme; label: string; bg: string; fg: string; accent: string }[] = [
  { id: "white", label: "White", bg: "#ffffff", fg: "#111111", accent: "#e4e4e7" },
  { id: "black", label: "Black", bg: "#000000", fg: "#fafafa", accent: "#27272a" },
  { id: "pastel", label: "Light · Mint", bg: "#f6f6f4", fg: "#141416", accent: "#b9ecc0" },
  { id: "obsidian", label: "Dark · Obsidian", bg: "#141414", fg: "#f9f9f9", accent: "#cf4300" },
];

const EXPORT_PALETTES: Record<
  ExportTheme,
  {
    bg: string;
    surface: string;
    surface2: string;
    fg: string;
    muted: string;
    border: string;
    primary: string;
    onPrimary: string;
    tint: string;
    tintText: string;
    shadow: string;
  }
> = {
  white: {
    bg: "#ffffff",
    surface: "#ffffff",
    surface2: "#f4f4f5",
    fg: "#111111",
    muted: "#52525b",
    border: "#18181b",
    primary: "#18181b",
    onPrimary: "#ffffff",
    tint: "#f4f4f5",
    tintText: "#18181b",
    shadow: "0 8px 24px -10px rgba(0,0,0,0.1)",
  },
  black: {
    bg: "#000000",
    surface: "#0a0a0a",
    surface2: "#18181b",
    fg: "#fafafa",
    muted: "#a1a1aa",
    border: "#3f3f46",
    primary: "#ffffff",
    onPrimary: "#000000",
    tint: "#18181b",
    tintText: "#fafafa",
    shadow: "0 12px 32px -12px rgba(0,0,0,0.8)",
  },
  pastel: {
    bg: "#f6f6f4",
    surface: "#ffffff",
    surface2: "#efefec",
    fg: "#141416",
    muted: "#5c5c63",
    border: "#141416",
    primary: "#b9ecc0",
    onPrimary: "#11381b",
    tint: "#d9f4dc",
    tintText: "#11421d",
    shadow: "0 8px 24px -10px rgba(20, 20, 22, 0.1)",
  },
  obsidian: {
    bg: "#000000",
    surface: "#141414",
    surface2: "#242424",
    fg: "#f9f9f9",
    muted: "#a7a7a7",
    border: "#404040",
    primary: "#cf4300",
    onPrimary: "#ffffff",
    tint: "#26140a",
    tintText: "#ff9c66",
    shadow: "0 12px 32px -12px rgba(0,0,0,0.9)",
  },
};

function readThemeTokens(theme?: ExportTheme) {
  if (theme) return EXPORT_PALETTES[theme];
  const cs = typeof document !== "undefined" ? getComputedStyle(document.documentElement) : null;
  const v = (name: string, fallback: string) => cs?.getPropertyValue(name).trim() || fallback;
  return {
    bg: v("--bg", "Canvas"),
    surface: v("--surface", "Canvas"),
    surface2: v("--surface-2", "Canvas"),
    fg: v("--fg", "CanvasText"),
    muted: v("--muted", "GrayText"),
    border: v("--border-strong", "CanvasText"),
    primary: v("--primary", "Highlight"),
    onPrimary: v("--on-primary", "HighlightText"),
    tint: v("--domain-notes-tint", "Canvas"),
    tintText: v("--domain-notes-text", "CanvasText"),
    shadow: v("--shadow-card", "4px 4px 0 CanvasText"),
  };
}

export async function exportNote(note: Note, kind: "md" | "html" | "txt" | "docx" | "pptx", theme?: ExportTheme): Promise<void> {
  const base = safeFileBase(note.title);
  if (kind === "md") {
    downloadBlob(`${base}.md`, serializeNoteMarkdown(note), "text/markdown;charset=utf-8");
    return;
  }
  if (kind === "txt") {
    downloadBlob(`${base}.txt`, mdToText(note.content ?? ""), "text/plain;charset=utf-8");
    return;
  }
  if (kind === "docx") {
    const { htmlToDocxBlob } = await import("@/features/reader/docUtils");
    const rendered = await renderMarkdown(note.content ?? "");
    const blob = await htmlToDocxBlob(note.title || "StudyQuest Note", rendered);
    downloadBlob(`${base}.docx`, blob, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    return;
  }
  if (kind === "pptx") {
    const { textToPptxBlob } = await import("@/features/reader/docUtils");
    const blob = await textToPptxBlob(note.title || "StudyQuest Note", note.content ?? "");
    downloadBlob(`${base}.pptx`, blob, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    return;
  }
  const darkExport = theme === "black" || theme === "obsidian";
  const body = await renderExportHtmlBody(note.content ?? "", darkExport);
  const t = readThemeTokens(theme);
  const tagsHtml = note.tags.map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`).join("");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(note.title || "StudyQuest Note")}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Caveat:wght@500;700&display=swap">
<style>
  :root{--bg:${t.bg};--surface:${t.surface};--surface2:${t.surface2};--fg:${t.fg};--muted:${t.muted};--border:${t.border};--primary:${t.primary};--on-primary:${t.onPrimary};--tint:${t.tint};--tint-text:${t.tintText};--shadow:${t.shadow}}
  *{box-sizing:border-box}
  body{margin:0;padding:32px 16px;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.7}
  .card{max-width:820px;margin:0 auto;background:var(--surface);border:2px solid var(--border);border-radius:28px;box-shadow:var(--shadow);padding:32px 36px}
  .meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:14px;font-size:12px;color:var(--muted)}
  .badge{background:var(--tint);color:var(--tint-text);border:1.5px solid var(--border);border-radius:999px;padding:3px 10px;font-weight:800;font-size:11px}
  .tag{background:var(--surface2);border:1px solid var(--border);border-radius:999px;padding:2px 9px;font-weight:700;font-size:11px;color:var(--fg)}
  h1.title{margin:0 0 18px;font-size:32px;line-height:1.15;letter-spacing:-0.02em}
  hr.div{border:0;border-top:1.5px solid var(--border);opacity:.2;margin:0 0 22px}
  .prose h1,.prose h2,.prose h3{margin:1.3em 0 .45em;line-height:1.25}
  .prose h2{position:relative;padding-bottom:6px}
  .prose h2::after{content:"";position:absolute;left:0;bottom:0;width:34px;height:3px;border-radius:999px;background:#84d892}
  .prose p{margin:.75em 0}
  .prose a{color:var(--tint-text);font-weight:700}
  .prose mark{background:#d9f99d;color:#141416;padding:1px 5px;border-radius:5px}
  .prose u{text-decoration:underline;text-decoration-color:#3b82f6;text-decoration-thickness:2px;text-underline-offset:3px}
  .prose .u-wavy{text-decoration:underline wavy #3b82f6;text-decoration-thickness:1.6px;text-underline-offset:3px}
  .prose .margin-note{font-family:'Caveat',cursive;color:#3b82f6;font-size:1.12em;font-weight:700;margin-left:6px}
  .prose .diagram-export{margin:16px 0;padding:10px;text-align:center}
  .prose .diagram-export svg{max-width:100%;height:auto}
  .prose blockquote,.prose .callout{margin:14px 0;padding:12px 16px;border-left:4px solid var(--border);background:var(--surface2);border-radius:14px}
  .prose .callout-title{font-size:11px;font-weight:800;letter-spacing:.05em;margin-bottom:4px;color:var(--tint-text)}
  .prose pre{overflow:auto;padding:14px 16px;border-radius:16px;border:1.5px solid var(--border);background:var(--surface2);font-size:13px}
  .prose code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.9em;background:var(--surface2);padding:2px 5px;border-radius:6px}
  .prose pre code{background:transparent;padding:0}
  .prose table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px}
  .prose th,.prose td{border:1.5px solid var(--border);padding:8px 10px;text-align:left}
  .prose th{background:var(--tint);color:var(--tint-text)}
  .prose img{display:block;max-width:100%;height:auto;margin:16px 0;border-radius:16px;border:1.5px solid var(--border)}
  .sq-footer{margin-top:28px;padding-top:12px;border-top:1px solid var(--surface2);text-align:center;font-size:11px;color:var(--muted)}
  @media print{body{padding:0;background:#fff}.card{border:0;box-shadow:none;padding:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style>
</head>
<body>
  <article class="card">
    <div class="meta">
      <span class="badge">StudyQuest Note</span>
      <span>${new Date(note.updatedAt).toLocaleDateString()}</span>
      ${tagsHtml}
    </div>
    <h1 class="title">${escapeHtml(note.title || "Untitled note")}</h1>
    <hr class="div">
    <div class="prose">${body}</div>
    <footer class="sq-footer">Made with StudyQuest Notes</footer>
  </article>
</body>
</html>`;
  downloadBlob(`${base}.html`, html, "text/html;charset=utf-8");
}
export type AiAction =
  | "instant_notes"
  | "topic_notes"
  | "summary"
  | "short_notes"
  | "diagram"
  | "flashcards"
  | "quiz"
  | "eli5"
  | "advanced"
  | "beautify";
export const AI_ACTIONS: { id: AiAction; label: string }[] = [
  { id: "instant_notes", label: "Fast summary (Instant)" },
  { id: "topic_notes", label: "Topic / Syllabus → Notes" },
  { id: "summary", label: "Summarise" },
  { id: "short_notes", label: "Short notes" },
  { id: "diagram", label: "Make diagram" },
  { id: "flashcards", label: "Make flashcards" },
  { id: "quiz", label: "5-question quiz" },
  { id: "eli5", label: "Explain like I'm 5" },
  { id: "advanced", label: "Advanced explanation" },
  { id: "beautify", label: "Beautify formatting" },
];
function buildLocalCards(note: Note): { front: string; back: string }[] {
  const topics = extractTopics(`${note.title}. ${note.content}`, 8);
  const sentences = mdToText(note.content)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25);
  return topics.slice(0, 6).map((topic, i) => {
    const match = sentences.find((s) => s.toLowerCase().includes(topic.toLowerCase())) ?? sentences[i] ?? `Review ${topic} in "${note.title}".`;
    return { front: `What is ${topic}?`, back: match.slice(0, 240) };
  });
}

function beautifyLocally(md: string): string {
  return md
    .replace(/\r\n/g, "\n")
    .replace(/^(#{1,3})([^\s#])/gm, "$1 $2")
    .replace(/^\* /gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Returns the new note content (or null when the result went to flashcards). */
export async function runAiAction(
  action: AiAction,
  note: Note,
  onProgress?: (pct: number, status?: string) => void,
  explicitSyllabus?: string,
  signal?: AbortSignal
): Promise<{ content: string | null; message: string; suggestedTitle?: string }> {
  const src = note.content.slice(0, 12000);
  if (!src.trim() && !explicitSyllabus?.trim() && action !== "beautify") {
    return { content: null, message: "Add some note text first so AI has material to work with." };
  }
  const useCloud = await (async () => {
    if (typeof navigator === "undefined" || !navigator.onLine) return false;
    const row = await db.settings.get("main").catch(() => null);
    const provider = row?.aiProvider ?? getCachedAiProvider();
    if (provider !== "puter") return false;
    const st = await getPuterStatus();
    return st.signedIn;
  })();

  switch (action) {
    case "instant_notes": {
      const extracted = formatExtractiveNotes([{ heading: note.title || "Key Takeaways", text: mdToText(src) }], 4);
      if (!extracted.trim()) {
        return { content: null, message: "Add a few sentences first for instant extractive summary." };
      }
      return { content: `${note.content}\n\n## Instant Summary (TextRank)\n\n${extracted}\n`, message: "Instant TextRank summary added" };
    }
    case "topic_notes": {
      const pending = explicitSyllabus?.trim()
        ? { topics: splitSyllabusTopics(explicitSyllabus), isIncremental: true }
        : extractPendingTopics(note.content);
      const topics = pending.topics.length ? pending.topics : note.title.trim() ? [note.title.trim()] : [];
      if (pending.isIncremental && pending.topics.length === 0) {
        return {
          content: null,
          message: "Paste your next syllabus topics at the bottom of the note (or select them), then run Topic / Syllabus → Notes again.",
        };
      }
      if (topics.length === 0) {
        return { content: null, message: "Add topic names or a syllabus first." };
      }

      const prefix = note.content.trimEnd() ? `${note.content.trimEnd()}\n\n` : "";
      if (useCloud) {
        const res = await generateSyllabusNotesWithCloud(topics, note.title, onProgress, signal);
        if (res.markdown.trim()) {
          const suggestedTitle = isUntitledTitle(note.title) ? extractAutoTitle(res.markdown, topics[0]) : undefined;
          return {
            content: `${prefix}${res.markdown}\n`,
            message: res.aborted
              ? `Stopped after ${res.completedBatches}/${res.totalBatches} batches — kept generated notes.`
              : `Generated visual notes for ${topics.length} topic${topics.length === 1 ? "" : "s"} (Cloud AI)`,
            suggestedTitle,
          };
        }
        if (res.aborted) {
          return { content: null, message: "Generation stopped." };
        }
      }

      const wikiNotes = await fetchWikiTopicNotes(topics.join(" "));
      if (wikiNotes) {
        const suggestedTitle = isUntitledTitle(note.title) ? extractAutoTitle(wikiNotes, topics[0]) : undefined;
        return { content: `${prefix}${wikiNotes}\n`, message: "Topic notes generated (Wikipedia + TextRank)", suggestedTitle };
      }
      return { content: null, message: "Connect online (Wikipedia) or enable Cloud AI (Puter) in Settings to expand syllabus topics." };
    }
    case "flashcards": {
      const cards = buildLocalCards(note);
      for (const c of cards) await flashcardsRepo.add({ front: c.front, back: c.back, noteId: note.id, due: Date.now() });
      return { content: null, message: `Saved ${cards.length} flashcards (Local NLP)` };
    }
    case "beautify": {
      return { content: beautifyLocally(note.content), message: "Formatting cleaned (Local)" };
    }
    case "summary": {
      const local = useCloud
        ? await askAI(`Summarize this study note into 3-5 crisp Markdown bullet points with **bold** key terms:\n\n${src}`)
        : await runLocalAi(src, "summarize", onProgress);
      return { content: `${note.content}\n\n## AI summary\n\n${local}\n`, message: "Summary added" };
    }
    case "short_notes": {
      const notes = useCloud
        ? await askAI(`Turn this into compact revision short notes with ### Key takeaways, concise bullets, and **bold** terms:\n\n${src}`)
        : await runLocalAi(src, "short_notes", onProgress);
      return { content: `${note.content}\n\n## Short notes\n\n${notes}\n`, message: "Short notes added" };
    }
    case "diagram": {
      const diagram = useCloud
        ? await askAI(`Convert this into a valid Mermaid flowchart inside a \`\`\`mermaid code block using flowchart TD. Quote node labels like A["Step"]. Output ONLY the \`\`\`mermaid block:\n\n${src}`)
        : await runLocalAi(src, "diagram", onProgress);
      return { content: `${note.content}\n\n## Concept diagram\n\n${diagram}\n`, message: "Mermaid diagram added" };
    }
    case "quiz": {
      try {
        const quizMd = useCloud
          ? await askAI(`Write 5 active-recall study questions as a numbered list, followed by a ### Answers numbered list:\n\n${src}`)
          : await runLocalAi(src, "quiz", onProgress);
        if (quizMd.trim()) {
          return { content: `${note.content}\n\n## Quick quiz\n\n${quizMd}\n`, message: "Quiz generated" };
        }
      } catch {
        /* fallback to deterministic local NLP */
      }
      const cards = buildLocalCards(note);
      const qs = cards.map((c, i) => `${i + 1}. **${c.front}**`).join("\n");
      const ans = cards.map((c, i) => `${i + 1}. ${c.back}`).join("\n");
      return { content: `${note.content}\n\n## Quick quiz (Local NLP)\n\n${qs}\n\n### Answers\n\n${ans}\n`, message: "Quiz generated (Local NLP)" };
    }
    case "eli5": {
      const local = useCloud
        ? await askAI(`Explain this simply for a student in plain language, followed by a 1-sentence concrete analogy:\n\n${src}`)
        : await runLocalAi(src, "eli5", onProgress);
      return { content: `${note.content}\n\n## Explained simply\n\n${local}\n`, message: "Simple explanation added" };
    }
    case "advanced": {
      if (useCloud) {
        const deep = await askAI(`Provide an advanced, exam-depth explanation covering edge cases, trade-offs, and key mechanisms:\n\n${src}`);
        if (deep.trim()) {
          return { content: `${note.content}\n\n## Going deeper\n\n${deep}\n`, message: "Deep-dive explanation added" };
        }
      }
      const topics = extractTopics(src, 5);
      const list = topics.map((t) => `- **${t}:** Edge cases, trade-offs, and real-world constraints.`).join("\n");
      return { content: `${note.content}\n\n## Going deeper (Local AI)\n\n${list || "- Explore edge cases and formal proofs."}\n`, message: "Deep-dive prompts added (Local NLP)" };
    }
  }
}
