"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Highlight } from "@tiptap/extension-highlight";
import { Link } from "@tiptap/extension-link";
import { Subscript } from "@tiptap/extension-subscript";
import { Superscript } from "@tiptap/extension-superscript";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { TextAlign } from "@tiptap/extension-text-align";
import { Placeholder } from "@tiptap/extension-placeholder";
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  FilePlus,
  Highlighter,
  Link as LinkIcon,
  ListBullets,
  ListChecks,
  ListNumbers,
  MagnifyingGlass,
  Printer,
  Quotes,
  Table as TableIcon,
  TextAlignCenter,
  TextAlignJustify,
  TextAlignLeft,
  TextAlignRight,
  TextB,
  TextHOne,
  TextHTwo,
  TextItalic,
  TextSubscript,
  TextSuperscript,
  TextUnderline,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  PAGE_MARGINS,
  PAGE_SIZES,
  PageBreak,
  PaginationExtension,
  type PageMargin,
  type PageSize,
} from "./WordPagination";

function textToInitialHtml(text: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = text.split(/\r?\n/);
  if (!lines.some((l) => l.trim())) return "<p></p>";
  return lines
    .map((line) => {
      const m = /^(#{1,3})\s+(.+)$/.exec(line.trim());
      if (m) return `<h${m[1].length}>${esc(m[2])}</h${m[1].length}>`;
      return line.trim() ? `<p>${esc(line)}</p>` : "<p></p>";
    })
    .join("");
}

export function triggerWordPrint(pageSize: PageSize, pageMargin: PageMargin) {
  const id = "sq-word-print-style";
  let style = document.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = id;
    document.head.appendChild(style);
  }
  style.textContent = `
    @page { size: ${PAGE_SIZES[pageSize].cssSize}; margin: ${PAGE_MARGINS[pageMargin].cssMargin}; }
    @media print {
      body * { visibility: hidden !important; }
      .sq-print-sheet, .sq-print-sheet * { visibility: visible !important; }
      .sq-print-sheet {
        position: absolute !important; left: 0 !important; top: 0 !important;
        width: 100% !important; max-width: none !important; min-height: 0 !important;
        margin: 0 !important; padding: 0 !important; border: none !important;
        box-shadow: none !important; zoom: 1 !important;
      }
      .sq-page-break-widget, .sq-read-page-gap {
        height: 0 !important; margin: 0 !important; padding: 0 !important;
        break-before: page !important; page-break-before: always !important;
      }
      .sq-page-break-widget > *, .sq-read-page-gap > * { display: none !important; }
    }
  `;
  window.print();
}

