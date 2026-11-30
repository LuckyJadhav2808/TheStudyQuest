"use client";
import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

export type PageSize = "letter" | "a4";
export type PageMargin = "normal" | "narrow" | "wide";

export const PAGE_GAP = 24;

export const PAGE_SIZES: Record<PageSize, { label: string; width: number; height: number; cssSize: string }> = {
  letter: { label: "Letter (8.5×11\")", width: 816, height: 1056, cssSize: "letter" },
  a4: { label: "A4 (210×297mm)", width: 794, height: 1123, cssSize: "A4" },
};

export const PAGE_MARGINS: Record<PageMargin, { label: string; top: number; bottom: number; x: number; cssMargin: string }> = {
  normal: { label: "Normal (1\")", top: 76, bottom: 76, x: 72, cssMargin: "0.8in" },
  narrow: { label: "Narrow (0.5\")", top: 48, bottom: 48, x: 48, cssMargin: "0.5in" },
  wide: { label: "Wide (1.25\")", top: 96, bottom: 96, x: 112, cssMargin: "1.15in" },
};

export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,

  parseHTML() {
    return [
      { tag: 'div[data-page-break="true"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-page-break": "true",
        class: "sq-page-break-node h-0 m-0 p-0 overflow-hidden select-none",
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => this.editor.commands.insertContent({ type: this.name }),
    };
  },
});

export interface PaginationOptions {
  pageSize: PageSize;
  pageMargin: PageMargin;
  onPaginationChange?: (info: { pageCount: number; activePage: number }) => void;
}

export const PAGINATION_KEY = new PluginKey<{
  decorations: DecorationSet;
  signature: string;
  pageCount: number;
  activePage: number;
}>("wordPagination");

function buildPageSpacer(
  pageNumber: number,
  remainingBeforeFooter: number,
  marginBottom: number,
  marginTop: number,
  marginX: number
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "sq-page-break-widget select-none pointer-events-none";
  wrap.contentEditable = "false";
  wrap.style.marginLeft = `-${marginX}px`;
  wrap.style.marginRight = `-${marginX}px`;

  // Remaining space on current page + bottom margin with subtle Page footer
  const bottomArea = document.createElement("div");
  bottomArea.style.height = `${Math.max(24, remainingBeforeFooter + marginBottom)}px`;
  bottomArea.className = "flex items-end justify-end px-8 pb-3 text-[11px] font-medium opacity-50";
  bottomArea.textContent = `Page ${pageNumber}`;

  // Real 24px desk-colored gap separating discrete pages
  const gap = document.createElement("div");
  gap.className = "sq-desk-gap";
  gap.style.height = `${PAGE_GAP}px`;
  gap.style.background = "var(--sq-desk-bg, rgba(128,128,128,0.12))";
  gap.style.borderTop = "1px solid rgba(128,128,128,0.22)";
  gap.style.borderBottom = "1px solid rgba(128,128,128,0.22)";
  gap.style.boxShadow = "inset 0 4px 8px -4px rgba(0,0,0,0.10), inset 0 -4px 8px -4px rgba(0,0,0,0.08)";

  // Top margin of next page
  const topArea = document.createElement("div");
  topArea.style.height = `${marginTop}px`;

  wrap.appendChild(bottomArea);
  wrap.appendChild(gap);
  wrap.appendChild(topArea);
  return wrap;
}

