"use client";

import type { Icon } from "@phosphor-icons/react";
import {
  BookOpen,
  CalendarBlank,
  ClipboardText,
  Desktop,
  Gift,
  Hammer,
  Medal,
  Palette,
  Sparkle,
  SunHorizon,
  Trophy,
  UserCircle,
  Vault,
} from "@phosphor-icons/react";
import type { DomainTint } from "@/components/ui/design-primitives";
import { cn } from "@/lib/utils";

export type IllustrationName =
  | "desk"
  | "calendar"
  | "horizon"
  | "clipboard"
  | "hammer"
  | "trophy"
  | "open-book"
  | "character-sheet"
  | "palette"
  | "sparkles-ai"
  | "vault"
  | "chest"
  | "rank-badge";

const TONE_VARS: Record<Exclude<DomainTint, "ink" | "neutral">, { tint: string; accent: string }> = {
  focus: { tint: "var(--domain-focus-tint)", accent: "var(--domain-focus-fill)" },
  notes: { tint: "var(--domain-notes-tint)", accent: "var(--domain-notes-fill)" },
  quests: { tint: "var(--domain-quests-tint)", accent: "var(--domain-quests-fill)" },
  stats: { tint: "var(--domain-stats-tint)", accent: "var(--domain-stats-fill)" },
  play: { tint: "var(--domain-play-tint)", accent: "var(--domain-play-fill)" },
  tools: { tint: "var(--domain-tools-tint)", accent: "var(--domain-tools-fill)" },
};

const ICON_MAP: Record<IllustrationName, Icon> = {
  desk: Desktop,
  calendar: CalendarBlank,
  horizon: SunHorizon,
  clipboard: ClipboardText,
  hammer: Hammer,
  trophy: Trophy,
  "open-book": BookOpen,
  "character-sheet": UserCircle,
  palette: Palette,
  "sparkles-ai": Sparkle,
  vault: Vault,
  chest: Gift,
  "rank-badge": Medal,
};

/**
 * Cohesive StudyQuest Studio Spot Scene illustration.
 * Uses layered Studio Arcs, domain-tinted medallion, and crisp Phosphor duotone iconography
 * across both Light and Obsidian Dark themes.
 */
export function Illustration({
  name,
  tone = "focus",
  rank = 0,
  className,
  decorative = true,
}: {
  name: IllustrationName;
  tone?: Exclude<DomainTint, "ink" | "neutral">;
  rank?: number;
  className?: string;
  decorative?: boolean;
}) {
  const { tint, accent } = TONE_VARS[tone];
  const SpotIcon = ICON_MAP[name] ?? Sparkle;

  return (
    <div
      aria-hidden={decorative ? true : undefined}
      className={cn(
        "relative grid size-20 shrink-0 place-items-center select-none pointer-events-none",
        className
      )}
    >
      {/* Concentric Studio Arcs */}
      <span
        className="absolute inset-0 rounded-full border border-dashed border-fg/15"
        aria-hidden
      />
      <span
        className="absolute inset-2 rounded-full border border-fg/10"
        style={{ background: `radial-gradient(circle, ${tint} 0%, transparent 72%)` }}
        aria-hidden
      />
      {/* Main Tinted Medallion */}
      <span
        className="relative z-10 grid size-12 place-items-center rounded-2xl border border-border-strong/25 bg-surface shadow-2xs"
        style={{ color: accent }}
      >
        <SpotIcon size={24} weight="duotone" />
      </span>
      {/* Accent Sparkle / Rank Pip */}
      <span
        className="absolute right-1.5 top-1.5 z-20 grid size-5 place-items-center rounded-full border border-border-strong/20 bg-primary text-[10px] font-black text-on-primary shadow-2xs"
      >
        {name === "rank-badge" && rank > 0 ? rank : "✦"}
      </span>
    </div>
  );
}
