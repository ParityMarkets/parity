// Lookalike detection. A token imitates a listed asset when its symbol or name reads the same once case, spacing,
// punctuation, look-alike letters and common decorations are stripped, but its contract address is different.
// The on-chain registry is what actually blocks pools (by address); this finds the fakes so the site can show them.

import { ASSETS, type ListedAsset } from "parity-sdk";

export interface TokenMeta {
  token: string;
  symbol: string;
  name: string;
  decimals: number | null;
}

export interface LookalikeHit {
  token: string;
  symbol: string;
  name: string;
  imitates: string;
  reason: string;
}

// Letters that render like Latin ones (Cyrillic, Greek, full-width), mapped to the Latin letter.
const CONFUSABLE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d", "ɡ": "g", "һ": "h", "ӏ": "l",
  "А": "a", "В": "b", "Е": "e", "К": "k", "М": "m", "Н": "h", "О": "o", "Р": "p", "С": "c", "Т": "t", "Х": "x", "У": "y", "І": "i",
  "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x",
  "Α": "a", "Β": "b", "Ε": "e", "Ζ": "z", "Η": "h", "Ι": "i", "Κ": "k", "Μ": "m", "Ν": "n", "Ο": "o", "Ρ": "p", "Τ": "t", "Υ": "y", "Χ": "x",
  "0": "o", "1": "i", "$": "s",
};

/** Lowercase Latin letters only, after folding look-alikes. "NVDΑ" (Greek alpha) and "nvda" read the same. */
export function fold(s: string): string {
  return [...s.normalize("NFKC")]
    .map((ch) => CONFUSABLE[ch] ?? ch)
    .join("")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/0/g, "o");
}

// decorations fakes add to a real ticker: NVDAx, rhNVDA, NVDA2, wNVDA, NVDA-RH, "NVDA Robinhood Token"
const PREFIX = /^(rh|w|x|s|st)(?=[a-z]{2,})/;
const SUFFIX = /(x|rh|on|token|stock|tokenized|v2|2|new|official|real)$/;
function variants(s: string): Set<string> {
  const p = s.replace(PREFIX, "");
  return new Set([s, p, s.replace(SUFFIX, ""), p.replace(SUFFIX, "")]);
}

const NAME_WORDS = /\b(robinhood|token|tokenized|stock|inc|corp|corporation|the|class a|etf|trust)\b/gi;
function foldName(s: string): string {
  return fold(s.replace(/•/g, " ").replace(NAME_WORDS, " "));
}

export function classify(meta: TokenMeta, listed: readonly ListedAsset[] = ASSETS): LookalikeHit | null {
  const token = meta.token.toLowerCase();
  if (listed.some((a) => a.token === token)) return null;
  const sym = fold(meta.symbol);
  const symV = variants(sym);
  const name = foldName(meta.name);
  for (const a of listed) {
    const real = fold(a.symbol);
    const realName = foldName(a.name);
    let reason = "";
    if (sym === real) reason = "same symbol, different contract";
    else if (real.length >= 3 && symV.has(real)) reason = "decorated symbol";
    else if (realName.length >= 4 && name === realName) reason = "same name, different contract";
    if (reason) return { token, symbol: meta.symbol, name: meta.name, imitates: a.symbol, reason };
  }
  return null;
}
