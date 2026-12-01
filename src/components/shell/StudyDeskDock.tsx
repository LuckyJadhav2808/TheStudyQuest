"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useState } from "react";
import { ArrowSquareOut, NotePencil, Plus, PushPinSlash } from "@phosphor-icons/react";
import { db } from "@/core/db";
import { notesRepo } from "@/core/repos";
import { MarkdownView } from "@/lib/MarkdownView";
import { useUI } from "./ui-store";

/**
 * Persistent side-by-side Study Desk pane (inspired by SiYuan/AFFiNE).
 * Lets students pin any Note beside /reader, /code, /dsa, or /timer and append quick takeaways.
 */
export function StudyDeskDock() {
  const { dockNoteId, set } = useUI();
  const [scratch, setScratch] = useState("");
  const [saving, setSaving] = useState(false);

  const notes = useLiveQuery(async () => {
    const all = await db.notes.toArray();
    return all.filter((n) => !n.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt);
  }, []);

  const active = notes?.find((n) => n.id === dockNoteId) ?? null;

  if (!dockNoteId) return null;

  const appendTakeaway = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = scratch.trim();
    if (!text || !active || saving) return;
    setSaving(true);
    try {
      const nextContent = active.content.trim() ? `${active.content.trimEnd()}\n\n- ${text}` : `- ${text}`;
      await notesRepo.update(active.id, { content: nextContent });
      setScratch("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label="Study Desk pinned note"
      className="fixed inset-y-0 right-0 z-[55] flex w-[min(92vw,390px)] flex-col border-l-[1.5px] border-line bg-surface text-fg shadow-2xl md:static md:z-auto md:w-[360px] lg:w-[410px] md:shrink-0 md:shadow-none"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line/30 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <NotePencil size={16} weight="duotone" className="shrink-0 text-primary-text" />
          <select
            aria-label="Switch pinned note"
            value={dockNoteId}
            onChange={(e) => set({ dockNoteId: e.target.value })}
            className="min-w-0 flex-1 truncate rounded-full border border-line/40 bg-soft px-3 py-1 text-[13px] font-bold"
          >
            {(notes ?? []).slice(0, 40).map((n) => (
              <option key={n.id} value={n.id}>
                {n.title || "Untitled note"}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/notes"
            onClick={() => set({ dockNoteId: null })}
            className="btn btn-icon size-8 btn-ghost"
            aria-label="Open in Notes"
            title="Open in Notes"
          >
            <ArrowSquareOut size={15} />
          </Link>
          <button
            type="button"
            onClick={() => set({ dockNoteId: null })}
            className="btn btn-icon size-8 btn-ghost"
            aria-label="Unpin Study Desk"
            title="Unpin Study Desk"
          >
            <PushPinSlash size={15} />
          </button>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {!active ? (
          <p className="text-sm text-muted">This pinned note was removed.</p>
        ) : (
          <MarkdownView source={active.content || "_Empty note. Append a quick note below._"} className="!text-sm" />
        )}
      </div>

      {active && (
        <form onSubmit={appendTakeaway} className="flex items-center gap-2 border-t border-line/30 p-3">
          <input
            value={scratch}
            onChange={(e) => setScratch(e.target.value)}
            placeholder="Append quick note…"
            aria-label="Append quick note"
            className="input !min-h-10 flex-1 text-base sm:text-[13px]"
          />
          <button
            type="submit"
            disabled={saving || !scratch.trim()}
            className="btn btn-sm btn-lime !min-h-10 shrink-0 disabled:opacity-50"
            aria-label="Append note"
          >
            <Plus size={15} weight="bold" /> Add
          </button>
        </form>
      )}
    </aside>
  );
}
