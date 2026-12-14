"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NumberFlow from "@number-flow/react";
import { Coins, Command, CornersIn, CornersOut, DotsNine, Fire, Lightning, MagnifyingGlass, Moon, PawPrint, Plus, Sun, Timer, WifiSlash } from "@phosphor-icons/react";
import { useGame, useSettings } from "@/core/settings";
import { levelProgress } from "@/core/gamification";
import { useTimer } from "@/features/timer/useTimer";
import { resolveTheme, switchThemeWithRipple } from "@/lib/themeRipple";
import { fmtClock } from "@/lib/utils";
import { useUI } from "./ui-store";
import { ALL_PAGES } from "./nav";

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Burning the midnight oil" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Header() {
  const s = useSettings();
  const g = useGame();
  const t = useTimer();
  const ui = useUI();
  const path = usePathname();
  const showMobileTimer = (t.running || t.rem < t.total) && path !== "/timer";
  const [mounted, setMounted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [xpPulse, setXpPulse] = useState(false);
  const prevXp = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    onFs();
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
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
      className="flex h-13 sm:h-14 shrink-0 items-center justify-between gap-1.5 sm:gap-3 pt-1.5 pb-1.5 bg-transparent text-[#F6F4EE] z-30"
    >
      {/* Left: Page Title + conditional subtitle */}
      <div className="min-w-0 flex-1 flex items-center gap-2.5">
        <div className="min-w-0 flex-1 flex items-baseline gap-3">
          <h1
            title={typeof title === "string" ? title : undefined}
            className="font-display truncate text-base sm:text-xl font-extrabold text-[#F6F4EE] leading-tight"
            suppressHydrationWarning
          >
            {isHome ? "Today" : title}
          </h1>
          {subtitle && (
            <span className="hidden shrink-0 md:[@media(min-height:800px)]:inline-block truncate text-xs text-[#F6F4EE]/60 font-medium" suppressHydrationWarning>
              {subtitle}
            </span>
          )}
        </div>
      </div>

      {/* Right: Actions, Stat Chips, and Tooltip Buttons */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {ui.pageHeader?.actions && (
          <div className="hidden sm:flex items-center gap-1.5 mr-1 text-fg">
            {ui.pageHeader.actions}
          </div>
        )}

        {!ui.online && (
          <span className="chip bg-orange text-[#12110f] font-bold text-xs" role="status">
            <WifiSlash size={15} weight="bold" />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}

        {/* Streak chip - single source of truth from useGame */}
        <span
          className="chip hidden sm:inline-flex !bg-white/10 !border-white/15 !text-[#F6F4EE]"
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
          className={`chip !px-2.5 sm:!px-3 !bg-white/10 !border-white/15 !text-[#F6F4EE] transition-transform duration-300 ${showMobileTimer ? "hidden sm:inline-flex" : "inline-flex"} ${xpPulse ? "scale-110 !bg-primary !text-on-primary" : ""}`}
          title={`${lp.into}/${lp.need} XP to level ${lp.level + 1} (${g.xp.toLocaleString()} total XP)`}
          aria-label={`Level ${lp.level}, ${g.xp} XP`}
        >
          <span className="relative grid size-5 place-items-center shrink-0">
            <svg viewBox="0 0 24 24" className="absolute inset-0 size-full -rotate-90" aria-hidden>
              <circle cx="12" cy="12" r="10" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2.5" />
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
          <span className="num hidden text-[#F6F4EE]/70 sm:inline text-xs"><NumberFlow value={g.xp} /> XP</span>
        </span>

        {/* Coins (hidden on mobile when timer pill is active so page title never truncates) */}
        <span
          className={`chip !px-2.5 sm:!px-3 !bg-white/10 !border-white/15 !text-[#F6F4EE] ${showMobileTimer ? "hidden sm:inline-flex" : "inline-flex"}`}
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
              className="btn btn-icon btn-ghost border-0 inline-flex text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              title={isDark ? "Light mode" : "Dark mode"}
              onClick={(e) => switchThemeWithRipple(isDark ? "pastel" : "obsidian", e)}
            >
              {isDark ? <Sun size={19} weight="duotone" /> : <Moon size={19} weight="duotone" />}
            </button>
          );
        })()}

        <button
          type="button"
          className="btn btn-icon btn-ghost hidden border-0 sm:inline-flex text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
            else void document.documentElement.requestFullscreen?.().catch(() => undefined);
          }}
        >
          {isFullscreen ? <CornersIn size={19} weight="duotone" /> : <CornersOut size={19} weight="duotone" />}
        </button>

        <button
          className="btn btn-icon btn-ghost hidden border-0 sm:inline-flex text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
          aria-label="Open companions (Pets)"
          title="Companions (Pets)"
          onClick={() => ui.set({ companion: true })}
        >
          <PawPrint size={20} weight="duotone" />
        </button>

        <button
          data-tour="command-palette"
          type="button"
          className="hidden md:inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-[13px] font-medium text-[#F6F4EE]/80 shadow-2xs transition hover:border-white/30 hover:bg-white/15 hover:text-white"
          aria-label="Search anything (Ctrl+K)"
          title="Command Palette (Ctrl+K)"
          onClick={() => ui.set({ palette: true })}
        >
          <MagnifyingGlass size={15} weight="bold" />
          <span>Search anything…</span>
          <kbd className="ml-1 rounded-full bg-white/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#F6F4EE]">⌘K</kbd>
        </button>

        <button
          className="btn btn-icon btn-ghost hidden border-0 sm:inline-flex md:hidden text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
          aria-label="Open command palette (Ctrl+K)"
          title="Command Palette (Ctrl+K)"
          onClick={() => ui.set({ palette: true })}
        >
          <Command size={20} weight="duotone" />
        </button>

        <button
          type="button"
          className="btn btn-icon btn-ghost border-0 inline-flex sm:hidden text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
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
