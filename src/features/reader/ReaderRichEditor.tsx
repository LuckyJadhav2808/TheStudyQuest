"use client";
import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Highlight } from "@tiptap/extension-highlight";
import { Link } from "@tiptap/extension-link";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { Placeholder } from "@tiptap/extension-placeholder";
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  Highlighter,
  Link as LinkIcon,
  ListBullets,
  ListChecks,
  ListNumbers,
  Quotes,
  Table as TableIcon,
  TextB,
  TextHOne,
  TextHTwo,
  TextItalic,
  Trash,
} from "@phosphor-icons/react";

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

export function ReaderRichEditor({
  initialHtml,
  initialText,
  textClassName,
  surfaceClassName = "bg-surface text-fg",
  zoom = 100,
  onChange,
}: {
  initialHtml?: string;
  initialText: string;
  textClassName?: string;
  surfaceClassName?: string;
  zoom?: number;
  onChange: (next: { html: string; text: string }) => void;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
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

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2 select-text">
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
        {btn("Bullet list", <ListBullets size={15} />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive("bulletList"))}
        {btn("Numbered list", <ListNumbers size={15} />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive("orderedList"))}
        {btn("Task list", <ListChecks size={15} />, () => editor.chain().focus().toggleTaskList().run(), editor.isActive("taskList"))}
        {btn("Quote", <Quotes size={15} />, () => editor.chain().focus().toggleBlockquote().run(), editor.isActive("blockquote"))}
        {btn("Insert table", <TableIcon size={15} />, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), inTable)}
        {inTable && (
          <>
            <span className="mx-1 h-4 w-px shrink-0 bg-line/40" />
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().addRowAfter().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold">+ Row</button>
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().addColumnAfter().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold">+ Col</button>
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().deleteTable().run(); }} className="chip !min-h-6 shrink-0 !px-2 text-[11px] font-bold text-[var(--danger-text)]" aria-label="Delete table"><Trash size={12} /></button>
          </>
        )}
      </div>

      <div
        onClick={() => editor.chain().focus().run()}
        className="scroll-thin min-h-0 flex-1 cursor-text overflow-y-auto rounded-[20px] border border-line/30 bg-soft/80 px-3 py-5 sm:px-8 sm:py-8 select-text"
      >
        <div
          style={{
            zoom: zoom / 100,
            backgroundImage:
              "repeating-linear-gradient(to bottom, transparent 0, transparent 1054px, rgba(128,128,128,0.16) 1054px, rgba(128,128,128,0.16) 1056px)",
          }}
          className={`mx-auto w-full max-w-[816px] min-h-[1056px] rounded-[4px] border border-line/40 px-7 py-9 sm:px-16 sm:py-14 shadow-[0_4px_20px_rgba(0,0,0,0.08)] transition-colors ${surfaceClassName}`}
        >
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}
