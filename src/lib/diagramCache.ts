"use client";
import { renderSketchSvg } from "./sketchDiagram";

export type DiagramKind = "mermaid" | "plantuml" | "markmap" | "sketch";

const MAX_CACHE = 80;
const svgCache = new Map<string, string>();
let seq = 0;

function cacheGet(key: string): string | undefined {
  const val = svgCache.get(key);
  if (val !== undefined) {
    svgCache.delete(key);
    svgCache.set(key, val);
  }
  return val;
}

function cacheSet(key: string, svg: string): void {
  if (svgCache.has(key)) svgCache.delete(key);
  else if (svgCache.size >= MAX_CACHE) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
  svgCache.set(key, svg);
}

export function isDiagramLang(lang?: string | null): lang is DiagramKind {
  const l = (lang ?? "").toLowerCase();
  return l === "mermaid" || l === "plantuml" || l === "puml" || l === "markmap" || l === "sketch";
}

export function normalizeDiagramLang(lang?: string | null): DiagramKind | null {
  const l = (lang ?? "").toLowerCase();
  if (l === "mermaid") return "mermaid";
  if (l === "plantuml" || l === "puml") return "plantuml";
  if (l === "markmap") return "markmap";
  if (l === "sketch") return "sketch";
  return null;
}

/** Renders Mermaid, PlantUML, or Sketch source to a cached SVG string (zero-flicker across edits). */
export async function renderCachedDiagramSvg(
  kind: "mermaid" | "plantuml" | "sketch",
  source: string,
  dark: boolean
): Promise<string> {
  const trimmed = source.trim();
  if (!trimmed) throw new Error("Empty diagram");
  const key = `${kind}:${dark ? "dark" : "light"}:${trimmed}`;
  const hit = cacheGet(key);
  if (hit) return hit;

  if (kind === "sketch") {
    const svg = renderSketchSvg(trimmed, dark);
    if (svg) cacheSet(key, svg);
    return svg;
  }

  if (kind === "mermaid") {
    const mermaid = (await import("mermaid")).default;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      look: "handDrawn",
      fontFamily: "var(--font-hand), 'Caveat', cursive, sans-serif",
      flowchart: { htmlLabels: true, wrappingWidth: 220 },
      markdownAutoWrap: true,
      theme: dark ? "dark" : "base",
      themeVariables: dark
        ? {
            darkMode: true,
            background: "#141414",
            primaryColor: "#242424",
            primaryTextColor: "#f9f9f9",
            primaryBorderColor: "#d94800",
            lineColor: "#a7a7a7",
            secondaryColor: "#1a1a1a",
            tertiaryColor: "#26140a",
          }
        : {
            darkMode: false,
            background: "#ffffff",
            primaryColor: "#d9f4dc",
            primaryTextColor: "#141416",
            primaryBorderColor: "#84d892",
            lineColor: "#5c5c63",
            secondaryColor: "#dff3fc",
            tertiaryColor: "#ebd3fc",
          },
    });
    const { svg } = await mermaid.render(`sq-diag-${++seq}`, trimmed);
    cacheSet(key, svg);
    return svg;
  }

  // PlantUML offline renderer (@plantuml/core)
  if (/^\s*!(?:include\w*|import)\b/im.test(trimmed)) {
    throw new Error("External PlantUML !include is disabled offline.");
  }
  const plantuml = await import("@plantuml/core");
  await import("@plantuml/core/themes.js");
  Object.assign(globalThis, {
    PLANTUML_STDLIB_LOADER: (_name: string, _ok: () => void, fail: (reason: string) => void) => {
      fail("Offline stdlib disabled");
      return true;
    },
  });
  const markup = await new Promise<string>((resolve, reject) => {
    plantuml.renderToString(
      trimmed.split(/\r?\n/),
      resolve,
      () => reject(new Error("Invalid PlantUML syntax")),
      { dark, maxSvgSize: 8192 }
    );
  });
  const tpl = document.createElement("template");
  tpl.innerHTML = markup;
  const svgEl = tpl.content.querySelector("svg");
  if (!svgEl) throw new Error("PlantUML produced no SVG");
  svgEl.querySelectorAll("script").forEach((s) => s.remove());
  const serialized = new XMLSerializer().serializeToString(svgEl);
  cacheSet(key, serialized);
  return serialized;
}

/** Mounts an interactive Markmap SVG mind map from Markdown headings/lists. */
export async function mountMarkmap(
  svgEl: SVGSVGElement,
  markdown: string,
  dark: boolean
): Promise<() => void> {
  const [{ Transformer }, { Markmap }] = await Promise.all([
    import("markmap-lib"),
    import("markmap-view"),
  ]);
  const transformer = new Transformer();
  const { root } = transformer.transform(markdown.trim() || "# Empty Note\n- Add headings to build a mind map");
  svgEl.innerHTML = "";
  svgEl.style.color = dark ? "#f5f5f5" : "#141416";
  const mm = Markmap.create(svgEl, { autoFit: true, duration: 250, paddingX: 16 }, root);
  return () => {
    try {
      mm.destroy();
    } catch {
      /* ignore */
    }
  };
}
