"use client";

import { useEffect, useRef } from "react";

const SPECIES_THEME: Record<string, { main: string; belly: string }> = {
  noctis: { main: "#7C5CFF", belly: "#E8E4FF" },
  whiskers: { main: "#FF8B4A", belly: "#FFE2D2" },
  ignis: { main: "#EF4444", belly: "#FEE2E2" },
  kitsune: { main: "#F59E0B", belly: "#FEF3C7" },
  luna: { main: "#1FD6C1", belly: "#D2F7F2" },
};

interface Spark {
  x: number;
  y: number;
  vy: number;
  life: number;
}

/**
 * Interactive 2D Canvas PetSprite.
 * Supports all 5 species, 5 stages (Egg -> Legendary), accessories, optional hatch/evo ring,
 * gentle breathing, natural blinking, and tap squash-and-stretch reactions.
 */
export function PetSprite({
  species,
  stage,
  accessory,
  size = 120,
  sleepy = false,
  interactive = false,
  progress,
}: {
  species: string;
  stage: number;
  accessory?: string;
  size?: number;
  sleepy?: boolean;
  interactive?: boolean;
  progress?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef({
    squash: 0,
    squashVel: 0,
    blink: 0,
    nextBlink: 2200,
    sparks: [] as Spark[],
    rafId: 0,
    wake: () => {},
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const pal = SPECIES_THEME[species] ?? SPECIES_THEME.noctis;
    const st = animRef.current;
    let running = false;

    const draw = (now: number) => {
      if (document.hidden) {
        running = false;
        return;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        running = false;
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      if (!reducedMotion) {
        st.squashVel += -st.squash * 0.22;
        st.squashVel *= 0.76;
        st.squash += st.squashVel;
        if (interactive && now >= st.nextBlink) {
          st.blink = 1;
          st.nextBlink = now + 2400 + Math.random() * 2400;
        }
        st.blink *= 0.72;
      }

      const scale = size / 120;
      const cx = size / 2;
      const cy = size / 2 + 4 * scale;

      // Optional hatch/evolution progress ring
      if (typeof progress === "number") {
        const ringR = size * 0.43;
        ctx.strokeStyle = "rgba(120,120,130,0.18)";
        ctx.lineWidth = Math.max(3, 4.5 * scale);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(cx, cy - 2 * scale, ringR, 0, Math.PI * 2);
        ctx.stroke();

        const clamped = Math.max(0.02, Math.min(1, progress));
        ctx.strokeStyle = pal.main;
        ctx.beginPath();
        ctx.arc(cx, cy - 2 * scale, ringR, -Math.PI / 2, -Math.PI / 2 + clamped * Math.PI * 2);
        ctx.stroke();
      }

      const breath = interactive && !reducedMotion ? Math.sin(now * 0.0028) : 0;

      // Ground shadow
      if (interactive) {
        ctx.fillStyle = "rgba(0,0,0,0.12)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 32 * scale, (22 - breath * 1.5) * scale, 5.5 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(cx, cy + breath * 2.2 * scale);
      ctx.scale((1 + st.squash * 0.45) * scale, (1 - st.squash * 0.35) * scale);

      if (stage === 0) {
        // Egg
        ctx.fillStyle = pal.belly;
        ctx.beginPath();
        ctx.ellipse(0, 0, 24, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = pal.main;
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.fillStyle = pal.main;
        ctx.beginPath();
        ctx.arc(-8, -9, 4.2, 0, Math.PI * 2);
        ctx.arc(9, 6, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const r = 21 + stage * 3.5;

        // Legendary aura
        if (stage >= 4) {
          ctx.fillStyle = "rgba(217,255,69,0.28)";
          ctx.beginPath();
          ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
          ctx.fill();
        }

        // Ears / horns
        ctx.fillStyle = pal.main;
        ctx.strokeStyle = "#12110F";
        ctx.lineWidth = 2;
        if (species === "luna") {
          ctx.beginPath();
          ctx.ellipse(-10, -r - 8, 5.5, 14, -0.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(10, -r - 8, 5.5, 14, 0.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(-r * 0.72, -r * 0.45);
          ctx.lineTo(-r * 0.52, -r - 10);
          ctx.lineTo(-r * 0.15, -r * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(r * 0.72, -r * 0.45);
          ctx.lineTo(r * 0.52, -r - 10);
          ctx.lineTo(r * 0.15, -r * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Body
        ctx.fillStyle = pal.main;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.92, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Belly patch
        ctx.fillStyle = pal.belly;
        ctx.beginPath();
        ctx.ellipse(0, r * 0.25, r * 0.56, r * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();

        // Eyes
        const eyeH = sleepy ? 2 : Math.max(1.6, 7.5 * (1 - st.blink));
        ctx.fillStyle = "#12110F";
        ctx.beginPath();
        ctx.ellipse(-r * 0.3, -4, 3.6, eyeH * 0.65, 0, 0, Math.PI * 2);
        ctx.ellipse(r * 0.3, -4, 3.6, eyeH * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();

        // Smile
        if (!sleepy) {
          ctx.strokeStyle = "#12110F";
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.arc(0, 1, 4, 0.2, Math.PI - 0.2);
          ctx.stroke();
        }

        // Accessories
        if (accessory === "crown") {
          ctx.fillStyle = "#F5C400";
          ctx.beginPath();
          ctx.moveTo(-11, -r + 2);
          ctx.lineTo(-8, -r - 9);
          ctx.lineTo(0, -r - 3);
          ctx.lineTo(8, -r - 9);
          ctx.lineTo(11, -r + 2);
          ctx.closePath();
          ctx.fill();
        } else if (accessory === "partyhat") {
          ctx.fillStyle = "#D9FF45";
          ctx.beginPath();
          ctx.moveTo(-9, -r + 3);
          ctx.lineTo(0, -r - 16);
          ctx.lineTo(9, -r + 3);
          ctx.closePath();
          ctx.fill();
        } else if (accessory === "wizard") {
          ctx.fillStyle = "#4B33C9";
          ctx.beginPath();
          ctx.moveTo(-12, -r + 3);
          ctx.lineTo(2, -r - 20);
          ctx.lineTo(12, -r + 3);
          ctx.closePath();
          ctx.fill();
        } else if (accessory === "glasses") {
          ctx.strokeStyle = "#12110F";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(-r * 0.3, -4, 6.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(r * 0.3, -4, 6.5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (accessory === "scarf") {
          ctx.fillStyle = "#FF5A4A";
          ctx.beginPath();
          ctx.roundRect(-r * 0.68, r * 0.54, r * 1.36, 8, 4);
          ctx.fill();
        }
      }
      ctx.restore();

      // Tap reaction sparkles
      if (st.sparks.length > 0) {
        st.sparks = st.sparks.filter((s) => s.life > 0.05);
        st.sparks.forEach((s) => {
          s.y += s.vy * scale;
          s.life *= 0.92;
          ctx.save();
          ctx.globalAlpha = s.life;
          ctx.fillStyle = "#D9FF45";
          ctx.beginPath();
          ctx.arc(cx + s.x * scale, cy + s.y * scale, 3.8 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      }

      const settling =
        Math.abs(st.squash) > 0.008 ||
        Math.abs(st.squashVel) > 0.008 ||
        st.blink > 0.02 ||
        st.sparks.length > 0;

      if ((interactive && !reducedMotion) || settling) {
        st.rafId = requestAnimationFrame(draw);
      } else {
        running = false;
      }
    };

    const wake = () => {
      if (running || document.hidden) return;
      running = true;
      st.rafId = requestAnimationFrame(draw);
    };
    st.wake = wake;
    wake();

    return () => {
      running = false;
      cancelAnimationFrame(st.rafId);
    };
  }, [species, stage, accessory, size, sleepy, interactive, progress]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      onPointerDown={
        interactive
          ? () => {
              const st = animRef.current;
              st.squashVel = 0.24;
              for (let i = 0; i < 4; i++) {
                st.sparks.push({
                  x: (Math.random() - 0.5) * 44,
                  y: -16,
                  vy: -0.9 - Math.random() * 0.5,
                  life: 1,
                });
              }
              st.wake();
            }
          : undefined
      }
      className={interactive ? "block cursor-pointer select-none" : "block shrink-0"}
      role="img"
      aria-label={`${species}, ${["egg", "baby", "teen", "adult", "legendary"][stage] ?? "companion"} stage`}
    />
  );
}
