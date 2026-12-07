"use client";
import { Plus, Trash } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { renderSketchSvg, type SketchItem, type SketchKind } from "@/lib/sketchDiagram";

interface SketchDraft {
  title: string;
  center: string;
  stat: string;
  caption: string;
  left: SketchItem;
  right: SketchItem;
  items: SketchItem[];
}

const DEFAULTS: Record<SketchKind, SketchDraft> = {
  staircase: {
    title: "Network Classifications",
    center: "",
    stat: "",
    caption: "",
    left: { label: "Left", sub: "" },
    right: { label: "Right", sub: "" },
    items: [
      { label: "PAN", sub: "Personal Area" },
      { label: "LAN", sub: "Local Area" },
      { label: "MAN", sub: "Metropolitan" },
      { label: "WAN", sub: "Wide Area" },
    ],
  },
  pyramid: {
    title: "Network Hierarchy",
    center: "",
    stat: "",
    caption: "",
    left: { label: "Left", sub: "" },
    right: { label: "Right", sub: "" },
    items: [
      { label: "PAN", sub: "Personal" },
      { label: "LAN", sub: "Local" },
      { label: "MAN", sub: "Metropolitan" },
      { label: "WAN", sub: "Wide Area" },
    ],
  },
  mindmap: {
    title: "",
    center: "Computer Network",
    stat: "",
    caption: "",
    left: { label: "Left", sub: "" },
    right: { label: "Right", sub: "" },
    items: [
      { label: "Resource sharing", sub: "One printer" },
      { label: "Communication", sub: "Email & chat" },
      { label: "Data sharing", sub: "Sending files" },
      { label: "Protocols", sub: "Shared rules" },
    ],
  },
  compare: {
    title: "",
    center: "",
    stat: "",
    caption: "Client Server Model",
    left: { label: "Client", sub: "Requests data" },
    right: { label: "Server", sub: "Stores data" },
    items: [],
  },
  stat: {
    title: "",
    center: "",
    stat: "1-10 m",
    caption: "Coverage Distance",
    left: { label: "Left", sub: "" },
    right: { label: "Right", sub: "" },
    items: [{ label: "Bluetooth" }, { label: "Smartwatch" }, { label: "Earphones" }],
  },
};

function buildSketchSpec(kind: SketchKind, d: SketchDraft): string {
  const lines: string[] = [`type: ${kind}`];
  if (kind === "staircase" || kind === "pyramid") {
    if (d.title.trim()) lines.push(`title: ${d.title.trim()}`);
    for (const it of d.items) {
      if (!it.label.trim()) continue;
      lines.push(it.sub?.trim() ? `- ${it.label.trim()} | ${it.sub.trim()}` : `- ${it.label.trim()}`);
    }
  } else if (kind === "mindmap") {
    lines.push(`center: ${d.center.trim() || "Core Topic"}`);
    for (const it of d.items) {
      if (!it.label.trim()) continue;
      lines.push(it.sub?.trim() ? `- ${it.label.trim()} | ${it.sub.trim()}` : `- ${it.label.trim()}`);
    }
  } else if (kind === "compare") {
    lines.push(`left: ${d.left.label.trim() || "Option A"}${d.left.sub?.trim() ? ` | ${d.left.sub.trim()}` : ""}`);
    lines.push(`right: ${d.right.label.trim() || "Option B"}${d.right.sub?.trim() ? ` | ${d.right.sub.trim()}` : ""}`);
    if (d.caption.trim()) lines.push(`caption: ${d.caption.trim()}`);
  } else {
    lines.push(`stat: ${d.stat.trim() || "100%"}`);
    if (d.caption.trim()) lines.push(`caption: ${d.caption.trim()}`);
    for (const it of d.items) {
      if (it.label.trim()) lines.push(`- ${it.label.trim()}`);
    }
  }
  return lines.join("\n");
}

