"use client";
import { create } from "zustand";

export type QuickKind = "task" | "note" | "habit" | "exam";

export type PeekTarget =
  | { kind: "note"; id: string }
  | { kind: "task"; id: string }
  | { kind: "notes-query"; query: string; title: string };

export interface PageHeaderInfo {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  rightTools?: React.ReactNode;
  bottomStatus?: React.ReactNode;
}

interface UIState {
  palette: boolean;
  quickAdd: QuickKind | null;
  shortcuts: boolean;
  launcher: string | null;
  changelog: boolean;
  companion: boolean;
  online: boolean;
  pageHeader: PageHeaderInfo | null;
  peek: PeekTarget | null;
  dockNoteId: string | null;
  studyLogOpen: boolean;
  set: (p: Partial<Omit<UIState, "set">>) => void;
}
export const useUI = create<UIState>((set) => ({
  palette: false,
  quickAdd: null,
  shortcuts: false,
  launcher: null,
  changelog: false,
  companion: false,
  online: true,
  pageHeader: null,
  peek: null,
  dockNoteId: null,
  studyLogOpen: false,
  set: (p) => set(p),
}));
