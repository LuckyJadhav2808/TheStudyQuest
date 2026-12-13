"use client";

import { useEffect, useRef } from "react";
import { useSettings } from "@/core/settings";
import { resolveTheme } from "@/lib/themeRipple";

export interface VelocityDay {
  day: string;
  min: number;
  isToday: boolean;
}

const PALETTE = {
  light: {
    track: "rgba(18,17,15,0.06)",
    fill: "#1FD6C1",
    today: "#6C8E00",
    hover: "#D9FF45",
    spark: "#12110F",
    goal: "rgba(18,17,15,0.22)",
    label: "rgba(18,17,15,0.55)",
    labelActive: "#12110F",
    cardBg: "#FFFFFF",
  },
  dark: {
    track: "rgba(255,255,255,0.07)",
    fill: "#1FD6C1",
    today: "#D9FF45",
    hover: "#D9FF45",
    spark: "#F6F4EE",
    goal: "rgba(255,255,255,0.24)",
    label: "rgba(246,244,238,0.55)",
    labelActive: "#F6F4EE",
    cardBg: "#181B20",
  },
};

/**
 * Interactive 7-Day Velocity Bar + Sparkline Canvas with goal threshold line and hover readout.
 */
export function VelocitySparkCanvas({
  days,
  goalMin,
  hoverIdx,
  onHoverIdx,
  ariaLabel,
}: {
  days: VelocityDay[];
  goalMin: number;
  hoverIdx: number;
  onHoverIdx: (idx: number) => void;
  ariaLabel: string;
}) {
  const s = useSettings();
  const isDark = resolveTheme(s.theme) === "obsidian";
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const paint = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = rect.width;
      const h = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const t = isDark ? PALETTE.dark : PALETTE.light;
      const padX = 10;
      const topY = 10;
      const botY = h - 22;
      const chartH = Math.max(24, botY - topY);
      const maxMin = Math.max(goalMin * 1.25, ...days.map((d) => d.min), 30);
      const colW = (w - padX * 2) / Math.max(1, days.length);
      const barW = Math.min(26, colW * 0.54);

      // Dashed daily goal threshold line
      const goalY = botY - (goalMin / maxMin) * chartH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = t.goal;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padX, goalY);
      ctx.lineTo(w - padX, goalY);
      ctx.stroke();
      ctx.restore();

      const pts: Array<[number, number]> = [];
      days.forEach((d, i) => {
        const cx = padX + colW * i + colW / 2;
        const bx = cx - barW / 2;
        const fillH = d.min > 0 ? Math.max(8, (d.min / maxMin) * chartH) : 5;
        const by = botY - fillH;

        // Capsule track
        ctx.fillStyle = t.track;
        ctx.beginPath();
        ctx.roundRect(bx, topY, barW, chartH, barW / 2);
        ctx.fill();

        // Active / hovered / today bar
        ctx.fillStyle =
          i === hoverIdx
            ? t.hover
            : d.min > 0
              ? d.isToday
                ? t.today
                : t.fill
              : t.track;
        ctx.beginPath();
        ctx.roundRect(bx, by, barW, fillH, barW / 2);
        ctx.fill();

        pts.push([cx, by]);

        // Day label
        ctx.fillStyle = i === hoverIdx || d.isToday ? t.labelActive : t.label;
        ctx.font = `${i === hoverIdx || d.isToday ? "800" : "600"} 11px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(d.day, cx, h - 5);
      });

      // Smooth sparkline overlay
      if (pts.length > 1) {
        ctx.strokeStyle = t.spark;
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        pts.forEach(([x, y], i) => {
          if (i === 0) ctx.moveTo(x, y);
          else {
            const [px, py] = pts[i - 1];
            const mx = (px + x) / 2;
            ctx.bezierCurveTo(mx, py, mx, y, x, y);
          }
        });
        ctx.stroke();

        pts.forEach(([x, y], i) => {
          ctx.fillStyle = i === hoverIdx ? t.hover : t.cardBg;
          ctx.strokeStyle = t.spark;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(x, y, i === hoverIdx ? 4.2 : 2.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
    };

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [days, goalMin, hoverIdx, isDark]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={ariaLabel}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - r.left - 10;
        const colW = (r.width - 20) / Math.max(1, days.length);
        const idx = Math.floor(x / colW);
        const next = idx >= 0 && idx < days.length ? idx : -1;
        if (next !== hoverIdx) onHoverIdx(next);
      }}
      onPointerLeave={() => {
        if (hoverIdx !== -1) onHoverIdx(-1);
      }}
      className="h-full min-h-[116px] w-full block cursor-crosshair"
    />
  );
}
