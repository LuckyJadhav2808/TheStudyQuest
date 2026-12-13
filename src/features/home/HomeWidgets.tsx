"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { ArrowUpRight, Cards, CaretLeft, CaretRight, Check, Eye, Gift, Lightning, Pause, Play, Plus } from "@phosphor-icons/react";
import { differenceInCalendarDays, parseISO, subDays, format } from "date-fns";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CurvedCorner } from "@/components/shapes";
import { BentoCard } from "@/components/shell/BentoCard";
import { useUI } from "@/components/shell/ui-store";
import { HeroCard } from "@/components/ui/design-primitives";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Empty, IconBadge, ProgressBar, Segmented } from "@/components/ui/misc";
import { TickBarProgress } from "@/components/ui/StudyVisuals";
import { OrbitalChronoDial } from "./OrbitalChronoDial";
import { VelocitySparkCanvas } from "./VelocitySparkCanvas";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { db } from "@/core/db";
import { emit } from "@/core/events";
import { buffsRepo, habitsRepo, tasksRepo } from "@/core/repos";
import { updateSettings, useGame, useSettings } from "@/core/settings";
import { levelProgress } from "@/core/gamification";
import { strobiSay } from "@/features/strobi/toast";
import { useRows } from "@/features/shared/hooks";
import { useTimer } from "@/features/timer/useTimer";
import { HABIT_ICONS } from "@/features/habits/HabitsPage";
import { toggleHabit } from "@/features/habits/habitActions";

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
      className={`inline-flex min-h-9 sm:min-h-0 items-center gap-2 rounded-full border border-[var(--warning-text)]/30 bg-[color-mix(in_srgb,var(--warning-tint)_88%,var(--surface))] px-3 py-1.5 text-left text-[var(--warning-text)] shadow-2xs transition-[filter,transform] duration-150 hover:brightness-95 disabled:opacity-60 ${
        ready ? "ring-2 ring-primary/80" : ""
      }`}
      aria-label="Daily treasure chest"
    >
      <Gift size={18} weight="duotone" />
      <span className="text-xs font-bold">{ready ? "Open chest" : `Chest in ${hrs}h`}</span>
    </button>
  );
}

