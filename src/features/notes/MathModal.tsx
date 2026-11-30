"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { solveMathLatex } from "@/lib/mathSolver";

const QUICK_SYMBOLS = [
  { label: "∑", latex: "\\sum_{i=1}^{n}" },
  { label: "∫", latex: "\\int_{a}^{b}" },
  { label: "√", latex: "\\sqrt{#?}" },
  { label: "a/b", latex: "\\frac{#?}{#?}" },
  { label: "xⁿ", latex: "^{#?}" },
  { label: "xₙ", latex: "_{#?}" },
  { label: "lim", latex: "\\lim_{x \\to \\infty}" },
  { label: "π", latex: "\\pi" },
  { label: "θ", latex: "\\theta" },
  { label: "α", latex: "\\alpha" },
  { label: "β", latex: "\\beta" },
  { label: "Δ", latex: "\\Delta" },
  { label: "λ", latex: "\\lambda" },
  { label: "±", latex: "\\pm" },
  { label: "≤", latex: "\\le" },
  { label: "≥", latex: "\\ge" },
  { label: "≠", latex: "\\neq" },
  { label: "≈", latex: "\\approx" },
  { label: "∞", latex: "\\infty" },
  { label: "→", latex: "\\to" },
  { label: "∈", latex: "\\in" },
  { label: "∀", latex: "\\forall" },
  { label: "∃", latex: "\\exists" },
  { label: "[ ]", latex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
];

type MathFieldEl = HTMLElement & {
  value: string;
  mathVirtualKeyboardPolicy?: string;
  executeCommand?: (cmd: unknown) => void;
  focus: () => void;
};

export function MathModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (latexWrapped: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mfRef = useRef<MathFieldEl | null>(null);
  const [latex, setLatex] = useState("f(x) = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}");
  const [displayMode, setDisplayMode] = useState<"inline" | "block">("block");
  const [ready, setReady] = useState(false);
  const [solved, setSolved] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    void import("mathlive").then(() => {
      if (disposed || !hostRef.current) return;
      hostRef.current.innerHTML = "";
      const mf = document.createElement("math-field") as MathFieldEl;
      mf.value = latex;
      mf.mathVirtualKeyboardPolicy = "manual";
      mf.className =
        "w-full min-h-16 rounded-2xl border border-line bg-surface px-4 py-3 text-xl text-fg outline-none focus:border-border-strong";
      mf.addEventListener("input", () => {
        setLatex(mf.value);
      });
      hostRef.current.appendChild(mf);
      mfRef.current = mf;
      setReady(true);
      setTimeout(() => mf.focus(), 50);
    });
    return () => {
      disposed = true;
      mfRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const insertSnippet = (snippet: string) => {
    const mf = mfRef.current;
    if (!mf) return;
    mf.focus();
    mf.executeCommand?.(["insert", snippet]);
    setLatex(mf.value);
  };

  const toggleKeyboard = () => {
    const kb = (window as unknown as { mathVirtualKeyboard?: { visible: boolean; show: () => void; hide: () => void } }).mathVirtualKeyboard;
    if (!kb) return;
    if (kb.visible) kb.hide();
    else {
      mfRef.current?.focus();
      kb.show();
    }
  };

  const handleInsert = () => {
    const clean = latex.trim();
    if (!clean) return;
    const wrapped = displayMode === "block" ? `\n$$\n${clean}\n$$\n` : `$${clean}$ `;
    onInsert(wrapped);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Visual equation editor" wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={displayMode}
            onChange={(v) => setDisplayMode(v as "inline" | "block")}
            options={[
              { value: "block", label: "Display block ($$)" },
              { value: "inline", label: "Inline ($)" },
            ]}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const r = await solveMathLatex(latex);
                  setSolved(`${r.mode}: ${r.result}`);
                } catch {
                  setSolved("Could not solve this expression symbolically.");
                }
              }}
              className="chip !min-h-7 !px-3 text-xs font-bold bg-[var(--domain-stats-tint)] hover:border-border-strong"
            >
              Solve / Simplify
            </button>
            <button
              type="button"
              disabled={!ready}
              onClick={toggleKeyboard}
              className="chip !min-h-7 !px-3 text-xs font-bold bg-surface hover:border-border-strong"
            >
              Math Keyboard
            </button>
            <button
              type="button"
              onClick={() => {
                setLatex("");
                if (mfRef.current) mfRef.current.value = "";
              }}
              className="chip !min-h-7 !px-3 text-xs font-bold bg-surface hover:border-border-strong"
            >
              Clear
            </button>
          </div>
        </div>

        <div ref={hostRef} className="w-full" />

        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1.5">
            Tap symbols &amp; templates
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_SYMBOLS.map((s) => (
              <button
                key={s.label + s.latex}
                type="button"
                onClick={() => insertSnippet(s.latex)}
                className="chip !min-h-8 !px-2.5 text-sm font-semibold bg-surface hover:bg-[var(--domain-notes-tint)] hover:border-border-strong"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-line/40 bg-soft/60 px-3 py-2 text-xs font-mono text-muted overflow-x-auto">
          LaTeX: <span className="text-fg">{latex || "(empty)"}</span>
        </div>
        {solved && (
          <div className="rounded-xl border border-line/40 bg-[var(--domain-stats-tint)] px-3 py-2 text-[13px] font-bold text-fg">
            {solved}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-lime btn-sm" onClick={handleInsert}>
            Insert equation
          </button>
        </div>
      </div>
    </Modal>
  );
}
