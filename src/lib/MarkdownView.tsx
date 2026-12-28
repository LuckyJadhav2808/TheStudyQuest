"use client";
import "katex/dist/katex.min.css";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { mountMarkmap, normalizeDiagramLang, renderCachedDiagramSvg } from "./diagramCache";
import { renderMarkdown } from "./markdown";

export function MarkdownView({
  source,
  className,
  dark: darkOverride,
}: {
  source: string;
  className?: string;
  /** Optional explicit theme override (used by Export Studio & Print/PDF so diagrams match the chosen export theme). */
  dark?: boolean;
}) {
  const [html, setHtml] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void renderMarkdown(source)
      .then((h) => live && setHtml(h))
      .catch(() => live && setHtml("<p>Could not render this note.</p>"));
    return () => {
      live = false;
    };
  }, [source]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let alive = true;
    const cleanups: Array<() => void> = [];
    const dark = darkOverride ?? document.documentElement.dataset.theme === "obsidian";

    root.querySelectorAll<HTMLElement>("pre").forEach((pre) => {
      const code = pre.querySelector("code");
      if (!code) return;
      const langClass = Array.from(code.classList).find((c) => c.startsWith("language-"));
      const lang = langClass ? langClass.slice("language-".length) : "";
      const diagKind = normalizeDiagramLang(lang);
      const raw = code.textContent ?? "";

      if (diagKind) {
        const host = document.createElement("div");
        host.className = "my-3 overflow-x-auto rounded-2xl border border-line/40 p-3";
        host.style.backgroundColor = dark ? "#141414" : "#ffffff";
        pre.replaceWith(host);
        if (diagKind === "markmap") {
          const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          svgEl.setAttribute("class", "h-[260px] w-full");
          host.appendChild(svgEl);
          void mountMarkmap(svgEl, raw, dark)
            .then((fn) => {
              if (!alive) fn();
              else cleanups.push(fn);
            })
            .catch(() => {
              host.textContent = "Could not render Markmap.";
            });
        } else {
          void renderCachedDiagramSvg(diagKind, raw, dark)
            .then((svg) => {
              if (alive) host.innerHTML = svg;
            })
            .catch(() => {
              if (alive) host.textContent = `${diagKind} diagram has a syntax error.`;
            });
        }
        return;
      }

      if (pre.querySelector(".sq-copy-btn")) return;
      pre.style.position = "relative";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "sq-copy-btn absolute right-2 top-2 rounded-full border border-line/60 bg-surface/95 px-2.5 py-0.5 text-[11px] font-bold text-fg hover:border-border-strong transition";
      btn.textContent = "Copy";
      btn.onclick = () => {
        void navigator.clipboard?.writeText(raw).then(() => {
          btn.textContent = "Copied";
          setTimeout(() => {
            btn.textContent = "Copy";
          }, 1500);
        });
      };
      pre.appendChild(btn);
    });

    return () => {
      alive = false;
      cleanups.forEach((fn) => fn());
    };
  }, [html, darkOverride]);

  return <div ref={ref} className={cn("prose-sq", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
