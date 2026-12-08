"use client";
import { useEffect, useState } from "react";
import { readClock, type ClockReading } from "parity-sdk";

/** The New York market clock, read from the visitor's own clock after the page mounts (null on the server, so the
 *  HTML never bakes in a time). Ticks every `every` milliseconds. */
export function useClock(every = 1000): ClockReading | null {
  const [c, setC] = useState<ClockReading | null>(null);
  useEffect(() => {
    const t = () => setC(readClock(Math.floor(Date.now() / 1000)));
    t();
    const i = setInterval(t, every);
    return () => clearInterval(i);
  }, [every]);
  return c;
}
