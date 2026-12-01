"use client";
import nspell from "nspell";

export type SpellChecker = ReturnType<typeof nspell>;

const IGNORE_KEY = "sq-spell-ignore";
let cached: SpellChecker | null = null;
let loading: Promise<SpellChecker> | null = null;

function readIgnored(): string[] {
  try {
    const raw = localStorage.getItem(IGNORE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function getCachedSpellchecker(): SpellChecker | null {
  return cached;
}

export async function getSpellchecker(): Promise<SpellChecker> {
  if (cached) return cached;
  if (loading) return loading;
  loading = Promise.all([
    fetch("/dict/en.aff").then((r) => r.text()),
    fetch("/dict/en.dic").then((r) => r.text()),
  ]).then(([aff, dic]) => {
    const checker = nspell(aff, dic);
    for (const w of readIgnored()) checker.add(w);
    cached = checker;
    return checker;
  });
  return loading;
}

export function ignoreSpellWord(word: string) {
  const clean = word.trim();
  if (!clean) return;
  cached?.add(clean);
  try {
    const cur = readIgnored();
    if (!cur.includes(clean)) {
      localStorage.setItem(IGNORE_KEY, JSON.stringify([...cur.slice(-200), clean]));
    }
  } catch {
    /* ignore */
  }
}

/** True when a and b differ by at most one single-char edit or adjacent swap. */
function isEditDistanceOne(a: string, b: string): boolean {
  if (a === b) return false;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  if (la === lb) {
    let diffs = 0;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) {
        if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i]) {
          i++;
          diffs++;
        } else {
          diffs++;
        }
        if (diffs > 1) return false;
      }
    }
    return diffs === 1;
  }

  const [short, long] = la < lb ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) {
      i++;
      j++;
    } else {
      if (skipped) return false;
      skipped = true;
      j++;
    }
  }
  return true;
}

/**
 * Returns a single high-confidence replacement for a typo using loaded nspell,
 * or null if the word is valid, too short, or ambiguous.
 */
export function suggestBestAutoFix(word: string, checker: SpellChecker | null = cached): string | null {
  if (!checker) return null;
  if (word.length < 4 || /^[A-Z0-9]+$/.test(word) || /[a-z][A-Z]/.test(word)) return null;
  if (checker.correct(word)) return null;

  const lower = word.toLowerCase();
  const candidates = checker
    .suggest(word)
    .filter((s) => !s.includes(" ") && !s.includes("-") && isEditDistanceOne(lower, s.toLowerCase()));

  if (candidates.length !== 1) return null;
  const fix = candidates[0];
  if (word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase()) {
    return fix[0].toUpperCase() + fix.slice(1);
  }
  return fix;
}

/** Auto-fixes unambiguous typos in markdown prose while skipping code, math, and URLs. */
export async function fixMarkdownSpelling(md: string): Promise<{ text: string; fixedCount: number }> {
  const checker = await getSpellchecker();
  let fixedCount = 0;
  const protectedChunks: string[] = [];
  const mask = (s: string) => {
    const id = `\u0000SQP${protectedChunks.length}\u0000`;
    protectedChunks.push(s);
    return id;
  };

  const masked = md
    .replace(/```[\s\S]*?```/g, mask)
    .replace(/`[^`\n]+`/g, mask)
    .replace(/\$\$[\s\S]*?\$\$/g, mask)
    .replace(/\$[^$\n]+\$/g, mask)
    .replace(/\[([^\]]*)\]\(([^)]+)\)/g, (_m, label: string, url: string) => `[${label}]${mask(`(${url})`)}`);

  const fixed = masked.replace(/\b([A-Za-z]{4,})\b/g, (word) => {
    const rep = suggestBestAutoFix(word, checker);
    if (!rep) return word;
    fixedCount++;
    return rep;
  });

  const restored = fixed.replace(/\u0000SQP(\d+)\u0000/g, (_m, idx: string) => protectedChunks[Number(idx)] ?? "");
  return { text: restored, fixedCount };
}
