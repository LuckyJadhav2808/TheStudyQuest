"use client";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { StrobiDock } from "@/features/strobi/StrobiDock";
import { useSettings } from "@/core/settings";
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
  const s = useSettings();
  const ytPlaying = useYtMusic((y) => y.playing);
  const needsOnboarding = !s.onboarded && s.profileCreated && s.updatedAt > 0;

  return (
    <div className="relative flex h-dvh min-h-0">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 z-0 h-56"
        style={{ backgroundImage: "var(--atmosphere)" }}
      />
      <HorizonDotGlow obsidianOnly />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-on-primary">Skip to content</a>
      {!isLogin && <Rail />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!isLogin && <Header />}
        <div className="flex min-h-0 min-w-0 flex-1">
          <main id="main" className={isLogin ? "min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-hidden pb-[88px] sm:pb-0"}>
            <div key={path} className="pop-in h-full">{children}</div>
          </main>
          {!isLogin && dockNoteId !== null && <StudyDeskDock />}
        </div>
      </div>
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
