"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { ArrowRight, CalendarBlank, CheckSquare, GraduationCap, Sparkle, Timer } from "@phosphor-icons/react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/core/db";
import { useSettings } from "@/core/settings";
import { resolveTheme } from "@/lib/themeRipple";
import { todayKey } from "@/lib/utils";

type DayPhase = "morning" | "afternoon" | "evening" | "night";

interface ScenePalette {
  sky: string;
  celestial: string;
  halo: string;
  isMoon: boolean;
  stars: boolean;
  cloud: string;
  hillFar: string;
  hillMid: string;
  hillNear: string;
  tree: string;
  cabin: string;
  windowGlow: string;
}

const PHASE_GREETING: Record<DayPhase, string> = {
  morning: "Morning focus",
  afternoon: "Afternoon momentum",
  evening: "Evening review",
  night: "Burning the midnight oil",
};

const SCENES: Record<DayPhase, { light: ScenePalette; dark: ScenePalette }> = {
  morning: {
    light: {
      sky: "#F6F4EE",
      celestial: "#FF8B4A",
      halo: "rgba(255, 139, 74, 0.18)",
      isMoon: false,
      stars: false,
      cloud: "#FFFFFF",
      hillFar: "#E8E4FF",
      hillMid: "#D2F7F2",
      hillNear: "#E8F8A6",
      tree: "#5E7A00",
      cabin: "#1B1A17",
      windowGlow: "#D9FF45",
    },
    dark: {
      sky: "#14161A",
      celestial: "#FF8B4A",
      halo: "rgba(255, 139, 74, 0.16)",
      isMoon: false,
      stars: false,
      cloud: "rgba(255,255,255,0.08)",
      hillFar: "#211E33",
      hillMid: "#152B2B",
      hillNear: "#223018",
      tree: "#95BF26",
      cabin: "#0D0E11",
      windowGlow: "#D9FF45",
    },
  },
  afternoon: {
    light: {
      sky: "#F2F7F5",
      celestial: "#F5C400",
      halo: "rgba(217, 255, 69, 0.25)",
      isMoon: false,
      stars: false,
      cloud: "#FFFFFF",
      hillFar: "#D2F7F2",
      hillMid: "#BCECE5",
      hillNear: "#DFF796",
      tree: "#466300",
      cabin: "#1B1A17",
      windowGlow: "#D9FF45",
    },
    dark: {
      sky: "#111820",
      celestial: "#D9FF45",
      halo: "rgba(217, 255, 69, 0.14)",
      isMoon: false,
      stars: false,
      cloud: "rgba(255,255,255,0.08)",
      hillFar: "#162A30",
      hillMid: "#132E2B",
      hillNear: "#1E2E17",
      tree: "#89B422",
      cabin: "#0B0E13",
      windowGlow: "#D9FF45",
    },
  },
  evening: {
    light: {
      sky: "#F5EFFA",
      celestial: "#FF8B4A",
      halo: "rgba(255, 139, 74, 0.22)",
      isMoon: true,
      stars: true,
      cloud: "rgba(255,255,255,0.75)",
      hillFar: "#E2DBFC",
      hillMid: "#FFE2D2",
      hillNear: "#E2F2B0",
      tree: "#4A5E1A",
      cabin: "#1B1A17",
      windowGlow: "#FF8B4A",
    },
    dark: {
      sky: "#151221",
      celestial: "#FFE2D2",
      halo: "rgba(124, 92, 255, 0.20)",
      isMoon: true,
      stars: true,
      cloud: "rgba(232,228,255,0.08)",
      hillFar: "#251E42",
      hillMid: "#2D2036",
      hillNear: "#1D281A",
      tree: "#7CA424",
      cabin: "#0C0A14",
      windowGlow: "#FF8B4A",
    },
  },
  night: {
    light: {
      sky: "#EDEBE6",
      celestial: "#7C5CFF",
      halo: "rgba(124, 92, 255, 0.16)",
      isMoon: true,
      stars: true,
      cloud: "rgba(255,255,255,0.65)",
      hillFar: "#DCD7EB",
      hillMid: "#D0E8E4",
      hillNear: "#DAE8B5",
      tree: "#415416",
      cabin: "#1B1A17",
      windowGlow: "#D9FF45",
    },
    dark: {
      sky: "#0E1015",
      celestial: "#E8E4FF",
      halo: "rgba(31, 214, 193, 0.16)",
      isMoon: true,
      stars: true,
      cloud: "rgba(255,255,255,0.06)",
      hillFar: "#171C2B",
      hillMid: "#132428",
      hillNear: "#182415",
      tree: "#6F9720",
      cabin: "#080A0E",
      windowGlow: "#D9FF45",
    },
  },
};

function getDayPhase(hour: number): DayPhase {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, 52 * s, 14 * s, 7 * s);
  ctx.arc(x + 16 * s, y, 10 * s, 0, Math.PI * 2);
  ctx.arc(x + 32 * s, y - 2 * s, 12 * s, 0, Math.PI * 2);
  ctx.fill();
}

function drawPine(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.lineTo(x - h * 0.42, y);
  ctx.lineTo(x + h * 0.42, y);
  ctx.closePath();
  ctx.fill();
}

function drawHill(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  baseY: number,
  amp1: number,
  amp2: number,
  phaseShift: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) {
    const t = x / w;
    const y = baseY - Math.sin(t * Math.PI * 1.6 + phaseShift) * amp1 - Math.cos(t * Math.PI * 3.1 + phaseShift) * amp2;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
}

