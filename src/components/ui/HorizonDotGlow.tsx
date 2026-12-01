"use client";

/**
 * Subtle bottom-anchored atmospheric horizon glow + fine dot-matrix mesh
 * (only visible in dark/obsidian mode when `obsidianOnly` is true).
 */
export function HorizonDotGlow({
  obsidianOnly = true,
  className = "",
}: {
  obsidianOnly?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-0 h-[52vh] overflow-hidden ${
        obsidianOnly ? "sq-horizon-obsidian-only" : ""
      } ${className}`}
    >
      {/* Multi-stop horizon luminescence: muted teal-slate left, deep cobalt right */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(62% 85% at 24% 100%, rgba(56, 114, 130, 0.36) 0%, transparent 72%), radial-gradient(68% 92% at 78% 100%, rgba(37, 99, 235, 0.38) 0%, transparent 74%), radial-gradient(45% 60% at 50% 100%, rgba(56, 189, 248, 0.14) 0%, transparent 70%)",
        }}
      />
      {/* Fine dot-matrix mesh fading upward into the dark canvas */}
      <div
        className="absolute inset-0 opacity-65"
        style={{
          backgroundImage: "radial-gradient(rgba(210, 230, 255, 0.34) 1px, transparent 1px)",
          backgroundSize: "9px 9px",
          maskImage: "linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, transparent 92%)",
          WebkitMaskImage: "linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, transparent 92%)",
        }}
      />
    </div>
  );
}
