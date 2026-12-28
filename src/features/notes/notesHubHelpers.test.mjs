import test from "node:test";
import assert from "node:assert/strict";
import { collectNoteTags, filterAndSortNotes } from "./notesHubHelpers.ts";

const now = new Date("2026-12-28T12:00:00Z").getTime();
const day = 86_400_000;

const sampleNotes = [
  { id: "1", title: "Zebra Algorithms", content: "Sorting notes", tags: ["dsa", "exam"], folderId: "f1", pinned: false, createdAt: now - 5 * day, updatedAt: now - 1 * day },
  { id: "2", title: "Alpha OS Deadlocks", content: "Coffman conditions", tags: ["os", "exam"], folderId: "f1", pinned: true, createdAt: now - 10 * day, updatedAt: now - 3 * day },
  { id: "3", title: "Beta Networks", content: "TCP congestion", tags: ["cn"], folderId: "f2", pinned: false, createdAt: now - 1 * day, updatedAt: now - 1000 },
];

test("collectNoteTags returns unique tags ordered by count then alphabetically", () => {
  const tags = collectNoteTags(sampleNotes);
  assert.deepEqual(tags, [
    { tag: "exam", count: 2 },
    { tag: "cn", count: 1 },
    { tag: "dsa", count: 1 },
    { tag: "os", count: 1 },
  ]);
});

test("filterAndSortNotes filters by tag and folder and keeps pinned first", () => {
  const out = filterAndSortNotes(sampleNotes, {
    folderId: "f1",
    tag: "exam",
    sort: "updated_desc",
  });
  assert.equal(out.length, 2);
  assert.equal(out[0].id, "2", "Pinned note must stay first");
  assert.equal(out[1].id, "1");
});

test("filterAndSortNotes supports alphabetical and created_desc sorting", () => {
  const alpha = filterAndSortNotes(sampleNotes, { sort: "title_asc" });
  assert.deepEqual(alpha.map((n) => n.id), ["2", "3", "1"]);

  const newestCreated = filterAndSortNotes(sampleNotes, { sort: "created_desc" });
  assert.equal(newestCreated[0].id, "2", "Pinned still comes first");
  assert.equal(newestCreated[1].id, "3");
  assert.equal(newestCreated[2].id, "1");
});