function paintScenery(canvas: HTMLCanvasElement, p: ScenePalette, isDark: boolean) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = rect.width;
  const h = rect.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Flat theme-matched sky
  ctx.fillStyle = p.sky;
  ctx.fillRect(0, 0, w, h);

  // 2. Crisp stars during evening & night
  if (p.stars) {
    ctx.fillStyle = isDark ? "rgba(246,244,238,0.65)" : "rgba(124,92,255,0.45)";
    const stars = [
      [0.08, 0.18],
      [0.19, 0.34],
      [0.31, 0.14],
      [0.45, 0.28],
      [0.58, 0.16],
      [0.71, 0.31],
      [0.86, 0.19],
    ];
    stars.forEach(([sx, sy], i) => {
      ctx.beginPath();
      ctx.arc(w * sx, h * sy, i % 2 === 0 ? 1.5 : 1, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // 3. Celestial sun or crescent moon
  const cx = w * 0.78;
  const cy = h * 0.28;
  ctx.fillStyle = p.halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = p.celestial;
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fill();
  if (p.isMoon) {
    ctx.fillStyle = p.sky;
    ctx.beginPath();
    ctx.arc(cx + 4.5, cy - 2.5, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Minimalist clouds
  drawCloud(ctx, w * 0.14, h * 0.22, 0.8, p.cloud);
  drawCloud(ctx, w * 0.5, h * 0.18, 0.7, p.cloud);

  // 5. Three layered StudyQuest hills
  drawHill(ctx, w, h, h * 0.68, 11, 4, 0.3, p.hillFar);
  drawHill(ctx, w, h, h * 0.78, 9, 3.5, 1.8, p.hillMid);
  drawHill(ctx, w, h, h * 0.88, 6.5, 2.5, 3.2, p.hillNear);

  // 6. Pine trees & cozy study cabin silhouette on the right hill
  drawPine(ctx, w * 0.86, h * 0.87, 15, p.tree);
  drawPine(ctx, w * 0.89, h * 0.89, 11, p.tree);
  drawPine(ctx, w * 0.94, h * 0.88, 14, p.tree);

  const cabX = w * 0.905;
  const cabY = h * 0.8;
  ctx.fillStyle = p.cabin;
  ctx.fillRect(cabX, cabY, 13, 9);
  ctx.beginPath();
  ctx.moveTo(cabX - 2, cabY);
  ctx.lineTo(cabX + 6.5, cabY - 6);
  ctx.lineTo(cabX + 15, cabY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = p.windowGlow;
  ctx.fillRect(cabX + 4.5, cabY + 2.5, 4, 3.5);
}

const emptySubscribe = () => () => {};

/**
 * Theme-matched single-canvas illustrated scenery banner for Home.
 * Preserves live indexed KPIs and primary actions with zero multi-SVG DOM bloat.
 */
export function HomeBanner({ subtitle }: { subtitle: string }) {
  const s = useSettings();
  const isDark = resolveTheme(s.theme) === "obsidian";
  const hour = useSyncExternalStore(emptySubscribe, () => new Date().getHours(), () => 12);
  const phase = getDayPhase(hour);
  const palette = isDark ? SCENES[phase].dark : SCENES[phase].light;
  const today = todayKey();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    paintScenery(canvas, palette, isDark);
    const observer = new ResizeObserver(() => paintScenery(canvas, palette, isDark));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [palette, isDark]);

  const stats = useLiveQuery(async () => {
    const dayIdx = (new Date().getDay() + 6) % 7;
    const [activeTasks, classes, upcomingExams] = await Promise.all([
      db.tasks.where("status").notEqual("done").toArray(),
      db.timetable.where("day").equals(dayIdx).toArray(),
      db.exams.where("date").aboveOrEqual(today).toArray(),
    ]);
    const tasksDue = activeTasks.filter((t) => !t.deletedAt && (!t.due || t.due <= today)).length;
    const classesToday = classes.filter((c) => !c.deletedAt).length;
    const examsUpcoming = upcomingExams.filter((e) => !e.deletedAt).length;
    return { tasksDue, classesToday, examsUpcoming };
  }, [today], { tasksDue: 0, classesToday: 0, examsUpcoming: 0 });

  return (
    <section
      aria-label="Today overview"
      data-day-phase={phase}
      style={{ backgroundColor: palette.sky }}
      className="relative hidden sm:flex shrink-0 flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[22px] border border-line px-5 py-4 shadow-2xs"
    >
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />

      <div className="relative z-10 min-w-0">
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-extrabold tracking-tight text-fg leading-tight">
            {PHASE_GREETING[phase]}
          </h2>
          <span className="text-sm font-medium text-muted truncate">{subtitle}</span>
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap items-center gap-2">
        <Link
          href="/tasks"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <CheckSquare size={14} weight="bold" className="text-muted" />
          <span className="tabular-nums font-bold">{stats.tasksDue}</span>
          <span className="text-muted">due</span>
        </Link>

        <Link
          href="/timetable"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <CalendarBlank size={14} weight="bold" className="text-muted" />
          <span className="tabular-nums font-bold">{stats.classesToday}</span>
          <span className="text-muted">classes</span>
        </Link>

        <Link
          href="/exams"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <GraduationCap size={14} weight="bold" className="text-muted" />
          <span className="tabular-nums font-bold">{stats.examsUpcoming}</span>
          <span className="text-muted">exams</span>
        </Link>

        <div className="mx-1 hidden h-5 w-px bg-line md:block" aria-hidden />

        <Link
          href="/timer"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3.5 py-1.5 text-xs font-bold text-fg transition-colors duration-150 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Timer size={14} weight="bold" />
          Focus
        </Link>

        <Link
          href="/tutor"
          className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-bold text-on-primary transition-[filter,transform] duration-150 hover:brightness-95 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Sparkle size={14} weight="fill" />
          Active Tutor
          <ArrowRight size={13} weight="bold" />
        </Link>
      </div>
    </section>
  );
}
