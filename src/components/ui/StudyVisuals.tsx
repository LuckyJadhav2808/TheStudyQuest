"use client";
import { format, isValid, parseISO } from "date-fns";
import { Check } from "@phosphor-icons/react";

/** Vertical capsule tick-bar progress meter (inspired by STUDYMATE). */
export function TickBarProgress({
  pct,
  ticks = 20,
  color = "var(--primary)",
  className = "",
}: {
  pct: number;
  ticks?: number;
  color?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(1, pct));
  const active = Math.round(clamped * ticks);
  return (
    <div
      className={`flex items-end gap-[3px] ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(clamped * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {Array.from({ length: ticks }, (_, i) => {
        const filled = i < active;
        return (
          <span
            key={i}
            className="h-5 flex-1 rounded-full transition-colors duration-150"
            style={{
              backgroundColor: filled ? color : "var(--line)",
              opacity: filled ? 1 : 0.45,
            }}
          />
        );
      })}
    </div>
  );
}

/** Compact calendar date-badge tile (inspired by Nextstep Upcoming cards). */
export function DateBadge({ date }: { date: string }) {
  const parsed = parseISO(date);
  const valid = isValid(parsed);
  const mon = valid ? format(parsed, "MMM").toUpperCase() : "DATE";
  const day = valid ? format(parsed, "dd") : "--";
  return (
    <div className="flex w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-line/60 bg-soft/75 py-1 text-center">
      <span className="text-[10px] font-extrabold leading-none tracking-wider text-muted">{mon}</span>
      <span className="num mt-0.5 text-sm font-black leading-none text-fg">{day}</span>
    </div>
  );
}

/** Lightweight inline SVG sparkline for KPI cards (inspired by Taski). */
export function Sparkline({
  values,
  color = "var(--domain-stats-fill)",
  className = "h-7 w-20",
}: {
  values: number[];
  color?: string;
  className?: string;
}) {
  const pts = values.length >= 2 ? values : [0, ...values, 0];
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const coords = pts.map((v, i) => {
    const x = (i / (pts.length - 1)) * 100;
    const y = 26 - ((v - min) / span) * 20;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox="0 0 100 30" className={className} aria-hidden preserveAspectRatio="none">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
      />
    </svg>
  );
}

/** Dark horizontal journey stepper (inspired by Nextstep Visa Journey). */
export function JourneyStepper({
  steps,
  activeIndex,
  title,
}: {
  steps: string[];
  activeIndex: number;
  title?: string;
}) {
  return (
    <div className="rounded-2xl bg-surface-inverse p-3.5 text-on-inverse">
      {title && <p className="mb-2.5 text-[13px] font-bold text-on-inverse/90">{title}</p>}
      <div className="flex items-center justify-between gap-1">
        {steps.map((label, idx) => {
          const done = idx < activeIndex;
          const current = idx === activeIndex;
          return (
            <div key={label} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center gap-1 text-center">
                <span
                  className={`grid size-6 place-items-center rounded-full text-[11px] font-black transition-colors ${
                    done
                      ? "bg-success text-white"
                      : current
                        ? "bg-primary text-on-primary ring-2 ring-primary/40"
                        : "bg-white/10 text-on-inverse/60"
                  }`}
                >
                  {done ? <Check size={12} weight="bold" /> : idx + 1}
                </span>
                <span
                  className={`text-[11px] leading-tight ${
                    current ? "font-bold text-on-inverse" : "text-on-inverse/65"
                  }`}
                >
                  {label}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={`mx-1 mb-4 h-[2px] flex-1 rounded-full ${
                    done ? "bg-success/80" : "bg-white/15"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
