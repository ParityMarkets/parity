// Copy and links every page shares. A plain module (no "use client"), so server and client components both get
// real values from it.

export const SITE = {
  name: "Parity",
  heroLine: "A fee that knows what hour it is.",
  // meta, OG card and profile bios
  description:
    "Parity is a DEX on Robinhood Chain for real stock tokens paired with USDG. Its fee reads the real price and the market clock, so a stale price costs the trader who takes it, not the liquidity providers.",
  short: "A DEX for Robinhood stock tokens with a fee that reads the market clock.",
  bio: "An open source DEX for stock tokens on Robinhood Chain. The fee knows the real price and the market clock.",
  url: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3100",
  github: process.env.NEXT_PUBLIC_GITHUB_URL || "",
  x: process.env.NEXT_PUBLIC_X_URL || "",
  // the Parity token's ticker is set at launch and read at runtime; the site never hard-codes it
  tokenSymbol: process.env.NEXT_PUBLIC_TOKEN_SYMBOL || "",
} as const;

/** The hero background. "scene" draws the foggy shoreline; any other value is an image path in /public that
 *  replaces it, with the clock and the fee readout kept on top. One value, one place. */
export const HERO_BACKGROUND: "scene" | `/${string}` = (process.env.NEXT_PUBLIC_HERO_IMAGE as `/${string}`) || "scene";

export interface NavItem {
  href: string;
  label: string;
}

/** Sections of the homepage, in page order. The smoke test checks every id exists. */
export const HOME_SECTIONS: NavItem[] = [
  { href: "#problem", label: "Problem" },
  { href: "#fee", label: "The fee" },
  { href: "#tokens", label: "Tokens" },
  { href: "#vote", label: "Lock and vote" },
  { href: "#lps", label: "For LPs" },
  { href: "#builders", label: "Builders" },
  { href: "#faq", label: "FAQ" },
];

/** The app's sections, shown in the header on every page that is not the homepage. */
export const APP_SECTIONS: NavItem[] = [
  { href: "/app", label: "Swap" },
  { href: "/pools", label: "Pools" },
  { href: "/vote", label: "Vote" },
  { href: "/tape", label: "Rate tape" },
  { href: "/practice", label: "Practice" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/docs", label: "Docs" },
];

export const FOOTER = [
  { title: "Product", links: [{ href: "/app", label: "Swap" }, { href: "/pools", label: "Pools" }, { href: "/lp", label: "For LPs" }, { href: "/vote", label: "Lock and vote" }] },
  { title: "Build", links: [{ href: "/docs/sdk", label: "SDK" }, { href: "/docs/mcp", label: "MCP server" }, { href: "/docs/api", label: "API" }, { href: "/tape", label: "Rate tape" }] },
  { title: "Parity", links: [{ href: "/docs/fee", label: "How the fee works" }, { href: "/status", label: "Status" }, { href: "/practice", label: "Practice mode" }, { href: "/legal/risk", label: "Risks" }] },
  { title: "Legal", links: [{ href: "/legal/terms", label: "Terms" }, { href: "/legal/privacy", label: "Privacy" }, { href: "/legal/regions", label: "Regions" }] },
];
