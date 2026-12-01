"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { CheckCircle, Clock, FileText, Flame, FloppyDisk } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/modal";
import { db } from "@/core/db";
import { notesRepo } from "@/core/repos";
import { strobiSay } from "@/features/strobi/toast";
import { todayKey } from "@/lib/utils";
import { useUI } from "./ui-store";

/**
 * Auto-aggregated Daily Study Log (inspired by Logseq's Today Journal).
 * Pulls today's completed focus sprints, checked habits, finished quests, and edited notes.
 */
export function TodayStudyLog() {
  const { studyLogOpen, set } = useUI();
  const [saving, setSaving] = useState(false);
  const today = todayKey();

  const summary = useLiveQuery(async () => {
    if (!studyLogOpen) return null;
    const startOfDay = new Date(`${today}T00:00:00`).getTime();
    const [logs, habits, habitLogs, tasks, notes] = await Promise.all([
      db.studyLogs.where("date").equals(today).toArray(),
      db.habits.toArray(),
      db.habitLogs.where("date").equals(today).toArray(),
      db.tasks.toArray(),
      db.notes.toArray(),
    ]);

    const activeLogs = logs.filter((l) => !l.deletedAt);
    const totalMins = activeLogs.reduce((acc, l) => acc + (l.minutes || 0), 0);

    const habitMap = new Map(habits.filter((h) => !h.deletedAt).map((h) => [h.id, h.name]));
    const doneHabits = habitLogs
      .filter((l) => !l.deletedAt && habitMap.has(l.habitId))
      .map((l) => habitMap.get(l.habitId) as string);

    const doneTasks = tasks.filter(
      (t) => !t.deletedAt && t.status === "done" && (t.completedAt ?? t.updatedAt) >= startOfDay
    );

    const touchedNotes = notes
      .filter((n) => !n.deletedAt && n.updatedAt >= startOfDay)
      .sort((a, b) => b.updatedAt - a.updatedAt);

    return { totalMins, activeLogs, doneHabits, doneTasks, touchedNotes };
  }, [studyLogOpen, today]);

  const saveAsNote = async () => {
    if (!summary || saving) return;
    setSaving(true);
    try {
      const title = `Study Log — ${today}`;
      const lines: string[] = [
        `# Study Log (${today})`,
        "",
        `- **Focus time:** ${summary.totalMins} min (${summary.activeLogs.length} sessions)`,
        `- **Quests completed:** ${summary.doneTasks.length}`,
        `- **Habits checked:** ${summary.doneHabits.length}`,
        "",
      ];
      if (summary.activeLogs.length > 0) {
        lines.push("## Focus Sessions");
        summary.activeLogs.forEach((l) => lines.push(`- ${l.minutes} min · ${l.subject || l.slot || "Focus"}`));
        lines.push("");
      }
      if (summary.doneTasks.length > 0) {
        lines.push("## Completed Quests");
        summary.doneTasks.forEach((t) => lines.push(`- [x] ${t.title}`));
        lines.push("");
      }
      if (summary.doneHabits.length > 0) {
        lines.push("## Habits");
        summary.doneHabits.forEach((h) => lines.push(`- ${h}`));
        lines.push("");
      }
      if (summary.touchedNotes.length > 0) {
        lines.push("## Notes Touched");
        summary.touchedNotes.slice(0, 10).forEach((n) => lines.push(`- ${n.title || "Untitled note"}`));
      }

      const content = lines.join("\n").trim();
      const allNotes = await db.notes.toArray();
      const existing = allNotes.find((n) => !n.deletedAt && n.title === title);
      if (existing) {
        await notesRepo.update(existing.id, { content });
      } else {
        await notesRepo.add({ title, content, tags: ["study-log"], folderId: null });
      }
      strobiSay(`Saved "${title}" to Notes`, "tip");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={studyLogOpen} onClose={() => set({ studyLogOpen: false })} title={`Today's Study Log · ${today}`} wide>
      {!summary ? (
        <p className="text-sm text-muted">Gathering today&apos;s activity…</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-soft p-3">
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-muted">
                <Clock size={14} /> Focus
              </p>
              <p className="num text-xl font-black">{summary.totalMins} min</p>
            </div>
            <div className="rounded-2xl bg-soft p-3">
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-muted">
                <CheckCircle size={14} /> Quests
              </p>
              <p className="num text-xl font-black">{summary.doneTasks.length}</p>
            </div>
            <div className="rounded-2xl bg-soft p-3">
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-muted">
                <Flame size={14} /> Habits
              </p>
              <p className="num text-xl font-black">{summary.doneHabits.length}</p>
            </div>
          </div>

          <div className="scroll-thin max-h-[46vh] space-y-3 overflow-y-auto pr-1">
            {summary.activeLogs.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-bold text-muted">Focus sessions</p>
                <ul className="space-y-1">
                  {summary.activeLogs.map((l) => (
                    <li key={l.id} className="rounded-xl bg-soft/70 px-3 py-1.5 text-sm">
                      <span className="num font-bold">{l.minutes}m</span> · {l.subject || l.slot || "Focus"}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary.doneTasks.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-bold text-muted">Completed quests</p>
                <ul className="space-y-1">
                  {summary.doneTasks.map((t) => (
                    <li key={t.id} className="rounded-xl bg-soft/70 px-3 py-1.5 text-sm">
                      {t.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary.doneHabits.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-bold text-muted">Checked habits</p>
                <div className="flex flex-wrap gap-1.5">
                  {summary.doneHabits.map((h, i) => (
                    <span key={`${h}-${i}`} className="chip text-[13px]">{h}</span>
                  ))}
                </div>
              </div>
            )}

            {summary.touchedNotes.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-bold text-muted">Notes edited today</p>
                <div className="flex flex-wrap gap-1.5">
                  {summary.touchedNotes.slice(0, 8).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => set({ studyLogOpen: false, peek: { kind: "note", id: n.id } })}
                      className="chip !min-h-9 text-[13px] font-bold hover:border-border-strong"
                    >
                      <FileText size={14} /> {n.title || "Untitled note"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {summary.totalMins === 0 &&
              summary.doneTasks.length === 0 &&
              summary.doneHabits.length === 0 &&
              summary.touchedNotes.length === 0 && (
                <p className="rounded-2xl bg-soft p-4 text-sm text-muted">
                  No activity logged yet today. Start a Focus sprint, check a habit, or edit a note to populate your daily log.
                </p>
              )}
          </div>

          <div className="flex justify-end border-t border-line/20 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveAsNote()}
              className="btn btn-sm btn-lime !min-h-[44px] sm:!min-h-9"
            >
              <FloppyDisk size={15} /> {saving ? "Saving…" : "Save to Today's Note"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
