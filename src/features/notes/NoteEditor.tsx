"use client";
import "katex/dist/katex.min.css";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Markdown } from "@tiptap/markdown";
import { Highlight } from "@tiptap/extension-highlight";
import { Image as TiptapImage } from "@tiptap/extension-image";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { Mathematics } from "@tiptap/extension-mathematics";
import { Placeholder } from "@tiptap/extension-placeholder";
import { CharacterCount } from "@tiptap/extension-character-count";
import { TableOfContents, type TableOfContentData } from "@tiptap/extension-table-of-contents";
import { TaskItem } from "@tiptap/extension-task-item";
import { TaskList } from "@tiptap/extension-task-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { createLowlight } from "lowlight";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import css from "highlight.js/lib/languages/css";
import xml from "highlight.js/lib/languages/xml";
import sql from "highlight.js/lib/languages/sql";
import cpp from "highlight.js/lib/languages/cpp";
import java from "highlight.js/lib/languages/java";
import { useEffect, useMemo, useRef, useState } from "react";
import { useDebounce, useDebouncedCallback } from "use-debounce";
import { format } from "date-fns";
import { ArrowsInSimple, ArrowsOutSimple, ArrowLeft, ArrowsClockwise, CaretRight, ChartLineUp, ClockCounterClockwise, Code, DotsThree, FileText, Function as FunctionIcon, Highlighter, Image as ImageIcon, Link as LinkIcon, ListBullets, ListChecks, Microphone, MicrophoneSlash, PencilSimple, Quotes, ScribbleLoop, Table as TableIcon, TextB, TextItalic, TextHTwo, TextUnderline, Graph, Sparkle, Plus, Clock, Tag, Trash, TreeStructure, UploadSimple, ArrowUUpLeft, ArrowUUpRight, X } from "@phosphor-icons/react";

const lowlight = createLowlight({ javascript, typescript, python, bash, json, css, xml, sql, cpp, java });
import { Segmented } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { emit } from "@/core/events";
import { flashcardsRepo, notesRepo } from "@/core/repos";
import type { Note, NoteSnapshot } from "@/core/types";
import { askAI, getLastAiEngine, type AiContextMode } from "@/lib/aiClient";
import { uploadNoteMedia } from "@/lib/cloudSync";
import { MarkdownView } from "@/lib/MarkdownView";
import { extractTopics, generateLocalStudyQuestion, suggestTags } from "@/lib/localNlp";
import { solveNaturalMathPrompt } from "@/lib/mathSolver";
import { useDictation } from "@/lib/useDictation";
import { strobiSay, strobiToast } from "@/features/strobi/toast";
import { StrobiFace, type StrobiPose } from "@/features/strobi/StrobiFace";
import { MATH_PALETTE } from "./autocompleteDataset";
import { AI_ACTIONS, exportNote, extractAutoTitle, generateNoteFromPrompt, htmlToStudyMarkdown, isUntitledTitle, runAiAction, type AiAction, type ExportOptions } from "./noteActions";
import { mergeNoteContent, stabilizeStreamingMarkdown, type NotePlacement } from "@/lib/aiPrompting";
const NoteExportModal = dynamic(() => import("./NoteExportModal").then((m) => m.NoteExportModal), { ssr: false });
const MermaidModal = dynamic(() => import("./MermaidModal").then((m) => m.MermaidModal), { ssr: false });
const MarkmapModal = dynamic(() => import("./MarkmapModal").then((m) => m.MarkmapModal), { ssr: false });
const MathModal = dynamic(() => import("./MathModal").then((m) => m.MathModal), { ssr: false });
const FunctionPlotModal = dynamic(() => import("./FunctionPlotModal").then((m) => m.FunctionPlotModal), { ssr: false });
import { createSlashCommandExtension } from "./SlashCommand";
import { createWikiLinkExtension } from "./WikiLinkExtension";
import { createGhostTextExtension, setGhostTextEnabled } from "./GhostTextExtension";
import { createRichCodeBlock } from "./RichCodeBlock";
import { listNoteSnapshots, saveNoteSnapshot } from "./noteHistory";
import { STUDY_TEMPLATES } from "./studyTemplates";
import { SmartAutocorrect, type AutoFixEvent } from "./SmartAutocorrect";
import { useStrobi } from "@/features/strobi/store";
import { Callout } from "./CalloutExtension";
import { MarginNote, WavyUnderline } from "./StudyMarks";
import { SPELLCHECK_META, SpellcheckExtension } from "./SpellcheckExtension";
import { fixMarkdownSpelling, getCachedSpellchecker, ignoreSpellWord } from "@/lib/spellcheck";
import { extractPendingTopics } from "@/lib/syllabusNotes";

type Mode = "rich" | "source" | "preview";

/** Inserts Markdown into TipTap while converting GitHub-style `> [!KIND]` callouts into Callout nodes. */
function insertMarkdownWithCallouts(
  ed: NonNullable<ReturnType<typeof useEditor>>,
  text: string,
  atEnd = false,
  atPos?: number
): void {
  const startPos =
    atPos !== undefined
      ? Math.max(0, Math.min(ed.state.doc.content.size, atPos))
      : atEnd
        ? ed.state.doc.content.size
        : ed.state.selection.to;

  let firstChunk = true;
  const insert = (chunk: string, isHtml = false) => {
    const chain = ed.chain().focus();
    if (firstChunk) {
      chain.setTextSelection(startPos);
      firstChunk = false;
    }
    if (isHtml) chain.insertContent(chunk).run();
    else chain.insertContent(chunk, { contentType: "markdown" }).run();
  };
  const calloutRe = /(?:^|\n)>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n((?:>\s*.*(?:\n|$))+)/gi;
  if (!calloutRe.test(text)) {
    insert(text);
    return;
  }
  calloutRe.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = calloutRe.exec(text)) !== null) {
    const before = text.slice(last, match.index).trim();
    if (before) insert(before);
    const kind = match[1].toLowerCase();
    const body = match[2]
      .split("\n")
      .map((l) => l.replace(/^>\s?/, ""))
      .join("<br />")
      .trim();
    insert(`<div class="callout callout-${kind}" data-callout="${kind}"><p>${body}</p></div><p></p>`, true);
    last = match.index + match[0].length;
  }
  const rest = text.slice(last).trim();
  if (rest) insert(rest);
}

