"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Headphones, Pause, Play, SkipBack, SkipForward } from "@phosphor-icons/react";
import { CHANNELS, useAmbient } from "@/lib/ambient";
import { useYtMusic } from "@/lib/ytMusic";

interface VinylTrack {
  title: string;
  artist: string;
  duration: number;
  labelColor: string;
  accent: string;
}

const LABEL_PALETTE = [
  { labelColor: "#D9FF45", accent: "#12110F" },
  { labelColor: "#1FD6C1", accent: "#0F172A" },
  { labelColor: "#7C5CFF", accent: "#FFFFFF" },
  { labelColor: "#FF8B4A", accent: "#12110F" },
];

function parseDurationSec(raw: string | number | undefined): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parts = raw.split(":").map(Number);
    if (parts.every(Number.isFinite)) {
      return parts.reduce((acc, v) => acc * 60 + v, 0) || 240;
    }
  }
  return 240;
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function drawTurntable(
  ctx: CanvasRenderingContext2D,
  size: number,
  angle: number,
  armAngle: number,
  labelColor: string,
  accent: string
) {
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.46;
  const cy = size * 0.5;
  const R = size * 0.41;

  // Spinning vinyl record
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  ctx.fillStyle = "#161618";
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  [0.88, 0.75, 0.62, 0.49].forEach((ratio) => {
    ctx.beginPath();
    ctx.arc(0, 0, R * ratio, 0, Math.PI * 2);
    ctx.stroke();
  });

  ctx.fillStyle = labelColor;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.font = "800 8px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SQ", 0, -R * 0.13);

  ctx.fillStyle = "#161618";
  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Static specular sheen
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const sheen = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  sheen.addColorStop(0.25, "transparent");
  sheen.addColorStop(0.48, "rgba(255,255,255,0.10)");
  sheen.addColorStop(0.55, "transparent");
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.restore();

  // Tonearm
  const px = size * 0.89;
  const py = size * 0.12;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(armAngle);
  ctx.strokeStyle = "#94a3b8";
  ctx.lineWidth = 2.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-4, size * 0.36);
  ctx.lineTo(-13, size * 0.46);
  ctx.stroke();

  ctx.fillStyle = labelColor;
  ctx.beginPath();
  ctx.roundRect(-17, size * 0.44, 7.5, 5.5, 2);
  ctx.fill();
  ctx.restore();

  // Pivot base
  ctx.fillStyle = "#475569";
  ctx.beginPath();
  ctx.arc(px, py, 5.5, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Lightweight 2D Canvas Vinyl Player for Home.
 * Replaces the 39 KB SVG-filter liquid-glass player while preserving full Ambient + YT Radio control.
 */
export function LoFiCard() {
  const { vols, preset, stopAll } = useAmbient();
  const yt = useYtMusic();

  const ambientPlaying = CHANNELS.some((c) => vols[c.id] > 0);
  const playing = ambientPlaying || yt.playing;
  const ytIdx = Math.max(0, yt.tracks.findIndex((t) => t.id === yt.activeId));
  const [localIdx, setLocalIdx] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  const tracks = useMemo<VinylTrack[]>(
    () =>
      yt.tracks.length > 0
        ? yt.tracks.map((t, i) => ({
            title: t.title,
            artist: t.artist || "StudyQuest Radio",
            duration: parseDurationSec(t.duration),
            ...LABEL_PALETTE[i % LABEL_PALETTE.length],
          }))
        : [
            { title: "Rain & Cafe", artist: "Ambient Mix", duration: 240, ...LABEL_PALETTE[0] },
            { title: "Forest Focus", artist: "Ambient Mix", duration: 240, ...LABEL_PALETTE[1] },
            { title: "Ocean Waves", artist: "Ambient Mix", duration: 240, ...LABEL_PALETTE[2] },
          ],
    [yt.tracks]
  );

  const activeIdx = yt.tracks.length > 0 ? ytIdx : localIdx % tracks.length;
  const activeTrack = tracks[activeIdx] ?? tracks[0];

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef({ angle: 0, speed: 0, armAngle: 0.04, rafId: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const size = 108;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const st = animRef.current;
    let lastTs = performance.now();

    const frame = (now: number) => {
      if (document.hidden) return;
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (reducedMotion) {
        drawTurntable(ctx, size, 0, playing ? 0.36 : 0.04, activeTrack.labelColor, activeTrack.accent);
        return;
      }

      const targetSpeed = playing ? 1.8 : 0;
      const targetArm = playing ? 0.36 : 0.04;
      st.speed += (targetSpeed - st.speed) * 0.1;
      st.angle += st.speed * dt;
      st.armAngle += (targetArm - st.armAngle) * 0.14;

      drawTurntable(ctx, size, st.angle, st.armAngle, activeTrack.labelColor, activeTrack.accent);

      const settling = st.speed > 0.01 || Math.abs(targetArm - st.armAngle) > 0.005;
      if (playing || settling) {
        st.rafId = requestAnimationFrame(frame);
      }
    };

    st.rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(st.rafId);
  }, [playing, activeTrack.labelColor, activeTrack.accent]);

  // Lightweight 1s progress ticker only while playing
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setElapsed((prev) => (prev + 1 >= activeTrack.duration ? 0 : prev + 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, activeTrack.duration]);

  const togglePlay = () => {
    if (!playing) {
      if (yt.tracks.length > 0 && !yt.playing) yt.toggle();
      else if (!ambientPlaying) preset({ rain: 0.5, cafe: 0.3 });
    } else {
      if (yt.playing) yt.pause();
      if (ambientPlaying) stopAll();
    }
  };

  const stepTrack = (delta: number) => {
    const nextIdx = (activeIdx + delta + tracks.length) % tracks.length;
    setLocalIdx(nextIdx);
    setElapsed(0);
    const t = yt.tracks[nextIdx];
    if (t) {
      yt.play(t.id);
    } else if (nextIdx === 0) {
      preset({ rain: 0.5, cafe: 0.3 });
    } else if (nextIdx === 1) {
      preset({ forest: 0.6, wind: 0.25 });
    } else {
      preset({ ocean: 0.6 });
    }
  };

  return (
    <div className="relative flex h-full flex-col justify-between gap-2.5 rounded-[28px] border-[1.5px] border-line bg-surface p-4 shadow-2xs">
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Pause vinyl player" : "Play vinyl player"}
          className="shrink-0 rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <canvas ref={canvasRef} className="block h-[108px] w-[108px]" />
        </button>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-muted">
                {playing ? "Now playing" : "Paused"}
              </p>
              <h3 className="truncate text-sm font-extrabold tracking-tight text-fg">
                {activeTrack.title}
              </h3>
              <p className="truncate text-xs text-muted">{activeTrack.artist}</p>
            </div>

            <button
              type="button"
              className={`chip shrink-0 !min-h-[32px] !px-2.5 text-[12px] ${
                yt.playing ? "bg-primary text-on-primary font-bold" : ""
              }`}
              aria-pressed={yt.playing}
              disabled={yt.tracks.length === 0}
              onClick={yt.toggle}
            >
              <Headphones size={13} weight="bold" />
              YT{yt.playing ? " on" : ""}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepTrack(-1)}
              aria-label="Previous track"
              className="grid size-8 place-items-center rounded-full border border-line bg-surface-2 text-fg transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <SkipBack size={14} weight="fill" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause" : "Play"}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-extrabold text-on-primary shadow-2xs transition-[filter,transform] duration-150 hover:brightness-95 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {playing ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
              {playing ? "Pause" : "Play"}
            </button>

            <button
              type="button"
              onClick={() => stepTrack(1)}
              aria-label="Next track"
              className="grid size-8 place-items-center rounded-full border border-line bg-surface-2 text-fg transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <SkipForward size={14} weight="fill" />
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-1">
        <input
          type="range"
          min={0}
          max={activeTrack.duration}
          value={elapsed}
          onChange={(e) => setElapsed(Number(e.target.value))}
          aria-label="Track progress"
          className="h-1.5 w-full cursor-pointer accent-primary"
        />
        <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-muted">
          <span>{fmtSec(elapsed)}</span>
          <span>{fmtSec(activeTrack.duration)}</span>
        </div>
      </div>
    </div>
  );
}