export function SketchModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (block: string) => void;
}) {
  const [kind, setKind] = useState<SketchKind>("staircase");
  const [draft, setDraft] = useState<SketchDraft>(() => DEFAULTS.staircase);

  const selectKind = (next: SketchKind) => {
    setKind(next);
    setDraft(DEFAULTS[next]);
  };

  const spec = useMemo(() => buildSketchSpec(kind, draft), [kind, draft]);
  const isDark = typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian";
  const previewSvg = useMemo(() => (open ? renderSketchSvg(spec, isDark) : ""), [open, spec, isDark]);

  const updateItem = (idx: number, patch: Partial<SketchItem>) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    }));
  };

  const inputCls = "w-full rounded-xl border border-line/60 bg-soft/40 px-2.5 py-1.5 text-xs text-fg outline-none focus:border-border-strong focus:bg-surface";
  const maxItems = kind === "mindmap" || kind === "stat" ? 6 : 5;

  return (
    <Modal open={open} onClose={onClose} title="Hand-drawn Sketch Diagram" wide>
      <div className="space-y-3">
        <Segmented<SketchKind>
          size="xs"
          ariaLabel="Sketch diagram type"
          value={kind}
          onChange={selectKind}
          className="flex-wrap"
          options={[
            { value: "staircase", label: "Staircase" },
            { value: "pyramid", label: "Pyramid" },
            { value: "mindmap", label: "Mindmap" },
            { value: "compare", label: "Compare" },
            { value: "stat", label: "Stat" },
          ]}
        />

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2.5">
            {(kind === "staircase" || kind === "pyramid") && (
              <input
                value={draft.title}
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="Diagram title"
                className={inputCls}
              />
            )}

            {kind === "mindmap" && (
              <input
                value={draft.center}
                onChange={(e) => setDraft((p) => ({ ...p, center: e.target.value }))}
                placeholder="Center concept"
                className={inputCls}
              />
            )}

            {kind === "stat" && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={draft.stat}
                  onChange={(e) => setDraft((p) => ({ ...p, stat: e.target.value }))}
                  placeholder="Stat (e.g. 1-10 m)"
                  className={`${inputCls} font-bold`}
                />
                <input
                  value={draft.caption}
                  onChange={(e) => setDraft((p) => ({ ...p, caption: e.target.value }))}
                  placeholder="Caption"
                  className={inputCls}
                />
              </div>
            )}

            {kind === "compare" ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.left.label}
                    onChange={(e) => setDraft((p) => ({ ...p, left: { ...p.left, label: e.target.value } }))}
                    placeholder="Left title"
                    className={`${inputCls} font-bold`}
                  />
                  <input
                    value={draft.left.sub ?? ""}
                    onChange={(e) => setDraft((p) => ({ ...p, left: { ...p.left, sub: e.target.value } }))}
                    placeholder="Left subtitle"
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.right.label}
                    onChange={(e) => setDraft((p) => ({ ...p, right: { ...p.right, label: e.target.value } }))}
                    placeholder="Right title"
                    className={`${inputCls} font-bold`}
                  />
                  <input
                    value={draft.right.sub ?? ""}
                    onChange={(e) => setDraft((p) => ({ ...p, right: { ...p.right, sub: e.target.value } }))}
                    placeholder="Right subtitle"
                    className={inputCls}
                  />
                </div>
                <input
                  value={draft.caption}
                  onChange={(e) => setDraft((p) => ({ ...p, caption: e.target.value }))}
                  placeholder="Bottom caption (optional)"
                  className={inputCls}
                />
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto scroll-thin pr-1">
                {draft.items.map((it, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={it.label}
                      onChange={(e) => updateItem(idx, { label: e.target.value })}
                      placeholder={`Item ${idx + 1}`}
                      className={`${inputCls} flex-1 font-semibold`}
                    />
                    {kind !== "stat" && (
                      <input
                        value={it.sub ?? ""}
                        onChange={(e) => updateItem(idx, { sub: e.target.value })}
                        placeholder="Subtitle"
                        className={`${inputCls} flex-1`}
                      />
                    )}
                    {draft.items.length > 2 && (
                      <button
                        type="button"
                        aria-label="Remove item"
                        onClick={() => setDraft((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                        className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-soft hover:text-danger"
                      >
                        <Trash size={13} />
                      </button>
                    )}
                  </div>
                ))}
                {draft.items.length < maxItems && (
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, items: [...p.items, { label: "", sub: "" }] }))}
                    className="btn btn-ghost btn-sm gap-1 text-xs"
                  >
                    <Plus size={12} weight="bold" /> Add item
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            className="flex min-h-[220px] items-center justify-center overflow-auto rounded-2xl border border-line/60 p-3"
            style={{ backgroundColor: isDark ? "#141414" : "#ffffff" }}
          >
            {previewSvg ? (
              <div className="w-full [&_svg]:mx-auto [&_svg]:max-h-[250px] [&_svg]:w-auto" dangerouslySetInnerHTML={{ __html: previewSvg }} />
            ) : (
              <span className="text-xs text-muted">Preview…</span>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onInsert(`\n\`\`\`sketch\n${spec}\n\`\`\`\n`);
              onClose();
            }}
            className="btn btn-lime btn-sm"
          >
            Insert sketch diagram
          </button>
        </div>
      </div>
    </Modal>
  );
}
