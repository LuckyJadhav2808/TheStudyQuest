"use client";
import { Mark, mergeAttributes } from "@tiptap/core";

/** Blue wavy underline mark (`<span class="u-wavy">...</span>`) for key terms. */
export const WavyUnderline = Mark.create({
  name: "wavyUnderline",
  parseHTML() {
    return [{ tag: "span.u-wavy" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "u-wavy" }), 0];
  },
  renderMarkdown(node, helpers) {
    return `<span class="u-wavy">${helpers.renderChildren(node)}</span>`;
  },
});

/** Handwritten blue ink margin callout (`<span class="margin-note">...</span>`). */
export const MarginNote = Mark.create({
  name: "marginNote",
  excludes: "_",
  parseHTML() {
    return [{ tag: "span.margin-note" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "margin-note" }), 0];
  },
  renderMarkdown(node, helpers) {
    return `<span class="margin-note">${helpers.renderChildren(node)}</span>`;
  },
});