export const PaginationExtension = Extension.create<PaginationOptions>({
  name: "wordPagination",

  addOptions() {
    return {
      pageSize: "letter",
      pageMargin: "normal",
      onPaginationChange: undefined,
    };
  },

  addProseMirrorPlugins() {
    const ext = this;

    const measureAndDispatch = (view: EditorView) => {
      if (view.isDestroyed) return;
      const size = PAGE_SIZES[ext.options.pageSize];
      const margin = PAGE_MARGINS[ext.options.pageMargin];
      const usableHeight = size.height - margin.top - margin.bottom;

      const breaks: { pos: number; pageNumber: number; remaining: number }[] = [];
      let used = 0;
      let pageNum = 1;

      view.state.doc.forEach((node, offset) => {
        if (node.type.name === "pageBreak") {
          breaks.push({
            pos: offset,
            pageNumber: pageNum,
            remaining: Math.max(0, usableHeight - used),
          });
          pageNum += 1;
          used = 0;
          return;
        }

        const dom = view.nodeDOM(offset);
        if (!(dom instanceof HTMLElement)) return;
        const cs = getComputedStyle(dom);
        const h = dom.getBoundingClientRect().height + parseFloat(cs.marginBottom || "0");
        if (!Number.isFinite(h) || h <= 0) return;

        if (used > 0 && used + h > usableHeight) {
          breaks.push({
            pos: offset,
            pageNumber: pageNum,
            remaining: Math.max(0, usableHeight - used),
          });
          pageNum += 1;
          used = h;
        } else {
          used += h;
        }
      });

      const selFrom = view.state.selection.from;
      let activePage = 1;
      for (const b of breaks) {
        if (selFrom >= b.pos) activePage = b.pageNumber + 1;
      }

      const signature = `${ext.options.pageSize}:${ext.options.pageMargin}:${pageNum}:${activePage}:${breaks
        .map((b) => `${b.pos}@${Math.round(b.remaining)}`)
        .join(",")}`;

      const prev = PAGINATION_KEY.getState(view.state);
      if (prev && prev.signature === signature) return;

      const decos = breaks.map((b) =>
        Decoration.widget(
          b.pos,
          () => buildPageSpacer(b.pageNumber, b.remaining, margin.bottom, margin.top, margin.x),
          { side: -1, key: `pg-${b.pageNumber}-${b.pos}` }
        )
      );

      const tr = view.state.tr.setMeta(PAGINATION_KEY, {
        decorations: DecorationSet.create(view.state.doc, decos),
        signature,
        pageCount: pageNum,
        activePage,
      });
      view.dispatch(tr);
      ext.options.onPaginationChange?.({ pageCount: pageNum, activePage });
    };

    return [
      new Plugin({
        key: PAGINATION_KEY,
        state: {
          init: () => ({
            decorations: DecorationSet.empty,
            signature: "",
            pageCount: 1,
            activePage: 1,
          }),
          apply(tr, value) {
            const meta = tr.getMeta(PAGINATION_KEY);
            if (meta) return meta;
            if (tr.docChanged) {
              return { ...value, decorations: value.decorations.map(tr.mapping, tr.doc) };
            }
            return value;
          },
        },
        props: {
          decorations(state) {
            return PAGINATION_KEY.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
        view(editorView) {
          let raf = 0;
          const schedule = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => measureAndDispatch(editorView));
          };
          schedule();
          return {
            update(view, prevState) {
              if (
                !view.state.doc.eq(prevState.doc) ||
                !view.state.selection.eq(prevState.selection) ||
                view.state.tr.getMeta("repaginate")
              ) {
                schedule();
              }
            },
            destroy() {
              cancelAnimationFrame(raf);
            },
          };
        },
      }),
    ];
  },
});

export function applyReadModePagination(
  container: HTMLElement | null,
  pageSize: PageSize,
  pageMargin: PageMargin
): number {
  if (!container) return 1;
  container.querySelectorAll(".sq-read-page-gap").forEach((el) => el.remove());

  const size = PAGE_SIZES[pageSize];
  const margin = PAGE_MARGINS[pageMargin];
  const usableHeight = size.height - margin.top - margin.bottom;

  const root = container.firstElementChild instanceof HTMLElement && container.children.length === 1
    ? container.firstElementChild
    : container;

  const children = Array.from(root.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement && !c.classList.contains("sq-read-page-gap")
  );

  let used = 0;
  let pageNum = 1;

  for (const el of children) {
    if (el.dataset.pageBreak === "true") {
      const gap = buildPageSpacer(pageNum, Math.max(0, usableHeight - used), margin.bottom, margin.top, margin.x);
      gap.classList.add("sq-read-page-gap");
      root.insertBefore(gap, el);
      pageNum += 1;
      used = 0;
      continue;
    }
    const cs = getComputedStyle(el);
    const h = el.getBoundingClientRect().height + parseFloat(cs.marginBottom || "0");
    if (!Number.isFinite(h) || h <= 0) continue;
    if (used > 0 && used + h > usableHeight) {
      const gap = buildPageSpacer(pageNum, Math.max(0, usableHeight - used), margin.bottom, margin.top, margin.x);
      gap.classList.add("sq-read-page-gap");
      root.insertBefore(gap, el);
      pageNum += 1;
      used = h;
    } else {
      used += h;
    }
  }
  return pageNum;
}
