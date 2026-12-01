"use client";
import { motion } from "motion/react";
import { fmtClock } from "@/lib/utils";

/**
 * Animated hourglass (timeglass) + crisp tabular clock for FlowStation.
 * Top sand drains proportionally as `pct` goes 0 -> 1 while bottom sand fills.
 */
export function HourglassTimer({
  pct,
  rem,
  label,
  running = false,
}: {
  pct: number;
  rem: number;
  label: string;
  running?: boolean;
}) {
  const progress = Math.min(1, Math.max(0, pct));
  const topFill = Math.max(0.06, 1 - progress);
  const botFill = Math.max(0.06, progress);

  return (
    <div
      className="flex flex-col items-center gap-2.5 text-center sm:flex-row sm:gap-3.5 sm:text-left"
      role="timer"
      aria-label={`${fmtClock(rem)} remaining`}
    >
      <motion.div
        animate={running ? { rotate: [0, -3, 3, 0] } : { rotate: 0 }}
        transition={running ? { duration: 3.6, repeat: Infinity, ease: "easeInOut" } : { duration: 0.25 }}
        className="relative grid size-20 shrink-0 place-items-center rounded-2xl border border-line/60 bg-surface/80 shadow-2xs sm:size-16"
      >
        <svg viewBox="0 0 48 56" className="h-14 w-11 overflow-visible sm:h-12 sm:w-10" aria-hidden>
          <defs>
            <clipPath id="hg-top">
              <path d="M11 8 H37 L25.5 26 H22.5 Z" />
            </clipPath>
            <clipPath id="hg-bot">
              <path d="M22.5 30 H25.5 L37 48 H11 Z" />
            </clipPath>
          </defs>

          {/* Frame caps */}
          <rect x="8" y="4" width="32" height="3.5" rx="1.75" fill="var(--fg)" opacity="0.85" />
          <rect x="8" y="48.5" width="32" height="3.5" rx="1.75" fill="var(--fg)" opacity="0.85" />

          {/* Glass outline */}
          <path
            d="M11 8 H37 L25.5 27.5 V28.5 L37 48 H11 L22.5 28.5 V27.5 Z"
            fill="color-mix(in srgb, var(--surface-2) 60%, transparent)"
            stroke="var(--border-strong)"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />

          {/* Top sand */}
          <g clipPath="url(#hg-top)">
            <rect
              x="10"
              y={8 + (1 - topFill) * 18}
              width="28"
              height={topFill * 18 + 2}
              fill="var(--primary)"
              style={{ transition: "y .35s linear, height .35s linear" }}
            />
          </g>

          {/* Falling sand stream when running */}
          {running && (
            <motion.line
              x1="24"
              y1="27"
              x2="24"
              y2="46"
              stroke="var(--primary)"
              strokeWidth="1.8"
              strokeDasharray="2 3"
              animate={{ strokeDashoffset: [0, -10] }}
              transition={{ duration: 0.55, repeat: Infinity, ease: "linear" }}
            />
          )}

          {/* Bottom sand */}
          <g clipPath="url(#hg-bot)">
            <rect
              x="10"
              y={48 - botFill * 18}
              width="28"
              height={botFill * 18 + 2}
              fill="var(--primary)"
              style={{ transition: "y .35s linear, height .35s linear" }}
            />
          </g>
        </svg>
      </motion.div>

      <div className="min-w-0 text-center sm:text-left">
        <div className="font-display num text-3xl sm:text-4xl font-black leading-none tracking-tight text-fg">
          {fmtClock(rem)}
        </div>
        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-muted">
          {running && <span className="size-1.5 rounded-full bg-primary animate-pulse" />}
          <span>{label}</span>
        </div>
      </div>
    </div>
  );
}
