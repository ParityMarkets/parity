// Every number on the site goes through here. Amounts arrive as exact decimal strings or bigint raw units and are
// never pushed through floating point for arithmetic; floats are only used to pick a display precision.

export function units(raw: bigint | string, decimals: number): string {
  const v = typeof raw === "bigint" ? raw : BigInt(raw);
  const neg = v < 0n;
  const a = neg ? -v : v;
  const s = a.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals) || "0";
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, "") : "";
  return (neg ? "-" : "") + whole + (frac ? "." + frac : "");
}

/** Parse a decimal string into raw units by its digits, rounding down past `decimals`. */
export function parseUnits(value: string, decimals: number): bigint | null {
  const v = value.trim();
  if (!/^\d*\.?\d*$/.test(v) || v === "" || v === ".") return null;
  const [w = "0", f = ""] = v.split(".");
  return BigInt((w || "0") + f.slice(0, decimals).padEnd(decimals, "0"));
}

function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** A decimal string shown with a fixed number of decimals (rounded down) and thousands separators. */
export function fixed(value: string | null | undefined, dp = 2): string {
  if (value === null || value === undefined || value === "") return "-";
  const neg = value.startsWith("-");
  const [w = "0", f = ""] = (neg ? value.slice(1) : value).split(".");
  const frac = f.slice(0, dp).padEnd(dp, "0");
  return (neg ? "-" : "") + group(w || "0") + (dp ? "." + frac : "");
}

/** Pick decimals by size: small prices get more digits. */
export function price(value: string | null | undefined): string {
  if (!value) return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  if (n >= 1000) return fixed(value, 2);
  if (n >= 1) return fixed(value, 2);
  if (n >= 0.01) return fixed(value, 4);
  return fixed(value, 8);
}

export function usd(value: string | null | undefined, dp = 2): string {
  if (value === null || value === undefined || value === "") return "-";
  return "$" + fixed(value, dp);
}

export function compactUsd(value: string | null | undefined): string {
  if (!value) return "-";
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  if (n >= 1e9) return "$" + (Math.floor(n / 1e7) / 100).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (Math.floor(n / 1e4) / 100).toFixed(2) + "M";
  if (n >= 1e4) return "$" + (Math.floor(n / 10) / 100).toFixed(2) + "K";
  return usd(value);
}

/** Fee and gap rates arrive in pips (1,000,000 = 100%). */
export function pips(p: number | null | undefined, dp = 2): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return "-";
  return ((p / 10_000)).toFixed(dp) + "%";
}

export function shortAddr(a: string | null | undefined): string {
  if (!a) return "-";
  return a.slice(0, 6) + "..." + a.slice(-4);
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dateShort(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function duration(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(mm).padStart(2, "0")}m`;
  return `${mm}m`;
}

export function ago(ts: number | null | undefined, now = Math.floor(Date.now() / 1000)): string {
  if (!ts) return "-";
  const s = Math.max(0, now - ts);
  if (s < 60) return `${s}s ago`;
  return duration(s) + " ago";
}

/** A signed distance from the real price in basis points, as "+0.12%" or "-0.40%". */
export function gapText(bps: number): string {
  return `${bps > 0 ? "+" : bps < 0 ? "-" : ""}${(Math.abs(bps) / 100).toFixed(2)}%`;
}

/** Names joined in plain English: "A", "A and B", "A, B and C". */
export function andList(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
