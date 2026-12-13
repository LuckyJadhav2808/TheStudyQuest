"use client";
import type { ReactNode } from "react";
import { BentoCard, type BentoCardProps } from "@/components/shell/BentoCard";
import { Segmented } from "@/components/ui/misc";
import { BlobBackdrop } from "@/components/shapes";
import { StrobiFace, type StrobiPose } from "@/features/strobi/StrobiFace";
import { Illustration, type IllustrationName } from "@/components/illustrations/Illustration";
import { cn } from "@/lib/utils";

export type DomainTint = "focus" | "notes" | "quests" | "stats" | "play" | "tools" | "ink" | "neutral";

const TINT_CLASS: Record<DomainTint, string> = {
  focus: "bg-[var(--domain-focus-tint)]",
  notes: "bg-[var(--domain-notes-tint)]",
  quests: "bg-[var(--domain-quests-tint)]",
  stats: "bg-[var(--domain-stats-tint)]",
  play: "bg-[var(--domain-play-tint)]",
  tools: "bg-[var(--domain-tools-tint)]",
  ink: "surface-inverse",
  neutral: "",
};

const BLOB_COLOR: Record<DomainTint, string> = {
  focus: "var(--domain-focus-fill)",
  notes: "var(--domain-notes-fill)",
  quests: "var(--domain-quests-fill)",
  stats: "var(--domain-stats-fill)",
  play: "var(--domain-play-fill)",
  tools: "var(--domain-tools-fill)",
  ink: "var(--domain-notes-fill)",
  neutral: "var(--domain-notes-tint)",
};

/** Stretching page grid: forces rows to fill available viewport height (minmax(0, 1fr)). */
export function PageGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      style={{ gap: "var(--gutter, 16px)" }}
      className={cn("grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]", className)}
    >
      {children}
    </div>
  );
}

/** HeroCard: domain-tinted BentoCard with optional blob backdrop and 4px hard offset shadow. */
export function HeroCard({
  tint = "notes",
  hardShadow = true,
  withBlob = true,
  className,
  ...rest
}: BentoCardProps & {
  tint?: DomainTint;
  hardShadow?: boolean;
  withBlob?: boolean;
}) {
  return (
    <BentoCard
      blob={
        withBlob && !rest.blob
          ? { preset: 0, color: BLOB_COLOR[tint], className: "-bottom-24 -right-16 size-80 opacity-35" }
          : rest.blob
      }
      className={cn(
        "h-full !rounded-[28px]",
        TINT_CLASS[tint],
        hardShadow && "!shadow-[var(--shadow-hard)]",
        className
      )}
      {...rest}
    />
  );
}

/** StatChip: uppercase 11px label above a large tabular-nums Bricolage figure. */
export function StatChip({
  label,
  value,
  sub,
  size = "md",
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const valCls =
    size === "lg"
      ? "text-4xl sm:text-5xl"
      : size === "sm"
      ? "text-lg sm:text-xl"
      : "text-2xl sm:text-3xl";

  return (
    <div
      className={cn(
        "flex flex-col justify-center rounded-2xl border border-line/30 bg-surface/80 px-3.5 py-2.5",
        className
      )}
    >
      <span className="text-[13px] font-semibold text-muted leading-none">
        {label}
      </span>
      <span className={cn("font-display num mt-1 font-extrabold leading-none text-fg", valCls)}>
        {value}
      </span>
      {sub && <span className="mt-1 text-[13px] text-muted truncate">{sub}</span>}
    </div>
  );
}

/** GhostList: faded placeholder cards at 40% opacity hinting at what will appear. */
export function GhostList({
  count = 3,
  label = "Item",
  className,
}: {
  count?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div aria-hidden className={cn("flex w-full flex-col gap-2 opacity-40 pointer-events-none select-none", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex items-center justify-between rounded-2xl border border-dashed border-line/50 bg-soft/60 px-3 py-2.5"
        >
          <div className="flex items-center gap-2.5">
            <span className="size-4 rounded-full border border-line/50 bg-surface" />
            <span className="h-2.5 rounded-full bg-fg/20" style={{ width: `${90 + ((i * 37) % 60)}px` }} />
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted">{label}</span>
        </div>
      ))}
    </div>
  );
}

/** EmptyState: vertically centered Strobi pose or spot illustration + witty line + CTA + optional ghost placeholders. */
export function EmptyState({
  title,
  hint,
  action,
  mood = "idle",
  illustration,
  tone = "focus",
  ghostCount = 0,
  ghostLabel,
  className,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  mood?: StrobiPose;
  illustration?: IllustrationName;
  tone?: Exclude<DomainTint, "ink" | "neutral">;
  ghostCount?: number;
  ghostLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-hidden p-5 text-center", className)}>
      {/* Studio Arcs spot backdrop */}
      <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
        <div className="size-64 rounded-full border border-dashed border-fg/10" />
        <div className="absolute size-44 rounded-full border border-fg/10" />
      </div>
      <div className="relative z-10 flex max-w-xs flex-col items-center gap-2.5">
        {illustration ? (
          <div className="relative">
            <Illustration name={illustration} tone={tone} className="size-20" />
            <div className="absolute -bottom-1 -left-1 rounded-full border border-line bg-surface p-0.5 shadow-2xs">
              <StrobiFace mood={mood} size={22} />
            </div>
          </div>
        ) : (
          <StrobiFace mood={mood} size={56} />
        )}
        <h3 className="font-display text-lg font-extrabold leading-tight text-fg">{title}</h3>
        {hint && <p className="text-xs text-muted leading-relaxed">{hint}</p>}
        {action && <div className="mt-1">{action}</div>}
      </div>
      {ghostCount > 0 && (
        <div className="relative z-10 w-full max-w-xs">
          <GhostList count={ghostCount} label={ghostLabel} />
        </div>
      )}
    </div>
  );
}

/** ToolTile: icon, label, and 1-line description for tool picker grids. */
export function ToolTile({
  icon,
  label,
  desc,
  active = false,
  onClick,
  color = "var(--domain-tools-tint)",
}: {
  icon: ReactNode;
  label: string;
  desc: string;
  active?: boolean;
  onClick: () => void;
  color?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start gap-1.5 rounded-[20px] border-[1.5px] p-3 text-left transition hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer",
        active
          ? "border-border-strong bg-primary text-on-primary shadow-[2px_2px_0_var(--line)]"
          : "border-line/40 bg-surface hover:border-border-strong hover:bg-soft/60"
      )}
    >
      <span
        className="grid size-9 place-items-center rounded-xl border border-border-strong/40 text-ink shrink-0"
        style={{ background: active ? "var(--surface)" : color }}
      >
        {icon}
      </span>
      <span className="font-display text-sm font-extrabold leading-tight">{label}</span>
      <span className="text-[11px] opacity-75 line-clamp-1 leading-tight">{desc}</span>
    </button>
  );
}

export { Segmented as SegmentedPill };