export function ExamTile() {
  const today = todayKey();
  const next = useLiveQuery(async () => {
    const upcoming = await db.exams.where("date").aboveOrEqual(today).toArray();
    return upcoming
      .filter((e) => !e.deletedAt)
      .map((e) => ({ e, d: differenceInCalendarDays(parseISO(e.date), new Date()) }))
      .filter((x) => x.d >= 0)
      .sort((a, b) => a.d - b.d)[0];
  }, [today], undefined);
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
  const dayIdx = (new Date().getDay() + 6) % 7;
  const classes = useLiveQuery(
    () => db.timetable.where("day").equals(dayIdx).filter((c) => !c.deletedAt).toArray(),
    [dayIdx],
    []
  );
  const exams = useLiveQuery(
    () => db.exams.where("date").aboveOrEqual(today).filter((e) => !e.deletedAt).toArray(),
    [today],
    []
  );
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

  const activeMins = t.kind === "focus" ? t.mins.focus : t.kind === "short" ? t.mins.short : t.mins.long;
  const xpReward = t.kind === "focus" ? Math.max(10, Math.round(activeMins * 2)) : 0;

  return (
    <HeroCard
      tint="focus"
      hardShadow
      title="Flow Station"
      subtitle={upNext ?? "Pick a block, press start. XP lands when it ends."}
      decorations={
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Studio Arcs: clean corner accents + concentric orbital arcs */}
          <div
            className="absolute -right-12 -top-12 size-64 rounded-full opacity-35"
            style={{ background: "radial-gradient(circle, var(--primary) 0%, transparent 68%)" }}
          />
          <div
            className="absolute -bottom-16 -left-10 size-56 rounded-full opacity-25"
            style={{ background: "radial-gradient(circle, var(--domain-stats-accent, #1FD6C1) 0%, transparent 68%)" }}
          />
          <div className="absolute -right-10 -top-10 size-44 rounded-full border border-fg/10" />
          <div className="absolute -right-16 -top-16 size-64 rounded-full border border-fg/10" />
          <div className="absolute -right-24 -top-24 size-88 rounded-full border border-dashed border-fg/10" />
        </div>
      }
      action={
        <div className="flex items-center gap-2 pr-14">
          {activeBuff && (
            <span className="chip !min-h-7 bg-primary text-on-primary text-[12px] font-bold">
              {activeBuff.kind === "xp" ? "1.5× XP" : activeBuff.kind === "coin" ? "1.5× Coins" : "Buff"}
            </span>
          )}
          <div className="hidden sm:inline-flex rounded-full border border-border-strong/40 bg-surface/85 p-0.5 text-[12px]">
            {(
              [
                ["focus", "Focus"],
                ["short", "Break"],
                ["long", "Long"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => t.setKind(k)}
                className={`rounded-full px-2.5 py-0.5 font-bold transition-colors duration-150 ${
                  t.kind === k ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <CurvedCorner>
            <Link href="/timer" aria-label="Open focus page" className="grid size-8 place-items-center rounded-full bg-surface-inverse text-on-inverse transition-[transform,filter] duration-150 ease-out hover:brightness-90 active:scale-95">
              <ArrowUpRight size={16} weight="bold" />
            </Link>
          </CurvedCorner>
        </div>
      }
      className="h-full gap-1.5"
    >
      <div className="flex h-full min-h-0 w-full flex-col justify-between gap-2">
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 sm:flex-row sm:justify-start sm:gap-6 px-1">
          {/* Left: Compact Orbital Chrono Dial */}
          <div className="flex items-center justify-center shrink-0">
            <OrbitalChronoDial
              pct={t.pct}
              rem={t.rem}
              running={t.running}
              isBreak={t.kind !== "focus"}
              label={t.kind === "focus" ? "Focus" : t.kind === "short" ? "Break" : "Long break"}
            />
          </div>

          {/* Right: Structured, left-aligned control stack */}
          <div className="flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-2 sm:items-start">
            {/* Primary transport */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                className="btn btn-lime !min-h-0 px-5 py-1.5 text-sm font-bold shadow-sm transition-[transform,filter] duration-150 ease-out hover:brightness-95 active:scale-95"
                onClick={t.running ? t.pause : t.start}
              >
                {t.running ? <><Pause size={15} weight="fill" /> Pause</> : <><Play size={15} weight="fill" /> {t.kind === "focus" ? "Start Focus" : "Start Break"}</>}
              </button>
              <button
                type="button"
                onClick={t.reset}
                className="rounded-full border border-border-strong/50 bg-surface/85 px-3.5 py-1.5 text-xs font-bold text-fg transition-colors hover:bg-surface"
              >
                Reset
              </button>
              {xpReward > 0 && (
                <span className="rounded-full bg-primary/90 px-2.5 py-1 text-[11px] font-extrabold text-on-primary">
                  +{xpReward} XP
                </span>
              )}
            </div>

            {/* Duration Presets */}
            <div className="inline-flex rounded-full border border-border-strong/40 bg-surface/85 p-0.5 shadow-2xs">
              <button className={`min-h-8 sm:min-h-0 rounded-full px-3 py-1 text-[12px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 25 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(25, "focus")}>25m</button>
              <button className={`min-h-8 sm:min-h-0 rounded-full px-3 py-1 text-[12px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 50 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(50, "focus")}>50m</button>
              <button className={`min-h-8 sm:min-h-0 rounded-full px-3 py-1 text-[12px] font-bold transition-colors duration-150 ${t.kind === "long" ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(15, "long")}>15m</button>
            </div>

            {/* Chest & Exam chips */}
            {(!hidden.includes("chest") || !hidden.includes("exam")) && (
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                {!hidden.includes("chest") && <ChestTile />}
                {!hidden.includes("exam") && <ExamTile />}
              </div>
            )}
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
                        <div className="flex items-center gap-2">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ background: CARD_FILL[t.priority] ?? "var(--domain-quests-fill)" }}
                          />
                          <p className="truncate text-[13px] font-bold text-fg leading-snug">{t.title}</p>
                        </div>
                        <p className="truncate pl-4 text-[11px] text-muted">
                          {t.status === "doing" ? "In progress" : t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                          {t.due ? ` · ${format(parseISO(t.due), "d MMM")}` : ` · ${Math.round(pct * 100)}%`}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {t.tags[0] && (
                          <span className="hidden sm:inline-flex rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold text-muted">
                            #{t.tags[0]}
                          </span>
                        )}
                        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-on-primary">
                          +{t.priority === "high" ? 35 : t.priority === "medium" ? 25 : 15} XP
                        </span>
                      </div>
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
  const [hoverIdx, setHoverIdx] = useState(-1);
  const d = new Date();
  d.setDate(d.getDate() - 7);
  const since = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const logs = useLiveQuery(() => db.studyLogs.where("date").aboveOrEqual(since).toArray(), [since], []);
  const s = useSettings();
  const raw = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const dt = subDays(new Date(), 6 - i);
      const k = todayKey(dt);
      const min = (logs ?? []).filter((l) => l.date === k && !l.deletedAt).reduce((a, l) => a + l.minutes, 0);
      return {
        day: format(dt, "EEE"),
        min,
        isToday: i === 6,
      };
    });
  }, [logs]);

  const total = raw.reduce((a, row) => a + row.min, 0);
  const allEmpty = total === 0;
  const todayMin = raw[6]?.min ?? 0;
  const hovered = hoverIdx >= 0 ? raw[hoverIdx] : null;
  const chartSummary = `7-day focus: ${raw.map((row) => `${row.day} ${row.min}m`).join(", ")}. Total ${(total / 60).toFixed(1)} hours.`;

  return (
    <BentoCard
      title="Study velocity"
      subtitle={
        hovered
          ? `${hovered.day} · ${hovered.min}m focused (goal ${s.focusGoalMin}m)`
          : allEmpty
            ? "No sessions yet · 7-day focus"
            : `Goal ${s.focusGoalMin}m/day · ${Math.round(total / 7)}m avg`
      }
      action={
        <div className="flex items-center gap-2 pr-14">
          <TickBarProgress pct={s.focusGoalMin > 0 ? todayMin / s.focusGoalMin : 0} ticks={8} className="w-16" />
          <span className="font-display num text-base sm:text-lg font-bold text-[var(--domain-stats-fill)]">{(total / 60).toFixed(1)}h</span>
        </div>
      }
      className="h-full gap-2"
    >
      <div className="flex-1 min-h-0 pt-1">
        <VelocitySparkCanvas
          days={raw}
          goalMin={s.focusGoalMin}
          hoverIdx={hoverIdx}
          onHoverIdx={setHoverIdx}
          ariaLabel={chartSummary}
        />
      </div>
    </BentoCard>
  );
}

export function NotesDeck({ onPicker }: { onPicker?: () => void }) {
  const notes = useLiveQuery(
    () => db.notes.orderBy("updatedAt").reverse().filter((n) => !n.deletedAt).limit(8).toArray(),
    [],
    []
  );
  const railRef = useRef<HTMLDivElement>(null);
  const now = useSyncExternalStore(emptySubscribe, getClientNow, () => 0);
  const dueCount = useLiveQuery(
    () => (now > 0 ? db.flashcards.where("due").belowOrEqual(now).filter((c) => !c.deletedAt).count() : Promise.resolve(0)),
    [now],
    0
  );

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
          {notes.map((n) => (
            <div
              key={n.id}
              className="flex min-w-[162px] max-w-[178px] shrink-0 snap-start flex-col justify-between rounded-[18px] border border-line bg-surface p-2.5 shadow-2xs transition-[transform,border-color] duration-150 hover:-translate-y-0.5 hover:border-border-strong motion-reduce:transform-none"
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
            </div>
          ))}
        </div>
      )}
    </BentoCard>
  );
}
