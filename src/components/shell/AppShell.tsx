"use client";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Moon, Sun } from "@phosphor-icons/react";
import { StrobiDock } from "@/features/strobi/StrobiDock";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { useSettings } from "@/core/settings";
import { resolveTheme, switchThemeWithRipple } from "@/lib/themeRipple";
import { useYtMusic } from "@/lib/ytMusic";
import { Header } from "./Header";
import { Rail } from "./Rail";
import { TabBar } from "./TabBar";
import { HorizonDotGlow } from "@/components/ui/HorizonDotGlow";
import { Boot } from "./Boot";
import { useUI } from "./ui-store";

const MiniTimer = dynamic(() => import("@/features/timer/MiniTimer").then((m) => m.MiniTimer), { ssr: false });
const CompanionDrawer = dynamic(() => import("@/features/pets/CompanionDrawer").then((m) => m.CompanionDrawer), { ssr: false });
const Launcher = dynamic(() => import("./Launcher").then((m) => m.Launcher), { ssr: false });
const CommandPalette = dynamic(() => import("./CommandPalette").then((m) => m.CommandPalette), { ssr: false });
const QuickAdd = dynamic(() => import("./QuickAdd").then((m) => m.QuickAdd), { ssr: false });
const Shortcuts = dynamic(() => import("./Overlays").then((m) => m.Shortcuts), { ssr: false });
const Changelog = dynamic(() => import("./Overlays").then((m) => m.Changelog), { ssr: false });
const Onboarding = dynamic(() => import("./Overlays").then((m) => m.Onboarding), { ssr: false });
const PeekDrawer = dynamic(() => import("./PeekDrawer").then((m) => m.PeekDrawer), { ssr: false });
const StudyDeskDock = dynamic(() => import("./StudyDeskDock").then((m) => m.StudyDeskDock), { ssr: false });
const TodayStudyLog = dynamic(() => import("./TodayStudyLog").then((m) => m.TodayStudyLog), { ssr: false });
const YtMusicHost = dynamic(() => import("./YtMusicHost").then((m) => m.YtMusicHost), { ssr: false });

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const isLogin = path === "/login";
  const palette = useUI((x) => x.palette);
  const quickAdd = useUI((x) => x.quickAdd);
  const shortcuts = useUI((x) => x.shortcuts);
  const launcher = useUI((x) => x.launcher);
  const changelog = useUI((x) => x.changelog);
  const companion = useUI((x) => x.companion);
  const peek = useUI((x) => x.peek);
  const dockNoteId = useUI((x) => x.dockNoteId);
  const studyLogOpen = useUI((x) => x.studyLogOpen);
  const pageHeader = useUI((x) => x.pageHeader);
  const online = useUI((x) => x.online);
  const s = useSettings();
  const ytPlaying = useYtMusic((y) => y.playing);
  const needsOnboarding = !s.onboarded && s.profileCreated && s.updatedAt > 0;
  const hasRightTools = !isLogin && Boolean(pageHeader?.rightTools);
  const isDark = resolveTheme(s.theme) === "obsidian";

  return (
    <div className="sq-arch-frame relative flex h-dvh min-h-0 flex-col overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-on-primary">Skip to content</a>

      {/* Top Arch Arm */}
      {isLogin ? (
        <header className="flex h-13 sm:h-14 shrink-0 items-center justify-between px-4 text-[#F6F4EE] z-30">
          <div className="flex items-center gap-2.5">
            <StrobiFace mood="happy" size={28} />
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight">StudyQuest</span>
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost border-0 inline-flex text-[#F6F4EE]/85 hover:bg-white/12 hover:text-white"
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            onClick={(e) => switchThemeWithRipple(isDark ? "pastel" : "obsidian", e)}
          >
            {isDark ? <Sun size={19} weight="duotone" /> : <Moon size={19} weight="duotone" />}
          </button>
        </header>
      ) : (
        <Header />
      )}

      {/* Middle Row: Left Rail + Recessed Rounded Inner Sheet + Contextual Right Rail */}
      <div className="flex min-h-0 min-w-0 flex-1 items-stretch">
        {!isLogin && <Rail />}
        <div
          className={`sq-arch-sheet relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-t-[24px] sm:rounded-[28px] ${
            isLogin ? "sm:mx-3" : hasRightTools || dockNoteId !== null ? "" : "sm:mr-3"
          }`}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 z-0 h-56"
            style={{ backgroundImage: "var(--atmosphere)" }}
          />
          <HorizonDotGlow obsidianOnly />
          <main id="main" className={isLogin ? "relative z-10 min-h-0 flex-1 overflow-hidden" : "relative z-10 min-h-0 flex-1 overflow-hidden pb-[88px] sm:pb-0"}>
            <div className="h-full">{children}</div>
          </main>
          {!isLogin && dockNoteId !== null && <StudyDeskDock />}
        </div>
        {hasRightTools && (
          <aside aria-label="Page tools" className="hidden sm:flex w-[52px] shrink-0 flex-col items-center gap-2 py-3 px-1.5 text-[#F6F4EE]">
            {pageHeader?.rightTools}
          </aside>
        )}
      </div>

      {/* Bottom Arch Status Strip */}
      <footer className="hidden sm:flex h-7 shrink-0 items-center justify-between px-4 text-[11px] font-medium text-[#F6F4EE]/65">
        <div className="min-w-0 truncate">
          {isLogin
            ? "Local-first · Offline-ready · Your study data stays yours"
            : (pageHeader?.bottomStatus ?? "StudyQuest · Ready to focus")}
        </div>
        <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] opacity-80">
          <span>{online ? "Synced locally" : "Offline"}</span>
          {!isLogin && <span>⌘K Search · ? Shortcuts</span>}
        </div>
      </footer>

      {!isLogin && (
        <>
          <TabBar />
          <StrobiDock />
          <MiniTimer />
          {launcher !== null && <Launcher />}
          {palette && <CommandPalette />}
          {quickAdd !== null && <QuickAdd />}
          {shortcuts && <Shortcuts />}
          {changelog && <Changelog />}
          {peek !== null && <PeekDrawer />}
          {studyLogOpen && <TodayStudyLog />}
          {companion && <CompanionDrawer />}
          {needsOnboarding && <Onboarding />}
          {ytPlaying && <YtMusicHost />}
        </>
      )}
      <Boot />
    </div>
  );
}
