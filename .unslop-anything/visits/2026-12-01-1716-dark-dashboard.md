Dr. Unslopovich's diagnosis
Verdict: The obsidian dark dashboard has crisp contrast and balanced cards at 375px and 1280px, though the mobile "Notes" notch tab clips mid-word at 375px and the "Open chest" pill blends into Flow Station's blue tint.
Stack: Next.js (App Router) + React 19 + Tailwind CSS + Motion + Dexie/Zustand (Web app: obsidian dark theme)
Reviewed: Dark mode dashboard (`/` with `data-theme="obsidian"` — `Home.tsx`, `HomeBanner.tsx`, `HomeWidgets.tsx`, `Panels.tsx`, `HourglassTimer.tsx`, `NowPlaying`) — from running app at `1280×800` and `375×812`.
Score: 20/24 Outpatient  Task path 4 · Truth 4 · Native fit 3 · States 4 · Access 3 · Specificity 2
Performance: Not profiled. Static leads: same rAF idle-sleep in `NowPlaying` as light mode.

Noticeable
- `src/components/shell/Panels.tsx:42-45` & `src/components/shapes` (`NotchTab`) At `375×812`, the 5 mobile notch tabs (`Flow`, `Quests`, `Stats`, `Music`, `Notes`) overflow slightly, clipping `"Notes"` to `"Not"` on the right edge -> tighten tab horizontal padding (`px-2.5` on `< sm`) or add a right-edge scroll fade so all 5 tabs fit cleanly at `375px`.
- `src/features/home/HomeWidgets.tsx:52` `ChestTile` (`Open chest`) uses `bg-[var(--warning-tint)]` over `Flow Station`'s blue-tinted dark surface, leaving the pill low-contrast against the card background -> raise `--warning-tint` opacity in `obsidian` or give `ChestTile` an opaque `bg-surface/90` backing.

Minor
- `src/features/home/HomeBanner.tsx:114` Dark-mode night-sky banner uses an indigo-purple gradient (`#11132b -> #1e1b4b -> #2a245c`) [`slop-gradient`] that sits directly above cobalt-blue `Flow Station` -> shift the night sky stops toward deep slate/cobalt navy to harmonize with `Flow Station` (or waive as night-sky illustration).

Worth keeping
- Deep obsidian surfaces (`lab(5.25)`) with `rgb(249,249,249)` headings, `rgb(179,179,179)` secondary text, and subtle `rgba(255,255,255,0.14)` borders — real dark palette, not an inverted light theme.
- Truthful uniform 0-baseline `Study velocity` bars, centered `size-36` vinyl player in `375px` dark mode, and crisp `HourglassTimer` silhouette on dark surface.

Not checked
- Runtime performance profiling, 200% browser zoom, and `Notes` / `Quests` mobile dark tabs at `375×812` (verified `Flow`, `Stats`, `Music`, and full `1280×800`).
