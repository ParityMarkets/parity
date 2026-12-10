// Every question the site answers, sorted by topic. The homepage shows the eight marked `home`; /faq shows them all.
// Every figure is read from the fee settings the hook runs on (parity-sdk); the rest follows docs/specs.
import { ASSETS, CHAIN_ID, DEFAULT_FEE_PARAMS as P } from "parity-sdk";
import { pips } from "./format";

export interface Question {
  q: string;
  a: string;
  home?: boolean;
  more?: { href: string; label: string };
}
export interface FaqGroup {
  id: string;
  title: string;
  items: Question[];
}

const lp = 100 - P.voterShareBps / 100;
const voters = P.voterShareBps / 100;
const stocks = ASSETS.filter((a) => a.kind === "stock");
const tickers = stocks.slice(0, 6).map((a) => a.symbol);

export const FAQ_GROUPS: FaqGroup[] = [
  {
    id: "basics",
    title: "The basics",
    items: [
      { home: true, q: "What is Parity?", a: "A DEX on Robinhood Chain for Robinhood's stock tokens, paired with USDG. Its fee follows the real stock market, so the pool price stays at parity with it." },
      { home: true, q: "Is Parity part of Robinhood?", a: "No. Parity is an independent project built on Robinhood Chain." },
      { q: "Which chain does it run on?", a: `Robinhood Chain, chain id ${CHAIN_ID}. Parity is a hook on the Uniswap v4 PoolManager that is already deployed there.` },
      { q: "Does Parity hold my funds?", a: "No. A swap settles inside Uniswap v4 through the Universal Router and Permit2, from your own wallet. The site reads the chain and prepares the transaction. Your wallet signs it." },
      { home: true, q: "Can I try it without funds?", a: "Yes. Practice mode uses real prices and the real fee with a practice balance kept in your browser. No wallet and no money.", more: { href: "/practice", label: "Practice mode" } },
      { q: "Can everyone use it?", a: "Stock tokens are issued by Robinhood under its own terms and are not offered in every country. Parity cannot check where you are, so check the rules where you live before you trade.", more: { href: "/legal/regions", label: "Regions" } },
    ],
  },
  {
    id: "fee",
    title: "The fee",
    items: [
      { home: true, q: "Why does the fee change?", a: "Because the risk changes. When the market is open the price feed is live and a fair swap pays the low fee. When the pool drifts from the real price, a swap that takes the stale price pays a fee sized to the gap, and while the market is shut a swap that pushes the price further away pays a guard." },
      { home: true, q: "Do normal traders pay more?", a: `A swap close to the real price pays the low fee, ${pips(P.lowFee)}, in open hours. Outside open hours a swap that moves the price more than ${pips(P.bandPips)} away from the last real price also pays the session guard, because nobody can check that price until the market opens.` },
      { q: "What is the gap fee?", a: `The part a swap pays for taking a stale price. When a swap moves the pool toward the real price, the hook takes the average gap along the swap, less a ${pips(P.bandPips)} band, and adds it to the low fee. It goes to the pool, not to the trader who arrived first.`, more: { href: "/fee", label: "The fee in full" } },
      { q: "What is the guard?", a: `A part added to a swap that pushes the pool more than ${pips(P.bandPips)} away from the real price while the market is thin or shut. It is ${pips(P.guardPre)} in pre-market and after hours, ${pips(P.guardOvernight)} overnight, and from ${pips(P.guardClosedStart)} up to ${pips(P.guardClosedMax)} while the market is closed, growing by ${pips(P.guardClosedPerHour)} an hour.` },
      { q: "What is the band?", a: `${pips(P.bandPips)}, the deviation threshold of Robinhood's Chainlink stock feeds. A feed can sit that far from the market without publishing, so a gap inside the band is feed noise and is never charged.` },
      { q: "What is the most a swap can pay?", a: `${pips(P.maxFee, 0)}. No setting and no feed error can push a fee past that ceiling. When the price cannot be trusted at all, a swap pays at least ${pips(P.faultFee, 0)}.` },
      { q: "Where does the fee go?", a: `${lp}% of every fee goes to the pool's liquidity providers and ${voters}% to the voters who backed that pool in the week it was paid. Both shares include the gap fee and the guard.` },
      { q: "What changes around earnings?", a: `During a company's earnings window the guard is ${pips(P.guardEarnings)} wider. The window opens at the close before the report and ends at 11:00 New York time after it.` },
    ],
  },
  {
    id: "tokens",
    title: "Tokens",
    items: [
      { home: true, q: "Which tokens can I trade?", a: `Robinhood's stock tokens that have a Chainlink price feed, such as ${tickers.slice(0, -1).join(", ")} and ${tickers[tickers.length - 1]}, against USDG. Tokens that are not in the registry cannot open a pool through the hook.` },
      { q: "How do I know a token is the real one?", a: "Every listed token is in the registry by its contract address, read from Robinhood's own asset list and checked on chain. The tokens page shows each address so you can compare it yourself.", more: { href: "/tokens", label: "The token list" } },
      { q: "Can anyone open a pool?", a: "Only for a listed stock token paired with a listed quote token. The hook asks the registry before a pool opens. A token that copies a ticker has another address, so it is not in the registry and its pool is refused." },
      { q: "How does a new token get listed?", a: "The timelock lists it with its Chainlink feed, after a 48 hour delay that anyone can watch. The registry refuses a token without code and a feed that does not answer with a positive price." },
      { home: true, q: "What happens on a halt, split or dividend?", a: "When Robinhood pauses a stock's price feed for a corporate action, the pool stops taking swaps until it resumes. Splits and dividends change the token's multiplier, which the feed already includes, so the price stays continuous." },
    ],
  },
  {
    id: "liquidity",
    title: "Liquidity",
    items: [
      { q: "What do liquidity providers earn?", a: `${lp}% of every fee their pool collects while their liquidity is in range. That includes the gap fees and guards paid by stale-price swaps, which a flat fee pool never collects.` },
      { q: "What does Kept for LPs count?", a: "The gap fees and guards that swaps outside regular hours or at a stale price paid to liquidity providers, added up from real swaps and valued in USDG at the Chainlink price of each swap. It is never an estimate of what another pool would have lost.", more: { href: "/liquidity", label: "For liquidity providers" } },
      { q: "What is a gap replay?", a: "A record of one market closure for one pool, from the close to the next open. It holds the real price at both bells, how far the pool drifted, every swap with the fee it paid, and how long the pool took to come back within the band. It is written once and never changed." },
      { q: "How do the managed vaults work?", a: "You deposit both tokens and receive shares. The vault holds one position around the real price, and a keeper moves the range back once the price has left it or drifted halfway to its edge. A move only runs when the price feed can be trusted and the pool trades within 1% of it." },
      { q: "Can I always take my liquidity out?", a: "Yes. Removing liquidity and withdrawing from a vault are never paused, by anyone." },
      { q: "Does Parity remove the risk of providing liquidity?", a: "No. The guard is a schedule, not a forecast. It lowers what informed trading takes from a pool while the market is closed and does not remove it. Stock tokens can lose value and contracts can fail.", more: { href: "/legal/risk", label: "Risks" } },
    ],
  },
  {
    id: "vote",
    title: "Lock and vote",
    items: [
      { home: true, q: "How do voters earn?", a: "Lock the token for 1 to 52 weeks and vote on pools each weekly epoch. Voters receive the voter share of the swap fees from the pools they backed, plus any bribes posted for those pools." },
      { q: "How long can I lock?", a: "From 1 to 52 weeks. Every lock ends on a Thursday at 00:00 UTC. A lock can be topped up and extended, there is one lock per address, and there is no early exit. After the end the full amount comes back." },
      { q: "How is voting weight worked out?", a: "Amount locked, times the time left on the lock, over 52 weeks. A 52 week lock starts at full weight per token and a 26 week lock at half. The weight falls in a straight line to zero at the end." },
      { q: "When does an epoch start and end?", a: "An epoch is one week, from Thursday 00:00 UTC to the next. Votes count for the epoch they are cast in and do not carry over. Voting again in the same epoch replaces the earlier vote." },
      { q: "What is a bribe?", a: "A reward anyone can post for a pool, in any token, for the current epoch or up to four epochs ahead. After the epoch ends the pool's voters claim it in proportion to their votes. If nobody voted for the pool, the poster can take it back." },
      { q: "Are rewards paid in newly created tokens?", a: "No. The Parity token has a fixed supply and nothing in Parity creates more of it. Everything voters earn is paid from real swap fees and bribes." },
      { q: "What is the locker pot?", a: "A contract filled with a fixed part of the Parity token's trading fees. Every week it pays a part of what it holds to the people who lock the token, shared by tokens locked times time left, so a longer lock earns a bigger share. It pays out less while few tokens are locked and keeps the rest for later lockers. Rewards follow real activity and can be zero, and locked tokens cannot be sold until the lock ends.", more: { href: "/lock-and-vote", label: "Lock and vote" } },
    ],
  },
  {
    id: "control",
    title: "Control and safety",
    items: [
      { q: "Who can change the fee settings?", a: "Only the timelock, 48 hours after a change is queued in public, and only inside bounds written into the hook. The delay gives liquidity providers two days to leave before anything takes effect." },
      { q: "What can the guardian do?", a: "Stop things at once: pause swaps on the hook or on one pool, halt a stock, or mark an unscheduled market closure. It cannot change a fee, list a token, move funds, or touch locks, votes, claims or withdrawals." },
      { q: "Can the contracts be upgraded?", a: "No. There are no proxies. A new version would be a new deployment with new pools, and liquidity moves only when its owners move it." },
      { q: "What if a price feed stops or goes wrong?", a: `A feed that is stale in a live session, or a gap beyond 25%, is treated as a fault and a swap pays at least ${pips(P.faultFee, 0)}. A feed that Robinhood has paused stops the pool until it resumes.`, more: { href: "/status", label: "Status" } },
    ],
  },
  {
    id: "builders",
    title: "Builders",
    items: [
      { q: "Is there an SDK?", a: "Yes. parity-sdk is the TypeScript the site itself runs on: the market clock, the fee formula, the verified addresses, quotes, swaps, liquidity and practice mode.", more: { href: "/docs/sdk", label: "SDK docs" } },
      { q: "Can an AI agent use Parity?", a: "Yes, through the MCP server. An agent can read the clock, the pools and the fee, and prepare a swap. The server holds no keys, so nothing moves until a wallet signs.", more: { href: "/docs/mcp", label: "MCP docs" } },
      { q: "Is there an API?", a: "Yes. The engine serves what it indexes as JSON over GET, with a live stream of every change in a pool's gap or fee.", more: { href: "/docs/api", label: "API docs" } },
    ],
  },
];

/** The homepage's eight, in the order it has always shown them. */
const HOME_ORDER = ["What is Parity?", "Why does the fee change?", "Do normal traders pay more?", "Which tokens can I trade?", "How do voters earn?", "What happens on a halt, split or dividend?", "Can I try it without funds?", "Is Parity part of Robinhood?"];
const ALL = FAQ_GROUPS.flatMap((g) => g.items);
export const HOME_FAQ: Question[] = HOME_ORDER.map((q) => ALL.find((x) => x.q === q)!);
export const FAQ_COUNT = ALL.length;
