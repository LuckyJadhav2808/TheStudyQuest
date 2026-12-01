"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { StrobiDock } from "@/features/strobi/StrobiDock";
import { MiniTimer } from "@/features/timer/MiniTimer";
import { CompanionDrawer } from "@/features/pets/CompanionDrawer";
import { Header } from "./Header";
import { Rail } from "./Rail";
import { TabBar } from "./TabBar";
import { Launcher } from "./Launcher";
import { CommandPalette } from "./CommandPalette";
import { QuickAdd } from "./QuickAdd";
import { Changelog, Onboarding, Shortcuts } from "./Overlays";
import { PeekDrawer } from "./PeekDrawer";
import { StudyDeskDock } from "./StudyDeskDock";
import { TodayStudyLog } from "./TodayStudyLog";
import { HorizonDotGlow } from "@/components/ui/HorizonDotGlow";
import { Boot } from "./Boot";
import { YtMusicHost } from "./YtMusicHost";

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const isLogin = path === "/login";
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
          {!isLogin && <StudyDeskDock />}
        </div>
      </div>
      {!isLogin && (
        <>
          <TabBar />
          <StrobiDock />
          <MiniTimer />
          <Launcher />
          <CommandPalette />
          <QuickAdd />
          <Shortcuts />
          <Changelog />
          <PeekDrawer />
          <TodayStudyLog />
          <CompanionDrawer />
          <Onboarding />
          <YtMusicHost />
        </>
      )}
      <Boot />
    </div>
  );
}
