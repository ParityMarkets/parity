"use client";
import { sessionClass } from "@/lib/clock";
import { useClock } from "./useClock";

/** The session in one quiet line, under the footer's logo. */
export function FooterClock() {
  const c = useClock(15_000);
  return (
    <span className={`ft-clock ${sessionClass(c?.session)}`}>
      <span className="dot"></span>
      {c ? `New York ${c.ny.time.slice(0, 5)} ET, ${c.label.toLowerCase()}` : "New York"}
    </span>
  );
}
