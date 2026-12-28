export type NoteSortKey = "updated_desc" | "updated_asc" | "title_asc" | "created_desc";

export interface HubNoteLike {
  id: string;
  title: string;
  tags: string[];
  folderId?: string | null;
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
}

export function collectNoteTags<T extends Pick<HubNoteLike, "tags">>(
  notes: T[],
  limit = 16
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    for (const raw of note.tags ?? []) {
      const clean = raw.trim().toLowerCase();
      if (!clean) continue;
      counts.set(clean, (counts.get(clean) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit);
}

export function filterAndSortNotes<T extends HubNoteLike>(
  notes: T[],
  opts: {
    folderId?: string;
    tag?: string;
    matchedIds?: Set<string> | null;
    minUpdatedAt?: number;
    maxUpdatedAt?: number;
    sort?: NoteSortKey;
  }
): T[] {
  const tagLower = opts.tag && opts.tag !== "all" ? opts.tag.toLowerCase() : null;
  const sortKey = opts.sort ?? "updated_desc";

  return notes
    .filter((n) => {
      if (opts.folderId && opts.folderId !== "all" && n.folderId !== opts.folderId) return false;
      if (tagLower && !n.tags.some((t) => t.trim().toLowerCase() === tagLower)) return false;
      if (opts.matchedIds && !opts.matchedIds.has(n.id)) return false;
      if (opts.minUpdatedAt !== undefined && n.updatedAt < opts.minUpdatedAt) return false;
      if (opts.maxUpdatedAt !== undefined && n.updatedAt >= opts.maxUpdatedAt) return false;
      return true;
    })
    .sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      switch (sortKey) {
        case "title_asc":
          return (a.title || "Untitled").localeCompare(b.title || "Untitled");
        case "updated_asc":
          return a.updatedAt - b.updatedAt;
        case "created_desc":
          return b.createdAt - a.createdAt;
        case "updated_desc":
        default:
          return b.updatedAt - a.updatedAt;
      }
    });
}
