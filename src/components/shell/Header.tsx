"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NumberFlow from "@number-flow/react";
import { CloudArrowUp, Coins, Command, DotsNine, Fire, Lightning, MagnifyingGlass, Moon, PawPrint, Plus, Sun, Timer, WifiSlash } from "@phosphor-icons/react";
import { useGame, useSettings } from "@/core/settings";
import { levelProgress } from "@/core/gamification";
import { useTimer } from "@/features/timer/useTimer";
import { syncWithCloud, useSyncQueue } from "@/lib/cloudSync";
import { resolveTheme, switchThemeWithRipple } from "@/lib/themeRipple";
import { fmtClock } from "@/lib/utils";
import { useUI } from "./ui-store";
import { ALL_PAGES } from "./nav";
import { SeededAvatar } from "@/components/illustrations/SeededAvatar";

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Burning the midnight oil" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Header() {
  const s = useSettings();
  const g = useGame();
  const t = useTimer();
  const ui = useUI();
  const syncQueue = useSyncQueue();
  const path = usePathname();
  const showMobileTimer = (t.running || t.rem < t.total) && path !== "/timer";
  const [mounted, setMounted] = useState(false);
  const [xpPulse, setXpPulse] = useState(false);
  const prevXp = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (prevXp.current !== null && g.xp > prevXp.current) {
      setXpPulse(true);
      const id = setTimeout(() => setXpPulse(false), 650);
      prevXp.current = g.xp;
      return () => clearTimeout(id);
    }
    prevXp.current = g.xp;
  }, [g.xp]);

  const lp = levelProgress(g.xp);
  const xpRatio = lp.need > 0 ? Math.min(1, Math.max(0, lp.into / lp.need)) : 0;

  const isHome = path === "/";
  const defaultPage = ALL_PAGES.find((p) => p.href === path);

  const title = isHome
    ? mounted
      ? `${greeting()}, ${s.name}`
      : `Welcome, ${s.name}`
    : ui.pageHeader?.title ?? defaultPage?.label ?? "StudyQuest";

  const subtitle = isHome
    ? "Make it count."
    : ui.pageHeader?.subtitle ?? defaultPage?.desc ?? "";

  return (
    <header
      style={{ paddingLeft: "var(--gutter, 16px)", paddingRight: "var(--gutter, 16px)" }}
      className="flex h-14 sm:h-16 shrink-0 items-center justify-between gap-1.5 sm:gap-3 pt-2 pb-1 bg-transparent z-30"
    >
      {/* Left: Avatar + Page Title + conditional subtitle */}
      <div className="min-w-0 flex-1 flex items-center gap-2.5">
        <SeededAvatar seed={s.avatarSeed || "strobi"} size={32} className="hidden shrink-0 sm:inline-grid" />
        <div className="min-w-0 flex-1 flex items-baseline gap-3">
          <h1
            title={typeof title === "string" ? title : undefined}
            className="font-display truncate text-base sm:text-2xl font-extrabold text-fg leading-tight"
            suppressHydrationWarning
          >
            {isHome ? "Today" : title}
          </h1>
          {subtitle && (
            <span className="hidden shrink-0 md:[@media(min-height:800px)]:inline-block truncate text-xs text-muted font-medium" suppressHydrationWarning>
              {subtitle}
            </span>
          )}
        </div>
      </div>

      {/* Right: Actions, Stat Chips, and Tooltip Buttons */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {ui.pageHeader?.actions && (
          <div className="hidden sm:flex items-center gap-1.5 mr-1">
            {ui.pageHeader.actions}
          </div>
        )}

        {!ui.online && (
          <span className="chip bg-orange text-[#12110f] font-bold text-xs" role="status">
            <WifiSlash size={15} weight="bold" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}

        {(syncQueue.pending > 0 || syncQueue.syncing) && (
          <button
            type="button"
            onClick={() => {
              if (ui.online && !syncQueue.syncing) void syncWithCloud().catch(() => undefined);
            }}
            className="chip bg-[var(--warning-tint)] text-[var(--warning-text)] font-bold text-xs"
            title={syncQueue.syncing ? "Syncing changes to cloud…" : `${syncQueue.pending} offline change(s) pending sync`}
            role="status"
          >
            <CloudArrowUp size={15} weight="bold" className={syncQueue.syncing ? "animate-pulse" : ""} />
            <span className="hidden sm:inline">
              {syncQueue.syncing ? "Syncing…" : `Pending sync (${syncQueue.pending})`}
            </span>
          </button>
        )}

        {/* Streak chip - single source of truth from useGame */}
        <span
          className="chip hidden sm:inline-flex"
          title={`Active Streak: ${g.streak} days`}
          aria-label={`${g.streak} day streak`}
        >
          <Fire size={16} weight="fill" className="text-orange" />
          <NumberFlow value={g.streak} className="num font-bold" />
        </span>

        {/* Mobile live timer pill (replaces bottom-left floating MiniTimer on mobile so cards are never covered) */}
        {showMobileTimer && (
          <Link
            href="/timer"
            aria-label={`Timer ${fmtClock(t.rem)}. Open focus page`}
            className="chip sm:hidden !px-2.5 !py-1 bg-lime text-ink border-ink/80 font-bold text-xs"
          >
            <Timer size={14} weight="fill" />
            <span className="num font-display">{fmtClock(t.rem)}</span>
          </Link>
        )}

        {/* Level / XP with thin progress arc (hidden on mobile when live timer chip is active so title never truncates) */}
        <span
          data-tour="xp-chip"
          className={`chip !px-2.5 sm:!px-3 transition-transform duration-300 ${showMobileTimer ? "hidden sm:inline-flex" : "inline-flex"} ${xpPulse ? "scale-110 bg-primary text-on-primary" : ""}`}
          title={`${lp.into}/${lp.need} XP to level ${lp.level + 1} (${g.xp.toLocaleString()} total XP)`}
          aria-label={`Level ${lp.level}, ${g.xp} XP`}
        >
          <span className="relative grid size-5 place-items-center shrink-0">
            <svg viewBox="0 0 24 24" className="absolute inset-0 size-full -rotate-90" aria-hidden>
              <circle cx="12" cy="12" r="10" fill="none" stroke="color-mix(in srgb, var(--fg) 15%, transparent)" strokeWidth="2.5" />
              <circle
                cx="12"
                cy="12"
                r="10"
                fill="none"
                stroke="var(--color-violet)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 10}
                strokeDashoffset={2 * Math.PI * 10 * (1 - xpRatio)}
                className="transition-[stroke-dashoffset] duration-300 ease-out"
              />
            </svg>
            <Lightning size={11} weight="fill" className="text-violet relative z-10" />
          </span>
          <span className="num font-bold">Lv <NumberFlow value={lp.level} /></span>
          <span className="num hidden text-muted sm:inline text-xs"><NumberFlow value={g.xp} /> XP</span>
        </span>

        {/* Coins (hidden on mobile when timer pill is active so page title never truncates) */}
        <span
          className={`chip !px-2.5 sm:!px-3 ${showMobileTimer ? "hidden sm:inline-flex" : "inline-flex"}`}
          title={`${g.coins.toLocaleString()} Coins`}
          aria-label={`${g.coins} coins`}
        >
          <Coins size={16} weight="fill" className="text-legend" />
          <NumberFlow value={g.coins} className="num font-bold" />
        </span>

        {/* Icon Action Buttons with proper tooltips & aria-labels */}
        {(() => {
          const isDark = resolveTheme(s.theme) === "obsidian";
          return (
            <button
              type="button"
              className="btn btn-icon btn-ghost border-0 inline-flex hover:bg-soft"
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              title={isDark ? "Light mode" : "Dark mode"}
              onClick={(e) => switchThemeWithRipple(isDark ? "pastel" : "obsidian", e)}
            >
              {isDark ? <Sun size={19} weight="duotone" /> : <Moon size={19} weight="duotone" />}
            </button>
          );
        })()}

        <button
          className="btn btn-icon btn-ghost hidden border-0 sm:inline-flex hover:bg-soft"
          aria-label="Open companions (Pets)"
          title="Companions (Pets)"
          onClick={() => ui.set({ companion: true })}
        >
          <PawPrint size={20} weight="duotone" />
        </button>

        <button
          data-tour="command-palette"
          type="button"
          className="hidden md:inline-flex items-center gap-2 rounded-full border border-line bg-surface/85 px-3.5 py-1.5 text-[13px] font-medium text-muted shadow-2xs transition hover:border-border-strong hover:text-fg"
          aria-label="Search anything (Ctrl+K)"
          title="Command Palette (Ctrl+K)"
          onClick={() => ui.set({ palette: true })}
        >
          <MagnifyingGlass size={15} weight="bold" />
          <span>Search anything…</span>
          <kbd className="ml-1 rounded-full bg-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-muted">⌘K</kbd>
        </button>

        <button
          className="btn btn-icon btn-ghost hidden border-0 sm:inline-flex md:hidden hover:bg-soft"
          aria-label="Open command palette (Ctrl+K)"
          title="Command Palette (Ctrl+K)"
          onClick={() => ui.set({ palette: true })}
        >
          <Command size={20} weight="duotone" />
        </button>

        <button
          type="button"
          className="btn btn-icon btn-ghost border-0 inline-flex sm:hidden hover:bg-soft"
          aria-label="All pages"
          title="All pages"
          onClick={() => ui.set({ launcher: "all" })}
        >
          <DotsNine size={20} weight="duotone" />
        </button>

        <button
          data-tour="quick-add"
          className={`btn btn-icon shadow-sm hover:scale-105 active:scale-95 ${
            ui.pageHeader?.actions ? "bg-surface text-fg hover:bg-soft" : "btn-lime"
          }`}
          aria-label="Quick add task (C)"
          title="Quick add (C)"
          onClick={() => ui.set({ quickAdd: "task" })}
        >
          <Plus size={20} weight="bold" />
        </button>
      </div>
    </header>
  );
}
