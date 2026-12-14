"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const PALETTES = [
  { top: "#f2ff9e", mid: "#D9FF45", bot: "#8ab800", ring: "#D9FF45", darkFace: true },
  { top: "#c7b8ff", mid: "#7C5CFF", bot: "#4629b8", ring: "#a894ff", darkFace: false },
  { top: "#ffd0b5", mid: "#FF8B4A", bot: "#c24e16", ring: "#FF8B4A", darkFace: true },
  { top: "#a6fff3", mid: "#1FD6C1", bot: "#0c8577", ring: "#1FD6C1", darkFace: true },
  { top: "#ffb8d7", mid: "#FF5FA2", bot: "#b32463", ring: "#FF5FA2", darkFace: false },
  { top: "#b5dcff", mid: "#4DA3FF", bot: "#1b5eb8", ring: "#4DA3FF", darkFace: false },
];

function drawSeededStrobi(ctx: CanvasRenderingContext2D, size: number, seed: string, squash: number) {
  ctx.clearRect(0, 0, size, size);
  const s = size / 100;
  const h = hashSeed(seed || "strobi");
  const pal = PALETTES[h % PALETTES.length];
  const eye = (h >> 3) % 4; // 0: dot, 1: happy arcs, 2: glasses, 3: strobi pills
  const hat = (h >> 6) % 5; // 0: none, 1: sprout, 2: headphones, 3: crown, 4: beanie
  const blush = ((h >> 9) & 1) === 1;

  ctx.save();
  ctx.translate(size / 2, size / 2 + 2 * s);
  ctx.scale((1 + squash * 0.22) * s, (1 - squash * 0.18) * s);

  // Outer domain ring
  ctx.strokeStyle = pal.ring;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, -2, 44, 0, Math.PI * 2);
  ctx.stroke();

  // Headphones behind orb
  if (hat === 2) {
    ctx.strokeStyle = "#F6F4EE";
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.arc(0, -4, 38, Math.PI * 1.05, Math.PI * -0.05);
    ctx.stroke();
    ctx.fillStyle = "#D9FF45";
    ctx.beginPath();
    ctx.roundRect(-41, -12, 8, 18, 4);
    ctx.roundRect(33, -12, 8, 18, 4);
    ctx.fill();
  }

  // Glossy Strobi-style orb
  const grad = ctx.createRadialGradient(-10, -14, 4, 0, 0, 36);
  grad.addColorStop(0, pal.top);
  grad.addColorStop(0.5, pal.mid);
  grad.addColorStop(1, pal.bot);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 34, 0, Math.PI * 2);
  ctx.fill();

  // Top specular highlight
  ctx.fillStyle = "rgba(255,255,255,0.34)";
  ctx.beginPath();
  ctx.ellipse(-10, -14, 10, 5, -0.45, 0, Math.PI * 2);
  ctx.fill();

  // Hats / accessories
  if (hat === 1) {
    ctx.strokeStyle = "#D9FF45";
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -33);
    ctx.quadraticCurveTo(2, -43, 8, -45);
    ctx.stroke();
    ctx.fillStyle = "#D9FF45";
    ctx.beginPath();
    ctx.ellipse(10, -45, 6, 3.2, -0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (hat === 3) {
    ctx.fillStyle = "#F5C400";
    ctx.beginPath();
    ctx.moveTo(-12, -31);
    ctx.lineTo(-8, -43);
    ctx.lineTo(0, -36);
    ctx.lineTo(8, -43);
    ctx.lineTo(12, -31);
    ctx.closePath();
    ctx.fill();
  } else if (hat === 4) {
    ctx.fillStyle = "#F6F4EE";
    ctx.beginPath();
    ctx.arc(0, -16, 29, Math.PI * 1.1, Math.PI * -0.1);
    ctx.closePath();
    ctx.fill();
  }

  // Eyes
  const faceInk = pal.darkFace ? "#12110F" : "#FFFFFF";
  ctx.fillStyle = faceInk;
  ctx.strokeStyle = faceInk;
  ctx.lineCap = "round";

  [-11, 11].forEach((px) => {
    if (eye === 1) {
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(px - 5, 1);
      ctx.quadraticCurveTo(px, -6, px + 5, 1);
      ctx.stroke();
    } else if (eye === 2) {
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      ctx.strokeStyle = "#12110F";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(px - 7, -6, 14, 11, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#12110F";
      ctx.beginPath();
      ctx.arc(px, -0.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (eye === 3) {
      ctx.fillStyle = faceInk;
      ctx.beginPath();
      ctx.roundRect(px - 4, -7, 8, 15, 4);
      ctx.fill();
    } else {
      ctx.fillStyle = faceInk;
      ctx.beginPath();
      ctx.arc(px, -1, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  if (eye === 2) {
    ctx.strokeStyle = "#12110F";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-4, -1);
    ctx.lineTo(4, -1);
    ctx.stroke();
  }

  // Smile
  ctx.strokeStyle = eye === 2 ? "#12110F" : faceInk;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-6, 11);
  ctx.quadraticCurveTo(0, 16, 6, 11);
  ctx.stroke();

  if (blush) {
    ctx.fillStyle = "rgba(255, 95, 162, 0.38)";
    ctx.beginPath();
    ctx.ellipse(-19, 8, 4.5, 2.6, 0, 0, Math.PI * 2);
    ctx.ellipse(19, 8, 4.5, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function SeededAvatar({
  seed = "strobi",
  size = 32,
  className,
}: {
  seed?: string;
  size?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [squash, setSquash] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetPx = Math.max(24, Math.round(size * dpr));
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSeededStrobi(ctx, size, seed, squash);
  }, [seed, size, squash]);

  return (
    <span
      onClick={() => {
        setSquash(1);
        window.setTimeout(() => setSquash(0), 140);
      }}
      className={cn("inline-grid shrink-0 place-items-center overflow-hidden rounded-full", className)}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <canvas ref={canvasRef} style={{ width: size, height: size }} className="block" />
    </span>
  );
}
