"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { Panels } from "@/components/shell/Panels";
import { BentoCard } from "@/components/shell/BentoCard";
import { HeroCard } from "@/components/ui/design-primitives";
import { PageFrame } from "@/components/ui/misc";
import { db } from "@/core/db";
import { gameRepo, skillsRepo } from "@/core/repos";
import { useGame } from "@/core/settings";
import { SKILLS, type Branch, type SkillDef } from "@/content/skills";
import { strobiSay } from "@/features/strobi/toast";

const BRANCH_X: Record<Branch, number> = { Focus: 15, Combat: 50, Beast: 85 };
export function SkillsPage() {
  const g = useGame();
  const owned = useLiveQuery(() => db.skills.toArray(), [], []);
  const [sel, setSel] = useState<SkillDef>(SKILLS[0]);
  const [branch, setBranch] = useState<"All" | Branch>("All");
  const has = (id: string) => owned.some((o) => o.id === id);
  const avail = (s: SkillDef) => !has(s.id) && s.requires.every(has) && g.skillPoints >= s.cost;
  const unlock = async (s: SkillDef) => {
    if (!avail(s)) return strobiSay(has(s.id) ? "Already unlocked." : "Needs a prerequisite or more skill points.", "tip");
    await skillsRepo.unlock(s.id);
    await gameRepo.mutate((x) => ({ ...x, skillPoints: x.skillPoints - s.cost }));
    strobiSay(`${s.name} unlocked. ${s.desc}.`, "levelup");
  };
  const tree = (
    <HeroCard
      tint="play"
      hardShadow
      title="Skill tree"
      subtitle="Earn a point every level. Passives apply automatically."
      action={<span className="chip bg-primary text-on-primary num">{g.skillPoints} points</span>}
      className="h-full"
    >
      <div className="min-h-0 flex-1">
        {/* Mobile Branch Filter + Tap List */}
        <div className="flex h-full flex-col gap-3 md:hidden">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            {(["All", "Focus", "Combat", "Beast"] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBranch(b)}
                className={`chip !min-h-[44px] text-[13px] font-bold ${branch === b ? "bg-surface-inverse text-on-inverse" : ""}`}
              >
                {b}
              </button>
            ))}
          </div>
          <div className="scroll-thin flex-1 space-y-2 overflow-y-auto pr-1">
            {SKILLS.filter((s) => branch === "All" || s.branch === branch).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSel(s)}
                className={`tile flex w-full items-center justify-between gap-3 border-[1.5px] text-left transition-colors ${
                  sel.id === s.id ? "border-border-strong bg-surface" : "border-transparent bg-surface/70"
                }`}
              >
                <div className="min-w-0">
                  <p className="font-bold text-sm">{s.name}</p>
                  <p className="text-[13px] text-muted">{s.branch} · {s.cost} pt</p>
                </div>
                <span className={`chip !min-h-7 text-[13px] font-bold ${has(s.id) ? "bg-primary text-on-primary" : ""}`}>
                  {has(s.id) ? "Unlocked" : avail(s) ? "Ready" : "Locked"}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Desktop Interactive SVG Tree */}
        <svg viewBox="0 0 100 100" className="hidden md:block size-full" role="group" aria-label="Skill tree" preserveAspectRatio="xMidYMid meet">
          {(Object.keys(BRANCH_X) as Branch[]).map((b) => <text key={b} x={BRANCH_X[b]} y={5} textAnchor="middle" fontSize="4" fontWeight="800" fill="var(--fg)" fontFamily="var(--font-display)">{b}</text>)}
          {SKILLS.flatMap((s) => s.requires.map((r) => { const p = SKILLS.find((x) => x.id === r); return p ? <line key={s.id + r} x1={p.x} y1={p.y} x2={s.x} y2={s.y} stroke={has(r) && has(s.id) ? "var(--domain-notes-fill)" : "var(--muted)"} strokeWidth="1" strokeDasharray={has(r) ? "0" : "2 2"} /> : null; }))}
          {SKILLS.map((s) => (
            <g key={s.id} tabIndex={0} role="button" aria-label={`${s.name}. ${has(s.id) ? "Unlocked" : avail(s) ? "Available" : "Locked"}`} onClick={() => setSel(s)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSel(s); }} style={{ cursor: "pointer" }}>
              <circle cx={s.x} cy={s.y} r={sel.id === s.id ? 7.5 : 6.5} fill={has(s.id) ? "var(--primary)" : avail(s) ? "var(--surface)" : "var(--soft)"} stroke={avail(s) ? "var(--domain-notes-fill)" : "var(--fg)"} strokeWidth={avail(s) ? 1.6 : 0.8} />
              <text x={s.x} y={s.y + 1.4} textAnchor="middle" fontSize="4" fontWeight="800" fill={has(s.id) ? "var(--on-primary)" : "var(--fg)"}>{s.cost}</text>
              <text x={s.x} y={s.y + 11.5} textAnchor="middle" fontSize="3" fill="var(--fg)">{s.name}</text>
            </g>
          ))}
        </svg>
      </div>
    </HeroCard>
  );
  const detail = (
    <BentoCard title={sel.name} subtitle={`${sel.branch} branch`} className="h-full" bodyClassName="gap-3 justify-between">
      <div className="space-y-2">
        <p className="text-sm">{sel.desc}</p>
        <p className="text-[13px] text-muted">Cost: {sel.cost} point{sel.cost > 1 ? "s" : ""}. {sel.requires.length ? `Requires ${sel.requires.map((r) => SKILLS.find((x) => x.id === r)?.name).join(", ")}.` : "No prerequisites."}</p>
      </div>
      <button className="btn btn-lime !min-h-[44px] sm:!min-h-9 text-[13px] self-start" disabled={!avail(sel)} onClick={() => void unlock(sel)}>{has(sel.id) ? "Unlocked" : "Unlock"}</button>
    </BentoCard>
  );
  return (
    <PageFrame title="Skills" subtitle="Three branches of passive power.">
      <Panels className="lg:grid-cols-12" panels={[{ id: "t", label: "Tree", className: "lg:col-span-8", node: tree }, { id: "d", label: "Details", className: "lg:col-span-4", node: detail }]} />
    </PageFrame>
  );
}
