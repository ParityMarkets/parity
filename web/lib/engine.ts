// Server-side reads from the engine. Never throws: a missing or slow engine gives the empty shape.
import { cache } from "react";
import { connection } from "next/server";
import { EMPTY_STATE } from "./empty";
import type { EngineState } from "./types";

export const ENGINE_URL = process.env.ENGINE_URL || "http://127.0.0.1:8787";
const TIMEOUT_MS = 12_000;

export async function engineGet<T>(path: string, fallback: T): Promise<T> {
  try {
    const r = await fetch(ENGINE_URL + path, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) return fallback;
    return (await r.json()) as T;
  } catch {
    return fallback;
  }
}

export const getState = cache(async (): Promise<EngineState> => {
  await connection();
  const s = await engineGet<EngineState>("/api/state", EMPTY_STATE);
  return { ...EMPTY_STATE, ...s, stats: { ...EMPTY_STATE.stats, ...(s.stats || {}) }, contracts: { ...EMPTY_STATE.contracts, ...(s.contracts || {}) } };
});
