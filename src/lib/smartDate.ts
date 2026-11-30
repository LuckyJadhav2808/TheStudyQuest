"use client";
import * as chrono from "chrono-node";
import { format } from "date-fns";

export interface SmartDateResult {
  cleanTitle: string;
  date?: string;
  matchedText?: string;
}

/** Parses natural-language dates/times (e.g. "Submit lab next Friday at 5pm") locally via chrono-node. */
export function parseNaturalDate(input: string): SmartDateResult {
  const trimmed = input.trim();
  if (!trimmed) return { cleanTitle: "" };
  const results = chrono.parse(trimmed, new Date(), { forwardDate: true });
  if (!results.length) return { cleanTitle: trimmed };
  const first = results[0];
  const parsedDate = first.start.date();
  const date = format(parsedDate, "yyyy-MM-dd");
  const before = trimmed.slice(0, first.index).replace(/\b(by|on|at|due|for)$/i, "").trim();
  const after = trimmed.slice(first.index + first.text.length).trim();
  const cleanTitle = [before, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return {
    cleanTitle: cleanTitle || trimmed,
    date,
    matchedText: first.text,
  };
}
