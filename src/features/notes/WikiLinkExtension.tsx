"use client";
import { Extension } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { notesRepo } from "@/core/repos";

export interface WikiNoteItem {
  id: string;
  title: string;
}

interface WikiListHandle {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
}

const WikiMenuList = forwardRef<WikiListHandle, SuggestionProps<WikiNoteItem>>(function WikiMenuList(props, ref) {
  const [selected, setSelected] = useState(0);
  const items = props.items;
  const activeIdx = items.length ? Math.min(selected, items.length - 1) : 0;

  useEffect(() => {
    setSelected(0);
  }, [items]);

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) props.command(item);
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === "ArrowUp") {
        setSelected((s) => (s + items.length - 1) % Math.max(1, items.length));
        return true;
      }
      if (event.key === "ArrowDown") {
        setSelected((s) => (s + 1) % Math.max(1, items.length));
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        selectItem(activeIdx);
        return true;
      }
      return false;
    },
  }));

  if (items.length === 0) {
    return (
      <div className="w-60 rounded-2xl border-[1.5px] border-border-strong bg-surface-inverse p-3 text-xs text-on-inverse shadow-xl">
        No matching notes.
      </div>
    );
  }

  return (
    <div
      role="listbox"
      aria-label="Link to note"
      className="w-64 max-h-60 overflow-y-auto scroll-thin rounded-2xl border-[1.5px] border-border-strong bg-surface-inverse p-1.5 text-on-inverse shadow-xl"
    >
      {items.map((item, idx) => {
        const active = idx === activeIdx;
        return (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={active}
            onMouseDown={(e) => {
              e.preventDefault();
              selectItem(idx);
            }}
            onMouseEnter={() => setSelected(idx)}
            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-bold transition ${
              active ? "bg-primary text-on-primary" : "hover:bg-surface/10"
            }`}
          >
            <span className="truncate">{item.title || "Untitled note"}</span>
            <span className="text-[10px] opacity-65 shrink-0">Link</span>
          </button>
        );
      })}
    </div>
  );
});

const WIKI_PLUGIN_KEY = new PluginKey("sq-wikilink-suggestion");

export function createWikiLinkExtension(currentNoteId: string) {
  return Extension.create({
    name: "wikiLinkSuggestion",
    addProseMirrorPlugins() {
      return [
        Suggestion<WikiNoteItem>({
          pluginKey: WIKI_PLUGIN_KEY,
          editor: this.editor,
          char: "[[",
          allowSpaces: true,
          items: async ({ query }) => {
            const all = await notesRepo.active();
            const q = query.trim().toLowerCase();
            return all
              .filter((n) => n.id !== currentNoteId && (!q || (n.title || "Untitled note").toLowerCase().includes(q)))
              .slice(0, 8)
              .map((n) => ({ id: n.id, title: n.title || "Untitled note" }));
          },
          command: ({ editor, range, props: item }) => {
            const safeTitle = item.title.replace(/[\[\]]/g, "");
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContent(`[${safeTitle}](#note-${item.id}) `, { contentType: "markdown" })
              .run();
          },
          render: () => {
            let component: ReactRenderer<WikiListHandle> | null = null;
            let popup: HTMLDivElement | null = null;

            const position = (clientRect?: (() => DOMRect | null) | null) => {
              if (!popup || !clientRect) return;
              const rect = clientRect();
              if (!rect) return;
              const top = Math.min(window.innerHeight - 260, rect.bottom + 6);
              const left = Math.min(window.innerWidth - 270, Math.max(12, rect.left));
              popup.style.top = `${top}px`;
              popup.style.left = `${left}px`;
            };

            return {
              onStart: (props) => {
                component = new ReactRenderer(WikiMenuList, { props, editor: props.editor });
                popup = document.createElement("div");
                popup.style.position = "fixed";
                popup.style.zIndex = "60";
                popup.appendChild(component.element);
                document.body.appendChild(popup);
                position(props.clientRect);
              },
              onUpdate: (props) => {
                component?.updateProps(props);
                position(props.clientRect);
              },
              onKeyDown: (props) => {
                if (props.event.key === "Escape") {
                  popup?.remove();
                  component?.destroy();
                  popup = null;
                  component = null;
                  return true;
                }
                return component?.ref?.onKeyDown(props) ?? false;
              },
              onExit: () => {
                popup?.remove();
                component?.destroy();
                popup = null;
                component = null;
              },
            };
          },
        }),
      ];
    },
  });
}
