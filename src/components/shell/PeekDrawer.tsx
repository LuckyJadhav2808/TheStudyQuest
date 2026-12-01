"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowSquareOut, CheckSquare, FileText, MagnifyingGlass, PushPin } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/modal";
import { db } from "@/core/db";
import { tasksRepo } from "@/core/repos";
import { MarkdownView } from "@/lib/MarkdownView";
import { searchNotesContext, type NoteHit } from "@/lib/notesRag";
import { useUI } from "./ui-store";

export function PeekDrawer() {
  const { peek, set } = useUI();
  const close = () => set({ peek: null });

  const note = useLiveQuery(
    async () => (peek?.kind === "note" ? await db.notes.get(peek.id) : undefined),
    [peek?.kind, peek?.kind === "note" ? peek.id : ""]
  );
  const task = useLiveQuery(
    async () => (peek?.kind === "task" ? await db.tasks.get(peek.id) : undefined),
    [peek?.kind, peek?.kind === "task" ? peek.id : ""]
  );

  const [hits, setHits] = useState<NoteHit[] | null>(null);
  useEffect(() => {
    if (peek?.kind !== "notes-query") return;
    let alive = true;
    void searchNotesContext(peek.query, 6)
      .then((res) => alive && setHits(res))
      .catch(() => alive && setHits([]));
    return () => {
      alive = false;
    };
  }, [peek]);

  const title =
    peek?.kind === "note"
      ? note?.title || "Note preview"
      : peek?.kind === "task"
        ? task?.title || "Quest preview"
        : peek?.kind === "notes-query"
          ? `Notes for "${peek.title}"`
          : "Peek";

  const toggleSubtask = async (subId: string) => {
    if (!task) return;
    const next = task.subtasks.map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
    await tasksRepo.update(task.id, { subtasks: next });
  };

  return (
    <Modal open={Boolean(peek)} onClose={close} title={title} wide>
      {peek?.kind === "note" && (
        <div className="flex flex-col gap-3">
          {!note ? (
            <p className="text-sm text-muted">This note could not be found.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/20 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {note.tags.map((tag) => (
                    <span key={tag} className="chip text-[13px]">#{tag}</span>
                  ))}
                  {note.tags.length === 0 && <span className="text-[13px] text-muted">Quick peek — your current page stays open</span>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => set({ dockNoteId: note.id, peek: null })}
                    className="btn btn-sm btn-ghost !min-h-[44px] sm:!min-h-8"
                  >
                    <PushPin size={15} /> Pin side-by-side
                  </button>
                  <Link href={`/notes?id=${note.id}`} onClick={close} className="btn btn-sm btn-lime !min-h-[44px] sm:!min-h-8">
                    <ArrowSquareOut size={15} /> Open in Notes
                  </Link>
                </div>
              </div>
              <div className="scroll-thin max-h-[58vh] overflow-y-auto pr-1">
                <MarkdownView source={note.content || "_Empty note._"} className="!text-sm" />
              </div>
            </>
          )}
        </div>
      )}

      {peek?.kind === "task" && (
        <div className="flex flex-col gap-3">
          {!task ? (
            <p className="text-sm text-muted">This quest could not be found.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/20 pb-2">
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
                  <span className="chip capitalize">{task.priority}</span>
                  <span className="chip capitalize">{task.status}</span>
                  {task.due && <span>Due {task.due}</span>}
                </div>
                <div className="flex items-center gap-2">
                  {task.status !== "done" && (
                    <button
                      type="button"
                      className="btn btn-sm btn-lime !min-h-[44px] sm:!min-h-8"
                      onClick={() => void tasksRepo.update(task.id, { status: "done", completedAt: Date.now() })}
                    >
                      <CheckSquare size={15} /> Mark done
                    </button>
                  )}
                  <Link href="/tasks" onClick={close} className="btn btn-sm btn-ghost !min-h-[44px] sm:!min-h-8">
                    <ArrowSquareOut size={15} /> Open Tasks
                  </Link>
                </div>
              </div>
              {task.description && (
                <p className="whitespace-pre-wrap rounded-2xl bg-soft p-3 text-sm">{task.description}</p>
              )}
              {task.subtasks.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-bold text-muted">Subtasks</p>
                  {task.subtasks.map((s) => (
                    <label key={s.id} className="flex min-h-[44px] sm:min-h-9 cursor-pointer items-center gap-2.5 rounded-xl bg-soft/70 px-3 py-1.5 text-sm">
                      <input
                        type="checkbox"
                        checked={s.done}
                        onChange={() => void toggleSubtask(s.id)}
                        className="size-4 accent-primary"
                      />
                      <span className={s.done ? "line-through text-muted" : ""}>{s.title}</span>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {peek?.kind === "notes-query" && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 border-b border-line/20 pb-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
              <MagnifyingGlass size={15} /> Semantic + keyword matches from your Notes
            </span>
            <Link href="/notes" onClick={close} className="btn btn-sm btn-ghost !min-h-[44px] sm:!min-h-8">
              <ArrowSquareOut size={15} /> All Notes
            </Link>
          </div>
          {hits === null ? (
            <p className="text-sm text-muted">Searching your notes…</p>
          ) : hits.length === 0 ? (
            <div className="rounded-2xl bg-soft p-4 text-sm text-muted">
              No matching notes found for &ldquo;{peek.title}&rdquo; yet.
            </div>
          ) : (
            <div className="scroll-thin max-h-[55vh] space-y-2 overflow-y-auto pr-1">
              {hits.map((h) => (
                <button
                  key={h.noteId}
                  type="button"
                  onClick={() => set({ peek: { kind: "note", id: h.noteId } })}
                  className="flex w-full flex-col gap-1 rounded-2xl border border-line/30 bg-soft/70 p-3 text-left transition-colors hover:bg-soft"
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                    <FileText size={15} /> {h.title}
                  </span>
                  <span className="line-clamp-2 text-[13px] text-muted">{h.excerpt}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