export function NoteEditor({
  note,
  folderName,
  onBack,
  onOpenNote,
  focusMode,
  onToggleFocus,
  onPrint,
  dock,
  setDock,
  autoOpenAi,
  onAiAutoOpened,
}: {
  note: Note;
  folderName?: string;
  onBack?: () => void;
  onOpenNote?: (id: string) => void;
  focusMode?: boolean;
  onToggleFocus?: () => void;
  onPrint: (opts: ExportOptions) => void;
  dock?: string;
  setDock?: (v: string) => void;
  autoOpenAi?: boolean;
  onAiAutoOpened?: () => void;
}) {
  const [mode, setMode] = useState<Mode>("rich");
  const locked = Boolean(note.locked);
  const effectiveMode: Mode = locked ? "preview" : mode;
  const [content, setContent] = useState(note.content);
  const [busy, setBusy] = useState(false);
  const [aiPct, setAiPct] = useState<number | null>(null);
  const [aiStatus, setAiStatus] = useState<string>("");
  const [aiPromptOpen, setAiPromptOpen] = useState(false);
  const [aiPromptText, setAiPromptText] = useState("");
  const [aiPromptMode, setAiPromptMode] = useState<NotePlacement>("append");
  const [aiContextMode, setAiContextMode] = useState<AiContextMode>("open");
  const [aiIncludeNote, setAiIncludeNote] = useState(false);
  const [aiStreamPreview, setAiStreamPreview] = useState<string | null>(null);
  const [aiRefineText, setAiRefineText] = useState("");
  const [lastNoteAiEngine, setLastNoteAiEngine] = useState("");
  const [debouncedStreamPreview] = useDebounce(aiStreamPreview ?? "", 110);
  const savedRichCursorRef = useRef<number | null>(null);
  const savedSourceCursorRef = useRef<number | null>(null);

  const openAiPromptWithCursor = (defaultMode?: NotePlacement) => {
    if (mode === "rich" && editor && !editor.isDestroyed) {
      savedRichCursorRef.current = editor.state.selection.to;
    } else if (mode === "source" && src.current) {
      savedSourceCursorRef.current = src.current.selectionEnd;
    }
    if (defaultMode) setAiPromptMode(defaultMode);
    else setAiPromptMode(content.trim() ? "append" : "replace");
    setAiPromptOpen(true);
  };
  const [mermaid, setMermaid] = useState(false);
  const [markmapOpen, setMarkmapOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [pendingPdf, setPendingPdf] = useState<File | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<NoteSnapshot[]>([]);
  const [pendingAiReview, setPendingAiReview] = useState<{ before: string; label: string } | null>(null);
  const [backlinks, setBacklinks] = useState<Array<{ id: string; title: string }>>([]);
  const [ghostAi, setGhostAi] = useState(true);
  useEffect(() => {
    setGhostTextEnabled(ghostAi);
  }, [ghostAi]);
  const [mathOpen, setMathOpen] = useState(false);
  const [plotOpen, setPlotOpen] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [pageWidth, setPageWidth] = useState<"normal" | "wide">(() => {
    try {
      return localStorage.getItem("sq-note-width") === "wide" ? "wide" : "normal";
    } catch {
      return "normal";
    }
  });
  const [noteFont, setNoteFont] = useState<"sans" | "serif" | "mono">(() => {
    try {
      const v = localStorage.getItem("sq-note-font");
      return v === "serif" || v === "mono" ? v : "sans";
    } catch {
      return "sans";
    }
  });
  const [mascotOpen, setMascotOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [tableHover, setTableHover] = useState<{ r: number; c: number }>({ r: 3, c: 3 });
  const [exportOpen, setExportOpen] = useState(false);
  const [showMath, setShowMath] = useState(false);
  const [inTable, setInTable] = useState(false);
  const [toc, setToc] = useState<TableOfContentData>([]);
  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [bubble, setBubble] = useState<{ top: number; left: number; text: string } | null>(null);
  const [spellMenu, setSpellMenu] = useState<{
    top: number;
    left: number;
    word: string;
    from: number;
    to: number;
    suggestions: string[];
  } | null>(null);
  const [autoFixPill, setAutoFixPill] = useState<(AutoFixEvent & { top: number; left: number }) | null>(null);
  const [lastAutoFix, setLastAutoFix] = useState<AutoFixEvent | null>(null);
  const autoFixTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [selectionDiff, setSelectionDiff] = useState<{
    from: number;
    to: number;
    original: string;
    proposed: string;
    label: string;
    top: number;
    left: number;
    mode: "replace" | "append";
  } | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [showQuizCard, setShowQuizCard] = useState(false);
  const [quizBusy, setQuizBusy] = useState(false);
  const [studyQuestion, setStudyQuestion] = useState(() =>
    generateLocalStudyQuestion(note.title, note.content)
  );
  const suggestedTags = useMemo(() => suggestTags(content, note.tags, 3), [content, note.tags]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const src = useRef<HTMLTextAreaElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(content);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  const insertImageFile = async (file: File) => {
    try {
      const { default: imageCompression } = await import("browser-image-compression");
      const compressed = await imageCompression(file, {
        maxSizeMB: 0.4,
        maxWidthOrHeight: 1400,
        useWebWorker: true,
      }).catch(() => file);
      const cloudUrl = compressed.size > 100 * 1024 ? await uploadNoteMedia(compressed as File) : null;
      const srcUrl =
        cloudUrl ??
        (await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read image"));
          reader.readAsDataURL(compressed);
        }));
      const alt = file.name.replace(/\.\w+$/, "") || "Pasted image";
      if (mode === "rich" && editor) {
        editor.chain().focus().setImage({ src: srcUrl, alt }).insertContent("<p></p>").run();
      } else {
        insertSource(`\n![${alt}](${srcUrl})\n`);
      }
      strobiSay(cloudUrl ? "Image uploaded to cloud & added" : "Image added to note");
    } catch {
      strobiSay("Could not insert image", "error");
    }
  };

  const headings = useMemo(() => {
    const out: { level: number; text: string; idx: number }[] = [];
    const re = /^(#{1,3})\s+(.+)$/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      out.push({ level: m[1].length, text: m[2].replace(/[*_`~]/g, "").trim(), idx: m.index });
    }
    return out;
  }, [content]);

  const debouncedPersist = useDebouncedCallback(
    (md: string) => {
      void notesRepo.update(note.id, { content: md }).then(() => setSaveState("saved"));
    },
    500,
    { maxWait: 2500 }
  );
  const debouncedSnapshot = useDebouncedCallback(
    (md: string) => {
      void saveNoteSnapshot(note.id, note.title, md);
    },
    12000,
    { maxWait: 45000 }
  );

  useEffect(() => {
    let live = true;
    void notesRepo.active().then((all) => {
      if (!live) return;
      const titleLower = (note.title || "").trim().toLowerCase();
      const hits = all
        .filter((other) => {
          if (other.id === note.id) return false;
          if (other.content.includes(`#note-${note.id}`)) return true;
          return titleLower.length >= 3 && other.content.toLowerCase().includes(`[[${titleLower}]]`);
        })
        .map((n) => ({ id: n.id, title: n.title || "Untitled note" }));
      setBacklinks(hits);
    });
    return () => {
      live = false;
    };
  }, [note.id, note.title]);

  const rewardedRef = useRef(false);
  const save = (md: string) => {
    latest.current = md;
    setSaveState("saving");
    if (!rewardedRef.current && md.trim().length >= 20) {
      rewardedRef.current = true;
      try {
        const raw = localStorage.getItem("sq-rewarded-notes");
        const ids = raw ? (JSON.parse(raw) as string[]) : [];
        if (!ids.includes(note.id)) {
          localStorage.setItem("sq-rewarded-notes", JSON.stringify([...ids.slice(-100), note.id]));
          emit("note.created", { title: note.title });
        }
      } catch {
        emit("note.created", { title: note.title });
      }
    }
    debouncedPersist(md);
    debouncedSnapshot(md);
  };
  useEffect(() => () => {
    debouncedPersist.flush();
    debouncedSnapshot.flush();
    void notesRepo.update(note.id, { content: latest.current });
  }, [note.id, debouncedPersist, debouncedSnapshot]);

  const slashExt = useMemo(
    () =>
      createSlashCommandExtension(
        () => setMermaid(true),
        () => {
          setAiPromptMode("cursor");
          setAiPromptOpen(true);
        }
      ),
    [setMermaid, setAiPromptMode, setAiPromptOpen]
  );
  const wikiExt = useMemo(() => createWikiLinkExtension(note.id), [note.id]);
  const ghostExt = useMemo(() => createGhostTextExtension(), []);
  const autocorrectExt = useMemo(
    () => SmartAutocorrect.configure({ onAutoFix: setLastAutoFix }),
    []
  );

  useEffect(() => {
    if (!lastAutoFix) return;
    const ed = editorRef.current;
    const canvas = canvasRef.current;
    if (!ed || !canvas || ed.isDestroyed) return;
    try {
      const coords = ed.view.coordsAtPos(Math.min(lastAutoFix.to, ed.state.doc.content.size));
      const rect = canvas.getBoundingClientRect();
      const top = Math.max(8, coords.top - rect.top + canvas.scrollTop - 36);
      const left = Math.max(84, Math.min(rect.width - 84, coords.left - rect.left));
      setAutoFixPill({ ...lastAutoFix, top, left });
      clearTimeout(autoFixTimerRef.current);
      autoFixTimerRef.current = setTimeout(() => setAutoFixPill(null), 2400);
      useStrobi.getState().react(`${lastAutoFix.original} → ${lastAutoFix.replacement}`, "happy", "lime", 1400);
    } catch {
      // Ignore transient coordinate lookup errors during rapid edits
    }
  }, [lastAutoFix]);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ codeBlock: false, link: false }),
      createRichCodeBlock(lowlight),
      TiptapLink.configure({ openOnClick: false, autolink: true }),
      Highlight,
      Mathematics.configure({ katexOptions: { throwOnError: false } }),
      TableOfContents.configure({ onUpdate: (data) => setToc(data) }),
      Markdown,
      Placeholder.configure({ placeholder: "Start writing, / for blocks, [[ to link notes..." }),
      CharacterCount,
      TaskList,
      TaskItem.configure({ nested: true }),
      Table,
      TableRow,
      TableHeader,
      TableCell,
      TiptapImage.configure({ inline: false, allowBase64: true }),
      Callout,
      WavyUnderline,
      MarginNote,
      autocorrectExt,
      SpellcheckExtension,
      slashExt,
      wikiExt,
      ghostExt,
    ],
    content: note.content,
    contentType: "markdown",
    editorProps: {
      attributes: { class: "tiptap prose-sq", "aria-label": "Note editor", spellcheck: "false" },
      handleClick: (_view, _pos, event) => {
        const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a[href^='#note-']");
        if (anchor) {
          event.preventDefault();
          const targetId = anchor.getAttribute("href")?.slice("#note-".length);
          if (targetId && onOpenNote) onOpenNote(targetId);
          return true;
        }
        const el = (event.target as HTMLElement | null)?.closest<HTMLElement>(".sq-spell-error");
        if (!el || !canvasRef.current) {
          setSpellMenu(null);
          return false;
        }
        const word = el.dataset.spellWord ?? "";
        const from = Number(el.dataset.spellFrom);
        const to = Number(el.dataset.spellTo);
        const checker = getCachedSpellchecker();
        if (!word || !Number.isFinite(from) || !Number.isFinite(to) || !checker) {
          setSpellMenu(null);
          return false;
        }
        const elRect = el.getBoundingClientRect();
        const boxRect = canvasRef.current.getBoundingClientRect();
        const top = Math.max(8, elRect.bottom - boxRect.top + canvasRef.current.scrollTop + 6);
        const left = Math.max(110, Math.min(boxRect.width - 110, elRect.left - boxRect.left + elRect.width / 2));
        setSpellMenu({
          top,
          left,
          word,
          from,
          to,
          suggestions: checker.suggest(word).slice(0, 5),
        });
        return false;
      },
      handlePaste: (_view, event) => {
        const items = Array.from(event.clipboardData?.items ?? []);
        const imgItem = items.find((i) => i.type.startsWith("image/"));
        const file = imgItem?.getAsFile();
        if (file) {
          event.preventDefault();
          void insertImageFile(file);
          return true;
        }
        const text = event.clipboardData?.getData("text/plain") ?? "";
        const html = event.clipboardData?.getData("text/html") ?? "";
        const looksLikeMarkdown =
          !html.trim() &&
          (/(^|\n)#{1,6}\s/.test(text) ||
            /(^|\n)```/.test(text) ||
            /(^|\n)\|.*\|/.test(text) ||
            /(^|\n)[-*+]\s/.test(text) ||
            /(^|\n)\d+\.\s/.test(text) ||
            /(^|\n)>\s/.test(text) ||
            /(^|\n)---+$/.test(text) ||
            /\*\*[^*]+\*\*/.test(text) ||
            /~~[^~]+~~/.test(text) ||
            /\[[^\]]+\]\([^)]+\)/.test(text) ||
            /\$[^$\n]+\$/.test(text));
        if (looksLikeMarkdown && editorRef.current) {
          event.preventDefault();
          insertMarkdownWithCallouts(editorRef.current, text);
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        const imgFile = files.find((f) => f.type.startsWith("image/"));
        if (!imgFile) return false;
        event.preventDefault();
        void insertImageFile(imgFile);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      const md = e.getMarkdown();
      setContent(md);
      setInTable(e.isActive("table"));
      save(md);
    },
    onSelectionUpdate: ({ editor: e }) => {
      setInTable(e.isActive("table"));
      const { from, to, empty } = e.state.selection;
      if (empty || !canvasRef.current) {
        setBubble(null);
        return;
      }
      const selected = e.state.doc.textBetween(from, to, " ").trim();
      if (selected.length < 2) {
        setBubble(null);
        return;
      }
      try {
        const start = e.view.coordsAtPos(from);
        const end = e.view.coordsAtPos(to);
        const rect = canvasRef.current.getBoundingClientRect();
        const midX = (start.left + end.right) / 2 - rect.left;
        const top = Math.max(8, start.top - rect.top + canvasRef.current.scrollTop - 44);
        const left = Math.max(120, Math.min(rect.width - 120, midX));
        setBubble({ top, left, text: selected.slice(0, 8000) });
      } catch {
        setBubble(null);
      }
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!aiPromptOpen) return;
    if (mode === "rich" && editor && !editor.isDestroyed) {
      savedRichCursorRef.current = editor.state.selection.to;
    } else if (mode === "source" && src.current) {
      savedSourceCursorRef.current = src.current.selectionEnd;
    }
  }, [aiPromptOpen, editor, mode]);

  useEffect(() => {
    if (!autoOpenAi) return;
    const t = setTimeout(() => {
      setAiPromptOpen(true);
      onAiAutoOpened?.();
    }, 0);
    return () => clearTimeout(t);
  }, [autoOpenAi, onAiAutoOpened]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "j" && !locked) {
        e.preventDefault();
        setAiPromptOpen((v) => !v);
      } else if (key === "e") {
        e.preventDefault();
        void notesRepo.update(note.id, { locked: !locked });
      } else if (key === "\\" && onToggleFocus) {
        e.preventDefault();
        onToggleFocus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, note.id, onToggleFocus]);

  const setBoth = (md: string) => {
    setContent(md);
    save(md);
    editor?.commands.setContent(md, { contentType: "markdown" });
  };

  const insertSource = (text: string) => {
    const el = src.current;
    if (!el) return setBoth(content + text);
    const next = content.slice(0, el.selectionStart) + text + content.slice(el.selectionEnd);
    setContent(next);
    save(next);
  };

  const changeMode = (m: Mode) => {
    if (m === "rich" && editor) editor.commands.setContent(content, { contentType: "markdown" });
    setMode(m);
  };

  const dictation = useDictation(
    (spoken) => {
      if (mode === "rich" && editor) {
        editor.chain().focus().insertContent(spoken).run();
      } else {
        insertSource(spoken);
      }
    },
    () => strobiSay("Voice dictation is not supported in this browser.", "error")
  );

  const applyAutoTitle = (candidate?: string) => {
    const clean = candidate?.trim();
    if (!clean || !isUntitledTitle(note.title)) return;
    if (titleInputRef.current) titleInputRef.current.value = clean;
    void notesRepo.update(note.id, { title: clean });
  };

  async function runFreeformAiPrompt(overridePrompt?: string) {
    const prompt = (overridePrompt ?? aiPromptText).trim();
    if (!prompt || busy) return;
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setBusy(true);
    setAiPct(12);
    setAiStatus("Generating with AI…");
    setAiStreamPreview("");
    const before = mode === "rich" && editor ? editor.getMarkdown() : content;
    try {
      void saveNoteSnapshot(note.id, note.title, before);
      const res = await generateNoteFromPrompt({
        prompt,
        currentNote: before,
        noteTitle: note.title,
        contextMode: aiContextMode,
        includeCurrentNote: aiIncludeNote && Boolean(before.trim()),
        signal: ctrl.signal,
        onChunk: (full) => {
          setAiStreamPreview(full);
          setAiPct((prev) => (prev !== null && prev < 92 ? Math.min(92, prev + 2) : prev));
        },
        onProgress: (pct, status) => {
          setAiPct(pct);
          if (status) setAiStatus(status);
        },
      });
      if (res.suggestedTitle) applyAutoTitle(res.suggestedTitle);
      if (res.markdown.trim()) {
        setAiStreamPreview(res.markdown);
        setLastNoteAiEngine(getLastAiEngine());
        setAiPct(100);
        setAiStatus("Ready to insert");
      } else {
        strobiSay("AI returned an empty response.", "tip");
        setAiStreamPreview(null);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        strobiSay("Generation stopped — kept partial output.", "tip");
      } else {
        strobiSay(e instanceof Error ? e.message : "AI prompt failed", "error");
        setAiStreamPreview(null);
      }
    } finally {
      aiAbortRef.current = null;
      setBusy(false);
    }
  }

  async function runRefinePreview() {
    const instruction = aiRefineText.trim();
    const draft = (aiStreamPreview ?? "").trim();
    if (!instruction || !draft || busy) return;
    setAiRefineText("");
    const refinePrompt = [
      `Revise the Markdown draft below according to the user's instruction while preserving all accurate content not asked to change.`,
      `Instruction: ${instruction}`,
      `Current draft:\n"""\n${draft}\n"""`,
    ].join("\n\n");
    await runFreeformAiPrompt(refinePrompt);
  }

  async function applyAiStream(targetMode: NotePlacement) {
    const md = (aiStreamPreview ?? "").trim();
    if (!md) return;

    if (targetMode === "new_note") {
      const title = extractAutoTitle(md, aiPromptText.trim().slice(0, 60) || "AI Study Note");
      const created = await notesRepo.add({
        title,
        content: md,
        tags: ["ai"],
        folderId: note.folderId ?? null,
      });
      emit("note.created", { title: created.title });
      setAiStreamPreview(null);
      setAiPromptText("");
      setAiPromptOpen(false);
      setAiPct(null);
      setAiStatus("");
      strobiSay(`Created "${created.title}" — your current note is untouched.`, "tip", {
        action: onOpenNote ? { label: "Open", onClick: () => onOpenNote(created.id) } : undefined,
      });
      return;
    }

    const before = mode === "rich" && editor ? editor.getMarkdown() : content;
    if (
      targetMode === "replace" &&
      before.trim().length > 100 &&
      typeof window !== "undefined" &&
      !window.confirm("Replace your entire current note with this AI output? (An Undo snapshot is saved automatically.)")
    ) {
      return;
    }

    void saveNoteSnapshot(note.id, note.title, before);

    if (targetMode === "replace" || !before.trim()) {
      setBoth(md);
    } else if (targetMode === "cursor") {
      if (mode === "rich" && editor) {
        const pos = savedRichCursorRef.current ?? editor.state.selection.to;
        insertMarkdownWithCallouts(editor, `\n\n${md}\n`, false, pos);
      } else {
        const pos = savedSourceCursorRef.current ?? src.current?.selectionEnd ?? before.length;
        setBoth(mergeNoteContent(before, md, "cursor", pos));
      }
    } else if (mode === "rich" && editor) {
      insertMarkdownWithCallouts(editor, `\n\n${md}\n`, true);
      requestAnimationFrame(() => {
        canvasRef.current?.scrollTo({ top: canvasRef.current.scrollHeight, behavior: "smooth" });
      });
    } else {
      setBoth(mergeNoteContent(before, md, "append"));
    }

    const labelMap: Record<NotePlacement, string> = {
      append: "AI section appended",
      cursor: "AI inserted at cursor",
      new_note: "New AI note created",
      replace: "AI note written",
    };
    setPendingAiReview({ before, label: labelMap[targetMode] });
    setAiStreamPreview(null);
    setAiPromptText("");
    setAiPromptOpen(false);
    setAiPct(null);
    setAiStatus("");
    strobiSay(labelMap[targetMode], "tip", {
      action: { label: "Undo", onClick: () => setBoth(before) },
    });
  }

  async function ai(action: AiAction) {
    if (!action) return;
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setBusy(true);
    setAiPct(5);
    setAiStatus("Starting…");
    try {
      const before = mode === "rich" && editor ? editor.getMarkdown() : content;
      let explicitSyllabus: string | undefined;
      if (action === "topic_notes") {
        const sel =
          mode === "rich" && editor && !editor.state.selection.empty
            ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, "\n").trim()
            : "";
        if (sel) {
          explicitSyllabus = sel;
        } else {
          const pending = extractPendingTopics(before);
          if (pending.isIncremental && pending.topics.length === 0) {
            const pasted = window.prompt("Paste the next 2–3 syllabus topics to expand & append after your current notes:");
            if (!pasted?.trim()) {
              setBusy(false);
              setAiPct(null);
              setAiStatus("");
              return;
            }
            explicitSyllabus = pasted.trim();
          }
        }
      }

      void saveNoteSnapshot(note.id, note.title, before);
      const r = await runAiAction(
        action,
        { ...note, content: before },
        (pct, status) => {
          setAiPct(pct);
          if (status) setAiStatus(status);
        },
        explicitSyllabus,
        ctrl.signal
      );
      if (r.suggestedTitle) applyAutoTitle(r.suggestedTitle);
      if (r.content) {
        const base = before.trimEnd();
        const isAppend = Boolean(base) && r.content.startsWith(base) && r.content.length > base.length;
        if (mode === "rich" && editor && isAppend) {
          const appended = r.content.slice(base.length).trimStart();
          insertMarkdownWithCallouts(editor, appended, true);
          requestAnimationFrame(() => {
            canvasRef.current?.scrollTo({ top: canvasRef.current.scrollHeight, behavior: "smooth" });
          });
        } else {
          setBoth(r.content);
          if (isAppend) {
            requestAnimationFrame(() => {
              if (src.current) src.current.scrollTop = src.current.scrollHeight;
              canvasRef.current?.scrollTo({ top: canvasRef.current.scrollHeight, behavior: "smooth" });
            });
          }
        }
        setPendingAiReview({ before, label: r.message });
        strobiSay(r.message, "tip", { action: { label: "Undo", onClick: () => setBoth(before) } });
      } else strobiSay(r.message, "tip");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        strobiSay("Generation stopped.", "tip");
      } else {
        strobiSay(e instanceof Error ? e.message : "AI failed", "error");
      }
    }
    aiAbortRef.current = null;
    setAiPct(null);
    setAiStatus("");
    setBusy(false);
  }

  const handleExport = async (kind: "html" | "print" | "docx" | "pptx" | "md" | "txt", opts: ExportOptions) => {
    if (kind === "print") {
      clearTimeout(timer.current);
      await notesRepo.update(note.id, { content });
      setExportOpen(false);
      onPrint(opts);
    } else {
      await exportNote({ ...note, content }, kind, opts);
      setExportOpen(false);
    }
  };

  const tb = (label: string, icon: React.ReactNode, fn: () => void, on?: boolean) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={fn}
      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-lg px-1.5 text-xs font-bold transition ${
        on ? "bg-ink text-paper" : "text-muted hover:bg-soft hover:text-fg"
      }`}
    >
      {icon}
    </button>
  );

  const chainFocus = () => editor?.chain().focus();
  const words = editor ? editor.storage.characterCount.words() : 0;

  const commitTag = () => {
    const clean = tagDraft.trim().replace(/^#/, "");
    if (clean && !note.tags.includes(clean)) {
      void notesRepo.update(note.id, { tags: [...note.tags, clean] });
    }
    setTagDraft("");
    setAddingTag(false);
  };

  const jumpToHeading = (h: { text: string; idx: number }) => {
    if (mode === "source" && src.current) {
      src.current.focus();
      src.current.setSelectionRange(h.idx, h.idx + h.text.length);
      return;
    }
    const container = canvasRef.current;
    if (!container) return;
    const nodes = container.querySelectorAll("h1, h2, h3");
    for (const el of nodes) {
      if ((el.textContent ?? "").trim() === h.text) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        break;
      }
    }
  };

  const regenerateQuestion = async () => {
    if (quizBusy) return;
    setQuizBusy(true);
    try {
      const body = content.trim().slice(0, 4000) || note.title;
      const q = await askAI(
        `Write ONE concise, thought-provoking active-recall study question based on this note. Reply with just the question.\n\nTitle: ${note.title}\n${body}`,
        "You are a concise study coach."
      );
      if (q.trim()) setStudyQuestion(q.trim());
    } catch {
      setStudyQuestion(generateLocalStudyQuestion(note.title, content));
      strobiSay("Generated a concept question locally with NLP.", "tip");
    }
    setQuizBusy(false);
  };

  const insertQuestionIntoNote = () => {
    const block = `\n\n> **Study Question:** ${studyQuestion}\n\n`;
    if (mode === "rich" && editor) {
      editor.chain().focus().insertContent(block).run();
    } else {
      setBoth(content + block);
    }
    strobiSay("Question inserted into note", "tip");
  };

  const rewriteSelection = async () => {
    if (!editor || !bubble || rewriting) return;
    setRewriting(true);
    const { from, to } = editor.state.selection;
    let proposed = "";
    try {
      const res = await askAI(
        `Rewrite this excerpt to be clearer, sharper, and easier to study. Return ONLY the rewritten text:\n\n"${bubble.text}"`,
        "You are a clear, thorough editor."
      );
      proposed = res.trim();
    } catch {
      proposed = bubble.text.replace(/\s+/g, " ").trim().replace(/^[a-z]/, (ch) => ch.toUpperCase());
    }
    if (proposed) {
      setSelectionDiff({
        from,
        to,
        original: bubble.text,
        proposed,
        label: "Rewrite preview",
        top: bubble.top + 44,
        left: bubble.left,
        mode: "replace",
      });
      setBubble(null);
    }
    setRewriting(false);
  };

  const diagramSelection = async () => {
    if (!editor || !bubble || rewriting) return;
    setRewriting(true);
    const { from, to } = editor.state.selection;
    let mermaidCode = "";
    try {
      const res = await askAI(
        `Convert this study excerpt into a concise Mermaid flowchart (graph TD). Return ONLY the mermaid code block without explanation:\n\n"${bubble.text}"`,
        "You output clean Mermaid syntax only."
      );
      const cleaned = res.replace(/^```mermaid\s*/i, "").replace(/```$/i, "").trim();
      if (cleaned) mermaidCode = cleaned;
    } catch {
      const steps = bubble.text
        .split(/[.!?\n;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 2)
        .slice(0, 5);
      if (steps.length >= 2) {
        const lines = steps.map((s, idx) => `  N${idx}["${s.replace(/"/g, "'").slice(0, 46)}"]`);
        const edges = steps.slice(0, -1).map((_, idx) => `  N${idx} --> N${idx + 1}`);
        mermaidCode = `graph TD\n${lines.join("\n")}\n${edges.join("\n")}`;
      }
    }
    if (mermaidCode) {
      setSelectionDiff({
        from,
        to,
        original: bubble.text,
        proposed: `\`\`\`mermaid\n${mermaidCode}\n\`\`\``,
        label: "Diagram preview",
        top: bubble.top + 44,
        left: bubble.left,
        mode: "append",
      });
      setBubble(null);
    } else {
      strobiSay("Select at least two phrases to turn into a diagram.", "error");
    }
    setRewriting(false);
  };

  const runSelectionAi = async (kind: "explain" | "summarize" | "solve" | "flashcards") => {
    if (!editor || !bubble || rewriting) return;
    const selected = bubble.text.trim();
    if (!selected) return;
    setRewriting(true);
    const { to } = editor.state.selection;
    const before = content;
    try {
      if (kind === "flashcards") {
        const topics = extractTopics(selected, 2);
        const front = topics[0] ? `What is ${topics[0]}?` : `Key takeaway: ${selected.slice(0, 60)}…`;
        await flashcardsRepo.add({ front, back: selected.slice(0, 260), noteId: note.id, due: Date.now() });
        setBubble(null);
        strobiSay(`Saved flashcard for "${topics[0] ?? "selection"}"`, "tip");
        return;
      }
      if (kind === "solve") {
        const solved = await solveNaturalMathPrompt(selected);
        if (!solved) {
          strobiSay("No math expression detected in selection.", "error");
          return;
        }
        editor.chain().focus().insertContentAt(to, `\n\n${solved}\n`, { contentType: "markdown" }).run();
        setBubble(null);
        strobiSay("Math solved inline", "tip", { action: { label: "Undo", onClick: () => setBoth(before) } });
        return;
      }
      if (kind === "summarize") {
        const out = await askAI(
          `Summarize this excerpt clearly into structured Markdown bullet points with **bold** key terms:\n\n${selected}`,
          "You are a clear study assistant."
        );
        if (out.trim()) {
          editor.chain().focus().insertContentAt(to, `\n\n> **Summary:** ${out.trim()}\n`, { contentType: "markdown" }).run();
          setBubble(null);
          strobiSay("Summary inserted below selection", "tip", { action: { label: "Undo", onClick: () => setBoth(before) } });
        }
        return;
      }
      const explained = await askAI(`Explain this simply in plain language:\n\n${selected}`, "Explain clearly in simple language.");
      if (explained.trim()) {
        editor.chain().focus().insertContentAt(to, `\n\n> **Simple explanation:** ${explained.trim()}\n`, { contentType: "markdown" }).run();
        setBubble(null);
        strobiSay("Explanation inserted below selection", "tip", { action: { label: "Undo", onClick: () => setBoth(before) } });
      }
    } catch {
      strobiSay("Could not run AI action on selection.", "error");
    } finally {
      setRewriting(false);
    }
  };

  const applySelectionLink = () => {
    if (!editor || !bubble) return;
    const url = window.prompt("Enter link URL:", "https://");
    if (!url || !url.trim()) return;
    const { from, to } = editor.state.selection;
    editor.chain().focus().insertContentAt({ from, to }, `[${bubble.text}](${url.trim()})`).run();
    setBubble(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2">
      {/* Breadcrumb + Back to Notes Hub */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <nav aria-label="Note breadcrumb" className="flex items-center gap-1.5 text-[11px] font-bold text-muted min-w-0 truncate">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-extrabold text-fg hover:border-border-strong transition shrink-0"
            >
              <ArrowLeft size={12} weight="bold" /> All notes
            </button>
          )}
          {!onBack && <span>Notes</span>}
          {folderName && (
            <>
              <CaretRight size={11} className="shrink-0 opacity-60" />
              <span className="truncate max-w-28">{folderName}</span>
            </>
          )}
          <CaretRight size={11} className="shrink-0 opacity-60" />
          <span className="truncate text-fg">{note.title || "Untitled note"}</span>
        </nav>
        {setDock && (
          <div className="hidden lg:flex items-center gap-1 shrink-0" role="group" aria-label="Side dock">
            <span className="text-xs font-semibold text-muted mr-1">Dock</span>
            {(
              [
                { id: "whiteboard", label: "Board" },
                { id: "reference", label: "PDF / Media / URL" },
              ] as const
            ).map((d) => {
              const active = dock === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDock(active ? "" : d.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                    active
                      ? "border-border-strong bg-surface-inverse text-on-inverse"
                      : "border-line bg-surface text-muted hover:border-border-strong hover:text-fg"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Editorial Title + Mode Switcher + Read-Only Lock */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 shrink-0">
        <input
          ref={titleInputRef}
          readOnly={locked}
          className="w-full sm:w-auto min-w-0 sm:flex-1 bg-transparent font-display text-xl sm:text-3xl font-extrabold tracking-tight text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus/40 rounded-lg placeholder:text-muted"
          aria-label="Note title"
          placeholder="Untitled note"
          defaultValue={note.title}
          onChange={(e) => {
            if (!locked) void notesRepo.update(note.id, { title: e.target.value });
          }}
        />
        <div className="relative flex flex-wrap items-center gap-1.5 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            hidden
            accept=".pdf,.docx,.html,.htm,.md,.markdown,.txt"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const isPdf = /\.pdf$/i.test(file.name);
              if (file.size > (isPdf ? 15 : 5) * 1024 * 1024) {
                strobiSay(`File is too large (${isPdf ? "15" : "5"} MB max).`, "error");
                return;
              }
              if (isPdf) {
                setPendingPdf(file);
                return;
              }
              const isDocx = /\.docx$/i.test(file.name);
              let imported = "";
              if (isDocx) {
                const { docxToHtml } = await import("@/features/reader/docUtils");
                const parsed = await docxToHtml(await file.arrayBuffer());
                imported = htmlToStudyMarkdown(parsed.html, note.title).markdown || parsed.text;
              } else {
                const raw = await file.text();
                const isHtml = /\.(html?|xhtml)$/i.test(file.name);
                imported = isHtml ? htmlToStudyMarkdown(raw, note.title).markdown : raw;
              }
              if (!imported.trim()) {
                strobiSay("That file has no readable text content.", "warning");
                return;
              }
              if (mode === "rich" && editor) {
                editor.chain().focus().insertContent(imported, { contentType: "markdown" }).run();
              } else {
                insertSource(`\n${imported}\n`);
              }
              strobiSay(`Imported ${file.name}`, "tip");
            }}
          />
          <Segmented<"edit" | "read">
            value={locked ? "read" : "edit"}
            onChange={(next) => {
              if (next === "read") {
                void notesRepo.update(note.id, { locked: true });
              } else {
                void notesRepo.update(note.id, { locked: false });
                if (mode === "preview") changeMode("rich");
              }
            }}
            options={[
              { value: "edit", label: "Edit" },
              { value: "read", label: "Read" },
            ]}
          />
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="chip !min-h-8 !px-2.5 text-xs font-bold bg-surface text-muted hover:text-fg inline-flex items-center gap-1 transition"
          >
            Export
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label="More note options"
              aria-expanded={moreMenuOpen}
              onClick={() => setMoreMenuOpen((v) => !v)}
              className={`grid size-8 place-items-center rounded-full border border-line transition ${
                moreMenuOpen ? "bg-ink text-paper border-border-strong" : "bg-surface text-muted hover:text-fg"
              }`}
            >
              <DotsThree size={18} weight="bold" />
            </button>
            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-10 z-50 w-52 rounded-2xl border-[1.5px] border-border-strong bg-surface p-1.5 shadow-xl space-y-0.5"
              >
                {!locked && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      changeMode(mode === "source" ? "rich" : "source");
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <span className="inline-flex items-center gap-2"><Code size={14} /> Markdown Source</span>
                    <span className="text-[10px] text-muted">{mode === "source" ? "On" : "Off"}</span>
                  </button>
                )}
                {!locked && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void listNoteSnapshots(note.id).then((rows) => {
                        setSnapshots(rows);
                        setHistoryOpen(true);
                      });
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <ClockCounterClockwise size={14} /> Revision History
                  </button>
                )}
                {!locked && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      importInputRef.current?.click();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <UploadSimple size={14} /> Import File / PDF
                  </button>
                )}
                {onToggleFocus && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleFocus();
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <span className="inline-flex items-center gap-2">
                      {focusMode ? <ArrowsInSimple size={14} /> : <ArrowsOutSimple size={14} />}
                      {focusMode ? "Exit Focus" : "Focus Mode"}
                    </span>
                    <span className="text-[10px] text-muted">⌘\</span>
                  </button>
                )}
                {!locked && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setGhostAi((v) => !v);
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <span className="inline-flex items-center gap-2"><Sparkle size={14} /> Ghost Autocomplete</span>
                    <span className="text-[10px] text-muted">{ghostAi ? "On" : "Off"}</span>
                  </button>
                )}
                {!locked && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const next = pageWidth === "normal" ? "wide" : "normal";
                      setPageWidth(next);
                      try { localStorage.setItem("sq-note-width", next); } catch { /* ignore */ }
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                  >
                    <span>Page Width</span>
                    <span className="text-[10px] text-muted uppercase">{pageWidth}</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const order: Array<"sans" | "serif" | "mono"> = ["sans", "serif", "mono"];
                    const next = order[(order.indexOf(noteFont) + 1) % order.length];
                    setNoteFont(next);
                    try { localStorage.setItem("sq-note-font", next); } catch { /* ignore */ }
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                >
                  <span>Font Style</span>
                  <span className="text-[10px] text-muted uppercase">{noteFont}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOutlineOpen((v) => !v);
                    setMoreMenuOpen(false);
                  }}
                  className="hidden xl:flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                >
                  <span>Side Outline</span>
                  <span className="text-[10px] text-muted">{outlineOpen ? "On" : "Off"}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowQuizCard((v) => !v);
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition"
                >
                  <span className="inline-flex items-center gap-2"><ArrowsClockwise size={14} /> Quiz Card</span>
                  <span className="text-[10px] text-muted">{showQuizCard ? "On" : "Off"}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShortcutsOpen(true);
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-fg hover:bg-surface-2 transition border-t border-line/40 mt-1 pt-2"
                >
                  <span>Keyboard Shortcuts</span>
                  <span className="text-[10px] text-muted">?</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact Metadata Strip: Edited date + Inline Tags */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted pb-1 shrink-0">
        <span className="inline-flex items-center gap-1.5 font-medium num">
          <Clock size={14} />
          Edited {format(note.updatedAt, "d MMM, HH:mm")}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag size={14} />
          {note.tags.map((t) =>
            locked ? (
              <span
                key={t}
                className="rounded-full bg-[var(--domain-notes-tint)] px-2.5 py-0.5 text-[13px] font-bold text-[var(--domain-notes-text)]"
              >
                #{t}
              </span>
            ) : (
              <button
                key={t}
                type="button"
                title="Click to remove tag"
                onClick={() => void notesRepo.update(note.id, { tags: note.tags.filter((x) => x !== t) })}
                className="rounded-full bg-[var(--domain-notes-tint)] px-2.5 py-0.5 text-[13px] font-bold text-[var(--domain-notes-text)] hover:opacity-75 transition-opacity"
              >
                #{t} ×
              </button>
            )
          )}
          {!locked && addingTag ? (
            <input
              autoFocus
              aria-label="New tag"
              className="w-28 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[13px] font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus"
              placeholder="tag..."
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onBlur={commitTag}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); commitTag(); }
                if (e.key === "Escape") { setTagDraft(""); setAddingTag(false); }
              }}
            />
          ) : !locked ? (
            <button
              type="button"
              onClick={() => setAddingTag(true)}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2.5 py-0.5 text-[13px] font-bold text-muted hover:border-border-strong hover:text-fg transition-colors"
            >
              <Plus size={11} weight="bold" /> Add tag
            </button>
          ) : null}
          {!locked && (addingTag || note.tags.length === 0) && suggestedTags.map((st) => (
            <button
              key={st}
              type="button"
              title="Suggested tag from note content"
              onClick={() => void notesRepo.update(note.id, { tags: [...note.tags, st] })}
              className="rounded-full border border-dashed border-border-strong/30 bg-surface px-2.5 py-0.5 text-[13px] font-bold text-muted hover:border-border-strong hover:text-fg transition-colors"
            >
              + #{st}
            </button>
          ))}
        </div>
      </div>

      {/* Outline (TOC) when headings exist */}
      {(mode === "rich" ? toc.length > 0 : headings.length > 0) && (
        <div className="hidden sm:flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 shrink-0" aria-label="Heading outline">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted mr-1 shrink-0">Outline</span>
          {mode === "rich"
            ? toc.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    editor?.chain().setTextSelection(item.pos).focus().run();
                    item.dom?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  className={`chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold hover:bg-[var(--domain-notes-tint)] ${
                    item.isActive ? "bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]" : "bg-surface/80"
                  }`}
                >
                  <span className="opacity-55 mr-1">H{item.level}</span>
                  <span className="truncate max-w-36">{item.textContent}</span>
                </button>
              ))
            : headings.map((h, i) => (
                <button
                  key={`${h.idx}-${i}`}
                  type="button"
                  onClick={() => jumpToHeading(h)}
                  className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface/80 hover:bg-[var(--domain-notes-tint)]"
                >
                  <span className="opacity-55 mr-1">H{h.level}</span>
                  <span className="truncate max-w-36">{h.text}</span>
                </button>
              ))}
        </div>
      )}

      {/* Main Note Card: Scrollable Writing Canvas + Docked Footer Toolbar */}
      <div className="relative flex min-h-48 sm:min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] border-[1.5px] border-line bg-surface text-fg shadow-2xs transition-colors focus-within:border-border-strong">
        <div
          ref={canvasRef}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setSpellMenu(null);
              setBubble(null);
              setToolsOpen(false);
              setTablePickerOpen(false);
            }
          }}
          className={`relative scroll-thin flex-1 overflow-y-auto px-4 sm:px-10 pt-4 sm:pt-6 pb-[35vh] ${
            pageWidth === "wide"
              ? "[&_.tiptap]:mx-auto [&_.tiptap]:max-w-[1040px] [&_.prose-sq]:mx-auto [&_.prose-sq]:max-w-[1040px]"
              : "[&_.tiptap]:mx-auto [&_.tiptap]:max-w-[780px] [&_.prose-sq]:mx-auto [&_.prose-sq]:max-w-[780px]"
          } ${noteFont === "serif" ? "font-serif" : noteFont === "mono" ? "font-mono" : ""}`}
        >
        {mode === "rich" && editor && bubble && (
          <div
            style={{ top: bubble.top, left: bubble.left, transform: "translateX(-50%)" }}
            className="animate-in fade-in zoom-in-95 duration-150 motion-reduce:animate-none absolute z-30 flex max-w-[92vw] flex-wrap items-center gap-1 rounded-2xl sm:rounded-full border border-border-strong bg-surface-inverse px-2 py-1 text-on-inverse shadow-lg"
            role="toolbar"
            aria-label="Selection formatting and AI actions"
          >
            <button
              type="button"
              aria-label="Bubble bold"
              onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleBold().run(); }}
              className={`grid size-7 place-items-center rounded-full text-xs transition ${editor.isActive("bold") ? "bg-primary text-on-primary" : "hover:bg-surface/15"}`}
            >
              <TextB size={14} weight="bold" />
            </button>
            <button
              type="button"
              aria-label="Bubble italic"
              onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleItalic().run(); }}
              className={`grid size-7 place-items-center rounded-full text-xs transition ${editor.isActive("italic") ? "bg-primary text-on-primary" : "hover:bg-surface/15"}`}
            >
              <TextItalic size={14} />
            </button>
            <button
              type="button"
              aria-label="Bubble link"
              onMouseDown={(e) => { e.preventDefault(); applySelectionLink(); }}
              className="grid size-7 place-items-center rounded-full text-xs hover:bg-surface/15 transition"
            >
              <LinkIcon size={14} />
            </button>
            <span className="mx-0.5 h-4 w-px bg-surface/20" />
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void rewriteSelection(); }}
              className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-extrabold text-on-primary hover:opacity-90 disabled:opacity-50"
            >
              <Sparkle size={12} weight="fill" /> {rewriting ? "Working…" : "Rewrite"}
            </button>
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void runSelectionAi("explain"); }}
              className="rounded-full px-2 py-1 text-[11px] font-bold hover:bg-surface/15 disabled:opacity-50"
            >
              Explain
            </button>
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void runSelectionAi("summarize"); }}
              className="rounded-full px-2 py-1 text-[11px] font-bold hover:bg-surface/15 disabled:opacity-50"
            >
              Summarize
            </button>
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void runSelectionAi("solve"); }}
              className="rounded-full px-2 py-1 text-[11px] font-bold hover:bg-surface/15 disabled:opacity-50"
            >
              Solve
            </button>
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void runSelectionAi("flashcards"); }}
              className="rounded-full px-2 py-1 text-[11px] font-bold hover:bg-surface/15 disabled:opacity-50"
            >
              + Card
            </button>
            <button
              type="button"
              disabled={rewriting}
              onMouseDown={(e) => { e.preventDefault(); void diagramSelection(); }}
              className="rounded-full px-2 py-1 text-[11px] font-bold hover:bg-surface/15 disabled:opacity-50"
            >
              Diagram
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setAiPromptText(`About this excerpt:\n"${bubble.text.slice(0, 600)}"\n\n`);
                setAiPromptMode("cursor");
                setAiPromptOpen(true);
                setBubble(null);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-[11px] font-bold text-on-primary hover:opacity-90"
            >
              <Sparkle size={11} weight="fill" /> Ask…
            </button>
          </div>
        )}

        {mode === "rich" && editor && selectionDiff && (
          <div
            style={{ top: selectionDiff.top, left: selectionDiff.left, transform: "translateX(-50%)" }}
            className="pop-in absolute z-30 w-[min(92vw,380px)] rounded-2xl border-[1.5px] border-border-strong bg-surface p-3 text-fg shadow-xl"
            role="dialog"
            aria-label={selectionDiff.label}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-fg">
                <Sparkle size={12} weight="fill" className="text-primary" /> {selectionDiff.label}
              </span>
              <button
                type="button"
                aria-label="Discard preview"
                onMouseDown={(e) => { e.preventDefault(); setSelectionDiff(null); }}
                className="grid size-6 place-items-center rounded-full hover:bg-surface-2"
              >
                <X size={11} weight="bold" />
              </button>
            </div>
            {selectionDiff.mode === "replace" && (
              <p className="mb-1.5 line-clamp-2 text-[11px] text-muted line-through">{selectionDiff.original}</p>
            )}
            <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-2 text-xs font-medium text-fg">
              {selectionDiff.proposed}
            </pre>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); setSelectionDiff(null); }}
                className="btn btn-sm"
              >
                Discard
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const before = content;
                  if (selectionDiff.mode === "replace") {
                    editor.chain().focus().insertContentAt({ from: selectionDiff.from, to: selectionDiff.to }, selectionDiff.proposed, { contentType: "markdown" }).run();
                  } else {
                    editor.chain().focus().insertContentAt(selectionDiff.to, `\n\n${selectionDiff.proposed}\n\n`, { contentType: "markdown" }).run();
                  }
                  setPendingAiReview({ before, label: selectionDiff.label });
                  useStrobi.getState().react("Applied AI edit", "happy", "lime", 1600);
                  setSelectionDiff(null);
                }}
                className="btn btn-lime btn-sm"
              >
                Accept
              </button>
            </div>
          </div>
        )}

        {mode === "rich" && editor && spellMenu && (
          <div
            style={{ top: spellMenu.top, left: spellMenu.left, transform: "translateX(-50%)" }}
            className="animate-in fade-in zoom-in-95 duration-150 absolute z-30 flex flex-wrap items-center gap-1 rounded-2xl border border-border-strong bg-surface-inverse p-1.5 text-on-inverse shadow-xl max-w-xs"
            role="listbox"
            aria-label="Spelling suggestions"
          >
            {spellMenu.suggestions.length > 0 ? (
              spellMenu.suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor.chain().focus().insertContentAt({ from: spellMenu.from, to: spellMenu.to }, sug).run();
                    setSpellMenu(null);
                  }}
                  className="rounded-xl bg-primary px-2.5 py-1 text-xs font-extrabold text-on-primary hover:opacity-90 transition"
                >
                  {sug}
                </button>
              ))
            ) : (
              <span className="px-2 py-1 text-[11px] opacity-75">No suggestions</span>
            )}
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                ignoreSpellWord(spellMenu.word);
                editor.view.dispatch(editor.view.state.tr.setMeta(SPELLCHECK_META, true));
                setSpellMenu(null);
              }}
              className="rounded-xl bg-surface/15 px-2.5 py-1 text-[11px] font-bold hover:bg-surface/25 transition"
            >
              Ignore
            </button>
            <button
              type="button"
              aria-label="Close spelling suggestions"
              onMouseDown={(e) => {
                e.preventDefault();
                setSpellMenu(null);
              }}
              className="grid size-6 place-items-center rounded-full hover:bg-surface/15"
            >
              <X size={11} weight="bold" />
            </button>
          </div>
        )}

        {mode === "rich" && editor && autoFixPill && (
          <div
            style={{ top: autoFixPill.top, left: autoFixPill.left, transform: "translateX(-50%)" }}
            role="status"
            aria-label="Autocorrected text"
            className="pop-in pointer-events-auto absolute z-30 inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-lime px-2.5 py-0.5 text-[11px] font-extrabold text-ink shadow-md"
          >
            <span className="opacity-65 line-through">{autoFixPill.original}</span>
            <span>→</span>
            <span>{autoFixPill.replacement}</span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                clearTimeout(autoFixTimerRef.current);
                editor.chain().focus().insertContentAt({ from: autoFixPill.from, to: autoFixPill.to }, autoFixPill.original).run();
                setAutoFixPill(null);
              }}
              className="ml-0.5 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-bold text-paper hover:opacity-90"
            >
              Undo
            </button>
          </div>
        )}

        <div className={`mx-auto flex min-h-full ${pageWidth === "wide" ? "max-w-[1040px]" : "max-w-[74ch]"} flex-col justify-between gap-6`}>
          <div className="flex-1">
            {effectiveMode === "rich" && <EditorContent editor={editor} className="min-h-[180px]" />}
            {!locked && !content.trim() && effectiveMode === "rich" && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line/35 pt-4 text-xs">
                <span className="text-[11px] font-bold text-muted mr-1">Start with:</span>
                <button
                  type="button"
                  onClick={() => openAiPromptWithCursor("replace")}
                  className="chip !min-h-7 !px-3 text-[11px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                >
                  <Sparkle size={12} weight="fill" /> Ask AI to write
                </button>
                <button
                  type="button"
                  onClick={() => setTemplatesOpen(true)}
                  className="chip !min-h-7 !px-3 text-[11px] font-bold bg-surface"
                >
                  <FileText size={12} /> Template
                </button>
                <button
                  type="button"
                  onClick={() => setMermaid(true)}
                  className="chip !min-h-7 !px-3 text-[11px] font-bold bg-surface"
                >
                  <Graph size={12} /> Diagram
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="chip !min-h-7 !px-3 text-[11px] font-bold bg-surface"
                >
                  <UploadSimple size={12} /> Import PDF
                </button>
              </div>
            )}
            {effectiveMode === "source" && (
              <textarea
                ref={src}
                aria-label="Markdown source"
                spellCheck={false}
                className="min-h-[240px] h-full w-full resize-none bg-transparent font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-focus/30 rounded-lg"
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  save(e.target.value);
                }}
              />
            )}
            {effectiveMode === "preview" && <MarkdownView source={content} />}
          </div>

          {showQuizCard && words >= 15 && (
            <div className="rounded-2xl border border-line/40 bg-[var(--domain-notes-tint)]/45 p-3.5 text-ink shrink-0">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--domain-notes-tint)] px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--domain-notes-text)]">
                  Test yourself on this note
                </span>
                <div className="flex items-center gap-1">
                  {!locked && (
                    <button
                      type="button"
                      onClick={insertQuestionIntoNote}
                      className="rounded-full border border-line/50 bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
                    >
                      Insert into note
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={quizBusy}
                    onClick={() => void regenerateQuestion()}
                    aria-label="Regenerate study question"
                    title="Regenerate question"
                    className="grid size-7 place-items-center rounded-full border border-line/50 bg-surface text-fg hover:border-border-strong transition disabled:opacity-40"
                  >
                    <ArrowsClockwise size={13} className={quizBusy ? "animate-spin" : ""} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQuizCard(false)}
                    aria-label="Hide study question card"
                    className="grid size-7 place-items-center rounded-full text-muted hover:text-fg"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <p className="text-xs font-semibold leading-relaxed text-fg/90">{studyQuestion}</p>
            </div>
          )}
        </div>

        {/* Interactive Strobi Mascot in the blank corner/margin */}
        {(() => {
          const mascotMood: StrobiPose = busy
            ? "thinking"
            : locked || effectiveMode === "preview"
              ? "reading"
              : mascotOpen
                ? "sparkle"
                : words >= 100
                  ? "cheering"
                  : words === 0
                    ? "idle"
                    : "happy";
          return (
            <div className="pointer-events-none hidden sm:flex sticky bottom-3 z-10 mt-2 items-end justify-end">
              <div className="pointer-events-auto relative inline-flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => setMascotOpen((v) => !v)}
                  aria-label="Strobi study companion"
                  aria-expanded={mascotOpen}
                  title="Click Strobi for quick study actions"
                  className="group relative grid size-11 place-items-center rounded-2xl border border-line/50 bg-surface/90 shadow-xs backdrop-blur-xs transition-transform duration-200 hover:scale-110 hover:-rotate-6 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transform-none"
                >
                  <StrobiFace mood={mascotMood} size={32} />
                  <span className="sr-only">Toggle Strobi companion</span>
                </button>
                {mascotOpen && (
                  <div
                    role="dialog"
                    aria-label="Strobi study companion"
                    className="max-w-[260px] rounded-2xl border border-line bg-surface p-2.5 shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <p className="text-[11px] font-bold leading-snug text-fg">
                        {busy
                          ? "Working on your note…"
                          : words < 15
                            ? "Blank page? Pick a template or type / for blocks."
                            : "Nice flow! Need a quick study boost?"}
                      </p>
                      <button
                        type="button"
                        aria-label="Close Strobi menu"
                        onClick={() => setMascotOpen(false)}
                        className="grid size-5 shrink-0 place-items-center rounded-full text-muted hover:bg-soft hover:text-fg"
                      >
                        <X size={11} weight="bold" />
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {!locked && (
                        <button
                          type="button"
                          onClick={() => {
                            setTemplatesOpen(true);
                            setMascotOpen(false);
                          }}
                          className="chip !min-h-6 !px-2 text-[10px] font-bold bg-surface-2 hover:bg-[var(--domain-notes-tint)]"
                        >
                          Templates
                        </button>
                      )}
                      {words >= 15 && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowQuizCard(true);
                            void regenerateQuestion();
                            setMascotOpen(false);
                          }}
                          className="chip !min-h-6 !px-2 text-[10px] font-bold bg-surface-2 hover:bg-[var(--domain-notes-tint)]"
                        >
                          Quiz me
                        </button>
                      )}
                      {!locked && words >= 10 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void ai("summary");
                            setMascotOpen(false);
                          }}
                          className="chip !min-h-6 !px-2 text-[10px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)] disabled:opacity-40"
                        >
                          Summarize
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
        </div>

        {/* Contextual Bottom Trays (Table Picker, Active Table Controls, Math Bar, More Tools) */}
        {mode === "rich" && tablePickerOpen && !locked && (
          <div
            className="flex flex-wrap items-start gap-4 border-t border-line/40 bg-surface-2/70 px-4 py-3 shrink-0"
            aria-label="Insert table"
          >
            <div>
              <p className="text-[11px] font-bold text-fg mb-1.5">
                Insert {tableHover.r} × {tableHover.c} table
              </p>
              <div
                className="grid grid-cols-8 gap-1"
                onMouseLeave={() => setTableHover({ r: 3, c: 3 })}
              >
                {Array.from({ length: 64 }, (_, idx) => {
                  const r = Math.floor(idx / 8) + 1;
                  const col = (idx % 8) + 1;
                  const active = r <= tableHover.r && col <= tableHover.c;
                  return (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Insert ${r} by ${col} table`}
                      onMouseEnter={() => setTableHover({ r, c: col })}
                      onClick={() => {
                        chainFocus()?.insertTable({ rows: r, cols: col, withHeaderRow: true }).run();
                        setTablePickerOpen(false);
                      }}
                      className={`size-4 rounded-[3px] border transition ${
                        active
                          ? "border-primary bg-[var(--domain-notes-tint)]"
                          : "border-line/60 bg-soft/40 hover:border-border-strong"
                      }`}
                    />
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Student presets</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: "Comparison",
                    html: "<table><thead><tr><th>Feature</th><th>Option A</th><th>Option B</th></tr></thead><tbody><tr><td>Summary</td><td></td><td></td></tr><tr><td>Pros</td><td></td><td></td></tr><tr><td>Cons</td><td></td><td></td></tr></tbody></table><p></p>",
                  },
                  {
                    label: "Formula Sheet",
                    html: "<table><thead><tr><th>Concept</th><th>Formula</th><th>Variables / Units</th></tr></thead><tbody><tr><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td></tr></tbody></table><p></p>",
                  },
                  {
                    label: "Pros & Cons",
                    html: "<table><thead><tr><th>Pros</th><th>Cons</th></tr></thead><tbody><tr><td></td><td></td></tr><tr><td></td><td></td></tr></tbody></table><p></p>",
                  },
                  {
                    label: "Study Schedule",
                    html: "<table><thead><tr><th>Day</th><th>Topic</th><th>Goal</th><th>Done</th></tr></thead><tbody><tr><td>Mon</td><td></td><td></td><td></td></tr><tr><td>Tue</td><td></td><td></td><td></td></tr></tbody></table><p></p>",
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      chainFocus()?.insertContent(preset.html).run();
                      setTablePickerOpen(false);
                    }}
                    className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {mode === "rich" && inTable && !locked && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-t border-line/40 bg-surface-2/60 px-4 py-1.5 shrink-0" aria-label="Table controls">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted mr-1 shrink-0">Table</span>
            <button type="button" onClick={() => chainFocus()?.addRowAfter().run()} className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)]">
              + Row
            </button>
            <button type="button" onClick={() => chainFocus()?.deleteRow().run()} className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)]">
              - Row
            </button>
            <button type="button" onClick={() => chainFocus()?.addColumnAfter().run()} className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)]">
              + Col
            </button>
            <button type="button" onClick={() => chainFocus()?.deleteColumn().run()} className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)]">
              - Col
            </button>
            <button
              type="button"
              onClick={() => chainFocus()?.deleteTable().run()}
              className="chip !min-h-6 shrink-0 !px-2.5 text-[11px] font-bold bg-surface text-coral hover:bg-coral/10 inline-flex items-center gap-1"
            >
              <Trash size={11} /> Delete table
            </button>
          </div>
        )}

        {!locked && (showMath || mode === "source") && mode !== "preview" && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-t border-line/40 bg-surface-2/60 px-4 py-1.5 shrink-0" aria-label="Math symbols">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted mr-1 shrink-0">Math</span>
            <button
              type="button"
              onClick={() => setMathOpen(true)}
              className="chip !min-h-7 shrink-0 text-[11px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)] hover:border-border-strong"
            >
              Equation Editor
            </button>
            <button
              type="button"
              onClick={() => setPlotOpen(true)}
              className="chip !min-h-7 shrink-0 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
            >
              Plot Graph
            </button>
            <span className="mx-0.5 h-4 w-px shrink-0 bg-line/30" />
            {["∑", "∫", "√", "π", "θ", "α", "β", "Δ", "≤", "≥", "≠", "≈", "∞", "→", "∈", "∀", "∃"].map((sym) => (
              <button
                key={sym}
                type="button"
                title={`Insert ${sym}`}
                className="chip !min-h-7 !px-2 shrink-0 text-xs font-semibold hover:bg-[var(--domain-notes-tint)]"
                onClick={() => {
                  if (mode === "rich" && editor) {
                    editor.chain().focus().insertContent(sym).run();
                  } else {
                    insertSource(sym);
                  }
                }}
              >
                {sym}
              </button>
            ))}
            <span className="mx-0.5 h-4 w-px shrink-0 bg-line/30" />
            {MATH_PALETTE.map((m) => (
              <button
                key={m.hint}
                type="button"
                title={`${m.hint} ($${m.latex}$)`}
                className="chip !min-h-7 shrink-0 font-mono text-[11px] hover:bg-[var(--domain-notes-tint)]"
                onClick={() => {
                  if (mode === "rich" && editor) {
                    editor.chain().focus().insertContent(`$${m.latex}$ `).run();
                  } else {
                    insertSource(`$${m.latex}$`);
                  }
                }}
              >
                <span className="font-sans font-bold mr-1">{m.label}</span>
                <span className="opacity-65 text-[10px]">{m.hint}</span>
              </button>
            ))}
          </div>
        )}

        {!locked && toolsOpen && (
          <div
            role="region"
            aria-label="More study & formatting tools"
            className="flex flex-wrap items-center gap-1.5 border-t border-line/40 bg-surface-2/80 px-3 sm:px-5 py-2 shrink-0"
          >
            {mode === "rich" && editor && (
              <>
                {tb("Undo", <ArrowUUpLeft size={15} />, () => chainFocus()?.undo().run())}
                {tb("Redo", <ArrowUUpRight size={15} />, () => chainFocus()?.redo().run())}
                <span className="mx-0.5 h-4 w-px bg-line/30" />
                {tb("Wavy underline", <ScribbleLoop size={15} />, () => {
                  chainFocus()?.toggleMark("wavyUnderline").run();
                  setToolsOpen(false);
                }, editor.isActive("wavyUnderline"))}
                {tb("Margin note", <PencilSimple size={15} />, () => {
                  if (editor.isActive("marginNote")) {
                    chainFocus()?.unsetMark("marginNote").run();
                    setToolsOpen(false);
                    return;
                  }
                  const { empty } = editor.state.selection;
                  if (!empty) {
                    chainFocus()?.setMark("marginNote").run();
                    setToolsOpen(false);
                    return;
                  }
                  const noteText = window.prompt("Margin note (e.g. ← Exam Q!)");
                  if (noteText?.trim()) {
                    const formatted = noteText.trim().startsWith("←") ? noteText.trim() : `← ${noteText.trim()}`;
                    chainFocus()?.insertContent(`<span class="margin-note">${formatted}</span> `).run();
                  }
                  setToolsOpen(false);
                }, editor.isActive("marginNote"))}
                <button
                  type="button"
                  onClick={() => {
                    setTablePickerOpen((v) => !v);
                    setToolsOpen(false);
                  }}
                  className={`chip !min-h-7 !px-2.5 text-[11px] font-bold inline-flex items-center gap-1 ${
                    tablePickerOpen ? "bg-ink text-paper" : "bg-surface hover:bg-[var(--domain-notes-tint)]"
                  }`}
                >
                  <TableIcon size={13} /> Table
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setShowMath((v) => !v);
                setToolsOpen(false);
              }}
              className={`chip !min-h-7 !px-2.5 text-[11px] font-bold inline-flex items-center gap-1 ${
                showMath ? "bg-ink text-paper" : "bg-surface hover:bg-[var(--domain-notes-tint)]"
              }`}
            >
              <FunctionIcon size={13} weight="bold" /> Math Bar
            </button>
            <button
              type="button"
              onClick={() => {
                setPlotOpen(true);
                setToolsOpen(false);
              }}
              className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)] inline-flex items-center gap-1"
            >
              <ChartLineUp size={13} /> Plot 2D
            </button>
            <button
              type="button"
              onClick={() => {
                setMermaid(true);
                setToolsOpen(false);
              }}
              className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)] inline-flex items-center gap-1"
            >
              <Graph size={13} /> Diagram
            </button>
            <button
              type="button"
              onClick={() => {
                setMarkmapOpen(true);
                setToolsOpen(false);
              }}
              className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)] inline-flex items-center gap-1"
            >
              <TreeStructure size={13} /> Mind Map
            </button>
            <button
              type="button"
              onClick={() => {
                setTemplatesOpen(true);
                setToolsOpen(false);
              }}
              className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-surface hover:bg-[var(--domain-notes-tint)] inline-flex items-center gap-1"
            >
              <FileText size={13} /> Templates
            </button>
            <button
              type="button"
              onClick={() => setGhostAi((v) => !v)}
              title="Inline AI Ghost Text (when local model is loaded in RAM, press Tab to accept)"
              className={`chip !min-h-7 !px-2.5 text-[11px] font-bold transition ${
                ghostAi ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]" : "bg-surface text-muted"
              }`}
            >
              Ghost {ghostAi ? "On" : "Off"}
            </button>
            <Link
              href={`/tutor?noteId=${encodeURIComponent(note.id)}`}
              className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)] hover:border-border-strong inline-flex items-center gap-1"
            >
              <Sparkle size={13} weight="fill" /> Study in Tutor
            </Link>
            {mode === "source" && (
              <button
                type="button"
                onClick={async () => {
                  const before = content;
                  const { text, fixedCount } = await fixMarkdownSpelling(before);
                  if (fixedCount > 0) {
                    setBoth(text);
                    strobiSay(`Fixed ${fixedCount} spelling ${fixedCount === 1 ? "typo" : "typos"}`, "tip", {
                      action: { label: "Undo", onClick: () => setBoth(before) },
                    });
                  } else {
                    strobiSay("No unambiguous typos found.", "tip");
                  }
                  setToolsOpen(false);
                }}
                className="chip !min-h-7 !px-2.5 text-[11px] font-bold bg-surface hover:border-ink transition-colors"
              >
                Fix spelling
              </button>
            )}
          </div>
        )}

        {/* Docked Note Footer Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/40 bg-surface/95 px-3 sm:px-5 py-1.5 shrink-0">
          {!locked ? (
            <div className="flex flex-wrap items-center gap-0.5">
              {mode === "rich" && editor && (
                <>
                  {tb("Normal text", <span className="font-serif text-[13px] font-semibold">T</span>, () => chainFocus()?.setParagraph().run(), editor.isActive("paragraph") && !editor.isActive("heading"))}
                  {tb("Heading 1", <span className="text-[11px] tracking-tight">H1</span>, () => chainFocus()?.toggleHeading({ level: 1 }).run(), editor.isActive("heading", { level: 1 }))}
                  {tb("Heading 2", <span className="text-[11px] tracking-tight">H2</span>, () => chainFocus()?.toggleHeading({ level: 2 }).run(), editor.isActive("heading", { level: 2 }))}
                  {tb("Heading 3", <span className="text-[11px] tracking-tight">H3</span>, () => chainFocus()?.toggleHeading({ level: 3 }).run(), editor.isActive("heading", { level: 3 }))}
                  <span className="mx-1 h-4 w-px bg-line/30" />
                  {tb("Bold", <TextB size={15} weight="bold" />, () => chainFocus()?.toggleBold().run(), editor.isActive("bold"))}
                  {tb("Italic", <TextItalic size={15} />, () => chainFocus()?.toggleItalic().run(), editor.isActive("italic"))}
                  {tb("Underline", <TextUnderline size={15} />, () => chainFocus()?.toggleUnderline().run(), editor.isActive("underline"))}
                  {tb("Highlight", <Highlighter size={15} />, () => chainFocus()?.toggleHighlight().run(), editor.isActive("highlight"))}
                  {tb("Link", <LinkIcon size={15} />, () => {
                    if (editor.isActive("link")) {
                      chainFocus()?.unsetLink().run();
                      return;
                    }
                    const url = window.prompt("Enter URL (https://...)");
                    if (url?.trim()) chainFocus()?.setLink({ href: url.trim() }).run();
                  }, editor.isActive("link"))}
                  <span className="mx-1 h-4 w-px bg-line/30" />
                  {tb("Bullet list", <ListBullets size={15} />, () => chainFocus()?.toggleBulletList().run(), editor.isActive("bulletList"))}
                  {tb("Task list", <ListChecks size={15} />, () => chainFocus()?.toggleTaskList().run(), editor.isActive("taskList"))}
                  {tb("Quote", <Quotes size={15} />, () => chainFocus()?.toggleBlockquote().run(), editor.isActive("blockquote"))}
                  {tb("Code block", <Code size={15} />, () => chainFocus()?.toggleCodeBlock().run(), editor.isActive("codeBlock"))}
                  <span className="mx-1 h-4 w-px bg-line/30" />
                </>
              )}
              <label
                aria-label="Insert image"
                title="Insert image"
                className="inline-flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg px-1.5 text-muted transition hover:bg-soft hover:text-fg"
              >
                <ImageIcon size={15} />
                <input
                  type="file"
                  hidden
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void insertImageFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              {tb(
                dictation.listening ? "Stop dictation" : "Voice dictation",
                dictation.listening ? <MicrophoneSlash size={15} weight="fill" /> : <Microphone size={15} />,
                dictation.toggle,
                dictation.listening
              )}
              <button
                type="button"
                aria-label="More formatting and study tools"
                aria-expanded={toolsOpen}
                title="More tools (Table, Math, Diagram, Mind Map, Templates)"
                onClick={() => setToolsOpen((v) => !v)}
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-bold transition ${
                  toolsOpen ? "bg-ink text-paper" : "text-muted hover:bg-soft hover:text-fg"
                }`}
              >
                <Plus size={13} weight="bold" className={`transition-transform ${toolsOpen ? "rotate-45" : ""}`} />
                <span className="hidden sm:inline">Tools</span>
              </button>
            </div>
          ) : (
            <span className="text-[11px] font-bold text-muted">Read-only mode</span>
          )}

          <div className="flex items-center gap-2 ml-auto text-[11px] text-muted">
            <span className="num">
              {words} words · ~{Math.max(1, Math.ceil(words / 200))} min
              <span className="hidden md:inline">
                {" "}·{" "}
                <span className={saveState === "saving" ? "text-[var(--warning-text)] font-bold" : "text-muted"}>
                  {saveState === "saving" ? "Saving…" : "Saved"}
                </span>
              </span>
            </span>
            {!locked && (
              <button
                type="button"
                onClick={() => (aiPromptOpen ? setAiPromptOpen(false) : openAiPromptWithCursor())}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  aiPromptOpen
                    ? "border-border-strong bg-primary text-on-primary shadow-xs"
                    : "border-border-strong/60 bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)] hover:border-border-strong"
                }`}
                title="Unified Ask AI command bar (Ctrl/Cmd+J or /ai)"
              >
                <Sparkle size={12} weight="fill" />
                {busy && aiPct !== null && aiPct < 98 ? `AI… ${aiPct}%` : "Ask AI"}
                <span className="hidden sm:inline opacity-65 text-[10px] ml-0.5">⌘J</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {!locked && aiPromptOpen && (
        <div
          role="region"
          aria-label="Ask AI to write in note"
          className="scroll-thin flex max-h-[44vh] flex-col gap-2 overflow-y-auto rounded-2xl border-[1.5px] border-border-strong/60 bg-surface-2 p-3 shrink-0 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-fg">
              <Sparkle size={14} weight="fill" className="text-[var(--domain-notes-text)]" />
              <span>Ask AI — Write Full Notes &amp; Diagrams</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAiContextMode((m) => (m === "open" ? "notes" : "open"))}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                  aiContextMode === "notes"
                    ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                    : "border-line bg-surface text-muted hover:text-fg"
                }`}
                title="Open AI uses full LLM knowledge. + My Notes attaches relevant saved notes."
              >
                {aiContextMode === "notes" ? "+ My Notes" : "Open AI"}
              </button>
              <button
                type="button"
                onClick={() => setAiIncludeNote((v) => !v)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                  aiIncludeNote
                    ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                    : "border-line bg-surface text-muted hover:text-fg"
                }`}
                title="Include the current note text as context"
              >
                {aiIncludeNote ? "With This Note" : "Fresh Topic"}
              </button>
              <button
                type="button"
                aria-label="Close AI prompt"
                onClick={() => {
                  aiAbortRef.current?.abort();
                  setAiPromptOpen(false);
                }}
                className="grid size-6 place-items-center rounded-full border border-line bg-surface text-muted hover:text-fg transition"
              >
                <X size={12} weight="bold" />
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <textarea
              autoFocus
              rows={2}
              value={aiPromptText}
              onChange={(e) => setAiPromptText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void runFreeformAiPrompt();
                }
              }}
              placeholder="Ask AI anything or describe the note to write… (Enter to generate, Shift+Enter for newline)"
              className="input min-h-[54px] flex-1 resize-y text-xs leading-relaxed"
            />
            <div className="flex flex-col gap-1.5 shrink-0">
              {busy ? (
                <button
                  type="button"
                  onClick={() => aiAbortRef.current?.abort()}
                  className="btn btn-sm border-danger/60 text-danger"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!aiPromptText.trim()}
                  onClick={() => void runFreeformAiPrompt()}
                  className="btn btn-lime btn-sm gap-1"
                >
                  <Sparkle size={12} weight="fill" /> Generate
                </button>
              )}
              <select
                aria-label="Insert mode"
                value={aiPromptMode}
                onChange={(e) => setAiPromptMode(e.target.value as NotePlacement)}
                className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-bold text-fg outline-none"
                title="Choose where to place generated content without overwriting your notes"
              >
                <option value="append">Append to end</option>
                <option value="cursor">Insert at cursor</option>
                <option value="new_note">New note</option>
                <option value="replace">Replace note</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {[
              "Write complete notes on this topic with a Mermaid diagram, comparison table, and exam questions",
              "Create a detailed Mermaid flowchart/sequence diagram explaining the core mechanism",
              "Add a structured Markdown comparison table with pros, cons, and use cases",
              "Write a step-by-step derivation with KaTeX equations and a worked example",
            ].map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setAiPromptText(chip)}
                className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted hover:border-border-strong hover:text-fg transition"
              >
                {["Full note + diagram", "Mermaid diagram", "Comparison table", "Math derivation"][idx]}
              </button>
            ))}
            <span className="mx-1 h-3 w-px bg-line/50" aria-hidden />
            {AI_ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={busy}
                onClick={() => void ai(a.id)}
                className="rounded-full border border-line/70 bg-surface-2 px-2 py-0.5 text-[10.5px] font-bold text-fg hover:border-border-strong hover:bg-[var(--domain-notes-tint)] transition"
              >
                {a.label}
              </button>
            ))}
          </div>

          {aiStreamPreview !== null && (
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 pb-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold text-muted">
                    {busy ? (aiStatus || "Streaming…") : "Preview — ready to insert"}
                  </span>
                  {!busy && lastNoteAiEngine && (
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-bold text-muted">
                      {lastNoteAiEngine}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!busy && aiStreamPreview.trim() && (
                    <>
                      <button
                        type="button"
                        onClick={() => void applyAiStream("append")}
                        className={aiPromptMode === "append" ? "btn btn-lime btn-sm" : "btn btn-ghost btn-sm"}
                      >
                        Append
                      </button>
                      <button
                        type="button"
                        onClick={() => void applyAiStream("cursor")}
                        className={aiPromptMode === "cursor" ? "btn btn-lime btn-sm" : "btn btn-ghost btn-sm"}
                      >
                        At Cursor
                      </button>
                      <button
                        type="button"
                        onClick={() => void applyAiStream("new_note")}
                        className={aiPromptMode === "new_note" ? "btn btn-lime btn-sm" : "btn btn-ghost btn-sm"}
                      >
                        New Note
                      </button>
                      <button
                        type="button"
                        onClick={() => void applyAiStream("replace")}
                        className="btn btn-ghost btn-sm text-danger"
                      >
                        Replace
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      aiAbortRef.current?.abort();
                      setAiStreamPreview(null);
                      setAiPct(null);
                      setAiStatus("");
                    }}
                    className="btn btn-ghost btn-sm"
                  >
                    Discard
                  </button>
                </div>
              </div>
              <div className="scroll-thin max-h-72 overflow-y-auto pr-1">
                {aiStreamPreview.trim() ? (
                  <MarkdownView
                    source={busy ? stabilizeStreamingMarkdown(debouncedStreamPreview || aiStreamPreview) : aiStreamPreview}
                    className="!text-xs"
                  />
                ) : (
                  <p className="text-xs text-muted">Thinking…</p>
                )}
              </div>
              {!busy && aiStreamPreview.trim() && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runRefinePreview();
                  }}
                  className="flex items-center gap-2 border-t border-line/40 pt-2"
                >
                  <input
                    value={aiRefineText}
                    onChange={(e) => setAiRefineText(e.target.value)}
                    placeholder="Refine this preview (e.g. add a sequence diagram, expand section 2, make a comparison table)…"
                    className="input !min-h-8 flex-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!aiRefineText.trim()}
                    className="btn btn-sm shrink-0"
                  >
                    Refine
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {pendingAiReview && (
        <div
          role="region"
          aria-label="Review AI changes"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--domain-notes-text)]/35 bg-[var(--domain-notes-tint)]/65 px-3 py-1.5 text-xs shrink-0"
        >
          <span className="font-bold text-fg">
            AI edit applied: <span className="text-[var(--domain-notes-text)]">{pendingAiReview.label}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPendingAiReview(null)}
              className="rounded-full bg-ink px-3 py-0.5 text-[11px] font-bold text-paper transition hover:opacity-90"
            >
              Keep
            </button>
            <button
              type="button"
              onClick={() => {
                setBoth(pendingAiReview.before);
                setPendingAiReview(null);
                strobiSay("AI changes discarded", "tip");
              }}
              className="rounded-full border border-line bg-surface px-3 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {busy && aiPct !== null && (
        <div className="flex items-center gap-2 rounded-xl border border-line/40 bg-surface-2 px-3 py-1.5 text-[11px] font-bold text-muted shrink-0">
          <span className="truncate max-w-[260px]">{aiStatus || "Working…"}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-soft">
            <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${Math.max(4, aiPct)}%` }} />
          </div>
          <span className="num shrink-0">{aiPct}%</span>
          <button
            type="button"
            onClick={() => aiAbortRef.current?.abort()}
            className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-danger hover:text-danger transition"
          >
            Stop
          </button>
        </div>
      )}

      {backlinks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1 text-[11px] text-muted shrink-0">
          <span className="font-bold uppercase tracking-wider text-[10px]">Referenced by:</span>
          {backlinks.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onOpenNote?.(b.id)}
              className="rounded-full border border-line/60 bg-surface px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition"
            >
              [[{b.title}]]
            </button>
          ))}
        </div>
      )}



      {markmapOpen && (
        <MarkmapModal
          open={markmapOpen}
          onClose={() => setMarkmapOpen(false)}
          title={note.title}
          markdown={content}
          onInsertBlock={(b) => {
            if (mode === "source") insertSource(b);
            else {
              setBoth(content + b);
              strobiToast("saved", { what: "mind map" });
            }
          }}
        />
      )}

      <Modal open={pendingPdf !== null} onClose={() => !pdfBusy && setPendingPdf(null)} title="Import PDF">
        <div className="space-y-3">
          <p className="text-xs text-muted">
            Choose how to convert <span className="font-bold text-fg">{pendingPdf?.name}</span> into note content:
          </p>
          <div className="grid gap-2">
            <button
              type="button"
              disabled={pdfBusy}
              onClick={async () => {
                if (!pendingPdf) return;
                setPdfBusy(true);
                try {
                  const { pdfToFullMarkdown } = await import("@/lib/pdfSections");
                  const { title: pdfTitle, markdown } = await pdfToFullMarkdown(pendingPdf);
                  if (mode === "rich" && editor) {
                    editor.chain().focus().insertContent(markdown, { contentType: "markdown" }).run();
                  } else {
                    insertSource(`\n${markdown}\n`);
                  }
                  applyAutoTitle(pdfTitle || pendingPdf.name.replace(/\.pdf$/i, ""));
                  strobiSay(`Converted ${pendingPdf.name} to full Markdown`, "tip");
                  setPendingPdf(null);
                } catch {
                  strobiSay("Could not read PDF.", "error");
                } finally {
                  setPdfBusy(false);
                }
              }}
              className="flex flex-col items-start gap-0.5 rounded-2xl border border-line/60 bg-surface p-3 text-left hover:border-border-strong hover:bg-surface-2 transition"
            >
              <span className="text-xs font-extrabold text-fg">Full Markdown (1:1)</span>
              <span className="text-[11px] text-muted">Preserves headings, bullets, paragraphs, and code blocks</span>
            </button>
            <button
              type="button"
              disabled={pdfBusy}
              onClick={async () => {
                if (!pendingPdf) return;
                setPdfBusy(true);
                try {
                  const { summarizePdfToMarkdown } = await import("@/lib/pdfSections");
                  const { title: pdfTitle, markdown } = await summarizePdfToMarkdown(pendingPdf);
                  if (mode === "rich" && editor) {
                    editor.chain().focus().insertContent(markdown, { contentType: "markdown" }).run();
                  } else {
                    insertSource(`\n${markdown}\n`);
                  }
                  applyAutoTitle(pdfTitle || pendingPdf.name.replace(/\.pdf$/i, ""));
                  strobiSay(`Summarized ${pendingPdf.name} into study notes`, "tip");
                  setPendingPdf(null);
                } catch {
                  strobiSay("Could not summarize PDF.", "error");
                } finally {
                  setPdfBusy(false);
                }
              }}
              className="flex flex-col items-start gap-0.5 rounded-2xl border border-line/60 bg-surface p-3 text-left hover:border-border-strong hover:bg-surface-2 transition"
            >
              <span className="text-xs font-extrabold text-fg">Summarized Study Notes (TextRank)</span>
              <span className="text-[11px] text-muted">Extracts top key sentences per section + Remember This callout</span>
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={templatesOpen} onClose={() => setTemplatesOpen(false)} title="Study Note Templates">
        <div className="grid gap-2">
          {STUDY_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                void saveNoteSnapshot(note.id, note.title, content);
                const generated = tpl.build(note.title);
                const next = content.trim() ? `${content}\n\n${generated}` : generated;
                setBoth(next);
                setTemplatesOpen(false);
                strobiSay(`${tpl.label} template inserted`, "tip");
              }}
              className="flex flex-col items-start gap-0.5 rounded-2xl border border-line/60 bg-surface p-3 text-left hover:border-border-strong hover:bg-surface-2 transition"
            >
              <span className="text-xs font-extrabold text-fg">{tpl.label}</span>
              <span className="text-[11px] text-muted">{tpl.description}</span>
            </button>
          ))}
        </div>
      </Modal>

      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="Revision History (Last 10)">
        {snapshots.length === 0 ? (
          <p className="text-xs text-muted py-4">
            No snapshots saved yet. Snapshots are saved automatically when you pause typing or before AI edits.
          </p>
        ) : (
          <div className="flex flex-col gap-2 max-h-[360px] overflow-y-auto scroll-thin">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-line/50 bg-surface p-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-fg truncate">
                    {format(snap.createdAt, "d MMM, HH:mm:ss")} · {snap.content.split(/\s+/).filter(Boolean).length} words
                  </p>
                  <p className="text-[11px] text-muted truncate">{snap.content.slice(0, 90)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void saveNoteSnapshot(note.id, note.title, content);
                    setBoth(snap.content);
                    setHistoryOpen(false);
                    strobiSay("Snapshot restored", "tip");
                  }}
                  className="btn btn-sm shrink-0 text-xs"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {mermaid && (
        <MermaidModal
          open={mermaid}
          onClose={() => setMermaid(false)}
          onInsert={(b) => {
            if (mode === "rich" && editor) {
              editor.chain().focus().insertContent(b, { contentType: "markdown" }).run();
            } else {
              insertSource(b);
            }
            strobiToast("saved", { what: "diagram" });
          }}
          onInsertImage={(dataUrl, alt) => {
            if (mode === "rich" && editor) {
              editor.chain().focus().setImage({ src: dataUrl, alt }).run();
            } else {
              insertSource(`\n![${alt}](${dataUrl})\n`);
            }
            strobiToast("saved", { what: "diagram" });
          }}
        />
      )}

      {mathOpen && (
        <MathModal
          open={mathOpen}
          onClose={() => setMathOpen(false)}
          onInsert={(wrapped) => {
            if (mode === "rich" && editor) {
              editor.chain().focus().insertContent(wrapped, { contentType: "markdown" }).run();
            } else {
              insertSource(wrapped);
            }
            strobiToast("saved", { what: "equation" });
          }}
        />
      )}

      {plotOpen && (
        <FunctionPlotModal
          open={plotOpen}
          onClose={() => setPlotOpen(false)}
          onInsertSvg={(dataUrl, alt) => {
            if (mode === "rich" && editor) {
              editor.chain().focus().setImage({ src: dataUrl, alt }).run();
            } else {
              insertSource(`\n![${alt}](${dataUrl})\n`);
            }
            strobiToast("saved", { what: "graph" });
          }}
        />
      )}

      {outlineOpen && (mode === "rich" ? toc.length > 0 : headings.length > 0) && (
        <aside
          aria-label="Sticky note outline"
          className="hidden xl:flex fixed right-6 top-28 z-20 w-52 max-h-[65vh] flex-col gap-1.5 rounded-2xl border border-line/70 bg-surface/95 p-3 shadow-lg backdrop-blur-xs overflow-y-auto scroll-thin"
        >
          <div className="flex items-center justify-between border-b border-line/40 pb-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted">Outline</span>
            <button
              type="button"
              aria-label="Close outline"
              onClick={() => setOutlineOpen(false)}
              className="grid size-5 place-items-center rounded-full hover:bg-surface-2 text-muted"
            >
              <X size={11} weight="bold" />
            </button>
          </div>
          {(mode === "rich" ? toc.map((it) => ({ level: it.level, text: it.textContent, idx: 0 })) : headings).map((h, i) => (
            <button
              key={`${h.text}-${i}`}
              type="button"
              onClick={() => jumpToHeading(h)}
              className={`truncate rounded-lg px-2 py-1 text-left text-[11px] transition hover:bg-surface-2 hover:text-fg ${
                h.level === 3 ? "pl-4 text-muted" : "font-bold text-fg"
              }`}
            >
              {h.text}
            </button>
          ))}
        </aside>
      )}

      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="Keyboard Shortcuts">
        <div className="space-y-2 text-xs">
          {[
            { keys: "Ctrl / ⌘ + J", desc: "Toggle unified Ask AI command bar" },
            { keys: "Ctrl / ⌘ + E", desc: "Toggle Edit / Read mode" },
            { keys: "Ctrl / ⌘ + \\", desc: "Toggle Focus Mode" },
            { keys: "/ai", desc: "Open Ask AI directly at cursor" },
            { keys: "/", desc: "Slash commands (blocks, diagrams, formulas)" },
            { keys: "[[", desc: "Link to another note (wikilink)" },
            { keys: "Tab", desc: "Accept inline Ghost AI completion" },
          ].map((item) => (
            <div key={item.keys} className="flex items-center justify-between gap-3 rounded-xl border border-line/40 bg-surface-2/60 px-3 py-2">
              <span className="font-medium text-fg">{item.desc}</span>
              <kbd className="rounded-lg border border-line bg-surface px-2 py-0.5 font-mono text-[11px] font-bold text-fg shrink-0">
                {item.keys}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>

      {exportOpen && (
        <NoteExportModal
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          note={note}
          content={content}
          folderName={folderName}
          onExport={handleExport}
        />
      )}
    </div>
  );
}
