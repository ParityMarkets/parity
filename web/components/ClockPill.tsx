"use client";
import { useEffect, useState } from "react";
import { readClock, type ClockReading } from "parity-sdk";

/** The New York session as a small chip, read from the local clock (the same rules as the hook). */
export function ClockPill() {
  const [c, setC] = useState<ClockReading | null>(null);
  useEffect(() => {
    const t = () => setC(readClock(Math.floor(Date.now() / 1000)));
    t();
    const i = setInterval(t, 15_000);
    return () => clearInterval(i);
  }, []);
  if (!c) return <span className="pill">New York</span>;
  return <span className={`pill${c.session === "regular" ? " live" : ""}`}>{c.label} · {c.ny.time.slice(0, 5)} ET</span>;
}
