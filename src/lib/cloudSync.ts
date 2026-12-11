"use client";
import { create } from "zustand";
import { TABLE_NAMES, db } from "@/core/db";

const LAST_SYNC_KEY = "sq-last-cloud-sync";
const PENDING_SYNC_KEY = "sq-pending-sync";
const CLOUD_UID_KEY = "sq-cloud-uid";
const LAST_PRUNE_KEY = "sq-last-prune";

const AUTO_SYNC_DEBOUNCE_MS = 6000;
const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 12 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

export const useSyncQueue = create<{ pending: number; syncing: boolean }>(() => ({
  pending: 0,
  syncing: false,
}));

let autoSyncTimer: ReturnType<typeof setTimeout> | undefined;
let cachedAuthed: { ok: boolean; at: number } | null = null;

async function isCloudAuthenticated(): Promise<boolean> {
  if (cachedAuthed && Date.now() - cachedAuthed.at < 60_000) return cachedAuthed.ok;
  const session = await fetchCloudSession();
  const ok = Boolean(session.configured && session.user);
  cachedAuthed = { ok, at: Date.now() };
  if (session.user?.id) {
    await ensureAccountIsolation(session.user.id);
  }
  return ok;
}

export function hydrateSyncQueue(): void {
  try {
    const saved = Number(localStorage.getItem(PENDING_SYNC_KEY) ?? "0") || 0;
    if (saved > 0) useSyncQueue.setState({ pending: saved });
  } catch {
    /* ignore */
  }
}

export function scheduleAutoSync(delayMs = AUTO_SYNC_DEBOUNCE_MS): void {
  if (typeof window === "undefined" || !navigator.onLine) return;
  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    autoSyncTimer = undefined;
    if (!navigator.onLine || useSyncQueue.getState().syncing) return;
    void isCloudAuthenticated().then((authed) => {
      if (authed) void syncWithCloud().catch(() => undefined);
    });
  }, delayMs);
}

export function markPendingSync(): void {
  const next = useSyncQueue.getState().pending + 1;
  useSyncQueue.setState({ pending: next });
  try {
    localStorage.setItem(PENDING_SYNC_KEY, String(next));
  } catch {
    /* ignore */
  }
  if (typeof navigator !== "undefined" && navigator.onLine) {
    scheduleAutoSync();
  }
}

export interface CloudUser {
  id: string;
  email?: string;
  name: string;
  isAdmin?: boolean;
}

export async function fetchCloudSession(): Promise<{ configured: boolean; user: CloudUser | null }> {
  try {
    const res = await fetch("/api/auth/me", { cache: "no-store" });
    if (!res.ok) return { configured: false, user: null };
    return (await res.json()) as { configured: boolean; user: CloudUser | null };
  } catch {
    return { configured: false, user: null };
  }
}

/** Wipes local Dexie tables only on explicit account switch or Reset. */
export async function clearLocalDatabase(): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    for (const tbl of db.tables) {
      await tbl.clear();
    }
  });
  try {
    localStorage.removeItem(LAST_SYNC_KEY);
    localStorage.setItem(PENDING_SYNC_KEY, "0");
  } catch {
    /* ignore */
  }
  useSyncQueue.setState({ pending: 0 });
}

/** Prevents leaking Account A's Dexie data when signing into Account B. */
export async function ensureAccountIsolation(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const prev = localStorage.getItem(CLOUD_UID_KEY);
    if (prev && prev !== userId) {
      await clearLocalDatabase();
    }
    localStorage.setItem(CLOUD_UID_KEY, userId);
    cachedAuthed = { ok: true, at: Date.now() };
  } catch {
    /* ignore */
  }
}

