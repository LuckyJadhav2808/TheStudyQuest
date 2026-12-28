"use client";
import dynamic from "next/dynamic";
import MiniSearch from "minisearch";
import { useQueryState } from "nuqs";
import { useEffect, useMemo, useRef, useState } from "react";
import { format, startOfDay, subDays } from "date-fns";
import { Group, Panel, Separator } from "react-resizable-panels";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { Cards, Clock, FileText, FolderSimple, PencilSimple, Plus, PushPin, Sparkle, Trash, UploadSimple, X } from "@phosphor-icons/react";
import { Panels } from "@/components/shell/Panels";
import { BentoCard } from "@/components/shell/BentoCard";
import { Empty, PageFrame, Segmented, Skeleton } from "@/components/ui/misc";
import { Modal } from "@/components/ui/modal";
import { foldersRepo, notesRepo } from "@/core/repos";
import { deleteWithUndo, useRows } from "@/features/shared/hooks";
import { MarkdownView } from "@/lib/MarkdownView";
import { hydrateCloudRow } from "@/lib/cloudSync";
import { useIsDesktop } from "@/components/ui/useMedia";
import {
  buildPrintPageCss,
  computeReadingStats,
  DEFAULT_EXPORT_OPTIONS,
  extractTocHeadings,
  isDarkExportTheme,
  type ExportOptions,
} from "./exportHelpers";
import { importMarkdownFiles, importMarkdownText } from "./noteActions";
import { collectNoteTags, filterAndSortNotes, type NoteSortKey } from "./notesHubHelpers";
import { NoteEditor } from "./NoteEditor";
import { FlashcardReviewModal } from "./FlashcardReviewModal";

const Whiteboard = dynamic(() => import("./WhiteboardDock").then((m) => m.WhiteboardDock), { ssr: false });
const Reference = dynamic(() => import("./ReferenceDock").then((m) => m.ReferenceDock), { ssr: false });
const DOCK = { whiteboard: Whiteboard, reference: Reference } as const;
const DOCK_LABELS: Record<keyof typeof DOCK, string> = { whiteboard: "Board", reference: "PDF / Media / URL" };

const CARD_TINTS = [
  "bg-[var(--domain-notes-tint)]",
  "bg-[var(--domain-quests-tint)]",
  "bg-[var(--domain-tools-tint)]",
  "bg-[var(--domain-stats-tint)]",
] as const;

type TimeFilter = "all" | "today" | "week" | "earlier";

