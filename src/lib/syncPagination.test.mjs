import test from "node:test";
import assert from "node:assert/strict";
import { parseSyncPageParams, buildSyncPageMeta } from "./syncPagination.ts";

test("parseSyncPageParams clamps limit and normalizes offset", () => {
  assert.deepEqual(parseSyncPageParams(null, null), { limit: 500, offset: 0 });
  assert.deepEqual(parseSyncPageParams("100", "250"), { limit: 100, offset: 250 });
  assert.deepEqual(parseSyncPageParams("99999", "-10"), { limit: 1000, offset: 0 });
  assert.deepEqual(parseSyncPageParams("0", "abc"), { limit: 1, offset: 0 });
});

test("buildSyncPageMeta computes hasMore and nextOffset", () => {
  assert.deepEqual(buildSyncPageMeta(500, 500, 0), { hasMore: true, nextOffset: 500 });
  assert.deepEqual(buildSyncPageMeta(120, 500, 500), { hasMore: false, nextOffset: null });
  assert.deepEqual(buildSyncPageMeta(0, 500, 0), { hasMore: false, nextOffset: null });
});