export function clearSyncSession(): void {
  cachedAuthed = { ok: false, at: Date.now() };
  if (autoSyncTimer) {
    clearTimeout(autoSyncTimer);
    autoSyncTimer = undefined;
  }
  try {
    localStorage.removeItem(CLOUD_UID_KEY);
    localStorage.removeItem(LAST_SYNC_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Safe storage hygiene after a confirmed cloud sync:
 * 1) Hard-deletes tombstones (`deletedAt`) older than 30 days only if already synced (`deletedAt < lastSyncAt`).
 * 2) Prunes orphaned `noteEmbeddings` and `noteSnapshots` whose parent note no longer exists/is deleted.
 */
export async function pruneSyncedLocalCaches(lastSyncAt: number): Promise<void> {
  if (lastSyncAt <= 0) return;
  try {
    const lastPrune = Number(localStorage.getItem(LAST_PRUNE_KEY) ?? "0") || 0;
    if (Date.now() - lastPrune < PRUNE_INTERVAL_MS) return;

    const cutoff = Math.min(lastSyncAt, Date.now() - TOMBSTONE_MAX_AGE_MS);
    for (const tableName of TABLE_NAMES) {
      const tbl = db.table(tableName);
      const rows = (await tbl.toArray()) as Array<{ id?: string; deletedAt?: number | null }>;
      const expiredIds = rows
        .filter((r) => typeof r.deletedAt === "number" && r.deletedAt > 0 && r.deletedAt < cutoff && r.id)
        .map((r) => String(r.id));
      if (expiredIds.length > 0) {
        await tbl.bulkDelete(expiredIds);
      }
    }

    const activeNotes = await db.notes.toArray();
    const activeNoteIds = new Set(activeNotes.filter((n) => !n.deletedAt).map((n) => n.id));

    const embeddings = await db.noteEmbeddings.toArray();
    const deadEmbeds = embeddings.filter((e) => !activeNoteIds.has(e.id)).map((e) => e.id);
    if (deadEmbeds.length > 0) await db.noteEmbeddings.bulkDelete(deadEmbeds);

    const snaps = await db.noteSnapshots.toArray();
    const deadSnaps = snaps.filter((s) => !activeNoteIds.has(s.noteId)).map((s) => s.id);
    if (deadSnaps.length > 0) await db.noteSnapshots.bulkDelete(deadSnaps);

    localStorage.setItem(LAST_PRUNE_KEY, String(Date.now()));
    await evictColdBlobsIfNeeded(lastSyncAt);
  } catch {
    /* ignore */
  }
}

const QUOTA_EVICT_RATIO = 0.6;
const COLD_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const HEAVY_BODY_CHARS = 50_000;

/** Evicts cold, already-synced heavy note/whiteboard bodies only when browser quota >= 60%. */
export async function evictColdBlobsIfNeeded(syncedAt: number): Promise<number> {
  if (syncedAt <= 0 || typeof navigator === "undefined" || !navigator.storage?.estimate) return 0;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    if (!quota || usage / quota < QUOTA_EVICT_RATIO) return 0;

    let evicted = 0;
    const cutoff = Math.min(syncedAt, Date.now() - COLD_AGE_MS);
    const notes = await db.notes.toArray();
    for (const n of notes) {
      if (!n.pinned && !n.deletedAt && !n.cloudEvicted && n.updatedAt <= cutoff && (n.content?.length ?? 0) > HEAVY_BODY_CHARS) {
        await db.notes.put({ ...n, content: "", cloudEvicted: true });
        evicted += 1;
      }
    }
    const boards = await db.whiteboards.toArray();
    for (const b of boards) {
      if (!b.deletedAt && !b.cloudEvicted && b.updatedAt <= cutoff && (b.data?.length ?? 0) > HEAVY_BODY_CHARS) {
        await db.whiteboards.put({ ...b, data: "", cloudEvicted: true });
        evicted += 1;
      }
    }
    return evicted;
  } catch {
    return 0;
  }
}

