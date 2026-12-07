"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { EMPTY_STATE } from "@/lib/empty";
import type { EngineState } from "@/lib/types";

interface LiveValue {
  state: EngineState;
  freshAt: number; // ms when the last good answer arrived (0: never)
  misses: number;
  pulse: number; // increments on every SSE event
}

const Ctx = createContext<LiveValue>({ state: EMPTY_STATE, freshAt: 0, misses: 0, pulse: 0 });
export const useLive = () => useContext(Ctx);

/** Holds the engine state on the client: the server's first read, then a 30 s poll and a refetch on every event
 *  from the engine's stream. */
export function Live({ initial, children }: { initial: EngineState; children: ReactNode }) {
  const [v, setV] = useState<LiveValue>({ state: initial, freshAt: initial.updatedAt ? Date.now() : 0, misses: 0, pulse: 0 });
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    const pull = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const r = await fetch("/api/engine/state", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
        if (!r.ok) throw new Error(String(r.status));
        const s = (await r.json()) as EngineState;
        if (alive && s && s.updatedAt) setV((o) => ({ ...o, state: { ...EMPTY_STATE, ...s }, freshAt: Date.now(), misses: 0 }));
        else if (alive) setV((o) => ({ ...o, misses: o.misses + 1 }));
      } catch {
        if (alive) setV((o) => ({ ...o, misses: o.misses + 1 }));
      } finally {
        busy.current = false;
      }
    };
    const t = setInterval(pull, 30_000);
    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/engine/stream");
      es.onmessage = () => {
        setV((o) => ({ ...o, pulse: o.pulse + 1 }));
        void pull();
      };
    } catch {}
    return () => {
      alive = false;
      clearInterval(t);
      es?.close();
    };
  }, []);

  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
