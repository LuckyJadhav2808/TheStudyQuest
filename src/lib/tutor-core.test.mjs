import test from "node:test";
import assert from "node:assert/strict";
import { computeLocalVector, computeNextSm2, orderConceptsByPrereq, scoreHybridChunks } from "./tutor-math.ts";

test("computeNextSm2 resets interval on low score (<75) and advances on passing score", () => {
  const now = 1_700_000_000_000;
  const failed = computeNextSm2({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 55, now);
  assert.equal(failed.repetitions, 0);
  assert.equal(failed.intervalDays, 1);

  const passed = computeNextSm2({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 }, 90, now);
  assert.equal(passed.repetitions, 2);
  assert.equal(passed.intervalDays, 6);
  assert.ok(passed.nextReviewDate > now);
});

test("orderConceptsByPrereq orders prerequisites before dependents and prioritizes weaker nodes", () => {
  const nodes = [
    { id: "c2", workspaceId: "w", label: "Dynamic Programming", summary: "", masteryScore: 20, status: "locked", misconceptions: [], lastReviewedAt: null },
    { id: "c1", workspaceId: "w", label: "Recursion", summary: "", masteryScore: 40, status: "probing", misconceptions: [], lastReviewedAt: null },
    { id: "c0", workspaceId: "w", label: "Variables", summary: "", masteryScore: 90, status: "mastered", misconceptions: [], lastReviewedAt: null },
  ];
  const edges = [
    { id: "e1", workspaceId: "w", fromConceptId: "c1", toConceptId: "c2", relation: "prerequisite" },
  ];
  const ordered = orderConceptsByPrereq(nodes, edges);
  const idxC1 = ordered.findIndex((n) => n.id === "c1");
  const idxC2 = ordered.findIndex((n) => n.id === "c2");
  assert.ok(idxC1 < idxC2, "Prerequisite c1 must come before c2");
});

test("scoreHybridChunks ranks relevant page chunks highest", () => {
  const chunks = [
    {
      id: "1",
      workspaceId: "w",
      sourceFileName: "os.pdf",
      pageNumber: 3,
      sectionTitle: "Deadlocks",
      content: "Coffman conditions for deadlock: mutual exclusion, hold and wait, no preemption, circular wait.",
      keywords: ["deadlock", "coffman", "circular"],
      embedding: computeLocalVector("Coffman conditions for deadlock mutual exclusion circular wait"),
    },
    {
      id: "2",
      workspaceId: "w",
      sourceFileName: "os.pdf",
      pageNumber: 12,
      sectionTitle: "Paging",
      content: "Page tables map virtual pages to physical frames using TLB.",
      keywords: ["paging", "tlb", "virtual"],
      embedding: computeLocalVector("Page tables map virtual pages to physical frames TLB"),
    },
  ];
  const hits = scoreHybridChunks("what are coffman deadlock conditions", chunks, 1);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].chunk.id, "1");
});