export function NotesPage() {
  const notes = useRows(notesRepo);
  const rawFolders = useRows(foldersRepo);
  const folders = useMemo(() => rawFolders ?? [], [rawFolders]);
  const [id, setId] = useQueryState("id");
  const [aiLaunch, setAiLaunch] = useQueryState("ai");
  const [q, setQ] = useState("");
  const [folder, setFolder] = useState("all");
  const [activeTag, setActiveTag] = useState("all");
  const [sortBy, setSortBy] = useState<NoteSortKey>("updated_desc");
  const [folderPeriod, setFolderPeriod] = useState<"all" | "today" | "week">("all");
  const [notePeriod, setNotePeriod] = useState<TimeFilter>("all");
  const [dock, setDock] = useState<"" | keyof typeof DOCK>("");
  const [focusMode, setFocusMode] = useState(false);
  const [print, setPrint] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const [rename, setRename] = useState<string | null>(null);
  const [renameFolder, setRenameFolder] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pasteMd, setPasteMd] = useState("");
  const [newFolder, setNewFolder] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [notesGridRef] = useAutoAnimate<HTMLDivElement>();
  const desktop = useIsDesktop();
  const fileRef = useRef<HTMLInputElement>(null);

  const searchIndex = useMemo(() => {
    const ms = new MiniSearch<{ id: string; title: string; content: string; tagsText: string }>({
      fields: ["title", "content", "tagsText"],
      storeFields: ["id"],
      searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 2 } },
    });
    if (notes?.length) {
      ms.addAll(notes.map((n) => ({ id: n.id, title: n.title, content: n.content, tagsText: n.tags.join(" ") })));
    }
    return ms;
  }, [notes]);

  const allTags = useMemo(() => collectNoteTags(notes ?? [], 12), [notes]);

  const filtered = useMemo(() => {
    const todayStart = startOfDay(new Date()).getTime();
    const weekStart = startOfDay(subDays(new Date(), 6)).getTime();
    const query = q.trim();
    const matchedIds = query ? new Set(searchIndex.search(query).map((r) => String(r.id))) : null;
    return filterAndSortNotes(notes ?? [], {
      folderId: folder,
      tag: activeTag,
      matchedIds,
      minUpdatedAt: notePeriod === "today" ? todayStart : notePeriod === "week" ? weekStart : undefined,
      maxUpdatedAt: notePeriod === "earlier" ? weekStart : undefined,
      sort: sortBy,
    });
  }, [notes, q, folder, activeTag, notePeriod, sortBy, searchIndex]);

  const visibleFolders = useMemo(() => {
    const todayStart = startOfDay(new Date()).getTime();
    const weekStart = startOfDay(subDays(new Date(), 6)).getTime();
    return folders.filter((f) => {
      if (folderPeriod === "today") return f.updatedAt >= todayStart;
      if (folderPeriod === "week") return f.updatedAt >= weekStart;
      return true;
    });
  }, [folders, folderPeriod]);

  // Delete empty untitled notes only if they have no folder and no tags
  const notesRef = useRef(notes);
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);
  useEffect(() => {
    return () => {
      const empties = (notesRef.current ?? []).filter(
        (n) =>
          (n.title === "Untitled note" || !n.title.trim()) &&
          !n.content.trim() &&
          !n.folderId &&
          n.tags.length === 0
      );
      for (const n of empties) {
        void notesRepo.remove(n.id);
      }
    };
  }, []);

  const selectedNote = notes?.find((n) => n.id === id);
  const [hydratingId, setHydratingId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedNote?.cloudEvicted) return;
    let alive = true;
    const targetId = selectedNote.id;
    void Promise.resolve().then(() => alive && setHydratingId(targetId));
    void hydrateCloudRow("notes", targetId).finally(() => {
      if (alive) setHydratingId(null);
    });
    return () => {
      alive = false;
    };
  }, [selectedNote?.id, selectedNote?.cloudEvicted]);

  if (!notes) {
    return (
      <PageFrame title="Notes" subtitle="Loading your notebook...">
        <Skeleton className="flex-1 rounded-[32px]" />
      </PageFrame>
    );
  }

  const current = notes.find((n) => n.id === id);

  const create = async (openAi = false) => {
    const existingEmpty = notes.find(
      (n) => (n.title === "Untitled note" || !n.title.trim()) && !n.content.trim()
    );
    if (existingEmpty) {
      void setId(existingEmpty.id);
      if (openAi) void setAiLaunch("1");
      return;
    }
    const n = await notesRepo.add({
      title: "Untitled note",
      content: "",
      tags: [],
      folderId: folder === "all" ? null : folder,
    });
    void setId(n.id);
    if (openAi) void setAiLaunch("1");
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const nid = await importMarkdownFiles(e.dataTransfer.files);
    if (nid) void setId(nid);
  };

  const printNow = (opts: ExportOptions) => {
    setPrint(opts);
    setTimeout(async () => {
      const root = document.getElementById("print-root");
      if (root) {
        // Wait for async Mermaid/PlantUML/Markmap diagrams inside #print-root to finish rendering
        for (let i = 0; i < 15; i++) {
          const pendingDiagrams = root.querySelectorAll(
            "pre > code.language-mermaid, pre > code.language-plantuml, pre > code.language-puml, pre > code.language-markmap"
          ).length;
          if (pendingDiagrams === 0) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        const imgs = Array.from(root.querySelectorAll("img"));
        await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)));
      }
      window.print();
    }, 350);
  };

  const Dock = dock ? DOCK[dock] : null;

  const hub = (
    <BentoCard
      className="h-full"
      bodyClassName="flex min-h-0 flex-1 flex-col gap-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void onDrop(e)}
    >
      {/* Hub Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-1 min-w-52 max-w-md">
          <input
            className="input !min-h-9 text-xs"
            placeholder="Search notes, tags, or content..."
            aria-label="Search notes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {folder !== "all" && (
            <button
              type="button"
              onClick={() => setFolder("all")}
              className="chip !min-h-8 text-xs font-bold bg-[var(--domain-notes-tint)]"
            >
              Folder: {folders.find((f) => f.id === folder)?.name ?? "Selected"} ×
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            onClick={() => setImportOpen(true)}
          >
            <UploadSimple size={15} weight="bold" /> Import
          </button>
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept=".md,.markdown,.txt,.html,.htm"
            onChange={async (e) => {
              if (e.target.files) {
                const nid = await importMarkdownFiles(e.target.files);
                if (nid) void setId(nid);
                e.target.value = "";
              }
            }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1.5"
            onClick={() => void create(true)}
            title="Create a new note and open Ask AI immediately"
          >
            <Sparkle size={14} weight="fill" className="text-[var(--domain-notes-text)]" /> AI Note
          </button>
          <button
            type="button"
            className="btn btn-lime btn-sm gap-1.5"
            onClick={() => void create(false)}
          >
            <Plus size={15} weight="bold" /> New note
          </button>
        </div>
      </div>

      {/* Scrollable Hub Content */}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto space-y-5 pr-1">
        {/* Recent Folders Section */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-extrabold tracking-tight">Recent Folders</h2>
            <Segmented
              size="xs"
              ariaLabel="Filter folders by period"
              value={folderPeriod}
              onChange={setFolderPeriod}
              options={[
                { value: "all", label: "All" },
                { value: "today", label: "Today" },
                { value: "week", label: "This Week" },
              ]}
            />
          </div>
          <div className="flex overflow-x-auto no-scrollbar gap-3 pb-1 sm:grid sm:grid-cols-3 lg:grid-cols-5 sm:overflow-visible sm:pb-0">
            {visibleFolders.map((f, idx) => {
              const count = notes.filter((n) => n.folderId === f.id).length;
              const active = folder === f.id;
              return (
                <div
                  key={f.id}
                  className={`group min-w-[168px] shrink-0 sm:min-w-0 flex flex-col justify-between rounded-2xl border-[1.5px] p-3 text-left transition-colors duration-150 ${
                    CARD_TINTS[idx % CARD_TINTS.length]
                  } ${active ? "border-border-strong ring-2 ring-primary shadow-sm" : "border-border-strong/20 hover:border-border-strong"}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <button
                      type="button"
                      onClick={() => setFolder(active ? "all" : f.id)}
                      className="grid size-8 place-items-center rounded-xl border border-border-strong/30 bg-surface/80 text-fg"
                      aria-label={`Open folder ${f.name}`}
                    >
                      <FolderSimple size={16} weight="duotone" />
                    </button>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={`Rename folder ${f.name}`}
                        onClick={() => setRenameFolder(f.id)}
                        className="grid size-6 place-items-center rounded-full opacity-70 hover:bg-surface/80 hover:opacity-100 transition"
                      >
                        <PencilSimple size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete folder ${f.name}`}
                        onClick={async () => {
                          const members = notes.filter((n) => n.folderId === f.id);
                          for (const m of members) await notesRepo.update(m.id, { folderId: null });
                          if (folder === f.id) setFolder("all");
                          await foldersRepo.remove(f.id);
                        }}
                        className="grid size-6 place-items-center rounded-full opacity-70 hover:bg-surface/80 hover:opacity-100 transition"
                      >
                        <Trash size={12} />
                      </button>
                      <span className="pill bg-surface/80 text-[12px] font-bold num ml-0.5">{count}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFolder(active ? "all" : f.id)}
                    className="w-full text-left"
                  >
                    <p className="truncate text-sm font-extrabold text-fg">{f.name}</p>
                    <p className="text-[13px] text-muted num">{format(f.updatedAt, "d MMM yyyy")}</p>
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => setNewFolder(true)}
              className="min-w-[152px] shrink-0 sm:min-w-0 flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl border-[1.5px] border-dashed border-border-strong/40 bg-surface-2/60 p-3 text-[13px] font-bold text-muted hover:border-border-strong hover:text-fg transition-colors duration-150"
            >
              <FolderSimple size={18} weight="duotone" />
              <span>New folder</span>
            </button>
          </div>
        </section>

        {/* My Notes Section */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-extrabold tracking-tight">
              My Notes <span className="text-xs font-bold text-muted num ml-1">({filtered.length})</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort notes"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as NoteSortKey)}
                className="input !min-h-8 !w-auto !py-1 !px-2.5 text-xs font-bold"
              >
                <option value="updated_desc">Recent</option>
                <option value="title_asc">A–Z</option>
                <option value="created_desc">Newest created</option>
                <option value="updated_asc">Oldest edited</option>
              </select>
              <button
                type="button"
                onClick={() => setReviewOpen(true)}
                className="btn btn-sm gap-1.5 whitespace-nowrap"
              >
                <Cards size={14} weight="duotone" /> Flashcards
              </button>
              <Segmented
                size="xs"
                ariaLabel="Filter notes by period"
                value={notePeriod}
                onChange={setNotePeriod}
                options={[
                  { value: "all", label: "All" },
                  { value: "today", label: "Today" },
                  { value: "week", label: "This Week" },
                  { value: "earlier", label: "Earlier" },
                ]}
              />
            </div>
          </div>

          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTag("all")}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                  activeTag === "all"
                    ? "border-border-strong bg-primary text-on-primary"
                    : "border-line bg-surface text-muted hover:text-fg"
                }`}
              >
                All tags
              </button>
              {allTags.map(({ tag, count }) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(activeTag === tag ? "all" : tag)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                    activeTag === tag
                      ? "border-border-strong bg-[var(--domain-notes-tint)] text-[var(--domain-notes-text)]"
                      : "border-line bg-surface text-muted hover:text-fg"
                  }`}
                >
                  #{tag} <span className="opacity-60 num">{count}</span>
                </button>
              ))}
            </div>
          )}

          {filtered.length === 0 ? (
            <div ref={notesGridRef} className="rounded-2xl border border-line/40 bg-surface-2/50 p-6">
              <Empty
                title={(notes ?? []).length === 0 ? "No notes yet" : "No notes match"}
                hint="Create a new note or drop a .md file anywhere here."
                action={<button className="btn btn-lime btn-sm !min-h-[44px] sm:!min-h-8" onClick={() => void create()}>New note</button>}
              />
            </div>
          ) : (
            <div ref={notesGridRef} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {filtered.map((n, idx) => (
                <div
                  key={n.id}
                  className={`group flex flex-col justify-between rounded-2xl border-[1.5px] border-border-strong/20 p-3.5 transition-colors duration-150 hover:border-border-strong hover:shadow-xs ${
                    CARD_TINTS[idx % CARD_TINTS.length]
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[13px] font-bold text-muted num">
                        {format(n.updatedAt, "d MMM yyyy")}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={n.pinned ? "Unpin" : "Pin"}
                          onClick={() => void notesRepo.update(n.id, { pinned: !n.pinned })}
                          className="grid size-9 sm:size-7 place-items-center rounded-full hover:bg-surface/80 transition-colors"
                        >
                          <PushPin size={14} weight={n.pinned ? "fill" : "regular"} />
                        </button>
                        <button
                          type="button"
                          aria-label="Rename note"
                          onClick={() => setRename(n.id)}
                          className="grid size-9 sm:size-7 place-items-center rounded-full hover:bg-surface/80 transition-colors"
                        >
                          <PencilSimple size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete note"
                          onClick={() => void deleteWithUndo(notesRepo, n.id, "note")}
                          className="grid size-9 sm:size-7 place-items-center rounded-full hover:bg-surface/80 transition-colors"
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void setId(n.id)}
                      className="w-full text-left"
                    >
                      <h3 className="truncate text-sm font-extrabold text-fg mb-1 group-hover:underline">
                        {n.title || "Untitled note"}
                      </h3>
                      <p className="line-clamp-3 text-xs leading-relaxed text-fg/75">
                        {n.content.replace(/[#*>`-]/g, "").trim() || "Empty note — click to start writing."}
                      </p>
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-border-strong/10 pt-2 text-[11px] text-muted">
                    <span className="inline-flex items-center gap-1 num">
                      <Clock size={12} /> {format(n.updatedAt, "HH:mm")}
                    </span>
                    <div className="flex items-center gap-1 truncate">
                      {n.tags[0] ? (
                        <span className="rounded-full bg-surface/80 px-2 py-px text-[10px] font-bold text-fg">
                          #{n.tags[0]}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold">
                          <FileText size={11} /> Open
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => void create()}
                className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-border-strong/40 bg-surface-2/60 p-4 text-xs font-bold text-muted hover:border-border-strong hover:text-fg transition"
              >
                <PencilSimple size={18} weight="duotone" />
                <span>New Note</span>
              </button>
            </div>
          )}
        </section>
      </div>
    </BentoCard>
  );

  const editor = current ? (
    <BentoCard
      className="h-full"
      blob={{ preset: 1, color: "var(--color-lavender)", className: "-bottom-24 -right-20 size-96 opacity-45" }}
    >
      {current.cloudEvicted || hydratingId === current.id ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs font-bold text-muted">
          Loading note content from cloud…
        </div>
      ) : (
        <NoteEditor
          key={current.id}
          note={current}
          folderName={folders.find((f) => f.id === current.folderId)?.name}
          autoOpenAi={aiLaunch === "1"}
          onAiAutoOpened={() => void setAiLaunch(null)}
          onBack={() => {
            setDock("");
            setFocusMode(false);
            void setId(null);
          }}
          onOpenNote={(nid) => void setId(nid)}
          focusMode={focusMode}
          onToggleFocus={() => setFocusMode((v) => !v)}
          onPrint={printNow}
          dock={dock}
          setDock={(v) => setDock(v as typeof dock)}
        />
      )}
    </BentoCard>
  ) : null;

  const dockPanel = Dock && dock ? (
    <BentoCard className="h-full overflow-hidden !p-0" bodyClassName="flex min-h-0 flex-1 flex-col !p-0">
      <div className="flex items-center justify-between gap-2 border-b border-line/40 bg-surface-2 px-3 py-2 shrink-0">
        <span className="text-xs font-extrabold tracking-tight">{DOCK_LABELS[dock]} Side Dock</span>
        <div className="flex items-center gap-1">
          {(Object.keys(DOCK) as Array<keyof typeof DOCK>).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setDock(k)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                dock === k ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"
              }`}
            >
              {DOCK_LABELS[k]}
            </button>
          ))}
          <button
            type="button"
            aria-label="Close side dock"
            onClick={() => setDock("")}
            className="grid size-6 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg transition ml-1"
          >
            <X size={13} weight="bold" />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <Dock />
      </div>
    </BentoCard>
  ) : null;

  return (
    <PageFrame title="Notes" subtitle="Write rich or raw. Type / for blocks & formulas.">
      {focusMode && current && editor ? (
        <div className="fixed inset-0 z-40 bg-paper p-3 sm:p-6 flex flex-col">
          <div className="mx-auto flex w-full max-w-4xl flex-1 min-h-0 flex-col">
            {editor}
          </div>
        </div>
      ) : current && editor && dockPanel && desktop ? (
        <Group orientation="horizontal" className="min-h-0 flex-1 gap-1">
          <Panel defaultSize={60} minSize={35} className="min-h-0 flex flex-col">
            {editor}
          </Panel>
          <Separator className="w-2 rounded-full bg-line/30 hover:bg-primary/60 transition-colors cursor-col-resize" />
          <Panel defaultSize={40} minSize={25} className="min-h-0 flex flex-col">
            {dockPanel}
          </Panel>
        </Group>
      ) : (
        <Panels
          className="lg:grid-cols-12"
          panels={
            current && editor
              ? [
                  {
                    id: "editor",
                    label: "Editor",
                    className: "lg:col-span-12",
                    node: editor,
                  },
                ]
              : [{ id: "hub", label: "Notes Hub", className: "lg:col-span-12", node: hub }]
          }
        />
      )}
      <FlashcardReviewModal open={reviewOpen} onClose={() => setReviewOpen(false)} />

      <style media="print">{buildPrintPageCss(print)}</style>
      <div
        id="print-root"
        className={`hidden print:block print-${print.theme} print-density-${print.density} ${
          print.columns === 2 ? "print-cols-2" : ""
        } ${print.includeMarginNotes ? "" : "print-hide-margin-notes"}`}
      >
        {current && (() => {
          const stats = computeReadingStats(current.content);
          const toc = print.includeToc ? extractTocHeadings(current.content) : [];
          const folderLabel = folders.find((f) => f.id === current.folderId)?.name;
          return (
            <>
              {print.includeHeader && (
                <header style={{ marginBottom: 16, paddingBottom: 10, borderBottom: "1.5px solid currentColor", opacity: 0.95 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 6, fontSize: 11, opacity: 0.72 }}>
                    <span style={{ fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      {folderLabel || "StudyQuest Note"}
                    </span>
                    <span>· {format(current.updatedAt, "d MMMM yyyy")}</span>
                    <span>· {stats.words} words · ~{stats.readMinutes} min read</span>
                    {current.tags.map((t) => (
                      <span key={t} style={{ border: "1px solid currentColor", borderRadius: 999, padding: "0 7px", fontSize: 10, fontWeight: 700 }}>
                        #{t}
                      </span>
                    ))}
                  </div>
                  <h1 style={{ fontSize: print.density === "compact" ? 22 : 28, fontWeight: 800, margin: 0, lineHeight: 1.15 }}>
                    {current.title || "Untitled note"}
                  </h1>
                </header>
              )}
              {toc.length > 0 && (
                <nav style={{ marginBottom: 16, padding: "10px 14px", border: "1px solid rgba(128,128,128,0.35)", borderRadius: 10, fontSize: 12 }}>
                  <strong style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.75 }}>Contents</strong>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 16, listStyle: "none" }}>
                    {toc.map((h) => (
                      <li key={h.id} style={{ paddingLeft: h.level === 3 ? 14 : 0, opacity: h.level === 3 ? 0.8 : 1, marginTop: 2 }}>
                        {h.text}
                      </li>
                    ))}
                  </ul>
                </nav>
              )}
              <div className="print-body">
                <MarkdownView source={current.content} dark={isDarkExportTheme(print.theme)} />
              </div>
              {print.includeFooter && (
                <footer style={{ marginTop: 22, paddingTop: 10, borderTop: "1px solid rgba(128,128,128,0.28)", fontSize: 10, opacity: 0.6, textAlign: "center" }}>
                  Made with StudyQuest Notes
                </footer>
              )}
            </>
          );
        })()}
      </div>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import Note">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line/50 bg-surface-2 p-3">
            <div>
              <p className="text-xs font-extrabold text-fg">Upload Markdown, Text, or HTML file</p>
              <p className="text-[11px] text-muted">Supports .md, .markdown, .txt, and .html</p>
            </div>
            <button
              type="button"
              className="btn btn-sm gap-1.5"
              onClick={() => {
                setImportOpen(false);
                fileRef.current?.click();
              }}
            >
              <UploadSimple size={14} weight="bold" /> Choose File
            </button>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-fg">Or paste raw Markdown code</p>
            <textarea
              value={pasteMd}
              onChange={(e) => setPasteMd(e.target.value)}
              placeholder={"# Topic Title\n\nPaste Markdown notes, tables, or ```sketch blocks here..."}
              rows={7}
              className="w-full rounded-2xl border border-line/60 bg-soft/40 p-3 font-mono text-xs text-fg outline-none focus:border-border-strong focus:bg-surface"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setImportOpen(false)} className="btn btn-ghost btn-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={!pasteMd.trim()}
                onClick={async () => {
                  const nid = await importMarkdownText(pasteMd);
                  setPasteMd("");
                  setImportOpen(false);
                  if (nid) void setId(nid);
                }}
                className="btn btn-lime btn-sm disabled:opacity-40"
              >
                Create Note
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={rename !== null} onClose={() => setRename(null)} title="Rename note">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("t");
            if (rename && typeof v === "string") void notesRepo.update(rename, { title: v });
            setRename(null);
          }}
        >
          <input
            name="t"
            className="input"
            autoFocus
            defaultValue={notes.find((n) => n.id === rename)?.title}
          />
          <button className="btn btn-lime" type="submit">
            Save
          </button>
        </form>
      </Modal>

      <Modal open={renameFolder !== null} onClose={() => setRenameFolder(null)} title="Rename folder">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("fname");
            if (renameFolder && typeof v === "string" && v.trim()) {
              void foldersRepo.update(renameFolder, { name: v.trim() });
            }
            setRenameFolder(null);
          }}
        >
          <input
            name="fname"
            className="input"
            autoFocus
            defaultValue={folders.find((f) => f.id === renameFolder)?.name}
          />
          <button className="btn btn-lime" type="submit">
            Save
          </button>
        </form>
      </Modal>

      <Modal open={newFolder} onClose={() => setNewFolder(false)} title="New folder">
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("name");
            if (typeof v === "string" && v.trim()) {
              await foldersRepo.add({ name: v.trim(), color: "var(--color-lime)" });
              setNewFolder(false);
            }
          }}
        >
          <input name="name" className="input" placeholder="Folder name" aria-label="Folder name" autoFocus />
          <button className="btn btn-lime" type="submit">
            Create
          </button>
        </form>
      </Modal>
    </PageFrame>
  );
}
