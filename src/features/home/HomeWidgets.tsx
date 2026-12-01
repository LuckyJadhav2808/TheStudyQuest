"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { motion } from "motion/react";
import { ArrowUpRight, Cards, CaretLeft, CaretRight, Check, Eye, Gift, Headphones, Lightning, Pause, Play, Plus } from "@phosphor-icons/react";
import { differenceInCalendarDays, parseISO, subDays, format } from "date-fns";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CurvedCorner } from "@/components/shapes";
import { BentoCard } from "@/components/shell/BentoCard";
import { useUI } from "@/components/shell/ui-store";
import { HeroCard } from "@/components/ui/design-primitives";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Empty, IconBadge, ProgressBar, Segmented } from "@/components/ui/misc";
import { TickBarProgress } from "@/components/ui/StudyVisuals";
import { NowPlaying } from "@/components/kokonutui/liquid-glass-card";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { db } from "@/core/db";
import { emit } from "@/core/events";
import { buffsRepo, examsRepo, flashcardsRepo, habitsRepo, notesRepo, tasksRepo, timetableRepo } from "@/core/repos";
import { updateSettings, useGame, useSettings } from "@/core/settings";
import { levelProgress } from "@/core/gamification";
import { strobiSay } from "@/features/strobi/toast";
import { useRows } from "@/features/shared/hooks";
import { HourglassTimer } from "@/features/timer/HourglassTimer";
import { useTimer } from "@/features/timer/useTimer";
import { HABIT_ICONS } from "@/features/habits/HabitsPage";
import { toggleHabit } from "@/features/habits/habitActions";
import { CHANNELS, useAmbient } from "@/lib/ambient";
import { useYtMusic } from "@/lib/ytMusic";
import { todayKey } from "@/lib/utils";

const emptySubscribe = () => () => {};
let cachedClientNow = 0;
const getClientNow = () => (cachedClientNow ||= Date.now());

export function ChestTile() {
  const s = useSettings();
  const now = useSyncExternalStore(emptySubscribe, getClientNow, () => 0);
  const ready = now > 0 && now - s.lastChest > 24 * 3600 * 1000;
  const open = async () => {
    const coins = 20 + Math.floor(Math.random() * 41);
    await updateSettings({ lastChest: Date.now() });
    emit("chest.opened", { coins });
  };
  const hrs = Math.max(0, Math.ceil((24 * 3600 * 1000 - ((now || s.lastChest) - s.lastChest)) / 3600000));
  return (
    <button
      onClick={() => void open()}
      disabled={!ready}
      className={`inline-flex min-h-9 sm:min-h-0 items-center gap-2 rounded-full border border-[var(--warning-text)]/30 bg-[color-mix(in_srgb,var(--warning-tint)_88%,var(--surface))] px-3 py-1.5 text-left text-[var(--warning-text)] shadow-2xs transition hover:brightness-95 disabled:opacity-60 ${
        ready ? "ring-2 ring-primary/80 animate-pulse motion-reduce:animate-none" : ""
      }`}
      aria-label="Daily treasure chest"
    >
      <Gift size={18} weight="duotone" />
      <span className="text-xs font-bold">{ready ? "Open chest" : `Chest in ${hrs}h`}</span>
    </button>
  );
}

export function ExamTile() {
  const exams = useRows(examsRepo) ?? [];
  const next = exams
    .map((e) => ({ e, d: differenceInCalendarDays(parseISO(e.date), new Date()) }))
    .filter((x) => x.d >= 0)
    .sort((a, b) => a.d - b.d)[0];
  const color = !next ? "var(--muted)" : next.d > 30 ? "var(--domain-stats-fill)" : next.d >= 7 ? "var(--warning)" : "var(--danger)";

  return (
    <Link
      href="/exams"
      className="group inline-flex items-center gap-2 text-[13px] font-semibold text-muted hover:text-fg transition-colors min-w-0"
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">
        {next ? (
          <>
            Next exam: <span className="font-bold text-fg">{next.e.title}</span> in{" "}
            <span className="num font-black" style={{ color }}><NumberFlow value={next.d} />d</span>
          </>
        ) : (
          "No exam scheduled · Add one"
        )}
      </span>
      <ArrowUpRight size={13} className="shrink-0 opacity-60 group-hover:opacity-100" />
    </Link>
  );
}

