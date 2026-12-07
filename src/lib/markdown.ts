import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeSlug from "rehype-slug";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type Plugin } from "unified";

interface MNode { type: string; value?: string; children?: MNode[]; data?: Record<string, unknown> }
const KINDS = ["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"];

/** Turns `> [!NOTE]` blockquotes into styled callout divs. */
function callouts() {
  const walk = (n: MNode) => {
    if (n.type === "blockquote" && n.children?.[0]?.type === "paragraph") {
      const first = n.children[0].children?.[0];
      const m = first?.type === "text" ? /^\s*\[!(\w+)\]\s*/.exec(first.value ?? "") : null;
      if (first && m && KINDS.includes(m[1].toUpperCase())) {
        const kind = m[1].toUpperCase();
        first.value = (first.value ?? "").slice(m[0].length);
        n.data = { hName: "div", hProperties: { className: ["callout", `callout-${kind.toLowerCase()}`] } };
        n.children.unshift({ type: "paragraph", data: { hName: "div", hProperties: { className: ["callout-title"] } }, children: [{ type: "text", value: kind }] });
      }
    }
    n.children?.forEach(walk);
  };
  return (tree: MNode) => walk(tree);
}
const OPEN_TAG_RE = /^<(mark|u)\s*>$|^<span\s+class=["'](u-wavy|margin-note)["']\s*>$/i;
const CLOSE_TAG_RE = /^<\/(mark|u|span)\s*>$/i;

function splitHighlights(nodes: MNode[]): MNode[] {
  const out: MNode[] = [];
  for (const n of nodes) {
    if (n.type === "text" && typeof n.value === "string" && n.value.includes("==")) {
      const re = /==([^=\n]+)==/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(n.value)) !== null) {
        if (m.index > last) out.push({ type: "text", value: n.value.slice(last, m.index) });
        out.push({ type: "sqMark", data: { hName: "mark" }, children: [{ type: "text", value: m[1] }] });
        last = m.index + m[0].length;
      }
      if (last < n.value.length) out.push({ type: "text", value: n.value.slice(last) });
    } else {
      out.push(n);
    }
  }
  return out;
}

/** Converts `==highlight==`, `<mark>`, `<u>`, `<span class="u-wavy|margin-note">` safely to HAST elements. */
function inlineAnnotations() {
  const walk = (node: MNode) => {
    if (!Array.isArray(node.children)) return;
    node.children = splitHighlights(node.children);
    const out: MNode[] = [];
    const stack: Array<{ tag: string; hName: string; hProperties?: Record<string, unknown>; children: MNode[] }> = [];

    for (const child of node.children) {
      if (child.type === "html" && typeof child.value === "string") {
        const openM = OPEN_TAG_RE.exec(child.value.trim());
        if (openM) {
          const hName = openM[1] ? openM[1].toLowerCase() : "span";
          const cls = openM[2];
          stack.push({
            tag: hName,
            hName,
            hProperties: cls ? { className: [cls] } : undefined,
            children: [],
          });
          continue;
        }
        const closeM = CLOSE_TAG_RE.exec(child.value.trim());
        if (closeM && stack.length > 0 && stack[stack.length - 1].tag === closeM[1].toLowerCase()) {
          const done = stack.pop()!;
          const wrapped: MNode = {
            type: "sqAnnotation",
            data: { hName: done.hName, hProperties: done.hProperties },
            children: done.children,
          };
          if (stack.length > 0) stack[stack.length - 1].children.push(wrapped);
          else out.push(wrapped);
          continue;
        }
      }
      walk(child);
      if (stack.length > 0) stack[stack.length - 1].children.push(child);
      else out.push(child);
    }
    while (stack.length > 0) {
      const unclosed = stack.pop()!;
      out.push(...unclosed.children);
    }
    node.children = out;
  };
  return (tree: MNode) => walk(tree);
}

const schema: typeof defaultSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "mark", "u", "span"],
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className"],
    span: [...(defaultSchema.attributes?.span ?? []), ["className", "u-wavy", "margin-note"] as [string, ...string[]]],
  },
  protocols: { ...defaultSchema.protocols, src: [...(defaultSchema.protocols?.src ?? []), "data"] },
};

export async function renderMarkdown(md: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(callouts as unknown as Plugin)
    .use(inlineAnnotations as unknown as Plugin)
    .use(remarkRehype)
    .use(rehypeSanitize, schema)
    .use(rehypeSlug)
    .use(rehypeKatex)
    .use(rehypeHighlight, { detect: false, ignoreMissing: true })
    .use(rehypeStringify)
    .process(md);
  return String(file);
}
export function mdToText(md: string): string {
  return md.replace(/```[\s\S]*?```/g, "").replace(/[#>*_`~\[\]()$-]/g, "").replace(/\n{2,}/g, "\n\n").trim();
}
export async function renderMermaid(svgHost: HTMLElement, code: string, id: string): Promise<void> {
  const mermaid = (await import("mermaid")).default;
  const dark = typeof document !== "undefined" && document.documentElement.dataset.theme === "obsidian";
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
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
  const { svg } = await mermaid.render(id, code);
  svgHost.innerHTML = svg;
}