/** Re-fetches a single cloud-evicted note or whiteboard body on demand into Dexie. */
export async function hydrateCloudRow<T extends { id: string }>(
  tableName: "notes" | "whiteboards",
  rowId: string
): Promise<T | null> {
  try {
    const res = await fetch(`/api/sync?table=${tableName}&row_id=${encodeURIComponent(rowId)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { row: { payload?: T } | null };
    const payload = json.row?.payload;
    if (!payload) return null;
    await db.table(tableName).put(payload);
    return payload;
  } catch {
    return null;
  }
}

/** Uploads heavy images (>100 KB) to Supabase Storage when online & signed in; returns null to fall back offline. */
export async function uploadNoteMedia(file: File): Promise<string | null> {
  if (typeof navigator === "undefined" || !navigator.onLine) return null;
  try {
    if (!(await isCloudAuthenticated())) return null;
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/media", { method: "POST", body: form });
    if (!res.ok) return null;
    const json = (await res.json()) as { url?: string };
    return json.url ?? null;
  } catch {
    return null;
  }
}

export async function syncWithCloud(): Promise<{ pushed: number; pulled: number; needsSchema?: boolean }> {
  if (useSyncQueue.getState().syncing) return { pushed: 0, pulled: 0 };
  useSyncQueue.setState({ syncing: true });
  try {
    const since = Number(localStorage.getItem(LAST_SYNC_KEY) ?? "0") || 0;
    const changes: Array<{
      table_name: string;
      row_id: string;
      updated_at: number;
      deleted_at: number | null;
      payload: Record<string, unknown>;
    }> = [];

    for (const tableName of TABLE_NAMES) {
      const rows = (await db.table(tableName).toArray()) as Array<Record<string, unknown>>;
      for (const row of rows) {
        if (row.cloudEvicted === true) continue;
        const updatedAt = typeof row.updatedAt === "number" ? row.updatedAt : Date.now();
        const rowId = String(row.id ?? "");
        if (!rowId) continue;
        if (updatedAt > since) {
          changes.push({
            table_name: tableName,
            row_id: rowId,
            updated_at: updatedAt,
            deleted_at: typeof row.deletedAt === "number" ? row.deletedAt : null,
            payload: row,
          });
        }
      }
    }

    let pushed = 0;
    for (let i = 0; i < changes.length; i += BATCH_SIZE) {
      const batch = changes.slice(i, i + BATCH_SIZE);
      const pushRes = await fetch("/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ changes: batch }),
      });
      if (!pushRes.ok) throw new Error("Cloud push failed");
      const pushJson = (await pushRes.json()) as { count?: number; needsSchema?: boolean };
      if (pushJson.needsSchema) return { pushed: 0, pulled: 0, needsSchema: true };
      pushed += pushJson.count ?? 0;
    }

    let pulled = 0;
    let offset = 0;
    let syncedAt = Date.now();
    let hasMore = true;

    while (hasMore) {
      const pullRes = await fetch(`/api/sync?since=${since}&limit=${BATCH_SIZE}&offset=${offset}`, { cache: "no-store" });
      if (!pullRes.ok) throw new Error("Cloud pull failed");
      const pullJson = (await pullRes.json()) as {
        needsSchema?: boolean;
        syncedAt?: number;
        hasMore?: boolean;
        nextOffset?: number | null;
        rows: Array<{ table_name: string; row_id: string; updated_at: number; payload: Record<string, unknown> }>;
      };
      if (pullJson.needsSchema) return { pushed, pulled, needsSchema: true };
      if (typeof pullJson.syncedAt === "number") syncedAt = pullJson.syncedAt;

      if (pullJson.rows.length > 0) {
        await db.transaction("rw", db.tables, async () => {
          for (const r of pullJson.rows) {
            if (!TABLE_NAMES.includes(r.table_name as (typeof TABLE_NAMES)[number])) continue;
            const tbl = db.table(r.table_name);
            const existing = (await tbl.get(r.row_id)) as { updatedAt?: number } | undefined;
            if (!existing || (existing.updatedAt ?? 0) < r.updated_at) {
              await tbl.put(r.payload);
              pulled += 1;
            }
          }
        });
      }

      hasMore = Boolean(pullJson.hasMore && pullJson.nextOffset !== null && pullJson.nextOffset !== undefined);
      if (hasMore && typeof pullJson.nextOffset === "number") {
        offset = pullJson.nextOffset;
      }
    }
    localStorage.setItem(LAST_SYNC_KEY, String(syncedAt));
    localStorage.setItem(PENDING_SYNC_KEY, "0");
    useSyncQueue.setState({ pending: 0 });
    void pruneSyncedLocalCaches(syncedAt);
    return { pushed, pulled };
  } finally {
    useSyncQueue.setState({ syncing: false });
  }
}