export function FlowStation({ hidden }: { hidden: string[]; onPicker?: () => void }) {
  const t = useTimer();
  const g = useGame();
  const s = useSettings();
  const lp = levelProgress(g.xp);
  const xpLeft = Math.max(0, lp.need - lp.into);
  const today = todayKey();
  const logs = useLiveQuery(() => db.studyLogs.where("date").equals(today).toArray(), [today], []);
  const buffs = useRows(buffsRepo);
  const classes = useRows(timetableRepo);
  const exams = useRows(examsRepo);
  const nowMs = useSyncExternalStore(emptySubscribe, getClientNow, () => 0);
  const activeBuff = nowMs > 0 ? (buffs ?? []).find((b) => b.expiresAt > nowMs) : undefined;
  const upNext = useMemo(() => {
    const now = new Date();
    const dayIdx = (now.getDay() + 6) % 7;
    const hm = format(now, "HH:mm");
    const nextClass = (classes ?? [])
      .filter((c) => c.day === dayIdx && c.end > hm)
      .sort((a, b) => a.start.localeCompare(b.start))[0];
    if (nextClass) {
      return `${hm >= nextClass.start ? "Now" : "Next"}: ${nextClass.title} · ${nextClass.start}`;
    }
    const nextExam = (exams ?? [])
      .filter((e) => e.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (nextExam) {
      return `Exam: ${nextExam.title} · ${format(parseISO(nextExam.date), "d MMM")}`;
    }
    return null;
  }, [classes, exams, today]);
  const todayMin = (logs ?? []).filter((l) => !l.deletedAt).reduce((a, l) => a + l.minutes, 0);
  const preset = (mins: number, kind: "focus" | "long") => {
    t.setKind(kind);
    t.setMins(kind, mins);
  };

  const hour = new Date().getHours();
  const timeGlow =
    hour < 12
      ? "radial-gradient(circle at 18% 15%, var(--domain-focus-tint), transparent 58%)"
      : hour < 17
      ? "radial-gradient(circle at 18% 15%, var(--domain-quests-tint), transparent 58%)"
      : "radial-gradient(circle at 18% 15%, var(--domain-notes-tint), transparent 58%)";

  return (
    <HeroCard
      tint="focus"
      hardShadow
      title="Flow Station"
      subtitle={upNext ?? "Pick a block, press start. XP lands when it ends."}
      decorations={
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{ backgroundImage: timeGlow }}
        />
      }
      action={
        <div className="flex items-center gap-2">
          {activeBuff && (
            <span className="chip !min-h-7 bg-primary text-on-primary text-[13px] font-bold">
              {activeBuff.kind === "xp" ? "1.5× XP active" : activeBuff.kind === "coin" ? "1.5× Coins active" : "Buff active"}
            </span>
          )}
          <CurvedCorner>
            <Link href="/timer" aria-label="Open focus page" className="grid size-8 place-items-center rounded-full bg-surface-inverse text-on-inverse transition-[transform,filter] duration-150 ease-out hover:brightness-90 active:scale-95">
              <ArrowUpRight size={16} weight="bold" />
            </Link>
          </CurvedCorner>
        </div>
      }
      className="h-full gap-1.5"
    >
      <div className="flex h-full min-h-0 w-full flex-col justify-between gap-1.5">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-around gap-2 sm:flex-row sm:justify-evenly">
          {/* Left: Animated Hourglass + Start button */}
          <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 flex-1 w-full">
            <HourglassTimer
              pct={t.pct}
              rem={t.rem}
              running={t.running}
              label={t.kind === "focus" ? "Focus" : t.kind === "short" ? "Break" : "Long break"}
            />
            <button
              className="btn btn-lime px-6 py-1.5 text-sm font-bold shadow-sm transition-[transform,filter] duration-150 ease-out hover:brightness-95 active:scale-95 shrink-0"
              onClick={t.running ? t.pause : t.start}
            >
              {t.running ? <><Pause size={16} weight="fill" /> Pause</> : <><Play size={16} weight="fill" /> Start</>}
            </button>
          </div>

          {/* Right: Clean duration switcher + Chest + Next exam link */}
          <div className="flex w-full max-w-[280px] flex-col items-center justify-center gap-2 shrink-0 min-w-0 sm:w-auto sm:max-w-[230px] sm:items-end">
            <div className="inline-flex rounded-full border border-border-strong/50 bg-surface/85 p-0.5 shadow-2xs">
              <button className={`min-h-9 sm:min-h-0 rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 25 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(25, "focus")}>25m</button>
              <button className={`min-h-9 sm:min-h-0 rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 50 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(50, "focus")}>50m</button>
              <button className={`min-h-9 sm:min-h-0 rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "long" ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(15, "long")}>15m</button>
            </div>
            {!hidden.includes("chest") && <ChestTile />}
            {!hidden.includes("exam") && <ExamTile />}
          </div>
        </div>

        {/* Bottom: Full-width daily focus track (mirrors NowPlaying bottom seek bar) */}
        <div className="shrink-0 pt-1.5 border-t border-line/20">
          <ProgressBar pct={s.focusGoalMin > 0 ? Math.min(1, todayMin / s.focusGoalMin) : 0} className="!h-1.5" />
          <div className="mt-1 flex items-center justify-between text-[12px] font-medium text-muted tabular-nums">
            <span><NumberFlow value={todayMin} />m / {s.focusGoalMin}m goal</span>
            <span>{xpLeft} XP to Lv {lp.level + 1}</span>
          </div>
        </div>
      </div>
    </HeroCard>
  );
}

export function QuestsCard() {
  const tasks = useRows(tasksRepo);
  const habits = useRows(habitsRepo) ?? [];
  const logs = useLiveQuery(() => db.habitLogs.toArray(), [], []);
  const [tab, setTab] = useState<"active" | "daily">("active");
  const [quickTitle, setQuickTitle] = useState("");
  const quickInputRef = useRef<HTMLInputElement>(null);
  const [listRef] = useAutoAnimate<HTMLDivElement>();
  const today = todayKey();
  const active = useMemo(
    () => (tasks ?? []).filter((t) => t.status !== "done").sort((a, b) => a.order - b.order),
    [tasks]
  );

  const CARD_FILL: Record<string, string> = {
    urgent: "var(--domain-quests-fill)",
    high: "var(--domain-quests-fill)",
    medium: "var(--domain-notes-fill)",
    low: "var(--domain-stats-fill)",
  };

  return (
    <BentoCard
      title={`Quests (${active.length})`}
      action={<Segmented value={tab} onChange={setTab} options={[{ value: "active", label: "Active" }, { value: "daily", label: "Daily" }]} />}
      className="h-full gap-2"
    >
      <div className="flex h-full min-h-0 flex-1 flex-col gap-2">
        {tab === "active" && (
          <form
            className="flex items-center gap-2 rounded-lg border-b border-line/30 px-1.5 pb-1.5 shrink-0 transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-focus/40"
            onSubmit={async (e) => {
              e.preventDefault();
              const title = quickTitle.trim();
              if (!title) return;
              setQuickTitle("");
              await tasksRepo.add({
                title,
                status: "todo",
                priority: "medium",
                tags: [],
                subtasks: [],
                order: active.length,
              });
            }}
          >
            <Plus size={14} weight="bold" className="text-muted shrink-0" />
            <input
              ref={quickInputRef}
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Add a quick quest… (Press Enter)"
              aria-label="Quick add quest"
              className="min-w-0 flex-1 bg-transparent py-1 text-base sm:text-[13px] text-fg placeholder:text-muted focus:outline-none"
            />
            {quickTitle.trim() && (
              <button type="submit" className="chip !min-h-7 bg-primary text-on-primary text-[12px] font-bold">
                Add
              </button>
            )}
          </form>
        )}
        <ScrollArea className="flex-1 min-h-0 pr-1">
          <div ref={listRef} className="flex flex-col divide-y divide-line/20 pb-1">
            {tab === "active" ? (
              active.length === 0 ? (
                <div className="flex items-center justify-between gap-3 py-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <StrobiFace mood="cheer" size={32} />
                    <div className="min-w-0">
                      <p className="font-display text-sm font-extrabold">Board is clear</p>
                      <p className="text-[13px] text-muted truncate">Capture a quick quest above or open Quests.</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => quickInputRef.current?.focus()}
                    className="btn btn-lime btn-sm shrink-0"
                  >
                    Add one
                  </button>
                </div>
              ) : (
                active.map((t) => {
                  const doneSubs = t.subtasks.filter((s) => s.done).length;
                  const pct = t.subtasks.length > 0 ? doneSubs / t.subtasks.length : t.status === "doing" ? 0.55 : 0.2;
                  return (
                    <button
                      key={t.id}
                      onClick={() => {
                        const prevStatus = t.status;
                        void tasksRepo
                          .update(t.id, { status: "done", completedAt: Date.now() })
                          .then(() => {
                            emit("task.completed", { priority: t.priority, title: t.title });
                            strobiSay(`Completed "${t.title}"`, "undo", {
                              duration: 6000,
                              action: {
                                label: "Undo",
                                onClick: () =>
                                  void tasksRepo.update(t.id, { status: prevStatus, completedAt: undefined }),
                              },
                            });
                          });
                      }}
                      className="group flex items-center gap-3 py-2.5 px-1 text-left transition-colors hover:bg-soft/40 rounded-xl"
                      aria-label={`Complete ${t.title}`}
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line/60 bg-surface group-hover:border-primary group-hover:bg-primary/15 transition-colors">
                        <Check size={12} weight="bold" className="opacity-0 group-hover:opacity-100 text-primary-text transition-opacity" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-bold text-fg leading-snug">{t.title}</p>
                        <p className="truncate text-[12px] text-muted">
                          {t.status === "doing" ? "In progress" : t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                          {t.due ? ` · ${format(parseISO(t.due), "d MMM")}` : ` · ${Math.round(pct * 100)}%`}
                        </p>
                      </div>
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ background: CARD_FILL[t.priority] ?? "var(--domain-quests-fill)" }}
                      />
                    </button>
                  );
                })
              )
            ) : habits.length === 0 ? (
              <Empty
                title="No daily habits"
                hint="Habits show up here for one-tap check-ins."
                action={<Link className="btn btn-lime btn-sm" href="/habits">Add habit</Link>}
              />
            ) : (
              habits.map((h) => {
                const on = logs.some((l) => l.habitId === h.id && l.date === today);
                const Ic = HABIT_ICONS[h.icon] ?? Lightning;
                return (
                  <button
                    key={h.id}
                    aria-pressed={on}
                    onClick={() => void toggleHabit(h.id, h.name)}
                    className="flex min-h-12 items-center gap-2.5 rounded-[20px] border border-black/20 p-2.5 text-left text-on-primary transition hover:-translate-y-0.5"
                    style={{ background: h.color }}
                  >
                    <IconBadge color="rgba(255,255,255,0.55)" className="!size-8 !rounded-xl">
                      <Ic size={16} weight="duotone" />
                    </IconBadge>
                    <span className={`flex-1 truncate text-xs sm:text-sm font-extrabold ${on ? "line-through opacity-60" : ""}`}>{h.name}</span>
                    <span className={`grid size-6 place-items-center rounded-full border-[1.5px] border-black/50 ${on ? "bg-black text-white" : "bg-white/40"}`}>
                      {on && <Check size={12} weight="bold" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </ScrollArea>
      </div>
    </BentoCard>
  );
}

export function VelocityCard() {
  const logs = useLiveQuery(() => db.studyLogs.toArray(), [], []);
  const s = useSettings();
  const raw = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const d = subDays(new Date(), 6 - i);
      const k = todayKey(d);
      const min = (logs ?? []).filter((l) => l.date === k && !l.deletedAt).reduce((a, l) => a + l.minutes, 0);
      return {
        day: format(d, "EEE"),
        min,
        isToday: i === 6,
      };
    });
  }, [logs]);

  const total = raw.reduce((a, d) => a + d.min, 0);
  const allEmpty = total === 0;
  const maxMin = Math.max(s.focusGoalMin, ...raw.map((d) => d.min), 1);
  const todayMin = raw[6]?.min ?? 0;
  const chartSummary = `7-day focus: ${raw.map((d) => `${d.day} ${d.min}m`).join(", ")}. Total ${(total / 60).toFixed(1)} hours.`;

  return (
    <BentoCard
      title="Study velocity"
      subtitle={allEmpty ? "No sessions yet · 7-day focus" : `Goal ${s.focusGoalMin}m / day`}
      action={
        <div className="flex items-center gap-2">
          <TickBarProgress pct={s.focusGoalMin > 0 ? todayMin / s.focusGoalMin : 0} ticks={8} className="w-16" />
          <span className="font-display num text-base sm:text-lg font-bold text-[var(--domain-stats-fill)]">{(total / 60).toFixed(1)}h</span>
        </div>
      }
      className="h-full gap-2"
    >
      <div role="img" aria-label={chartSummary} className="grid flex-1 min-h-0 grid-cols-7 items-end gap-2 pt-1">
        {raw.map((d) => {
          const pct = allEmpty ? 12 : Math.max(10, Math.min(100, Math.round((d.min / maxMin) * 100)));
          const barColor = allEmpty
            ? "color-mix(in srgb, var(--fg) 14%, transparent)"
            : d.isToday
              ? "var(--primary)"
              : d.min > 0
                ? "var(--domain-stats-fill)"
                : "color-mix(in srgb, var(--fg) 14%, transparent)";
          return (
            <div key={d.day} title={`${d.day}: ${d.min} min`} className="flex h-full flex-col items-center justify-end gap-1.5">
              <div className="relative flex w-full flex-1 items-end overflow-hidden rounded-full bg-soft/80 p-0.5">
                <div
                  className="w-full rounded-full transition-[height,background-color] duration-300"
                  style={{ height: `${pct}%`, background: barColor }}
                />
              </div>
              <span className={`text-[11px] font-bold ${d.isToday ? "text-fg" : "text-muted"}`}>{d.day}</span>
            </div>
          );
        })}
      </div>
    </BentoCard>
  );
}

function parseDurationSec(raw: string | number | undefined): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parts = raw.split(":").map(Number);
    if (parts.every(Number.isFinite)) {
      return parts.reduce((acc, v) => acc * 60 + v, 0) || 210;
    }
  }
  return 210;
}

export function LoFiCard() {
  const { vols, preset, stopAll } = useAmbient();
  const yt = useYtMusic();

  const ambientPlaying = CHANNELS.some((c) => vols[c.id] > 0);
  const playing = ambientPlaying || yt.playing;
  const activeIdx = Math.max(0, yt.tracks.findIndex((t) => t.id === yt.activeId));

  const tracks = useMemo(
    () =>
      yt.tracks.length > 0
        ? yt.tracks.map((t, i) => ({
            title: t.title,
            artist: t.artist || "StudyQuest Radio",
            duration: parseDurationSec(t.duration),
            artwork: i % 3,
          }))
        : [
            { title: "Rain & Cafe", artist: "Ambient Mix", duration: 240, artwork: 0 },
            { title: "Forest Focus", artist: "Ambient Mix", duration: 240, artwork: 1 },
            { title: "Ocean Waves", artist: "Ambient Mix", duration: 240, artwork: 2 },
          ],
    [yt.tracks]
  );

  const handlePlayingChange = (next: boolean) => {
    if (next) {
      if (yt.tracks.length > 0 && !yt.playing) yt.toggle();
      else if (!ambientPlaying) preset({ rain: 0.5, cafe: 0.3 });
    } else {
      if (yt.playing) yt.pause();
      if (ambientPlaying) stopAll();
    }
  };

  const handleTrackChange = (idx: number) => {
    const t = yt.tracks[idx];
    if (t) {
      yt.play(t.id);
    } else if (idx === 0) {
      preset({ rain: 0.5, cafe: 0.3 });
    } else if (idx === 1) {
      preset({ forest: 0.6, wind: 0.25 });
    } else {
      preset({ ocean: 0.6 });
    }
  };

  return (
    <div className="relative h-full">
      <NowPlaying
        tracks={tracks}
        defaultTrack={activeIdx}
        autoPlay={false}
        compact
        controlledPlaying={playing}
        accent="var(--primary)"
        glassEffect
        onPlayingChange={handlePlayingChange}
        onTrackChange={handleTrackChange}
        className="h-full border-[1.5px] border-line !rounded-[28px] !p-3.5"
      />
      <button
        type="button"
        className={`chip absolute right-3 top-3 z-20 !min-h-[34px] !px-2.5 text-[12px] ${yt.playing ? "bg-primary text-on-primary font-bold" : ""}`}
        aria-pressed={yt.playing}
        disabled={yt.tracks.length === 0}
        onClick={yt.toggle}
      >
        <Headphones size={13} weight="bold" />
        YT{yt.playing ? " on" : ""}
      </button>
    </div>
  );
}

export function NotesDeck({ onPicker }: { onPicker?: () => void }) {
  const allNotes = useRows(notesRepo);
  const notes = useMemo(
    () => [...(allNotes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10),
    [allNotes]
  );
  const railRef = useRef<HTMLDivElement>(null);
  const cards = useRows(flashcardsRepo) ?? [];
  const now = useSyncExternalStore(emptySubscribe, getClientNow, () => 0);
  const dueCount = now > 0 ? cards.filter((c) => c.due <= now).length : 0;

  const scrollBy = (dir: -1 | 1) => {
    railRef.current?.scrollBy({ left: dir * 185, behavior: "smooth" });
  };

  return (
    <BentoCard
      title="Notes deck"
      action={
        <div className="flex items-center gap-1.5">
          {dueCount > 0 && (
            <Link
              href="/notes"
              className="chip !min-h-7 bg-primary text-on-primary text-[12px] font-extrabold inline-flex items-center gap-1"
              title="Due flashcards"
            >
              <Cards size={12} weight="duotone" /> <NumberFlow value={dueCount} /> due
            </Link>
          )}
          {notes.length > 2 && (
            <div className="hidden sm:inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => scrollBy(-1)}
                aria-label="Scroll notes left"
                className="grid size-7 place-items-center rounded-full bg-surface/80 text-muted hover:text-fg transition-colors"
              >
                <CaretLeft size={13} weight="bold" />
              </button>
              <button
                type="button"
                onClick={() => scrollBy(1)}
                aria-label="Scroll notes right"
                className="grid size-7 place-items-center rounded-full bg-surface/80 text-muted hover:text-fg transition-colors"
              >
                <CaretRight size={13} weight="bold" />
              </button>
            </div>
          )}
          {onPicker && (
            <button
              onClick={onPicker}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-line/60 px-2.5 py-1 text-[12px] font-bold text-muted hover:border-ink hover:text-fg transition"
              aria-label="Add widget"
            >
              <Plus size={12} weight="bold" /> Add widget
            </button>
          )}
          <Link href="/notes" className="btn btn-sm text-[12px]">All notes</Link>
        </div>
      }
      className="h-full gap-1.5 overflow-hidden bg-[var(--domain-notes-tint)]"
    >
      {notes.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left sm:border-t sm:border-line/30 sm:pt-3">
          <div className="grid size-12 place-items-center rounded-2xl bg-surface/80 text-fg shadow-2xs sm:hidden">
            <Cards size={24} weight="duotone" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-base sm:text-sm font-extrabold">No notes yet</p>
            <p className="text-[13px] text-muted truncate">Quick markdown and KaTeX notes.</p>
          </div>
          <Link href="/notes" className="btn btn-lime btn-sm shrink-0">Write one</Link>
        </div>
      ) : (
        <div
          ref={railRef}
          className="flex flex-1 min-h-0 items-stretch gap-2.5 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1"
          aria-label="Recent notes carousel"
        >
          {notes.map((n, idx) => (
            <motion.div
              key={n.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.2) }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              className="flex min-w-[162px] max-w-[178px] shrink-0 snap-start flex-col justify-between rounded-[18px] border border-line bg-surface p-2.5 shadow-2xs transition-colors hover:border-border-strong"
            >
              <div className="flex items-start justify-between gap-1.5">
                <Link href={`/notes?id=${n.id}`} className="min-w-0 flex-1 group">
                  <p className="truncate text-[13px] font-bold text-fg group-hover:underline">{n.title || "Untitled"}</p>
                </Link>
                <button
                  type="button"
                  onClick={() => useUI.getState().set({ peek: { kind: "note", id: n.id } })}
                  aria-label={`Peek ${n.title || "note"}`}
                  title="Peek note"
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-muted hover:text-fg transition-colors"
                >
                  <Eye size={13} weight="bold" />
                </button>
              </div>
              <Link href={`/notes?id=${n.id}`} className="mt-1 flex-1 min-h-0">
                <p className="line-clamp-2 text-[12px] leading-snug text-muted">
                  {n.content.replace(/[#*>`-]/g, "").trim() || "Empty note"}
                </p>
              </Link>
              {n.tags[0] && (
                <span className="mt-1 self-start rounded-full bg-soft px-2 py-0.5 text-[11px] font-semibold text-muted">
                  #{n.tags[0]}
                </span>
              )}
            </motion.div>
          ))}
        </div>
      )}
    </BentoCard>
  );
}
