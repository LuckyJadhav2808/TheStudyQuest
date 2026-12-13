"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { GROUPS, groupForPath } from "./nav";
import { useUI } from "./ui-store";
import { cn } from "@/lib/utils";
import { StrobiRailButton } from "@/features/strobi/StrobiDock";
import { db } from "@/core/db";
import { useLiveQuery } from "dexie-react-hooks";
import { useMotionConfig } from "@/lib/motion";

export function Rail() {
  const path = usePathname();
  const active = groupForPath(path);
  const { launcher, set: setUI } = useUI();
  const dueTaskCount = useLiveQuery(() => db.tasks.where("status").notEqual("done").count(), [], 0);
  const hasDueTasks = dueTaskCount > 0;
  const { snappy } = useMotionConfig();

  const mainGroups = GROUPS.filter((g) => g.id !== "settings");
  const settingsGroup = GROUPS.find((g) => g.id === "settings");

  const renderItem = (g: (typeof GROUPS)[number]) => {
    const Icon = g.icon;
    const on = g.id === active;
    const isOpen = launcher === g.id;
    const showDot = g.id === "plan" && hasDueTasks;

    const cls = cn(
      "group relative grid w-full place-items-center rounded-full shrink-0 cursor-pointer transition-colors duration-150",
      on ? "text-[var(--rail-notch-ink,var(--fg))]" : isOpen ? "bg-white/15 text-on-inverse" : "text-on-inverse/75 hover:text-on-inverse"
    );
    const sizeStyle = { height: "clamp(36px, 5.5vh, 48px)" };

    // Ink pill tooltip with speech tail
    const tip = (
      <span
        role="tooltip"
        className="pointer-events-none absolute left-[calc(100%+16px)] z-50 flex items-center whitespace-nowrap rounded-full bg-ink px-3 py-1.5 text-xs font-bold text-paper opacity-0 shadow-lg -translate-x-1 transition-[opacity,transform] duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0"
      >
        <span aria-hidden className="absolute -left-1 size-2.5 rotate-45 bg-ink" />
        <span className="relative z-10">{g.label}</span>
      </span>
    );

    // Sliding true-vector SVG concave notch flush with the right edge of the 68px pill
    const activeNotch = on ? (
      <motion.span
        layoutId="rail-active-notch"
        transition={snappy}
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 -right-[9px] rounded-l-full"
        style={{ backgroundColor: "var(--rail-notch, var(--canvas))" }}
      >
        <svg className="pointer-events-none absolute -top-3.5 right-0 size-3.5" viewBox="0 0 14 14" fill="none">
          <path d="M14 0C14 7.732 7.732 14 0 14H14V0Z" fill="var(--rail-notch, var(--canvas))" />
        </svg>
        <svg className="pointer-events-none absolute -bottom-3.5 right-0 size-3.5" viewBox="0 0 14 14" fill="none">
          <path d="M0 0C7.732 0 14 6.268 14 14V0H0Z" fill="var(--rail-notch, var(--canvas))" />
        </svg>
      </motion.span>
    ) : null;

    const dot = showDot ? (
      <span
        aria-hidden
        className="absolute right-1 top-1 z-20 size-2 rounded-full bg-lime ring-2 ring-ink"
      />
    ) : null;

    const content = (
      <>
        {activeNotch}
        <span className="relative z-10 grid place-items-center transition-transform duration-150 group-hover:translate-x-0.5 group-hover:scale-105 motion-reduce:transform-none">
          <Icon size={22} weight={on || isOpen ? "fill" : "duotone"} />
        </span>
        {dot}
        {tip}
      </>
    );

    return g.href ? (
      <Link
        key={g.id}
        href={g.href}
        onClick={() => setUI({ launcher: null })}
        aria-label={g.label}
        aria-current={on ? "page" : undefined}
        style={sizeStyle}
        className={cls}
      >
        {content}
      </Link>
    ) : (
      <button
        key={g.id}
        type="button"
        aria-label={`${g.label} pages`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setUI({ launcher: isOpen ? null : g.id })}
        style={sizeStyle}
        className={cls}
      >
        {content}
      </button>
    );
  };

  return (
    <nav aria-label="Primary" className="relative z-[70] hidden w-[84px] shrink-0 p-3 pr-0 sm:block sm:py-4 sm:pl-4">
      <div className="flex h-full w-[68px] flex-col items-center justify-between rounded-full bg-surface-inverse px-2 py-3 shadow-[inset_-1px_0_0_rgba(255,255,255,0.08)] border border-line">
        {/* Top: Strobi docked at top of rail */}
        <div className="shrink-0">
          <StrobiRailButton />
        </div>

        {/* Middle: Main navigation items */}
        <div
          style={{ gap: "clamp(4px, 1vh, 12px)" }}
          className="no-scrollbar flex flex-col items-center justify-center w-full"
        >
          {mainGroups.map((g) => renderItem(g))}
        </div>

        {/* Bottom: Settings */}
        <div className="shrink-0">
          {settingsGroup && renderItem(settingsGroup)}
        </div>
      </div>
    </nav>
  );
}
