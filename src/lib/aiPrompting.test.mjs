import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContextualPrompt,
  buildDiagramPrompt,
  buildTutorStageInstruction,
  detectRepetitionLoop,
  extractMermaidCode,
  formatSourceReferences,
  formatTutorHistory,
  mergeNoteContent,
  NOTE_AUTHOR_SYSTEM,
  DEFAULT_CHAT_SYSTEM,
  sanitizeMermaidCode,
  selectActiveMessages,
  stabilizeStreamingMarkdown,
  stripOuterMarkdownFence,
  trimRepetitionTail,
} from "./aiPrompting.ts";

test("selectActiveMessages preserves full multi-turn conversation history", () => {
  const history = [
    { role: "user", content: "What is TCP?" },
    { role: "assistant", content: "TCP is a reliable transport protocol." },
    { role: "user", content: "Now draw its 3-way handshake diagram." },
  ];
  const kept = selectActiveMessages(history);
  assert.equal(kept.length, 3);
  assert.equal(kept[0].content, "What is TCP?");
  assert.equal(kept[2].content, "Now draw its 3-way handshake diagram.");
});

test("selectActiveMessages trims oldest turns only past maxMessages", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: `msg-${i}`,
  }));
  const kept = selectActiveMessages(many, 10);
  assert.equal(kept.length, 10);
  assert.equal(kept[0].content, "msg-20");
  assert.equal(kept[9].content, "msg-29");
});

test("buildContextualPrompt does not inject notes or wiki in open mode", () => {
  const out = buildContextualPrompt("Explain Raft consensus with a diagram", {
    mode: "open",
    noteHits: [{ noteId: "n1", title: "Old Note", excerpt: "Unrelated text" }],
    wiki: { title: "Raft", extract: "Short snippet", url: "https://example.com" },
  });
  assert.equal(out, "Explain Raft consensus with a diagram");
});

test("buildContextualPrompt attaches notes context in notes mode and strict grounding in strict_notes mode", () => {
  const hits = [{ noteId: "n1", title: "OS Deadlocks", excerpt: "Four Coffman conditions." }];
  const withNotes = buildContextualPrompt("Summarize deadlocks", {
    mode: "notes",
    noteHits: hits,
  });
  assert.match(withNotes, /OS Deadlocks/);
  assert.match(withNotes, /Four Coffman conditions/);

  const strict = buildContextualPrompt("What is Paging?", {
    mode: "strict_notes",
    noteHits: hits,
  });
  assert.match(strict, /ONLY/i);
  assert.match(strict, /OS Deadlocks/);
});

test("buildContextualPrompt includes currentNote when explicitly provided", () => {
  const out = buildContextualPrompt("Add a Mermaid diagram for this section", {
    mode: "open",
    currentNote: "# TCP\nSlow start doubles cwnd each RTT.",
  });
  assert.match(out, /Slow start doubles cwnd each RTT/);
});

