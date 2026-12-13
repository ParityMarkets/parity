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
  // where the token trades: its page on the launchpad it launched on, empty until the token is live
  tokenBuyUrl: process.env.NEXT_PUBLIC_PARITY_TOKEN ? `https://ponsfamily.com/launchpad/${process.env.NEXT_PUBLIC_PARITY_TOKEN}` : "",
} as const;

/** The hero background. One value, one place.
 *  - "photo" (the default, when NEXT_PUBLIC_HERO_IMAGE is empty): the shoreline photographs in /public/hero, a
 *    dawn cut in the light theme and a blue-hour cut in the dark theme, and the late-afternoon cut behind the
 *    closing section.
 *  - any other value is an image path in /public that replaces them all.
 *  The clock always stays on top; the week chart has its own section under the hero. */
export const HERO_BACKGROUND: "photo" | `/${string}` = (process.env.NEXT_PUBLIC_HERO_IMAGE as `/${string}`) || "photo";

export interface PhotoSet {
  wide: { webp: string; jpg: string; width: number; height: number };
  tall: { webp: string; jpg: string; width: number; height: number };
}
const cut = (name: string, width: number, height: number) => ({ webp: `/hero/${name}.webp`, jpg: `/hero/${name}.jpg`, width, height });

/** The photographs: a wide cut, and a tall cut for portrait and narrow screens. */
export const PHOTOS: Record<"day" | "night" | "closing", PhotoSet> = {
  day: { wide: cut("shore-wide", 1915, 821), tall: cut("shore-tall", 941, 1672) },
  night: { wide: cut("shore-wide-dark", 1916, 821), tall: cut("shore-tall-dark", 941, 1672) },
  closing: { wide: cut("closing-wide", 1915, 821), tall: cut("closing-tall", 941, 1672) },
};
export const TALL_MEDIA = "(max-width: 760px), (orientation: portrait)";

export interface NavItem {
  href: string;
  label: string;
}

/** The site's pages, in the order the homepage shows them. Each one is a section of the homepage (`id`, checked by
 *  the smoke test) and a page of its own (`href`) that tells the whole story. The header links to the pages. */
export interface SitePage extends NavItem {
  id: string; // the homepage section
  n: string; // folio number
  title: string; // the page's name in running text
  line: string; // one line for the links onward
}
export const SITE_PAGES: SitePage[] = [
  { href: "/problem", id: "problem", n: "01", label: "Problem", title: "The problem", line: "What a closed market costs the people who provide liquidity." },
  { href: "/fee", id: "fee", n: "02", label: "The fee", title: "The fee", line: "Every session, the live clock, the simulator and one swap line by line." },
  { href: "/tokens", id: "tokens", n: "03", label: "Tokens", title: "Real tokens", line: "The verified stock tokens, their contracts and how a token gets listed." },
  { href: "/lock-and-vote", id: "vote", n: "04", label: "Lock and vote", title: "Lock and vote", line: "Locks, weight, weekly epochs, voter fees, bribes and the burn." },
  { href: "/liquidity", id: "lps", n: "05", label: "For LPs", title: "For liquidity providers", line: "The four protections, managed vaults and what stale prices paid you." },
  { href: "/builders", id: "builders", n: "06", label: "Builders", title: "For builders", line: "The SDK, the MCP server for agents, the API and the rate tape." },
  { href: "/faq", id: "faq", n: "07", label: "FAQ", title: "Questions", line: "Every question, sorted by topic." },
];
export const sitePage = (href: string): SitePage => SITE_PAGES.find((p) => p.href === href)!;

/** The roadmap: a site page of its own after the seven, linked from the header and the footer. */
export const ROADMAP_LINK: NavItem = { href: "/roadmap", label: "Roadmap" };

/** Title, description and share card of one page. A page's own openGraph replaces the layout's, so the card is
 *  named here again. */
export function pageMeta(path: string, title: string, description: string) {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website" as const, siteName: "Parity", url: path, title: `${title} | Parity`, description, images: [{ url: "/og.png", width: 1200, height: 630, alt: "Parity" }] },
    twitter: { card: "summary_large_image" as const, title: `${title} | Parity`, description, images: ["/og.png"] },
  };
}

/** The app's sections, shown in the header on the app's own pages. */
export const APP_SECTIONS: NavItem[] = [
  { href: "/app", label: "Swap" },
  { href: "/route", label: "Route" },
  { href: "/board", label: "Board" },
  { href: "/pools", label: "Pools" },
  { href: "/vote", label: "Vote" },
  { href: "/tape", label: "Rate tape" },
  { href: "/practice", label: "Practice" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/docs", label: "Docs" },
];

export const FOOTER = [
  { title: "Parity", links: [{ href: "/problem", label: "The problem" }, { href: "/fee", label: "The fee" }, { href: "/tokens", label: "Real tokens" }, { href: "/lock-and-vote", label: "How voting works" }, { href: "/liquidity", label: "How LPs are protected" }, { href: "/faq", label: "FAQ" }, { href: "/roadmap", label: "Roadmap" }] },
  { title: "Product", links: [{ href: "/app", label: "Swap" }, { href: "/route", label: "Best route" }, { href: "/board", label: "Price board" }, { href: "/pools", label: "Pools" }, { href: "/vote", label: "Lock and vote" }, { href: "/practice", label: "Practice mode" }] },
  { title: "Build", links: [{ href: "/builders", label: "For builders" }, { href: "/docs/sdk", label: "SDK" }, { href: "/docs/mcp", label: "MCP server" }, { href: "/docs/api", label: "API" }, { href: "/tape", label: "Rate tape" }, { href: "/status", label: "Status" }] },
  { title: "Legal", links: [{ href: "/legal/terms", label: "Terms" }, { href: "/legal/privacy", label: "Privacy" }, { href: "/legal/regions", label: "Regions" }, { href: "/legal/risk", label: "Risks" }] },
];
