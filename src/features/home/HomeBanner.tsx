"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { CalendarBlank, CheckSquare, GraduationCap } from "@phosphor-icons/react";
import { db } from "@/core/db";
import { useSettings } from "@/core/settings";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { resolveTheme } from "@/lib/themeRipple";
import { todayKey } from "@/lib/utils";

type DayPhase = "morning" | "afternoon" | "evening" | "night";

interface SkySpec {
  greeting: string;
  gradient: string;
  titleClass: string;
  subClass: string;
  pillClass: string;
  badgeBg: string;
  celestial: "sun" | "sunset" | "moon";
  glowColor: string;
  cloudFill: string;
  showStars: boolean;
}

const emptySubscribe = () => () => {};

function getDayPhase(hour: number): DayPhase {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

const LIGHT_SKY: Record<DayPhase, SkySpec> = {
  morning: {
    greeting: "Good morning",
    gradient: "linear-gradient(125deg, #d7ecfb 0%, #eaf6fd 52%, #fef3c7 100%)",
    titleClass: "text-slate-900",
    subClass: "text-slate-700",
    pillClass: "border-sky-900/10 bg-white/80 text-slate-900 hover:bg-white",
    badgeBg: "bg-white/85 shadow-2xs",
    celestial: "sun",
    glowColor: "rgba(253, 224, 71, 0.35)",
    cloudFill: "rgba(255, 255, 255, 0.78)",
    showStars: false,
  },
  afternoon: {
    greeting: "Good afternoon",
    gradient: "linear-gradient(125deg, #bae6fd 0%, #dff2fe 52%, #f4f9fd 100%)",
    titleClass: "text-slate-900",
    subClass: "text-slate-700",
    pillClass: "border-sky-900/10 bg-white/80 text-slate-900 hover:bg-white",
    badgeBg: "bg-white/85 shadow-2xs",
    celestial: "sun",
    glowColor: "rgba(250, 204, 21, 0.32)",
    cloudFill: "rgba(255, 255, 255, 0.76)",
    showStars: false,
  },
  evening: {
    greeting: "Good evening",
    gradient: "linear-gradient(125deg, #fde68a 0%, #fed7aa 50%, #fce7f3 100%)",
    titleClass: "text-stone-900",
    subClass: "text-stone-700",
    pillClass: "border-stone-900/10 bg-white/75 text-stone-900 hover:bg-white/95",
    badgeBg: "bg-white/80 shadow-2xs",
    celestial: "sunset",
    glowColor: "rgba(251, 146, 60, 0.30)",
    cloudFill: "rgba(255, 247, 237, 0.72)",
    showStars: false,
  },
  night: {
    greeting: "Burning the midnight oil",
    gradient: "linear-gradient(125deg, #dbeafe 0%, #e0e7ff 52%, #ede9fe 100%)",
    titleClass: "text-slate-900",
    subClass: "text-slate-700",
    pillClass: "border-indigo-950/10 bg-white/80 text-slate-900 hover:bg-white",
    badgeBg: "bg-white/85 shadow-2xs",
    celestial: "moon",
    glowColor: "rgba(129, 140, 248, 0.24)",
    cloudFill: "rgba(255, 255, 255, 0.65)",
    showStars: true,
  },
};

const DARK_SKY: Record<DayPhase, SkySpec> = {
  morning: {
    greeting: "Good morning",
    gradient: "linear-gradient(125deg, #0f172a 0%, #172554 55%, #1e3a5f 100%)",
    titleClass: "text-slate-50",
    subClass: "text-slate-300",
    pillClass: "border-white/12 bg-white/8 text-slate-100 hover:bg-white/14",
    badgeBg: "bg-white/10",
    celestial: "sun",
    glowColor: "rgba(56, 189, 248, 0.20)",
    cloudFill: "rgba(148, 163, 184, 0.14)",
    showStars: true,
  },
  afternoon: {
    greeting: "Good afternoon",
    gradient: "linear-gradient(125deg, #0b162c 0%, #132544 55%, #1a365d 100%)",
    titleClass: "text-slate-50",
    subClass: "text-slate-300",
    pillClass: "border-white/12 bg-white/8 text-slate-100 hover:bg-white/14",
    badgeBg: "bg-white/10",
    celestial: "sun",
    glowColor: "rgba(59, 130, 246, 0.22)",
    cloudFill: "rgba(191, 219, 254, 0.12)",
    showStars: false,
  },
  evening: {
    greeting: "Good evening",
    gradient: "linear-gradient(125deg, #11132b 0%, #1e1b4b 55%, #2a245c 100%)",
    titleClass: "text-slate-50",
    subClass: "text-indigo-200",
    pillClass: "border-white/12 bg-white/8 text-slate-100 hover:bg-white/14",
    badgeBg: "bg-white/10",
    celestial: "sunset",
    glowColor: "rgba(129, 140, 248, 0.22)",
    cloudFill: "rgba(199, 210, 254, 0.12)",
    showStars: true,
  },
  night: {
    greeting: "Burning the midnight oil",
    gradient: "linear-gradient(125deg, #070b14 0%, #0d1526 55%, #132038 100%)",
    titleClass: "text-slate-50",
    subClass: "text-slate-300",
    pillClass: "border-white/12 bg-white/8 text-slate-100 hover:bg-white/14",
    badgeBg: "bg-white/10",
    celestial: "moon",
    glowColor: "rgba(96, 165, 250, 0.18)",
    cloudFill: "rgba(148, 163, 184, 0.10)",
    showStars: true,
  },
};

/**
 * Compact time-of-day dynamic sky/horizon banner for Home (inspired by STUDYMATE).
 * Adapts sky palette, clouds, stars, sun/moon, and greeting for morning, afternoon,
 * evening, and night across both Light and Obsidian Dark themes.
 */
export function HomeBanner({ subtitle }: { subtitle: string }) {
  const s = useSettings();
  const isDark = resolveTheme(s.theme) === "obsidian";
  const hour = useSyncExternalStore(emptySubscribe, () => new Date().getHours(), () => 12);
  const phase = getDayPhase(hour);
  const sky = isDark ? DARK_SKY[phase] : LIGHT_SKY[phase];
  const today = todayKey();

  const stats = useLiveQuery(async () => {
    const dayIdx = (new Date().getDay() + 6) % 7;
    const [tasks, classes, exams] = await Promise.all([
      db.tasks.toArray(),
      db.timetable.where("day").equals(dayIdx).toArray(),
      db.exams.toArray(),
    ]);
    const tasksDue = tasks.filter(
      (t) => !t.deletedAt && t.status !== "done" && (!t.due || t.due <= today)
    ).length;
    const classesToday = classes.filter((c) => !c.deletedAt).length;
    const examsUpcoming = exams.filter((e) => !e.deletedAt && e.date >= today).length;
    return { tasksDue, classesToday, examsUpcoming };
  }, [today], { tasksDue: 0, classesToday: 0, examsUpcoming: 0 });

  return (
    <section
      aria-label="Today overview"
      data-day-phase={phase}
      className="relative hidden sm:flex shrink-0 items-center justify-between gap-4 overflow-hidden rounded-[24px] border border-line px-5 py-3.5 shadow-2xs"
      style={{ backgroundImage: sky.gradient }}
    >
      {/* Concentric sky halo + layered clouds / stars + sun or cratered moon */}
      <svg
        aria-hidden
        viewBox="0 0 600 120"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <circle cx="520" cy="30" r="76" fill={sky.glowColor} opacity="0.45" />
        <circle cx="520" cy="30" r="46" fill={sky.glowColor} opacity="0.7" />
        {sky.celestial === "moon" ? (
          <g opacity={isDark ? 0.9 : 0.75}>
            <circle cx="520" cy="30" r="16" fill="#e2e8f0" />
            <circle cx="514" cy="25" r="3.5" fill="#94a3b8" />
            <circle cx="525" cy="35" r="2.5" fill="#94a3b8" />
            <circle cx="523" cy="23" r="1.8" fill="#cbd5e1" />
          </g>
        ) : (
          <circle
            cx="520"
            cy={sky.celestial === "sunset" ? 56 : 30}
            r="17"
            fill={sky.celestial === "sunset" ? "#fb923c" : "#facc15"}
            opacity={isDark ? 0.75 : 0.9}
          />
        )}
        {sky.showStars && (
          <g fill={isDark ? "#e0f2fe" : "#6366f1"} opacity={isDark ? 0.85 : 0.45}>
            <circle cx="88" cy="22" r="1.3" />
            <circle cx="195" cy="18" r="1" />
            <circle cx="315" cy="28" r="1.5" />
            <circle cx="430" cy="18" r="1.1" />
            <path d="M250,24 L252,29 L257,31 L252,33 L250,38 L248,33 L243,31 L248,29 Z" />
            <path d="M395,38 L396.5,42 L400.5,43.5 L396.5,45 L395,49 L393.5,45 L389.5,43.5 L393.5,42 Z" />
          </g>
        )}
        <path
          d="M30,120 C60,78 122,74 160,96 C198,58 268,64 298,98 C338,66 408,72 444,104 C480,78 538,84 580,120 Z"
          fill={sky.cloudFill}
        />
      </svg>

      {/* Left: Greeting + date */}
      <div className="relative z-10 flex min-w-0 items-center gap-3">
        <div className={`grid size-10 shrink-0 place-items-center rounded-full ${sky.badgeBg}`}>
          <StrobiFace mood={phase === "night" ? "sleepy" : "happy"} size={30} />
        </div>
        <div className="min-w-0">
          <p className={`font-display truncate text-lg font-extrabold leading-tight ${sky.titleClass}`}>
            {sky.greeting}, {s.name || "Scholar"}!
          </p>
          <p className={`truncate text-[13px] font-medium ${sky.subClass}`}>
            {subtitle}
          </p>
        </div>
      </div>

      {/* Right: 3 live clickable KPI pills */}
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        <Link
          href="/tasks"
          className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-[13px] font-bold backdrop-blur-xs transition-colors ${sky.pillClass}`}
        >
          <CheckSquare size={16} weight="duotone" className={isDark ? "text-sky-300" : "text-sky-700"} />
          <span className="num font-black">{stats.tasksDue}</span>
          <span className="font-semibold opacity-80">Quests due</span>
        </Link>
        <Link
          href="/timetable"
          className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-[13px] font-bold backdrop-blur-xs transition-colors ${sky.pillClass}`}
        >
          <CalendarBlank size={16} weight="duotone" className={isDark ? "text-teal-300" : "text-teal-700"} />
          <span className="num font-black">{stats.classesToday}</span>
          <span className="font-semibold opacity-80">Classes</span>
        </Link>
        <Link
          href="/exams"
          className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-[13px] font-bold backdrop-blur-xs transition-colors ${sky.pillClass}`}
        >
          <GraduationCap size={16} weight="duotone" className={isDark ? "text-violet-300" : "text-violet-700"} />
          <span className="num font-black">{stats.examsUpcoming}</span>
          <span className="font-semibold opacity-80">Exams</span>
        </Link>
      </div>
    </section>
  );
}
