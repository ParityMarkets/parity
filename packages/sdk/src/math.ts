// Price arithmetic in bigint, the same as OracleLib.sol. Raw prices are token1 raw units per token0 raw unit, in Q96.

export const Q96 = 1n << 96n;
export const PIPS_N = 1_000_000n;

export function sqrtToPriceX96(sqrtPriceX96: bigint): bigint {
  return (sqrtPriceX96 * sqrtPriceX96) / Q96;
}

/** From each token's USD feed answer `a` (with `f` feed decimals) and token decimals `d`. */
export function priceX96FromFeeds(a0: bigint, f0: number, d0: number, a1: bigint, f1: number, d1: number): bigint {
  const num = a0 * 10n ** BigInt(f1 + d1);
  const den = a1 * 10n ** BigInt(f0 + d0);
  return (num * Q96) / den;
}

/** |price - ref| / ref in pips, capped at 100%. */
export function gapPipsX96(price: bigint, ref: bigint): number {
  if (ref === 0n) return 1_000_000;
  const diff = price > ref ? price - ref : ref - price;
  if (diff >= ref) return 1_000_000;
  return Number((diff * PIPS_N) / ref);
}

/** The gap in the stock's own price (quote per stock), whichever side of the pool the stock is on, exactly as
 *  ParityHook._gap: when the stock is token1 the raw price is the inverse, so |ref - pool| / pool. */
export function stockGapPips(poolX96: bigint, refX96: bigint, stockIs0: boolean): number {
  return stockIs0 ? gapPipsX96(poolX96, refX96) : gapPipsX96(refX96, poolX96);
}

/** A decimal string of `value / 10^decimals`, exact. */
export function formatFixed(value: bigint, decimals: number): string {
  const neg = value < 0n;
  const v = neg ? -value : value;
  const s = v.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals) || "0";
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, "") : "";
  return (neg ? "-" : "") + whole + (frac ? "." + frac : "");
}

/** Parse a decimal string into raw units by its digits, rounding down past `decimals`. Throws on bad input. */
export function parseFixed(value: string, decimals: number): bigint {
  const v = value.trim();
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(v)) throw new Error(`not a decimal amount: ${value}`);
  const [w = "0", f = ""] = v.split(".");
  return BigInt((w || "0") + f.slice(0, decimals).padEnd(decimals, "0"));
}

/** The human price of the stock in quote tokens (e.g. USDG per NVDA) from a raw Q96 price, as a decimal string
 *  with `digits` decimals (rounded down). */
export function humanPrice(priceX96: bigint, dec0: number, dec1: number, stockIs0: boolean, digits = 6): string {
  if (priceX96 === 0n) return "0";
  const scale = 10n ** BigInt(digits);
  if (stockIs0) {
    // token1 (quote) per token0 (stock): raw * 10^dec0 / 10^dec1
    const v = (priceX96 * 10n ** BigInt(dec0) * scale) / (Q96 * 10n ** BigInt(dec1));
    return formatFixed(v, digits);
  }
  // token0 is the quote: invert, quote per stock = 10^dec1 / (raw * 10^dec0)
  const v = (Q96 * 10n ** BigInt(dec1) * scale) / (priceX96 * 10n ** BigInt(dec0));
  return formatFixed(v, digits);
}

/** Integer square root (floor), Newton's method. */
export function sqrtBig(n: bigint): bigint {
  if (n < 0n) throw new Error("negative");
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) break;
    x = y;
  }
  while (x * x > n) x--;
  while ((x + 1n) * (x + 1n) <= n) x++;
  return x;
}

/** The sqrt price (Q64.96) of a raw Q96 price. */
export function priceX96ToSqrt(priceX96: bigint): bigint {
  return sqrtBig(priceX96 * Q96);
}
