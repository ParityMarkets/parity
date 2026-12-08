"use client";
import { Registry } from "../Registry";

/** The homepage's token ledger: the shared registry, revealed on scroll. */
export function Tokens() {
  return (
    <div data-r="" style={{ ["--d" as string]: 1 }}>
      <Registry />
    </div>
  );
}
