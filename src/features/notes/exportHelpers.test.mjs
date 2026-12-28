import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPrintPageCss,
  computeReadingStats,
  DEFAULT_EXPORT_OPTIONS,
  extractTocHeadings,
  isDarkExportTheme,
} from "./exportHelpers.ts";

test("extractTocHeadings extracts ## and ### headings while ignoring code fences", () => {
  const md = [
    "# Main Title",
    "",
    "## Introduction",
    "Some text.",
    "```markdown",
    "## Not A Heading Inside Code",
    "```",
    "### Core Concept (Part 1)",
    "## Summary & Tips",
  ].join("\n");

  const toc = extractTocHeadings(md);
  assert.equal(toc.length, 3);
  assert.equal(toc[0].level, 2);
  assert.equal(toc[0].text, "Introduction");
  assert.equal(toc[1].level, 3);
  assert.equal(toc[1].text, "Core Concept (Part 1)");
  assert.equal(toc[2].text, "Summary & Tips");
  assert.ok(toc[0].id.length > 0);
});

test("computeReadingStats counts words and estimates reading time", () => {
  const empty = computeReadingStats("");
  assert.equal(empty.words, 0);
  assert.equal(empty.readMinutes, 1);

  const sample = Array.from({ length: 420 }, (_, i) => `word${i}`).join(" ");
  const stats = computeReadingStats(sample);
  assert.equal(stats.words, 420);
  assert.equal(stats.readMinutes, 3);
});

test("isDarkExportTheme returns true only for black and obsidian", () => {
  assert.equal(isDarkExportTheme("black"), true);
  assert.equal(isDarkExportTheme("obsidian"), true);
  assert.equal(isDarkExportTheme("white"), false);
  assert.equal(isDarkExportTheme("academic"), false);
  assert.equal(isDarkExportTheme("sepia"), false);
  assert.equal(isDarkExportTheme("pastel"), false);
});

test("buildPrintPageCss emits paper size, margin, background, and optional page counter", () => {
  const css = buildPrintPageCss({
    ...DEFAULT_EXPORT_OPTIONS,
    theme: "obsidian",
    paper: "letter",
    margins: "narrow",
    includeFooter: true,
  });
  assert.match(css, /size:\s*letter/i);
  assert.match(css, /margin:\s*8mm/i);
  assert.match(css, /#141414/);
  assert.match(css, /counter\(page\)/);
});
