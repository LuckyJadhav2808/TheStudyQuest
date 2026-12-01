"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { motion } from "motion/react";
import { ArrowUpRight, ArrowsClockwise, Cards, Check, Eye, Gift, Headphones, Lightning, Pause, Play, Plus } from "@phosphor-icons/react";
import { differenceInCalendarDays, parseISO, subDays, format } from "date-fns";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CurvedCorner } from "@/components/shapes";
import { BentoCard } from "@/components/shell/BentoCard";
import { useUI } from "@/components/shell/ui-store";
import { DeferredMount } from "@/components/ui/DeferredMount";
import { HeroCard } from "@/components/ui/design-primitives";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Empty, IconBadge, ProgressBar, Segmented } from "@/components/ui/misc";
import { DateBadge, TickBarProgress } from "@/components/ui/StudyVisuals";
import { Illustration } from "@/components/illustrations/Illustration";
import { NowPlaying } from "@/components/kokonutui/liquid-glass-card";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { db } from "@/core/db";
import { emit } from "@/core/events";
import { buffsRepo, examsRepo, flashcardsRepo, habitsRepo, notesRepo, tasksRepo, timetableRepo } from "@/core/repos";
import { updateSettings, useGame, useSettings } from "@/core/settings";
import { levelProgress } from "@/core/gamification";
import { strobiSay } from "@/features/strobi/toast";
import { useRows } from "@/features/shared/hooks";
import { RadialTimer } from "@/features/timer/RadialTimer";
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
      className={`inline-flex items-center gap-2 rounded-full border border-border-strong/30 bg-[var(--warning-tint)] px-3 py-1.5 text-left text-[var(--warning-text)] transition hover:brightness-95 disabled:opacity-60 ${
        ready ? "ring-2 ring-primary/80 animate-pulse" : ""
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
      className="flex items-center justify-between rounded-2xl border border-line bg-soft px-3 py-2 text-fg transition hover:bg-surface/15 shadow-xs shrink-0"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {next ? (
          <DateBadge date={next.e.date} />
        ) : (
          <Illustration name="calendar" tone="quests" className="w-7 h-6" />
        )}
        <span className="min-w-0 text-[13px] font-bold truncate">
          {next ? (
            <>
              <span className="num font-black" style={{ color }}><NumberFlow value={next.d} />d</span> to <span className="underline decoration-current/30">{next.e.title}</span>
            </>
          ) : (
            "No exam scheduled. Add one"
          )}
        </span>
      </div>
      <ArrowUpRight size={14} className="text-muted shrink-0 ml-1" />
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
            <Link href="/timer" aria-label="Open focus page" className="grid size-8 place-items-center rounded-full bg-surface-inverse text-on-inverse transition-transform duration-150 ease-out hover:scale-105">
              <ArrowUpRight size={16} weight="bold" />
            </Link>
          </CurvedCorner>
        </div>
      }
      className="h-full gap-2"
    >
      <div className="flex h-full w-full flex-col items-center justify-around gap-2 sm:flex-row sm:justify-evenly">
        {/* Left column inside hero: Ring + Start button directly under time */}
        <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 flex-1 w-full">
          <div
            style={{ containerType: "size" }}
            className="flex h-full min-h-[108px] max-h-[168px] w-full items-center justify-center"
          >
            <RadialTimer
              pct={t.pct}
              rem={t.rem}
              running={t.running}
              label={t.kind === "focus" ? "Focus" : t.kind === "short" ? "Break" : "Long break"}
            />
          </div>
          <button
            className="btn btn-lime px-6 py-1.5 text-sm font-bold shadow-sm transition-transform duration-150 ease-out hover:scale-105 active:scale-95 shrink-0"
            onClick={t.running ? t.pause : t.start}
          >
            {t.running ? <><Pause size={16} weight="fill" /> Pause</> : <><Play size={16} weight="fill" /> Start</>}
          </button>
        </div>

        {/* Right column inside hero: Presets + Chest + Exam + Goal */}
        <div className="flex flex-col items-center sm:items-end justify-center gap-2 shrink-0 min-w-0 max-w-[230px]">
          <div className="inline-flex rounded-full border border-border-strong bg-surface p-0.5 shadow-2xs">
            <button className={`rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 25 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(25, "focus")}>25m</button>
            <button className={`rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "focus" && t.mins.focus === 50 ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(50, "focus")}>50m</button>
            <button className={`rounded-full px-3 py-1 text-[13px] font-bold transition-colors duration-150 ${t.kind === "long" ? "bg-surface-inverse text-on-inverse" : "text-muted hover:text-fg"}`} onClick={() => preset(15, "long")}>15m</button>
          </div>

          {!hidden.includes("chest") && <ChestTile />}
          {!hidden.includes("exam") && <ExamTile />}
          <div className="w-full pt-0.5">
            <div className="flex items-center justify-between gap-2 text-[12px] font-bold mb-1">
              <span className="text-muted num"><NumberFlow value={todayMin} />/{s.focusGoalMin}m</span>
              <span className="num text-muted">{xpLeft} XP to Lv {lp.level + 1}</span>
            </div>
            <ProgressBar pct={s.focusGoalMin > 0 ? Math.min(1, todayMin / s.focusGoalMin) : 0} className="!h-1.5" />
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
            className="flex items-center gap-1.5 shrink-0"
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
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Quick quest… (Enter)"
              aria-label="Quick add quest"
              className="input !min-h-9 flex-1 text-base sm:text-[13px]"
            />
            <button
              type="submit"
              disabled={!quickTitle.trim()}
              className="btn btn-sm btn-lime !min-h-9 shrink-0 disabled:opacity-50"
              aria-label="Add quest"
            >
              <Plus size={14} weight="bold" />
            </button>
          </form>
        )}
        <ScrollArea className="flex-1 min-h-0 pr-1">
          <div ref={listRef} className="flex flex-col gap-2 pb-1">
            {tab === "active" ? (
              active.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-soft/65 p-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <StrobiFace mood="cheer" size={32} />
                    <div className="min-w-0">
                      <p className="font-display text-sm font-extrabold">Board is clear</p>
                      <p className="text-[13px] text-muted truncate">Type above or open Quests.</p>
                    </div>
                  </div>
                  <Link className="btn btn-lime btn-sm shrink-0" href="/tasks">Open quests</Link>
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
                      className="flex flex-col gap-2 rounded-[22px] border border-border-strong/40 p-3.5 text-left text-on-primary transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.98]"
                      style={{ background: CARD_FILL[t.priority] ?? "var(--domain-quests-fill)" }}
                      aria-label={`Complete ${t.title}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-extrabold leading-snug">{t.title}</p>
                          <p className="mt-0.5 truncate text-[13px] font-semibold opacity-75">
                            {t.status === "doing" ? "In progress" : t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                            {t.due ? ` · ${format(parseISO(t.due), "d MMM")}` : ` · ${Math.round(pct * 100)}%`}
                          </p>
                        </div>
                        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-black/25 bg-white/35">
                          <Check size={13} weight="bold" />
                        </span>
                      </div>
                      <ProgressBar pct={pct} variant="hatched" color="var(--on-primary)" className="!h-2 !border-black/20 !bg-black/15" />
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

const GHOST_BARS = [24, 48, 34, 62, 42, 54, 20];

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
  const data = raw.map((d, i) => ({
    ...d,
    displayMin: allEmpty ? GHOST_BARS[i] : d.min > 0 ? d.min : Math.max(4, Math.round(s.focusGoalMin * 0.04)),
  }));
  const maxDomain = Math.max(s.focusGoalMin, ...data.map((d) => d.displayMin));

  const todayMin = raw[6]?.min ?? 0;
  const yesterdayMin = raw[5]?.min ?? 0;
  const deltaMin = todayMin - yesterdayMin;
  const chartSummary = `7-day focus: ${raw.map((d) => `${d.day} ${d.min}m`).join(", ")}. Total ${(total / 60).toFixed(1)} hours.`;

  return (
    <BentoCard
      title="Study velocity"
      subtitle={allEmpty ? "Your week starts here" : `Goal ${s.focusGoalMin}m / day`}
      action={
        <div className="flex items-center gap-2">
          {!allEmpty && (
            <span className="hidden sm:inline-flex rounded-full bg-soft px-2.5 py-0.5 text-[13px] font-bold num text-fg">
              {deltaMin >= 0 ? `+${deltaMin}m` : `${deltaMin}m`} vs yest
            </span>
          )}
          <TickBarProgress pct={s.focusGoalMin > 0 ? todayMin / s.focusGoalMin : 0} ticks={10} className="w-20" />
          <span className="font-display num text-base sm:text-lg font-bold text-[var(--domain-stats-fill)]">{(total / 60).toFixed(1)}h</span>
        </div>
      }
      className="h-full gap-0.5 surface-inverse relative"
    >
      {allEmpty && (
        <div className="pointer-events-none absolute inset-x-4 bottom-8 z-10 flex items-center justify-between" aria-hidden>
          <span className="rounded-full bg-surface/85 px-2.5 py-0.5 text-xs font-semibold text-fg shadow-2xs">
            Your week starts here
          </span>
          <StrobiFace mood="idle" size={28} />
        </div>
      )}
      <div role="img" aria-label={chartSummary} className="h-full min-h-0 w-full flex-1 pt-0.5">
        <DeferredMount className="h-full min-h-0 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 4, left: 4, bottom: 4 }}>
              <defs>
                <pattern id="sq-vel-hatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                  <rect width="6" height="6" fill="var(--primary)" />
                  <line x1="0" y1="0" x2="0" y2="6" stroke="var(--on-primary)" strokeWidth="2.5" strokeOpacity="0.35" />
                </pattern>
              </defs>
              <YAxis hide domain={[0, maxDomain]} />
              <XAxis
                dataKey="day"
                tickLine={false}
                axisLine={false}
                height={18}
                dy={2}
                tick={{ fontSize: 11, fill: "var(--muted)", fontWeight: 700 }}
              />
            <Tooltip
              cursor={false}
              formatter={(_v, _n, item) => [`${(item?.payload as { min: number })?.min ?? 0} min`, "Focus"]}
              contentStyle={{
                borderRadius: 12,
                border: "1.5px solid var(--border-strong)",
                background: "var(--surface)",
                color: "var(--fg)",
                fontSize: 12,
                padding: "4px 8px"
              }}
            />
            <ReferenceLine y={s.focusGoalMin} stroke="var(--domain-stats-fill)" strokeDasharray="3 3" />
            <Bar dataKey="displayMin" radius={[6, 6, 6, 6]}>
              {data.map((entry, idx) => (
                <Cell
                  key={idx}
                  fill={
                    allEmpty
                      ? "color-mix(in srgb, var(--fg) 14%, transparent)"
                      : entry.isToday
                      ? "url(#sq-vel-hatch)"
                      : "color-mix(in srgb, var(--fg) 22%, transparent)"
                  }
                  stroke={!allEmpty && entry.isToday ? "var(--primary)" : "transparent"}
                  strokeWidth={!allEmpty && entry.isToday ? 1.2 : 0}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </DeferredMount>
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
        className="h-full border-[1.5px] border-line !p-3.5"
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
    () => [...(allNotes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5),
    [allNotes]
  );
  const [offset, setOffset] = useState(0);
  const cards = useRows(flashcardsRepo) ?? [];
  const now = useSyncExternalStore(emptySubscribe, getClientNow, () => 0);
  const dueCount = now > 0 ? cards.filter((c) => c.due <= now).length : 0;

  const stacked = useMemo(() => {
    if (notes.length <= 1) return notes;
    const shift = offset % notes.length;
    return [...notes.slice(shift), ...notes.slice(0, shift)];
  }, [notes, offset]);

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
      className="h-full gap-1 overflow-hidden bg-[var(--domain-notes-tint)]"
    >
      {notes.length === 0 ? (
        <div className="flex h-full items-center justify-between gap-3 border-t border-line/30 pt-3">
          <div className="min-w-0">
            <p className="font-display text-sm font-extrabold">No notes yet</p>
            <p className="text-[13px] text-muted truncate">Quick markdown and KaTeX notes.</p>
          </div>
          <Link href="/notes" className="btn btn-lime btn-sm shrink-0">Write one</Link>
        </div>
      ) : (
        <div className="relative h-full min-h-[86px] w-full flex-1 pt-1">
          {stacked.slice(0, 3).map((n, i) => (
            <motion.div
              key={n.id}
              layout
              initial={false}
              animate={{
                top: i * 8,
                scale: 1 - i * 0.04,
                opacity: 1 - i * 0.22,
              }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              style={{ zIndex: 3 - i }}
              className="absolute inset-x-0 rounded-[16px] border border-line bg-surface p-2.5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <Link href={`/notes?id=${n.id}`} className="min-w-0 flex-1 group">
                  <p className="truncate text-[13px] font-bold text-fg group-hover:underline">{n.title || "Untitled"}</p>
                  <p className="line-clamp-1 text-[12px] text-muted">
                    {n.content.replace(/[#*>`-]/g, "").trim() || "Empty note"}
                  </p>
                </Link>
                {i === 0 && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => useUI.getState().set({ peek: { kind: "note", id: n.id } })}
                      aria-label="Peek note"
                      title="Peek note"
                      className="grid size-7 place-items-center rounded-full bg-soft text-muted hover:text-fg transition-colors"
                    >
                      <Eye size={14} weight="bold" />
                    </button>
                    {notes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setOffset((v) => v + 1)}
                        aria-label="Next note in deck"
                        title="Cycle note"
                        className="grid size-7 place-items-center rounded-full bg-soft text-muted hover:text-fg transition-colors"
                      >
                        <ArrowsClockwise size={14} weight="bold" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </BentoCard>
  );
}
