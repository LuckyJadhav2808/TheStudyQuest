"use client";
import rough from "roughjs";

export type SketchKind = "staircase" | "pyramid" | "mindmap" | "compare" | "stat";

export interface SketchItem {
  label: string;
  sub?: string;
}

export interface SketchSpec {
  type: SketchKind;
  title?: string;
  center?: string;
  stat?: string;
  caption?: string;
  items?: SketchItem[];
  left?: SketchItem;
  right?: SketchItem;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const HAND_FONT = "var(--font-hand), 'Caveat', 'Segoe Print', cursive";

const LIGHT_FILLS = ["#fcd5b5", "#a9def9", "#d8f37c", "#cbbcf6", "#fec5bb"];
const DARK_FILLS = ["#5c3b28", "#1e4b63", "#38571a", "#3d3163", "#5e2c2c"];

function parseItem(raw: unknown): SketchItem | null {
  if (typeof raw === "string" && raw.trim()) {
    const [label, ...rest] = raw.split("|").map((s) => s.trim());
    return { label, sub: rest.join(" · ") || undefined };
  }
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const label = String(o.label ?? o.title ?? o.name ?? "").trim();
    const sub = o.sub !== undefined ? String(o.sub).trim() : undefined;
    if (label) return { label, sub: sub || undefined };
  }
  return null;
}

/** Parses either JSON or simple `key: value` lines into a SketchSpec. */
export function parseSketchSpec(source: string): SketchSpec {
  const trimmed = source.trim();
  if (trimmed.startsWith("{")) {
    const raw = JSON.parse(trimmed) as Record<string, unknown>;
    const type = (String(raw.type ?? "staircase").toLowerCase() as SketchKind) || "staircase";
    const listRaw = Array.isArray(raw.items)
      ? raw.items
      : Array.isArray(raw.steps)
        ? raw.steps
        : Array.isArray(raw.levels)
          ? raw.levels
          : Array.isArray(raw.branches)
            ? raw.branches
            : [];
    const items = listRaw.map(parseItem).filter((x): x is SketchItem => x !== null);
    return {
      type,
      title: raw.title ? String(raw.title) : undefined,
      center: raw.center ? String(raw.center) : undefined,
      stat: raw.stat ? String(raw.stat) : undefined,
      caption: raw.caption ? String(raw.caption) : undefined,
      items,
      left: parseItem(raw.left) ?? undefined,
      right: parseItem(raw.right) ?? undefined,
    };
  }

  // Lightweight line syntax fallback:
  // type: staircase
  // title: Network Classifications
  // - PAN | Personal Area Network
  const spec: SketchSpec = { type: "staircase", items: [] };
  for (const line of trimmed.split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    if (l.startsWith("-") || l.startsWith("*")) {
      const it = parseItem(l.slice(1).trim());
      if (it) spec.items!.push(it);
      continue;
    }
    const m = /^([a-z]+)\s*:\s*(.+)$/i.exec(l);
    if (!m) continue;
    const k = m[1].toLowerCase();
    const v = m[2].trim();
    if (k === "type") spec.type = v.toLowerCase() as SketchKind;
    else if (k === "title") spec.title = v;
    else if (k === "center") spec.center = v;
    else if (k === "stat") spec.stat = v;
    else if (k === "caption") spec.caption = v;
    else if (k === "left") spec.left = parseItem(v) ?? undefined;
    else if (k === "right") spec.right = parseItem(v) ?? undefined;
  }
  return spec;
}

function el(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}

function addText(
  svg: SVGSVGElement,
  x: number,
  y: number,
  text: string,
  opts: { size?: number; weight?: number | string; color?: string; anchor?: string; italic?: boolean } = {}
) {
  svg.appendChild(
    el(
      "text",
      {
        x,
        y,
        "text-anchor": opts.anchor ?? "middle",
        "font-family": HAND_FONT,
        "font-size": opts.size ?? 18,
        "font-weight": opts.weight ?? 700,
        "font-style": opts.italic ? "italic" : "normal",
        fill: opts.color ?? "#18181b",
      },
      text.slice(0, 48)
    )
  );
}

