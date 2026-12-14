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
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[52vh] overflow-hidden ${
        obsidianOnly ? "sq-horizon-obsidian-only" : ""
      } ${className}`}
    >
      {/* Multi-stop horizon luminescence: subtle Nocturne Lime + muted Violet */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(62% 85% at 24% 100%, rgba(200, 240, 58, 0.09) 0%, transparent 72%), radial-gradient(68% 92% at 78% 100%, rgba(165, 139, 255, 0.08) 0%, transparent 74%)",
        }}
      />
      {/* Fine warm dot-matrix mesh fading upward into the dark canvas */}
      <div
        className="absolute inset-0 opacity-50"
        style={{
          backgroundImage: "radial-gradient(rgba(242, 239, 231, 0.18) 1px, transparent 1px)",
          backgroundSize: "9px 9px",
          maskImage: "linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, transparent 92%)",
          WebkitMaskImage: "linear-gradient(to top, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 45%, transparent 92%)",
        }}
      />
    </div>
  );
}
