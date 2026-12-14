"use client";

import { useEffect, useRef } from "react";
import type { Mood } from "./store";

export type StrobiPose =
  | Mood
  | "cheering"
  | "worried"
  | "reading"
  | "headphones"
  | "sparkle"
  | "sad-no-streak";

// Single shared pointer state so N Strobi instances never attach N window listeners.
const pointer = { x: 0, y: 0, movedAt: 0 };
const subscribers = new Set<() => void>();
let listenerAttached = false;

function ensurePointerListener() {
  if (listenerAttached || typeof window === "undefined") return;
  listenerAttached = true;
  window.addEventListener(
    "pointermove",
    (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      pointer.movedAt = performance.now();
      subscribers.forEach((fn) => fn());
    },
    { passive: true }
  );
}

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function drawStrobiFrame(
  ctx: CanvasRenderingContext2D,
  size: number,
  mood: StrobiPose,
  level: number,
  seed: string | undefined,
  gazeX: number,
  gazeY: number,
  squash: number,
  blink: number,
  t: number
) {
  ctx.clearRect(0, 0, size, size);

  const scale = size / 100;
  const cx = size / 2;
  const bob =
    mood === "sleepy"
      ? Math.sin(t * 1.4) * 1.2 * scale
      : mood === "angry"
        ? Math.sin(t * 11) * 1.4 * scale
        : mood === "idle" || mood === "sad" || mood === "sad-no-streak"
          ? 0
          : Math.sin(t * 2.8) * 1.8 * scale;
  const cy = size / 2 + 2 * scale + bob;
  const sx = 1 + squash * 0.45;
  const sy = 1 - squash * 0.36;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(sx * scale, sy * scale);

  // Soft ambient aura for celebratory / focus / alert moods
  if (
    mood === "celebrate" ||
    mood === "cheer" ||
    mood === "cheering" ||
    mood === "sparkle" ||
    mood === "headphones" ||
    mood === "angry" ||
    mood === "sad"
  ) {
    const auraColor =
      mood === "headphones"
        ? "rgba(31, 214, 193, 0.28)"
        : mood === "angry"
          ? "rgba(255, 84, 84, 0.36)"
          : mood === "sad"
            ? "rgba(255, 139, 74, 0.28)"
            : "rgba(217, 255, 69, 0.34)";
    const aura = ctx.createRadialGradient(0, 0, 18, 0, 0, 48);
    aura.addColorStop(0, auraColor);
    aura.addColorStop(1, "transparent");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.fill();
  }

  // Headphones behind body
  if (mood === "headphones") {
    ctx.strokeStyle = "#1B1A17";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, -2, 42, Math.PI * 1.06, Math.PI * -0.06);
    ctx.stroke();
    ctx.fillStyle = "#D9FF45";
    ctx.beginPath();
    ctx.roundRect(-45, -10, 9, 20, 4.5);
    ctx.roundRect(36, -10, 9, 20, 4.5);
    ctx.fill();
  }

  // Main orb body (tints coral-red when angry, muted cool blue when sad)
  const bodyGrad = ctx.createRadialGradient(-10, -12, 4, 0, 0, 38);
  if (mood === "angry") {
    bodyGrad.addColorStop(0, "#ffb0a8");
    bodyGrad.addColorStop(0.48, "#f04c4c");
    bodyGrad.addColorStop(1, "#9e1c28");
  } else if (mood === "sad" || mood === "sad-no-streak") {
    bodyGrad.addColorStop(0, "#a8c9ff");
    bodyGrad.addColorStop(0.52, "#3a78d8");
    bodyGrad.addColorStop(1, "#1a428a");
  } else {
    bodyGrad.addColorStop(0, "#9ccbff");
    bodyGrad.addColorStop(0.52, "#2E8BFF");
    bodyGrad.addColorStop(1, "#1757c4");
  }
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 36, 0, Math.PI * 2);
  ctx.fill();

  // Top glossy highlight
  ctx.fillStyle = "rgba(255,255,255,0.28)";
  ctx.beginPath();
  ctx.ellipse(-10, -15, 11, 5.5, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Eyes following cursor
  const ex = gazeX * 5.2;
  const ey = gazeY * 3.6;
  const eyeOpen = Math.max(0.14, 1 - blink);

  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineCap = "round";

  [-11.5, 11.5].forEach((ox, idx) => {
    const px = ox + ex;
    const py = -1 + ey;

    if (mood === "happy" || mood === "cheer" || mood === "cheering" || mood === "celebrate" || mood === "sparkle") {
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(px - 5.5, py + 2);
      ctx.quadraticCurveTo(px, py - 7, px + 5.5, py + 2);
      ctx.stroke();
    } else if (mood === "sad" || mood === "sad-no-streak") {
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(px - 5.5, py - 2);
      ctx.quadraticCurveTo(px, py + 6, px + 5.5, py - 2);
      ctx.stroke();
    } else if (mood === "angry") {
      const h = 12 * eyeOpen;
      ctx.beginPath();
      ctx.roundRect(px - 4.5, py - h / 2 + 1, 9, h, 4.5);
      ctx.fill();
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      if (idx === 0) {
        ctx.moveTo(px - 7, py - 12);
        ctx.lineTo(px + 6, py - 7);
      } else {
        ctx.moveTo(px + 7, py - 12);
        ctx.lineTo(px - 6, py - 7);
      }
      ctx.stroke();
    } else if (mood === "sleepy") {
      ctx.beginPath();
      ctx.roundRect(px - 6, py + 1, 12, 3.6, 1.8);
      ctx.fill();
    } else if ((mood === "thinking" || mood === "reading") && idx === 0) {
      const h = 11 * eyeOpen;
      ctx.beginPath();
      ctx.roundRect(px - 4.2, py - h / 2, 8.4, h, 4.2);
      ctx.fill();
    } else if (mood === "alert" || mood === "worried") {
      const h = 21 * eyeOpen;
      ctx.beginPath();
      ctx.roundRect(px - 4.5, py - h / 2, 9, h, 4.5);
      ctx.fill();
    } else {
      const h = 17 * eyeOpen;
      ctx.beginPath();
      ctx.roundRect(px - 4.2, py - h / 2, 8.4, h, 4.2);
      ctx.fill();
    }
  });

  // Rosy cheeks on happy / celebrate / cheer, tear drop on sad
  if (mood === "happy" || mood === "cheer" || mood === "cheering" || mood === "celebrate") {
    ctx.fillStyle = "rgba(255, 139, 74, 0.45)";
    ctx.beginPath();
    ctx.ellipse(-19 + ex * 0.4, 9 + ey * 0.4, 4.5, 2.6, 0, 0, Math.PI * 2);
    ctx.ellipse(19 + ex * 0.4, 9 + ey * 0.4, 4.5, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === "sad") {
    ctx.fillStyle = "#93C5FD";
    ctx.beginPath();
    ctx.arc(17 + ex * 0.4, 9 + ey * 0.4 + ((t * 6) % 5), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Level 5+ tiny golden crown, or seed-based accessory (sprout / star antenna)
  if (level >= 5) {
    ctx.fillStyle = "#F5C400";
    ctx.beginPath();
    ctx.moveTo(-10, -34);
    ctx.lineTo(-7, -43);
    ctx.lineTo(0, -38);
    ctx.lineTo(7, -43);
    ctx.lineTo(10, -34);
    ctx.closePath();
    ctx.fill();
  } else if (seed && mood !== "headphones") {
    const trait = hashSeed(seed) % 4;
    if (trait === 1) {
      // Tiny lime sprout
      ctx.strokeStyle = "#D9FF45";
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -35);
      ctx.quadraticCurveTo(2, -43, 8, -45);
      ctx.stroke();
      ctx.fillStyle = "#D9FF45";
      ctx.beginPath();
      ctx.ellipse(9, -45, 5.5, 2.8, -0.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (trait === 2) {
      // Mini antenna orb
      ctx.strokeStyle = "#F6F4EE";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, -35);
      ctx.lineTo(0, -43);
      ctx.stroke();
      ctx.fillStyle = "#1FD6C1";
      ctx.beginPath();
      ctx.arc(0, -45, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (trait === 3) {
      // Subtle domain ring
      ctx.strokeStyle = "rgba(217, 255, 69, 0.7)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 39, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();

  // Floating props outside squash transform
  if (mood === "celebrate" || mood === "sparkle" || level >= 15) {
    ctx.fillStyle = "#D9FF45";
    [
      [-36, -28],
      [35, -30],
      [38, 12],
    ].forEach(([sx0, sy0], i) => {
      const r = (2.4 + Math.sin(t * 4 + i) * 0.8) * scale;
      ctx.beginPath();
      ctx.arc(cx + sx0 * scale, cy + sy0 * scale, Math.max(1, r), 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

/**
 * Interactive 2D Canvas Strobi mascot.
 * Lightweight (~4 KB, zero WebGL) with shared cursor-tracking gaze, natural blinking,
 * and click squash physics that automatically pauses when idle to save battery.
 */
export function StrobiFace({
  mood = "idle",
  size = 48,
  level = 0,
  seed,
  className,
}: {
  mood?: StrobiPose;
  size?: number;
  level?: number;
  seed?: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef({
    gazeX: 0,
    gazeY: 0,
    squash: 0,
    squashVel: 0,
    blink: 0,
    nextBlinkAt: 2200,
    rafId: 0,
    wake: () => {},
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    ensurePointerListener();

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const st = stateRef.current;
    let running = false;

    const step = (now: number) => {
      if (document.hidden) {
        running = false;
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPx = Math.max(16, Math.round(size * dpr));
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        running = false;
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (reducedMotion) {
        drawStrobiFrame(ctx, size, mood, level, seed, 0, 0, 0, 0, 0);
        running = false;
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const centerX = (rect.left + rect.width / 2) / (window.innerWidth || 1) * 2 - 1;
      const centerY = (rect.top + rect.height / 2) / (window.innerHeight || 1) * 2 - 1;
      const tx = Math.max(-1, Math.min(1, (pointer.x - centerX) * 1.8));
      const ty = Math.max(-1, Math.min(1, (pointer.y - centerY) * 1.8));

      st.gazeX += (tx - st.gazeX) * 0.18;
      st.gazeY += (ty - st.gazeY) * 0.18;

      st.squashVel += -st.squash * 0.24;
      st.squashVel *= 0.76;
      st.squash += st.squashVel;

      if (now >= st.nextBlinkAt) {
        st.blink = 1;
        st.nextBlinkAt = now + 2600 + Math.random() * 2400;
      }
      st.blink *= 0.7;

      drawStrobiFrame(ctx, size, mood, level, seed, st.gazeX, st.gazeY, st.squash, st.blink, now * 0.001);

      const recentMove = now - pointer.movedAt < 750;
      const settling =
        Math.abs(tx - st.gazeX) > 0.015 ||
        Math.abs(ty - st.gazeY) > 0.015 ||
        Math.abs(st.squash) > 0.008 ||
        Math.abs(st.squashVel) > 0.008 ||
        st.blink > 0.02;
      const activeMood =
        mood === "celebrate" ||
        mood === "cheer" ||
        mood === "cheering" ||
        mood === "sparkle" ||
        mood === "sleepy" ||
        mood === "angry" ||
        mood === "sad";

      if (recentMove || settling || activeMood) {
        st.rafId = requestAnimationFrame(step);
      } else {
        running = false;
      }
    };

    const wake = () => {
      if (running || document.hidden) return;
      running = true;
      st.rafId = requestAnimationFrame(step);
    };
    st.wake = wake;

    subscribers.add(wake);
    // Periodic blink wakeup when visible
    const blinkInterval = window.setInterval(() => {
      if (!document.hidden && !reducedMotion) {
        st.nextBlinkAt = performance.now();
        wake();
      }
    }, 3600);

    wake();

    return () => {
      subscribers.delete(wake);
      window.clearInterval(blinkInterval);
      cancelAnimationFrame(st.rafId);
    };
  }, [mood, size, level, seed]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={className ? undefined : { width: size, height: size }}
      onPointerDown={() => {
        stateRef.current.squashVel = 0.22;
        stateRef.current.wake();
      }}
      className={className}
      role="img"
      aria-label={`Strobi, ${mood}`}
    />
  );
}
