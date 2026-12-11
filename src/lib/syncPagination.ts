export const DEFAULT_SYNC_PAGE_LIMIT = 500;
export const MAX_SYNC_PAGE_LIMIT = 1000;

export function parseSyncPageParams(
  limitParam: string | null,
  offsetParam: string | null
): { limit: number; offset: number } {
  const parsedLimit = limitParam === null ? DEFAULT_SYNC_PAGE_LIMIT : Number(limitParam);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(MAX_SYNC_PAGE_LIMIT, Math.max(1, Math.floor(parsedLimit)))
    : DEFAULT_SYNC_PAGE_LIMIT;

  const parsedOffset = offsetParam === null ? 0 : Number(offsetParam);
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.floor(parsedOffset)) : 0;

  return { limit, offset };
}

export function buildSyncPageMeta(
  rowCount: number,
  limit: number,
  offset: number
): { hasMore: boolean; nextOffset: number | null } {
  const hasMore = rowCount >= limit && limit > 0;
  return {
    hasMore,
    nextOffset: hasMore ? offset + rowCount : null,
  };
}
