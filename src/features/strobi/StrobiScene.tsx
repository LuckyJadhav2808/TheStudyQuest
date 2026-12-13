"use client";

import { StrobiFace } from "./StrobiFace";
import { useStrobi } from "./store";

/**
 * Unified lightweight 2D Canvas Strobi scene wrapper.
 * Replaces the heavy Three.js WebGL scene so every view uses the same fast mascot.
 */
export default function StrobiScene() {
  const mood = useStrobi((s) => s.mood);

  return (
    <div className="grid size-full place-items-center">
      <StrobiFace mood={mood} size={96} className="size-full" />
    </div>
  );
}
