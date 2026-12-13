"use client";
import { format } from "date-fns";
import { CalendarCheck, SlidersHorizontal } from "@phosphor-icons/react";
import { useState, useSyncExternalStore } from "react";
import { Panels, type Panel } from "@/components/shell/Panels";
import { useUI } from "@/components/shell/ui-store";
import { Modal } from "@/components/ui/modal";
import { PageFrame } from "@/components/ui/misc";
import { useIsMobile } from "@/components/ui/useMedia";
import { updateSettings, useSettings } from "@/core/settings";
import dynamic from "next/dynamic";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/misc";
import { FlowStation, NotesDeck, QuestsCard, VelocityCard } from "./HomeWidgets";
import { HomeBanner } from "./HomeBanner";

const LoFiCard = dynamic(() => import("./LoFiCard").then((m) => m.LoFiCard), {
  ssr: false,
  loading: () => <Skeleton className="h-full min-h-[160px] rounded-[28px]" />,
});

const WIDGETS = [["banner", "Scenic sky banner"], ["streak", "Streak sticker"], ["chest", "Daily chest"], ["exam", "Exam radar"], ["velocity", "Study velocity"], ["lofi", "Lo-Fi player"], ["notes", "Notes deck"]] as const;
const SPAN: Record<number, string> = { 1: "lg:col-span-12", 2: "lg:col-span-6", 3: "lg:col-span-4" };

const emptySubscribe = () => () => {};

export function Home() {
  const s = useSettings();
  const mobile = useIsMobile();
  const [picker, setPicker] = useState(false);
  const dateStr = useSyncExternalStore(
    emptySubscribe,
    () => `${format(new Date(), "EEEE, d MMMM")}. Make it count.`,
    () => "Make it count."
  );
  const hidden = s.hiddenWidgets;
  const bottom: Panel[] = [];
  const add = (id: string, label: string, node: React.ReactNode) => { if (!hidden.includes(id)) bottom.push({ id, label, node }); };
  add("velocity", "Stats", <VelocityCard />);
  add("lofi", "Music", <LoFiCard />);
  add("notes", "Notes", <NotesDeck onPicker={() => setPicker(true)} />);
  const span = SPAN[Math.max(1, bottom.length)];
  const panels: Panel[] = [
    { id: "flow", label: "Flow", className: "sm:col-span-2 lg:col-span-6", node: <FlowStation hidden={hidden} onPicker={() => setPicker(true)} /> },
    { id: "quests", label: "Quests", className: "lg:col-span-6", node: <QuestsCard /> },
    ...bottom.map((b) => ({ ...b, className: span })),
  ];
  return (
    <PageFrame
      title="Today"
      subtitle={dateStr || "Make it count."}
      actions={
        mobile ? undefined : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => useUI.getState().set({ studyLogOpen: true })}
              className="chip !min-h-[44px] sm:!min-h-8 !px-3.5 text-[13px] font-bold bg-surface hover:border-border-strong inline-flex items-center gap-1.5"
            >
              <CalendarCheck size={14} weight="bold" />
              <span>Study Log</span>
            </button>
            <button
              type="button"
              onClick={() => setPicker(true)}
              className="chip !min-h-[44px] sm:!min-h-8 !px-3.5 text-[13px] font-bold bg-surface hover:border-border-strong inline-flex items-center gap-1.5"
            >
              <SlidersHorizontal size={14} weight="bold" />
              <span>Widgets</span>
            </button>
          </div>
        )
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-3">
        {!hidden.includes("banner") && <HomeBanner subtitle={dateStr || "Make it count."} />}
        <div className="flex min-h-0 flex-1 flex-col">
          <Panels className="h-full sm:grid-cols-2 sm:grid-rows-3 lg:grid-cols-12 lg:grid-rows-[minmax(0,1.25fr)_minmax(0,1fr)]" panels={panels} />
        </div>
      </div>
      <Modal open={picker} onClose={() => setPicker(false)} title="Dashboard widgets">
        <div className="flex flex-col gap-2">
          {WIDGETS.map(([id, label]) => (
            <label key={id} className="tile flex min-h-12 items-center gap-3 text-sm font-bold cursor-pointer">
              <Checkbox
                checked={!hidden.includes(id)}
                onCheckedChange={() => void updateSettings({ hiddenWidgets: hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id] })}
              />
              {label}
            </label>
          ))}
        </div>
      </Modal>
    </PageFrame>
  );
}