/** Renders a deterministic hand-drawn pastel SVG diagram using roughjs. */
export function renderSketchSvg(source: string, dark: boolean): string {
  if (typeof document === "undefined") return "";
  const spec = parseSketchSpec(source);
  const fills = dark ? DARK_FILLS : LIGHT_FILLS;
  const ink = dark ? "#f4f4f5" : "#18181b";
  const muted = dark ? "#a1a1aa" : "#3f3f46";
  const accent = dark ? "#fb923c" : "#d97706";

  const svg = document.createElementNS(SVG_NS, "svg");
  const W = 560;
  let H = 260;

  const rc = rough.svg(svg);
  const rOpts = (fill: string, stroke = ink) => ({
    seed: 7,
    roughness: 1.15,
    bowing: 1.1,
    stroke,
    strokeWidth: 1.8,
    fill,
    fillStyle: "solid" as const,
  });

  if (spec.type === "staircase") {
    const items = (spec.items?.length ? spec.items : [{ label: "Step 1" }, { label: "Step 2" }, { label: "Step 3" }]).slice(0, 5);
    H = 250;
    if (spec.title) addText(svg, W / 2, 34, spec.title, { size: 22, color: accent, italic: true });
    const count = items.length;
    const baseY = 228;
    const stepW = Math.min(115, Math.floor(460 / count));
    const startX = Math.round((W - stepW * count) / 2);

    items.forEach((it, i) => {
      const h = 38 + i * 28;
      const x = startX + i * stepW;
      const y = baseY - h;
      svg.appendChild(rc.rectangle(x, y, stepW, h, rOpts(fills[i % fills.length])));
      addText(svg, x + stepW / 2, y - (it.sub ? 22 : 10), it.label, { size: 20, color: ink });
      if (it.sub) addText(svg, x + stepW / 2, y + 20, it.sub, { size: 13, weight: 600, color: muted });
    });

    // Little flag at top-right corner of the highest step
    const fx = startX + (count - 0.18) * stepW;
    const fy = baseY - (38 + (count - 1) * 28);
    svg.appendChild(rc.line(fx, fy, fx, fy - 32, { seed: 7, stroke: ink, strokeWidth: 1.6 }));
    svg.appendChild(rc.rectangle(fx, fy - 32, 20, 13, rOpts(dark ? "#991b1b" : "#fca5a5", "#ef4444")));
  } else if (spec.type === "pyramid") {
    const items = (spec.items?.length ? spec.items : [{ label: "Top" }, { label: "Middle" }, { label: "Base" }]).slice(0, 5);
    H = 250;
    if (spec.title) addText(svg, W / 2, 28, spec.title, { size: 21, color: accent, italic: true });
    const n = items.length;
    const topY = spec.title ? 46 : 24;
    const totalH = 185;
    const layerH = totalH / n;
    const cx = 245;
    const maxHalf = 145;

    items.forEach((it, i) => {
      const y1 = topY + i * layerH;
      const y2 = y1 + layerH;
      const hw1 = (i / n) * maxHalf;
      const hw2 = ((i + 1) / n) * maxHalf;
      const pts: [number, number][] =
        i === 0
          ? [
              [cx, y1],
              [cx + hw2, y2],
              [cx - hw2, y2],
            ]
          : [
              [cx - hw1, y1],
              [cx + hw1, y1],
              [cx + hw2, y2],
              [cx - hw2, y2],
            ];
      svg.appendChild(rc.polygon(pts, rOpts(fills[i % fills.length])));
      if (i === 0) {
        svg.appendChild(rc.line(cx + 12, y1 + layerH * 0.6, cx + hw2 + 34, y1 + layerH * 0.4, { seed: 7, stroke: accent, strokeWidth: 1.5 }));
        addText(svg, cx + hw2 + 40, y1 + layerH * 0.45, it.sub ? `${it.label} (${it.sub})` : it.label, {
          size: 16,
          color: accent,
          anchor: "start",
        });
      } else {
        addText(svg, cx, y1 + layerH * 0.62, it.sub ? `${it.label} (${it.sub})` : it.label, { size: 17, color: ink });
      }
    });
  } else if (spec.type === "mindmap") {
    const items = (spec.items?.length ? spec.items : [{ label: "Idea A" }, { label: "Idea B" }, { label: "Idea C" }, { label: "Idea D" }]).slice(0, 6);
    H = 260;
    const cx = W / 2;
    const cy = 135;
    const rx = 185;
    const ry = 82;

    items.forEach((it, i) => {
      const angle = ((i / items.length) * Math.PI * 2) - Math.PI * 0.75;
      const tx = cx + Math.cos(angle) * rx;
      const ty = cy + Math.sin(angle) * ry;
      svg.appendChild(rc.line(cx + Math.cos(angle) * 70, cy + Math.sin(angle) * 28, tx - Math.cos(angle) * 30, ty - Math.sin(angle) * 14, { seed: 7, stroke: ink, strokeWidth: 1.7 }));
      svg.appendChild(rc.circle(tx, ty - 2, 16, rOpts(fills[(i + 1) % fills.length])));
      addText(svg, tx, ty + 24, it.label, { size: 17, color: ink });
      if (it.sub) addText(svg, tx, ty + 41, it.sub, { size: 13, weight: 600, color: accent });
    });

    svg.appendChild(rc.ellipse(cx, cy, 168, 60, rOpts(fills[3])));
    addText(svg, cx, cy + 6, spec.center ?? spec.title ?? "Core Concept", { size: 21, color: ink });
  } else if (spec.type === "compare") {
    H = 190;
    const left = spec.left ?? spec.items?.[0] ?? { label: "Left", sub: "Requests" };
    const right = spec.right ?? spec.items?.[1] ?? { label: "Right", sub: "Responds" };
    svg.appendChild(rc.rectangle(70, 32, 190, 92, rOpts(fills[1])));
    addText(svg, 165, 70, left.label, { size: 22, color: ink });
    if (left.sub) addText(svg, 165, 98, left.sub, { size: 15, weight: 600, color: muted });

    svg.appendChild(rc.rectangle(300, 32, 190, 92, rOpts(fills[2])));
    addText(svg, 395, 70, right.label, { size: 22, color: ink });
    if (right.sub) addText(svg, 395, 98, right.sub, { size: 15, weight: 600, color: muted });

    if (spec.caption || spec.title) {
      addText(svg, W / 2, 162, `→ ${spec.caption ?? spec.title}`, { size: 17, color: "#3b82f6", italic: true });
    }
  } else {
    // stat
    H = 180;
    const items = (spec.items?.length ? spec.items : [{ label: "Key Fact 1" }, { label: "Key Fact 2" }, { label: "Key Fact 3" }]).slice(0, 6);
    svg.appendChild(rc.rectangle(58, 76, 155, 22, { ...rOpts(fills[2]), stroke: "transparent" }));
    addText(svg, 135, 92, spec.stat ?? "1-10 m", { size: 36, color: ink, italic: true });
    if (spec.caption ?? spec.title) {
      addText(svg, 135, 126, spec.caption ?? spec.title ?? "", { size: 15, color: "#3b82f6" });
    }
    items.forEach((it, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 275 + col * 135;
      const y = 55 + row * 48;
      addText(svg, x, y, "✓", { size: 20, color: "#22c55e" });
      addText(svg, x, y + 20, it.label, { size: 15, color: ink });
    });
  }

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", String(W));
  svg.setAttribute("height", String(H));
  svg.setAttribute("style", "max-width:100%;height:auto;display:block;margin:0 auto;");
  return new XMLSerializer().serializeToString(svg);
}
