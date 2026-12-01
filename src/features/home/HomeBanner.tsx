"use client";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { CalendarBlank, CheckSquare, GraduationCap } from "@phosphor-icons/react";
import { db } from "@/core/db";
import { useSettings } from "@/core/settings";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { resolveTheme } from "@/lib/themeRipple";
import { todayKey } from "@/lib/utils";

/**
 * Compact scenic sky/horizon banner for Home (inspired by STUDYMATE).
 * Light mode shows a daylight sky with soft SVG clouds; Obsidian dark mode
 * shows a midnight cobalt horizon with subtle stars.
 */
export function HomeBanner({ subtitle }: { subtitle: string }) {
  const s = useSettings();
  const isDark = resolveTheme(s.theme) === "obsidian";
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

  const pillClass = isDark
    ? "inline-flex items-center gap-2 rounded-2xl border border-white/12 bg-white/8 px-3 py-1.5 text-[13px] font-bold text-slate-100 backdrop-blur-xs transition-colors hover:bg-white/14"
    : "inline-flex items-center gap-2 rounded-2xl border border-sky-900/10 bg-white/75 px-3 py-1.5 text-[13px] font-bold text-slate-900 backdrop-blur-xs transition-colors hover:bg-white/95";

  return (
    <section
      aria-label="Today overview"
      className="relative hidden sm:flex shrink-0 items-center justify-between gap-4 overflow-hidden rounded-[24px] border border-line px-5 py-3 shadow-2xs"
      style={{
        backgroundImage: isDark
          ? "linear-gradient(125deg, #0b162c 0%, #132544 55%, #173056 100%)"
          : "linear-gradient(125deg, #cde9fb 0%, #e4f3fc 52%, #f4f9fd 100%)",
      }}
    >
      {/* Decorative sky clouds (light) or subtle starlight (dark) */}
      {isDark ? (
        <svg
          aria-hidden
          viewBox="0 0 600 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        >
          <circle cx="84" cy="24" r="1.4" fill="#bfdbfe" />
          <circle cx="195" cy="18" r="1" fill="#e0f2fe" />
          <circle cx="320" cy="30" r="1.6" fill="#93c5fd" />
          <circle cx="445" cy="20" r="1.2" fill="#e0f2fe" />
          <circle cx="540" cy="36" r="1.5" fill="#bfdbfe" />
          <ellipse cx="480" cy="115" rx="190" ry="45" fill="rgba(56, 189, 248, 0.14)" />
        </svg>
      ) : (
        <svg
          aria-hidden
          viewBox="0 0 600 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-80"
        >
          <path
            d="M40,120 C65,78 125,74 160,96 C195,58 265,64 295,98 C335,66 405,72 440,104 C475,78 535,84 575,120 Z"
            fill="rgba(255, 255, 255, 0.72)"
          />
          <circle cx="520" cy="26" r="22" fill="rgba(253, 224, 71, 0.35)" />
        </svg>
      )}

      {/* Left: Greeting + date */}
      <div className="relative z-10 flex min-w-0 items-center gap-3">
        <div
          className={`grid size-10 shrink-0 place-items-center rounded-full ${
            isDark ? "bg-white/10" : "bg-white/80 shadow-2xs"
          }`}
        >
          <StrobiFace mood="happy" size={30} />
        </div>
        <div className="min-w-0">
          <p
            className={`font-display truncate text-lg font-extrabold leading-tight ${
              isDark ? "text-slate-50" : "text-slate-900"
            }`}
          >
            Hi, {s.name || "Scholar"}!
          </p>
          <p
            className={`truncate text-[13px] font-medium ${
              isDark ? "text-slate-300" : "text-slate-700"
            }`}
          >
            {subtitle}
          </p>
        </div>
      </div>

      {/* Right: 3 live clickable KPI pills */}
      <div className="relative z-10 flex shrink-0 items-center gap-2">
        <Link href="/tasks" className={pillClass}>
          <CheckSquare size={16} weight="duotone" className={isDark ? "text-sky-300" : "text-sky-700"} />
          <span className="num font-black">{stats.tasksDue}</span>
          <span className="font-semibold opacity-80">Quests due</span>
        </Link>
        <Link href="/timetable" className={pillClass}>
          <CalendarBlank size={16} weight="duotone" className={isDark ? "text-teal-300" : "text-teal-700"} />
          <span className="num font-black">{stats.classesToday}</span>
          <span className="font-semibold opacity-80">Classes</span>
        </Link>
        <Link href="/exams" className={pillClass}>
          <GraduationCap size={16} weight="duotone" className={isDark ? "text-violet-300" : "text-violet-700"} />
          <span className="num font-black">{stats.examsUpcoming}</span>
          <span className="font-semibold opacity-80">Exams</span>
        </Link>
      </div>
    </section>
  );
}