test("formatSourceReferences omits footers unless includeRefs is true", () => {
  const hits = [{ noteId: "n1", title: "OS", excerpt: "text" }];
  assert.equal(formatSourceReferences(hits, null, false), "");
  assert.match(formatSourceReferences(hits, null, true), /#peek-note-n1/);
});

test("stripOuterMarkdownFence removes wrapping markdown fence without harming inner mermaid blocks", () => {
  const wrapped = "```markdown\n# Title\n\n```mermaid\ngraph TD\n  A --> B\n```\n```";
  const cleaned = stripOuterMarkdownFence(wrapped);
  assert.equal(cleaned, "# Title\n\n```mermaid\ngraph TD\n  A --> B\n```");
});

test("extractMermaidCode pulls mermaid body from fenced block surrounded by prose", () => {
  const raw = "Here is the diagram:\n```mermaid\nflowchart TD\n  A[\"Start\"] --> B[\"End\"]\n```\nHope that helps!";
  assert.equal(extractMermaidCode(raw), 'flowchart TD\n  A["Start"] --> B["End"]');
});

test("system prompts encourage full responses and diagrams rather than brevity", () => {
  assert.match(NOTE_AUTHOR_SYSTEM, /mermaid/i);
  assert.doesNotMatch(DEFAULT_CHAT_SYSTEM, /\bkeep it short\b|\bconcise study assistant\b/i);
});

test("sanitizeMermaidCode quotes unquoted flowchart labels containing special characters", () => {
  const dirty = "```mermaid\nflowchart TD\n  A[Load Balancer (Nginx)] --> B[API Server: v2]\n  B --> C[\"Already Quoted (ok)\"]\n```";
  const clean = sanitizeMermaidCode(dirty);
  assert.match(clean, /A\["Load Balancer \(Nginx\)"\]/);
  assert.match(clean, /B\["API Server: v2"\]/);
  assert.match(clean, /C\["Already Quoted \(ok\)"\]/);
});

test("sanitizeMermaidCode normalizes smart quotes and <br> tags without breaking sequenceDiagram", () => {
  const dirty = "sequenceDiagram\n  Client->>Server: Send “token”<br>now\n  Server-->>Client: OK";
  const clean = sanitizeMermaidCode(dirty);
  assert.ok(clean.startsWith("sequenceDiagram"));
  assert.ok(!clean.includes("“"));
  assert.ok(clean.includes("<br/>"));
});

test("sanitizeMermaidCode strips accidental leading mermaid word", () => {
  const dirty = "mermaid\ngraph TD\n  A --> B";
  assert.equal(sanitizeMermaidCode(dirty), "graph TD\n  A --> B");
});

test("buildDiagramPrompt specifies requested diagram type and quoting rules", () => {
  const p = buildDiagramPrompt("OAuth2 PKCE login flow", "sequence");
  assert.match(p, /sequenceDiagram/i);
  assert.match(p, /OAuth2 PKCE login flow/);
});

test("mergeNoteContent strictly preserves existing text on append and cursor insert", () => {
  const existing = "# My Notes\n\nExisting paragraph.";
  const appended = mergeNoteContent(existing, "## New Section\n\nDetails.", "append");
  assert.ok(appended.startsWith(existing));
  assert.ok(appended.includes("## New Section"));

  const spliced = mergeNoteContent("Before here. After here.", "[INSERTED]", "cursor", 12);
  assert.equal(spliced, "Before here.\n\n[INSERTED]\n\n After here.");

  const replaced = mergeNoteContent(existing, "Brand new", "replace");
  assert.equal(replaced, "Brand new");
});

test("buildTutorStageInstruction supports unrestricted FREE mode with diagrams and full depth", () => {
  const free = buildTutorStageInstruction("FREE");
  assert.match(free, /full knowledge|unrestricted|complete/i);
  assert.match(free, /mermaid/i);
  assert.doesNotMatch(free, /only ask one concise/i);

  const teach = buildTutorStageInstruction("TEACH");
  assert.match(teach, /mermaid/i);
});

test("formatTutorHistory keeps full multi-turn messages without 400-char slicing", () => {
  const longText = "A".repeat(1200);
  const history = [
    { role: "user", content: "Explain B-Trees" },
    { role: "assistant", content: longText },
    { role: "user", content: "Now show deletion" },
  ];
  const formatted = formatTutorHistory(history, 12);
  assert.ok(formatted.includes(longText), "Must not truncate assistant explanation at 400 chars");
  assert.ok(formatted.includes("Explain B-Trees"));
  assert.ok(formatted.includes("Now show deletion"));
});

test("stabilizeStreamingMarkdown hides incomplete diagram fence until closing fence arrives", () => {
  const partial = "# Overview\n\n```mermaid\nflowchart TD\n  A --> ";
  const safe = stabilizeStreamingMarkdown(partial);
  assert.ok(!safe.includes("```mermaid"), "Unclosed mermaid fence must be gated while streaming");
  assert.match(safe, /Rendering diagram/i);

  const complete = "# Overview\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nDone.";
  assert.equal(stabilizeStreamingMarkdown(complete), complete);
});

test("detectRepetitionLoop catches repeated numbered lines and repeated phrases", () => {
  const loopedLines = [
    "1. Batch OS",
    "2. Time-sharing OS",
    "3. Single-User Single-Process Single-Process Single-Process OS",
    "4. Single-User Single-Process Single-Process Single-Process OS",
    "5. Single-User Single-Process Single-Process Single-Process OS",
    "6. Single-User Single-Process Single-Process Single-Process OS",
  ].join("\n");
  assert.equal(detectRepetitionLoop(loopedLines), true);

  const normal = [
    "## Types of OS",
    "- Batch OS",
    "- Time-sharing OS",
    "- Real-time OS",
    "- Distributed OS",
  ].join("\n");
  assert.equal(detectRepetitionLoop(normal), false);

  const trimmed = trimRepetitionTail(loopedLines);
  assert.ok(trimmed.includes("1. Batch OS"));
  assert.ok(trimmed.includes("2. Time-sharing OS"));
  assert.ok(!trimmed.includes("6. Single-User"));
});
