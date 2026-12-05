"use client";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { suggestGhostCompletion } from "@/lib/localAi";

const GHOST_KEY = new PluginKey<{ pos: number; text: string } | null>("sq-ghost-text");

let ghostEnabled = true;

export function setGhostTextEnabled(enabled: boolean): void {
  ghostEnabled = enabled;
}

export function createGhostTextExtension() {
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  return Extension.create({
    name: "ghostText",
    addKeyboardShortcuts() {
      return {
        Tab: ({ editor }) => {
          const ghost = GHOST_KEY.getState(editor.state);
          if (!ghost || !ghost.text) return false;
          const tr = editor.state.tr
            .insertText(ghost.text, ghost.pos)
            .setMeta(GHOST_KEY, null);
          editor.view.dispatch(tr);
          return true;
        },
        Escape: ({ editor }) => {
          const ghost = GHOST_KEY.getState(editor.state);
          if (!ghost) return false;
          editor.view.dispatch(editor.state.tr.setMeta(GHOST_KEY, null));
          return true;
        },
      };
    },
    addProseMirrorPlugins() {
      return [
        new Plugin<{ pos: number; text: string } | null>({
          key: GHOST_KEY,
          state: {
            init: () => null,
            apply(tr, prev) {
              const meta = tr.getMeta(GHOST_KEY) as { pos: number; text: string } | null | undefined;
              if (meta !== undefined) return meta;
              if (tr.docChanged || tr.selectionSet) return null;
              return prev;
            },
          },
          props: {
            decorations(state: EditorState) {
              const ghost = GHOST_KEY.getState(state);
              if (!ghost || !ghost.text) return DecorationSet.empty;
              const widget = Decoration.widget(
                ghost.pos,
                () => {
                  const span = document.createElement("span");
                  span.className = "pointer-events-none select-none opacity-45 italic";
                  span.textContent = ghost.text;
                  return span;
                },
                { side: 1 }
              );
              return DecorationSet.create(state.doc, [widget]);
            },
          },
          view(view) {
            return {
              update(prevView, prevState) {
                if (!ghostEnabled) return;
                if (prevView.state.doc.eq(prevState.doc) && prevView.state.selection.eq(prevState.selection)) {
                  return;
                }
                if (idleTimer) clearTimeout(idleTimer);
                const { empty, from } = prevView.state.selection;
                if (!empty || from < 12) return;
                const parent = prevView.state.selection.$from.parent;
                if (!parent.isTextblock || prevView.state.selection.$from.parentOffset !== parent.content.size) {
                  return;
                }
                const context = prevView.state.doc.textBetween(Math.max(0, from - 280), from, "\n").trim();
                if (context.length < 15) return;

                const mySeq = ++seq;
                idleTimer = setTimeout(() => {
                  void suggestGhostCompletion(context).then((suggestion) => {
                    if (mySeq !== seq || !suggestion || !ghostEnabled) return;
                    const cur = view.state.selection;
                    if (!cur.empty || cur.from !== from) return;
                    const needsSpace = !/\s$/.test(context) && !/^[.,;:!?)]/.test(suggestion);
                    const text = (needsSpace ? " " : "") + suggestion;
                    view.dispatch(view.state.tr.setMeta(GHOST_KEY, { pos: from, text }));
                  });
                }, 1500);
              },
              destroy() {
                if (idleTimer) clearTimeout(idleTimer);
              },
            };
          },
        }),
      ];
    },
  });
}
