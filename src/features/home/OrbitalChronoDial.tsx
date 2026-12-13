"use client";

import { useEffect, useRef } from "react";
import { useSettings } from "@/core/settings";
import { resolveTheme } from "@/lib/themeRipple";

const PALETTE = {
  light: {
    track: "rgba(18,17,15,0.10)",
    tick: "rgba(18,17,15,0.22)",
    focus: "#6C8E00",
    brk: "#0F9E8E",
    auraFocus: "rgba(217,255,69,0.34)",
    auraBreak: "rgba(31,214,193,0.24)",
  },
  dark: {
    track: "rgba(255,255,255,0.12)",
    tick: "rgba(255,255,255,0.24)",
    focus: "#D9FF45",
    brk: "#1FD6C1",
    auraFocus: "rgba(217,255,69,0.18)",
    auraBreak: "rgba(31,214,193,0.18)",
  },
};

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Lightweight single-canvas Orbital Chrono Dial shared by Flow Station (/) and Focus Chamber (/timer).
 * Adapts to Light & Obsidian Dark themes and pauses rAF when not running.
 */
export function OrbitalChronoDial({
  pct,
  rem,
  running,
  label,
  isBreak = false,
  size = 128,
  soundwave = false,
}: {
  pct: number;
  rem: number;
  running: boolean;
  label: string;
  isBreak?: boolean;
  size?: number;
  soundwave?: boolean;
}) {
  const s = useSettings();
  const isDark = resolveTheme(s.theme) === "obsidian";
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    let rafId = 0;

    const draw = (now: number) => {
      if (document.hidden) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const theme = isDark ? PALETTE.dark : PALETTE.light;
      const arcColor = isBreak ? theme.brk : theme.focus;
      const auraColor = isBreak ? theme.auraBreak : theme.auraFocus;
      const clampedPct = Math.max(0, Math.min(1, pct));
      const cx = size / 2;
      const cy = size / 2;
      const R = soundwave ? size * 0.36 : size * 0.383;

      // Breathing inner aura when running
      const pulse = running && !reducedMotion ? 0.5 + 0.5 * Math.sin(now * 0.003) : 0.25;
      const aura = ctx.createRadialGradient(cx, cy, R * 0.28, cx, cy, R * 0.96);
      aura.addColorStop(0, auraColor);
      aura.addColorStop(1, "transparent");
      ctx.save();
      ctx.globalAlpha = 0.45 + pulse * 0.45;
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Optional outer radial soundwave ring (used on /timer Focus Chamber)
      if (soundwave) {
        const bars = 48;
        const r0 = R + 11;
        for (let i = 0; i < bars; i++) {
          const a = -Math.PI / 2 + (i / bars) * Math.PI * 2;
          const amp =
            running && !reducedMotion
              ? 2.5 + Math.abs(Math.sin(now * 0.0045 + i * 0.55) * Math.cos(now * 0.002 + i * 0.3)) * 7.5
              : 2;
          ctx.strokeStyle = i / bars <= clampedPct ? arcColor : theme.tick;
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          ctx.lineTo(cx + Math.cos(a) * (r0 + amp), cy + Math.sin(a) * (r0 + amp));
          ctx.stroke();
        }
      }

      // 60 radial chrono ticks
      const ticks = 60;
      for (let i = 0; i < ticks; i++) {
        const a = -Math.PI / 2 + (i / ticks) * Math.PI * 2;
        const lit = i / ticks <= clampedPct;
        const inner = i % 5 === 0 ? R - 7 : R - 4.2;
        ctx.strokeStyle = lit ? arcColor : theme.tick;
        ctx.lineWidth = i % 5 === 0 ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
        ctx.stroke();
      }

      // Outer base track
      ctx.strokeStyle = theme.track;
      ctx.lineWidth = size >= 170 ? 6 : 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, R + 5, 0, Math.PI * 2);
      ctx.stroke();

      // Progress arc + orbiting spark
      if (clampedPct > 0.002) {
        const start = -Math.PI / 2;
        const end = start + clampedPct * Math.PI * 2;
        ctx.strokeStyle = arcColor;
        ctx.lineWidth = size >= 170 ? 6 : 5;
        ctx.beginPath();
        ctx.arc(cx, cy, R + 5, start, end);
        ctx.stroke();

        ctx.fillStyle = arcColor;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(end) * (R + 5), cy + Math.sin(end) * (R + 5), size >= 170 ? 4.4 : 3.8, 0, Math.PI * 2);
        ctx.fill();
      }

      if (running && !reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [pct, running, isBreak, isDark, size, soundwave]);

  return (
    <div className="relative grid shrink-0 place-items-center">
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block"
        aria-hidden
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className={`${size >= 170 ? "text-3xl" : "text-xl"} font-black tracking-tight text-fg tabular-nums leading-none`}>
          {fmtClock(rem)}
        </span>
        <span className="mt-1 text-[11px] font-bold text-muted">{label}</span>
      </div>
    </div>
  );
}