export function ReaderRichEditor({
  initialHtml,
  initialText,
  textClassName,
  surfaceClassName = "bg-surface text-fg",
  zoom = 100,
  pageSize = "letter",
  pageMargin = "normal",
  onPageSizeChange,
  onPageMarginChange,
  onPaginationChange,
  onChange,
}: {
  initialHtml?: string;
  initialText: string;
  textClassName?: string;
  surfaceClassName?: string;
  zoom?: number;
  pageSize?: PageSize;
  pageMargin?: PageMargin;
  onPageSizeChange?: (s: PageSize) => void;
  onPageMarginChange?: (m: PageMargin) => void;
  onPaginationChange?: (info: { pageCount: number; activePage: number }) => void;
  onChange: (next: { html: string; text: string }) => void;
}) {
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchIdx, setMatchIdx] = useState(0);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Subscript,
      Superscript,
      PageBreak,
      PaginationExtension.configure({
        pageSize,
        pageMargin,
        onPaginationChange,
      }),
      Highlight.configure({ multicolor: false }),
      Link.configure({ openOnClick: false }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: "Start typing your document..." }),
    ],
    content: initialHtml || textToInitialHtml(initialText),
    editorProps: {
      attributes: {
        class: `prose-sq select-text min-h-[320px] w-full outline-none ${textClassName ?? ""}`,
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange({
        html: ed.getHTML(),
        text: ed.getText({ blockSeparator: "\n" }),
      });
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.commands.focus("start");
  }, [editor]);

  // Repaginate when page size or margin changes
  useEffect(() => {
    if (!editor) return;
    const ext = editor.extensionManager.extensions.find((e) => e.name === "wordPagination");
    if (ext) {
      ext.options.pageSize = pageSize;
      ext.options.pageMargin = pageMargin;
      ext.options.onPaginationChange = onPaginationChange;
      editor.view.dispatch(editor.state.tr.setMeta("repaginate", true));
    }
  }, [editor, pageSize, pageMargin, onPaginationChange]);

  const matches = useMemo(() => {
    if (!editor || !findQuery.trim()) return [];
    const q = findQuery.toLowerCase();
    const found: { from: number; to: number }[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText || !node.text) return;
      const lower = node.text.toLowerCase();
      let idx = 0;
      while ((idx = lower.indexOf(q, idx)) !== -1) {
        found.push({ from: pos + idx, to: pos + idx + q.length });
        idx += q.length;
      }
    });
    return found;
  }, [editor, findQuery, editor?.state.doc]);

  const jumpToMatch = useCallback(
    (index: number) => {
      if (!editor || !matches.length) return;
      const wrapped = ((index % matches.length) + matches.length) % matches.length;
      setMatchIdx(wrapped);
      const m = matches[wrapped];
      editor.chain().focus().setTextSelection(m).scrollIntoView().run();
    },
    [editor, matches]
  );

  const handleReplaceOne = () => {
    if (!editor || !matches.length) return;
    const m = matches[matchIdx % matches.length];
    editor.chain().focus().insertContentAt(m, replaceText).run();
  };

  const handleReplaceAll = () => {
    if (!editor || !matches.length) return;
    const tr = editor.state.tr;
    for (let i = matches.length - 1; i >= 0; i--) {
      tr.insertText(replaceText, matches[i].from, matches[i].to);
    }
    editor.view.dispatch(tr);
    setMatchIdx(0);
  };

  if (!editor) return null;

  const btn = (
    label: string,
    icon: React.ReactNode,
    fn: () => void,
    active?: boolean
  ) => (
    <button
      key={label}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(e) => {
        e.preventDefault();
        fn();
      }}
      className={`grid size-8 shrink-0 place-items-center rounded-full transition ${
        active
          ? "bg-primary text-on-primary shadow-2xs"
          : "text-muted hover:bg-soft hover:text-fg"
      }`}
    >
      {icon}
    </button>
  );

  const inTable = editor.isActive("table");
  const sizeSpec = PAGE_SIZES[pageSize];
  const marginSpec = PAGE_MARGINS[pageMargin];

  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col gap-2 select-text"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.preventDefault();
          setFindOpen((v) => !v);
        }
      }}
    >
      <div
        role="toolbar"
        aria-label="Document formatting"
        className="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar rounded-2xl border border-line/40 bg-surface px-2.5 py-1.5 shadow-2xs shrink-0"
      >
        {btn("Undo", <ArrowUUpLeft size={15} />, () => editor.chain().focus().undo().run())}
        {btn("Redo", <ArrowUUpRight size={15} />, () => editor.chain().focus().redo().run())}
        <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
        {btn("Heading 1", <TextHOne size={15} weight="bold" />, () => editor.chain().focus().toggleHeading({ level: 1 }).run(), editor.isActive("heading", { level: 1 }))}
        {btn("Heading 2", <TextHTwo size={15} weight="bold" />, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive("heading", { level: 2 }))}
        {btn("Bold", <TextB size={15} weight="bold" />, () => editor.chain().focus().toggleBold().run(), editor.isActive("bold"))}
        {btn("Italic", <TextItalic size={15} />, () => editor.chain().focus().toggleItalic().run(), editor.isActive("italic"))}
        {btn("Underline", <TextUnderline size={15} />, () => editor.chain().focus().toggleUnderline().run(), editor.isActive("underline"))}
        {btn("Subscript", <TextSubscript size={15} />, () => editor.chain().focus().toggleSubscript().run(), editor.isActive("subscript"))}
        {btn("Superscript", <TextSuperscript size={15} />, () => editor.chain().focus().toggleSuperscript().run(), editor.isActive("superscript"))}
        {btn("Highlight", <Highlighter size={15} />, () => editor.chain().focus().toggleHighlight().run(), editor.isActive("highlight"))}
        {btn("Link", <LinkIcon size={15} />, () => {
          if (editor.isActive("link")) {
            editor.chain().focus().unsetLink().run();
            return;
          }
          const url = window.prompt("Enter URL (https://...)");
          if (url?.trim()) editor.chain().focus().setLink({ href: url.trim() }).run();
        }, editor.isActive("link"))}
        <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
        {btn("Align left", <TextAlignLeft size={15} />, () => editor.chain().focus().setTextAlign("left").run(), editor.isActive({ textAlign: "left" }))}
        {btn("Align center", <TextAlignCenter size={15} />, () => editor.chain().focus().setTextAlign("center").run(), editor.isActive({ textAlign: "center" }))}
        {btn("Align right", <TextAlignRight size={15} />, () => editor.chain().focus().setTextAlign("right").run(), editor.isActive({ textAlign: "right" }))}
        {btn("Justify", <TextAlignJustify size={15} />, () => editor.chain().focus().setTextAlign("justify").run(), editor.isActive({ textAlign: "justify" }))}
        <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
        {btn("Bullet list", <ListBullets size={15} />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
        {btn("Numbered list", <ListNumbers size={15} />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"))}
        {btn("Task list", <ListChecks size={15} />, () => editor.chain().focus().toggleTaskList().run(), editor.isActive("taskList"))}
        {btn("Quote", <Quotes size={15} />, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
        {btn("Insert table", <TableIcon size={15} />, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), inTable)}
        {btn("Insert page break (Ctrl+Enter)", <FilePlus size={15} />, () => editor.chain().focus().insertContent({ type: "pageBreak" }).run())}
        {inTable && (
          <>
            <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().addRowAfter().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold">+ Row</button>
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().addColumnAfter().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold">+ Col</button>
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().deleteTable().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold text-[var(--danger-text)]" aria-label="Delete table"><Trash size={12} /></button>
          </>
        )}
        <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
        <select
          aria-label="Paper size"
          value={pageSize}
          onChange={(e) => onPageSizeChange?.(e.target.value as PageSize)}
          className="rounded-full border border-line/60 bg-surface px-2 py-1 text-[11px] font-semibold text-fg outline-none cursor-pointer"
        >
          <option value="letter">Letter</option>
          <option value="a4">A4</option>
        </select>
        <select
          aria-label="Page margins"
          value={pageMargin}
          onChange={(e) => onPageMarginChange?.(e.target.value as PageMargin)}
          className="rounded-full border border-line/60 bg-surface px-2 py-1 text-[11px] font-semibold text-fg outline-none cursor-pointer"
        >
          <option value="normal">Normal</option>
          <option value="narrow">Narrow</option>
          <option value="wide">Wide</option>
        </select>
        {btn("Find & Replace (Ctrl+F)", <MagnifyingGlass size={15} />, () => setFindOpen((v) => !v), findOpen)}
        {btn("Print / Save as PDF", <Printer size={15} />, () => triggerWordPrint(pageSize, pageMargin))}
      </div>

      {findOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line/40 bg-surface px-3 py-1.5 text-xs shrink-0">
          <input
            type="text"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setMatchIdx(0);
            }}
            placeholder="Find..."
            aria-label="Find text"
            className="input !py-1 w-36 text-xs"
          />
          <span className="num text-[11px] text-muted">
            {matches.length ? `${(matchIdx % matches.length) + 1} / ${matches.length}` : "0 / 0"}
          </span>
          <button type="button" onClick={() => jumpToMatch(matchIdx - 1)} className="chip !min-h-6 !px-2 text-[11px]">Prev</button>
          <button type="button" onClick={() => jumpToMatch(matchIdx + 1)} className="chip !min-h-6 !px-2 text-[11px]">Next</button>
          <input
            type="text"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder="Replace with..."
            aria-label="Replace with"
            className="input !py-1 w-36 text-xs"
          />
          <button type="button" onClick={handleReplaceOne} className="chip !min-h-6 !px-2.5 text-[11px] font-bold">Replace</button>
          <button type="button" onClick={handleReplaceAll} className="chip !min-h-6 !px-2.5 text-[11px] font-bold">All</button>
          <button type="button" aria-label="Close find and replace" onClick={() => setFindOpen(false)} className="ml-auto text-muted hover:text-fg">
            <X size={14} />
          </button>
        </div>
      )}

      <div
        onClick={() => editor.chain().focus().run()}
        style={{ "--sq-desk-bg": "color-mix(in srgb, var(--bg) 82%, black 6%)" } as React.CSSProperties}
        className="scroll-thin min-h-0 flex-1 cursor-text overflow-y-auto rounded-[20px] border border-line/30 bg-soft/80 px-3 py-5 sm:px-8 sm:py-8 select-text"
      >
        <div
          style={{
            zoom: zoom / 100,
            maxWidth: `${sizeSpec.width}px`,
            minHeight: `${sizeSpec.height}px`,
            paddingTop: `${marginSpec.top}px`,
            paddingBottom: `${marginSpec.bottom}px`,
            paddingLeft: `${marginSpec.x}px`,
            paddingRight: `${marginSpec.x}px`,
          }}
          className={`sq-print-sheet mx-auto w-full rounded-[4px] border border-line/40 shadow-[0_4px_20px_rgba(0,0,0,0.08)] transition-colors ${surfaceClassName}`}
        >
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}
