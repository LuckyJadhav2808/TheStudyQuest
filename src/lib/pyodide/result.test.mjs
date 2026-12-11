import test from "node:test";
import assert from "node:assert/strict";
import { normalizePyResult, createStdinReader } from "./result.ts";

test("normalizePyResult handles undefined or null without throwing", () => {
  assert.deepEqual(normalizePyResult(undefined), {
    stdout: "",
    stderr: "",
    error: "Python runner returned no result. Please try again.",
    images: [],
  });
  assert.deepEqual(normalizePyResult(null), {
    stdout: "",
    stderr: "",
    error: "Python runner returned no result. Please try again.",
    images: [],
  });
});

test("normalizePyResult preserves valid stdout, stderr, images, and value", () => {
  assert.deepEqual(
    normalizePyResult({ stdout: "hello\n", stderr: "", images: ["abc"], value: "42" }),
    { stdout: "hello\n", stderr: "", images: ["abc"], value: "42" }
  );
});

test("createStdinReader yields one line per call and null at EOF", () => {
  const next = createStdinReader("Alice\n42\n");
  assert.equal(next(), "Alice");
  assert.equal(next(), "42");
  assert.equal(next(), null);

  const empty = createStdinReader("");
  assert.equal(empty(), null);
});
