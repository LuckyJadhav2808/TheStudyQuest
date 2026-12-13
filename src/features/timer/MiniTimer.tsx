"use client";
import { motion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DotsSixVertical, Pause, Play, Timer, X } from "@phosphor-icons/react";
import { emit } from "@/core/events";
import { studyLogsRepo } from "@/core/repos";
import { Modal } from "@/components/ui/modal";
import { playSfx } from "@/lib/audio";
import { fmtClock, todayKey } from "@/lib/utils";
import { useStrobi } from "@/features/strobi/store";
import { useTimerStore } from "./store";
import { useTimer } from "./useTimer";

type Corner = "bl" | "br" | "tl" | "tr";

const CORNER_KEY = "sq-mini-timer-corner";
const CORNER_POS: Record<Corner, string> = {
  bl: "bottom-6 left-24",
  br: "bottom-6 right-6",
  tl: "top-20 left-24",
  tr: "top-20 right-6",
};

function readSavedCorner(): Corner {
  if (typeof window === "undefined") return "br";
  try {
    const raw = localStorage.getItem(CORNER_KEY);
    if (raw === "bl" || raw === "br" || raw === "tl" || raw === "tr") return raw;
  } catch {
    /* ignore */
  }
  return "br";
}

/** Always-mounted: completion watcher, tab title sync, Focus Defense, relocatable mini timer, session overlay. */
export function MiniTimer() {
  const path = usePathname();
  const router = useRouter();
  const t = useTimer();
  const [corner, setCorner] = useState<Corner>(readSavedCorner);
  const [dismissed, setDismissed] = useState(false);
  const draggedRef = useRef(false);

  useEffect(() => {
    void useTimerStore.persist.rehydrate();
  }, []);

  // Re-arm floating pill automatically when a fresh timer starts
  useEffect(() => {
    let prevRunning = useTimerStore.getState().running;
    return useTimerStore.subscribe((state) => {
      if (state.running && !prevRunning) setDismissed(false);
      prevRunning = state.running;
    });
  }, []);

  useEffect(() => {
    const i = window.setInterval(() => {
      const s = useTimerStore.getState();
      if (s.running && Date.now() >= s.endsAt) {
        const kind = s.kind, subject = s.subject;
        const m = s.finish();
        playSfx("chime");
        if (m > 0) {
          emit("pomodoro.done", { minutes: m });
          void studyLogsRepo.add({ date: todayKey(), slot: "Pomodoro", minutes: m, subject: subject || "General" });
        }
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification(kind === "focus" ? "Focus block complete" : "Break is over", {
            body: kind === "focus" ? "Nice work. Take a breather." : "Ready for the next block?",
          });
        }
      }
      if (s.running && s.kind === "focus" && !document.hidden && s.shield < 100) {
        s.set({ shield: Math.min(100, s.shield + 0.4) });
      }
    }, 500);

    const vis = () => {
      const s = useTimerStore.getState();
      if (!s.running || s.kind !== "focus") return;
      if (document.hidden) {
        s.set({ awayAt: Date.now() });
        emit("tab.left_during_focus", {});
      } else if (s.awayAt) {
        const secs = (Date.now() - s.awayAt) / 1000;
        s.set({ awayAt: 0, shield: Math.max(0, s.shield - Math.min(60, 10 + secs * 1.5)) });
        useStrobi.getState().setMood("alert");
      }
    };

    document.addEventListener("visibilitychange", vis);
    return () => {
      window.clearInterval(i);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  useEffect(() => {
    document.title = t.running
      ? `${fmtClock(t.rem)} · ${t.kind === "focus" ? "Focus" : "Break"} · StudyQuest`
      : "StudyQuest";
  }, [t.running, t.rem, t.kind]);

  // Hide on /timer and on / (where Flow Station already shows the live dial)
  const showMini = !dismissed && (t.running || t.rem < t.total) && path !== "/timer" && path !== "/";

  return (
    <>
      {showMini && (
        <motion.div
          key={corner}
          drag
          dragMomentum={false}
          dragSnapToOrigin
          onDragStart={() => {
            draggedRef.current = true;
          }}
          onDragEnd={(_, info) => {
            const nextCorner = `${info.point.y < window.innerHeight / 2 ? "t" : "b"}${
              info.point.x < window.innerWidth / 2 ? "l" : "r"
            }` as Corner;
            setCorner(nextCorner);
            try {
              localStorage.setItem(CORNER_KEY, nextCorner);
            } catch {
              /* ignore */
            }
            requestAnimationFrame(() => {
              draggedRef.current = false;
            });
          }}
          role="region"
          aria-label="Floating focus timer"
          className={`hidden sm:flex fixed ${CORNER_POS[corner]} z-40 min-h-11 items-center gap-1 rounded-full border-[1.5px] border-ink bg-lime pl-2.5 pr-1.5 py-1 font-bold text-ink shadow-lg cursor-grab active:cursor-grabbing select-none`}
        >
          <DotsSixVertical size={14} weight="bold" className="opacity-55 shrink-0" aria-hidden />

          <button
            type="button"
            onClick={() => {
              if (!draggedRef.current) router.push("/timer");
            }}
            aria-label={`Timer ${fmtClock(t.rem)}. Open focus page`}
            className="inline-flex items-center gap-1.5 px-1 py-0.5 rounded-full hover:bg-black/5 transition-colors cursor-pointer"
          >
            <Timer size={16} weight="fill" />
            <span className="num font-display text-base leading-none">{fmtClock(t.rem)}</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (t.running) t.pause();
              else t.start();
            }}
            aria-label={t.running ? "Pause timer" : "Resume timer"}
            title={t.running ? "Pause" : "Resume"}
            className="grid size-7 place-items-center rounded-full bg-ink/10 hover:bg-ink/20 transition-colors cursor-pointer"
          >
            {t.running ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setDismissed(true);
            }}
            aria-label="Hide floating timer"
            title="Hide floating timer"
            className="grid size-7 place-items-center rounded-full hover:bg-ink/15 transition-colors cursor-pointer"
          >
            <X size={13} weight="bold" />
          </button>
        </motion.div>
      )}

      <Modal open={t.summary !== null} onClose={() => t.clearSummary()} title="Session complete">
        {t.summary && (
          <div className="flex flex-col gap-4 text-center">
            <p className="font-display num text-6xl">
              {t.summary.minutes}
              <span className="text-2xl"> min</span>
            </p>
            <p className="text-sm text-muted">
              {t.summary.subject ? `Subject: ${t.summary.subject}. ` : ""}
              Base reward +{t.summary.xp} XP. Buffs and skills multiply it.
            </p>
            <button className="btn btn-lime" onClick={() => t.clearSummary()}>
              Nice, onward
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
