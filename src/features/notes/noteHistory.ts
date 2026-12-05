import { db } from "@/core/db";
import type { NoteSnapshot } from "@/core/types";

const MAX_SNAPSHOTS_PER_NOTE = 10;

export async function saveNoteSnapshot(noteId: string, title: string, content: string): Promise<void> {
  const clean = content.trim();
  if (!clean) return;
  try {
    const existing = await db.noteSnapshots.where("noteId").equals(noteId).sortBy("createdAt");
    const latest = existing[existing.length - 1];
    if (latest && latest.content === content && latest.title === title) return;

    await db.noteSnapshots.add({
      id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      noteId,
      title,
      content,
      createdAt: Date.now(),
    });

    const excess = existing.length + 1 - MAX_SNAPSHOTS_PER_NOTE;
    if (excess > 0) {
      const toDelete = existing.slice(0, excess).map((s) => s.id);
      await db.noteSnapshots.bulkDelete(toDelete);
    }
  } catch {
    /* ignore storage errors */
  }
}

export async function listNoteSnapshots(noteId: string): Promise<NoteSnapshot[]> {
  try {
    const rows = await db.noteSnapshots.where("noteId").equals(noteId).sortBy("createdAt");
    return rows.reverse();
  } catch {
    return [];
  }
}
