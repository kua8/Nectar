import { useEffect, useState } from "react";

const COUNTDOWN = 10_000;
const PARTY = 12_000;
const RECHECK = 30_000;

export type NewYearPhase = "countdown" | "party" | null;

export interface NewYearMoment {
  phase: NewYearPhase;
  left: number;
  year: number;
  next: number;
}

export function newYearMoment(now: number): NewYearMoment {
  const date = new Date(now);
  const year = date.getFullYear() + (date.getMonth() === 11 ? 1 : 0);
  const untilMidnight = new Date(year, 0, 1).getTime() - now;
  if (untilMidnight > 0 && untilMidnight <= COUNTDOWN) {
    return { phase: "countdown", left: Math.ceil(untilMidnight / 1000), year, next: untilMidnight % 1000 || 1000 };
  }
  if (untilMidnight <= 0 && untilMidnight > -PARTY) {
    return { phase: "party", left: 0, year, next: untilMidnight + PARTY };
  }
  const start = (untilMidnight > 0 ? untilMidnight : new Date(year + 1, 0, 1).getTime() - now) - COUNTDOWN;
  return { phase: null, left: 0, year, next: start };
}

// VITE_NEW_YEAR_IN=30 makes a test build act as if midnight were 30 seconds after start.
const testDelay = Number(import.meta.env.VITE_NEW_YEAR_IN) || 0;
const shift = testDelay ? new Date(new Date().getFullYear() + 1, 0, 1).getTime() - testDelay * 1000 - Date.now() : 0;

export function useNewYear(enabled: boolean): NewYearMoment {
  const [moment, setMoment] = useState<NewYearMoment>({ phase: null, left: 0, year: 0, next: 0 });
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = newYearMoment(Date.now() + shift);
      setMoment((prev) => (prev.phase === now.phase && prev.left === now.left && prev.year === now.year ? prev : now));
      timer = setTimeout(tick, Math.max(20, Math.min(now.next, RECHECK)));
    };
    tick();
    return () => clearTimeout(timer);
  }, [enabled]);
  return moment;
}
