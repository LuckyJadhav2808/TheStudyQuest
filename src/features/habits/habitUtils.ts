import { differenceInCalendarDays, parseISO, subDays } from "date-fns";
import { todayKey } from "@/lib/utils";
import type { HabitLog } from "@/core/types";

export function streaks(logs: HabitLog[], habitId: string, shield: boolean): { current: number; best: number } {
  const days = new Set(logs.filter((l) => l.habitId === habitId && !l.deletedAt).map((l) => l.date));
  let current = 0, gaps = 0;
  for (let i = 0; i < 400; i++) {
    const k = todayKey(subDays(new Date(), i));
    if (days.has(k)) current++;
    else if (i === 0) continue;
    else if (shield && gaps === 0) gaps++;
    else break;
  }
  const sorted = [...days].sort();
  let best = 0, run = 0;
  sorted.forEach((d, i) => { run = i > 0 && differenceInCalendarDays(parseISO(d), parseISO(sorted[i - 1])) === 1 ? run + 1 : 1; best = Math.max(best, run); });
  return { current, best: Math.max(best, current) };
}

/**
 * Exponentially weighted moving average (EWMA) Habit Strength (0-100%),
 * inspired by Loop Habit Tracker (uhabits) so a single missed day dips gently
 * instead of resetting progress to zero.
 */
export function habitStrength(logs: HabitLog[], habitId: string): number {
  const days = new Set(logs.filter((l) => l.habitId === habitId && !l.deletedAt).map((l) => l.date));
  if (days.size === 0) return 0;

  const sorted = [...days].sort();
  const earliest = parseISO(sorted[0]);
  const totalDays = Math.min(90, Math.max(1, differenceInCalendarDays(new Date(), earliest) + 1));
  const decay = Math.pow(0.5, 1 / 14); // 14-day half-life
  let score = 0;

  for (let offset = totalDays - 1; offset >= 0; offset--) {
    const key = todayKey(subDays(new Date(), offset));
    const checked = days.has(key);
    // Do not penalize today before the user has had a chance to check it off
    if (offset === 0 && !checked) continue;
    score = score * decay + (checked ? 1 - decay : 0);
  }
  return Math.min(100, Math.max(0, Math.round(score * 100)));
}
