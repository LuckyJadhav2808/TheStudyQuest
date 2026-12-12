"use client";
import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle, LockSimple, Sparkle } from "@phosphor-icons/react";
import { Segmented } from "@/components/ui/misc";
import { MarkdownView } from "@/lib/MarkdownView";
import type { ConceptEdge, ConceptNode, LessonPlanStep } from "@/types/tutor";

export function LessonDagMap({
  nodes,
  edges,
  lessonPlan,
  onSelectStep,
  onApprovePlan,
}: {
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  lessonPlan: LessonPlanStep[];
  onSelectStep?: (conceptId: string) => void;
  onApprovePlan?: () => void;
}) {
  const [view, setView] = useState<"cards" | "diagram">("cards");
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const mermaidSource = useMemo(() => {
    const idMap = new Map(nodes.map((n, i) => [n.id, `N${i}`]));
    const lines = ["```mermaid", "graph TD"];
    for (const n of nodes) {
      const nid = idMap.get(n.id)!;
      const safe = n.label.replace(/"/g, "'");
      lines.push(`  ${nid}["${safe} (${n.masteryScore}%)"]`);
    }
    for (const e of edges) {
      const from = idMap.get(e.fromConceptId);
      const to = idMap.get(e.toConceptId);
      if (from && to) lines.push(`  ${from} --> ${to}`);
    }
    lines.push("```");
    return lines.join("\n");
  }, [nodes, edges]);

  if (nodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line/50 bg-soft/30 p-6 text-center text-xs text-muted">
        Upload a PDF/note or run <strong>Probe</strong> first to generate your Concept Dependency Map.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-fg">Dependency Lesson Map (DAG)</h3>
          <p className="text-xs text-muted">Ordered from weakest prerequisites to exam-level application.</p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented<"cards" | "diagram">
            value={view}
            onChange={setView}
            options={[
              { value: "cards", label: "Cards" },
              { value: "diagram", label: "Mermaid DAG" },
            ]}
          />
          {onApprovePlan && (
            <button type="button" onClick={onApprovePlan} className="btn btn-lime btn-sm">
              <Sparkle size={14} weight="fill" /> Start Teaching Path
            </button>
          )}
        </div>
      </div>

      {view === "diagram" ? (
        <div className="rounded-2xl border border-line/60 bg-surface p-4">
          <MarkdownView source={mermaidSource} />
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {(lessonPlan.length > 0 ? lessonPlan.map((s) => byId.get(s.conceptId)).filter((n): n is ConceptNode => Boolean(n)) : nodes).map((n, idx) => {
          const prereqs = edges
            .filter((e) => e.toConceptId === n.id && e.relation === "prerequisite")
            .map((e) => byId.get(e.fromConceptId)?.label)
            .filter(Boolean);
          const step = lessonPlan.find((s) => s.conceptId === n.id);
          const tone =
            n.status === "mastered"
              ? "border-[var(--domain-notes-text)]/40 bg-[var(--domain-notes-tint)]/60"
              : n.status === "learning" || n.status === "probing"
                ? "border-border-strong bg-surface shadow-xs"
                : "border-line/50 bg-surface-2/70 opacity-85";

          return (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectStep?.(n.id)}
              className={`flex flex-col items-start gap-1.5 rounded-2xl border p-3 text-left transition hover:border-border-strong ${tone}`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-muted">
                  Step {idx + 1}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                  {n.status === "mastered" ? (
                    <CheckCircle size={14} weight="fill" className="text-[var(--domain-notes-text)]" />
                  ) : n.status === "locked" ? (
                    <LockSimple size={13} className="text-muted" />
                  ) : (
                    <ArrowRight size={13} className="text-fg" />
                  )}
                  <span className="num">{n.masteryScore}%</span>
                </span>
              </div>
              <p className="text-xs font-extrabold text-fg">{n.label}</p>
              <p className="text-[11px] text-muted line-clamp-2">{n.summary || step?.objectives[0]}</p>
              {prereqs.length > 0 && (
                <p className="text-[10px] font-semibold text-muted">
                  Requires: {prereqs.join(", ")}
                </p>
              )}
              {n.misconceptions.length > 0 && (
                <span className="rounded-full bg-[var(--warning-tint)] px-2 py-0.5 text-[10px] font-bold text-[var(--warning-text)]">
                  Gap: {n.misconceptions[0]}
                </span>
              )}
            </button>
          );
        })}
        </div>
      )}
    </div>
  );
}
