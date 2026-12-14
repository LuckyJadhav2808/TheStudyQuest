"use client";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { computeDerivative } from "@/lib/mathSolver";

const PRESETS = [
  { label: "Wave (a,b,c)", expr: "a * sin(b * x) + c" },
  { label: "Parabola", expr: "x^2 - 4" },
  { label: "Sine Wave", expr: "2 * sin(x)" },
  { label: "Cubic", expr: "x^3 - 3*x" },
  { label: "Gaussian", expr: "exp(-x^2)" },
  { label: "Reciprocal", expr: "1 / x" },
];

export function FunctionPlotModal({
  open,
  onClose,
  onInsertSvg,
}: {
  open: boolean;
  onClose: () => void;
  onInsertSvg: (dataUrl: string, alt: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [expr, setExpr] = useState("a * sin(b * x) + c");
  const [paramA, setParamA] = useState(1.5);
  const [paramB, setParamB] = useState(2);
  const [paramC, setParamC] = useState(0);
  const [xRange, setXRange] = useState<[number, number]>([-8, 8]);
  const [grid, setGrid] = useState(true);
  const [err, setErr] = useState("");
  const hasParams = /\b[abc]\b/.test(expr);

  const resolvedExpr = expr
    .replace(/\ba\b/g, `(${paramA})`)
    .replace(/\bb\b/g, `(${paramB})`)
    .replace(/\bc\b/g, `(${paramC})`);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(() => {
      void import("function-plot").then((mod) => {
        if (cancelled || !hostRef.current) return;
        const functionPlot = mod.default;
        try {
          hostRef.current.innerHTML = "";
          const fns = resolvedExpr
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((fn) => ({ fn }));
          if (!fns.length) return;
          functionPlot({
            target: hostRef.current,
            width: 560,
            height: 320,
            grid,
            xAxis: { domain: xRange },
            yAxis: { domain: [-6, 10] },
            data: fns,
          });
          setErr("");
        } catch (e) {
          setErr(e instanceof Error ? e.message : "Invalid expression");
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, resolvedExpr, xRange, grid]);

  const handleInsert = () => {
    const svg = hostRef.current?.querySelector("svg");
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.style.background = "#ffffff";
    const xml = new XMLSerializer().serializeToString(clone);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    onInsertSvg(dataUrl, `Graph of ${expr}`);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="2D Function Graph" wide>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setExpr(p.expr)}
              className="chip !min-h-7 !px-2.5 text-xs font-bold bg-surface hover:bg-[var(--domain-notes-tint)]"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={async () => {
              const first = expr.split(",")[0]?.trim();
              if (!first) return;
              try {
                const deriv = await computeDerivative(first);
                if (deriv && !expr.includes(deriv)) setExpr(`${first}, ${deriv}`);
              } catch {
                setErr("Could not compute derivative for that expression.");
              }
            }}
            className="chip !min-h-7 !px-2.5 text-xs font-bold bg-[var(--domain-stats-tint)] hover:border-border-strong ml-auto"
          >
            + Plot d/dx
          </button>
        </div>

        <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
          <input
            type="text"
            className="input font-mono text-sm"
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            placeholder="e.g. x^2 - 4, sin(x)"
            aria-label="Math functions (comma-separated)"
          />
          <div className="flex items-center gap-1 text-xs font-semibold">
            <span className="text-muted">X:</span>
            <input
              type="number"
              className="input w-16 !py-1 text-xs num"
              value={xRange[0]}
              onChange={(e) => setXRange([Number(e.target.value) || -10, xRange[1]])}
              aria-label="X min"
            />
            <span>..</span>
            <input
              type="number"
              className="input w-16 !py-1 text-xs num"
              value={xRange[1]}
              onChange={(e) => setXRange([xRange[0], Number(e.target.value) || 10])}
              aria-label="X max"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
            <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
            Grid
          </label>
        </div>

        {hasParams && (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line/60 bg-surface-2 px-3 py-2 text-xs font-semibold">
            <label className="flex items-center gap-2">
              <span className="font-mono">a = {paramA.toFixed(1)}</span>
              <input type="range" min="-4" max="4" step="0.1" value={paramA} onChange={(e) => setParamA(Number(e.target.value))} className="w-24 accent-[var(--primary)]" />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-mono">b = {paramB.toFixed(1)}</span>
              <input type="range" min="0.2" max="5" step="0.2" value={paramB} onChange={(e) => setParamB(Number(e.target.value))} className="w-24 accent-[var(--primary)]" />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-mono">c = {paramC.toFixed(1)}</span>
              <input type="range" min="-4" max="4" step="0.2" value={paramC} onChange={(e) => setParamC(Number(e.target.value))} className="w-24 accent-[var(--primary)]" />
            </label>
          </div>
        )}

        <div className="flex min-h-[336px] items-center justify-center overflow-auto rounded-2xl border border-line/40 bg-white p-2 text-ink">
          <div ref={hostRef} />
        </div>
        {err && <p className="text-xs text-[var(--danger-text)]">{err}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" disabled={!!err || !expr.trim()} className="btn btn-lime btn-sm" onClick={handleInsert}>
            Insert graph
          </button>
        </div>
      </div>
    </Modal>
  );
}
