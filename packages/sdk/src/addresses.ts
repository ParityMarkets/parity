// Every address here was read from a primary source and checked on the live chain (code present, symbol and
// decimals as expected). How each one was verified is recorded in docs/ADDRESSES.md. Compare addresses in
// lowercase; display them checksummed.

export const UNISWAP = {
  poolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  positionManager: "0x58daec3116aae6d93017baaea7749052e8a04fa7",
  quoter: "0x8dc178efb8111bb0973dd9d722ebeff267c98f94",
  stateView: "0xf3334192d15450cdd385c8b70e03f9a6bd9e673b",
  universalRouter: "0x204faca1764b154221e35c0d20abb3c525710498",
  permit2: "0x000000000022d473030f116ddee9f6b43ac78ba3",
} as const;

export const CHAINLINK = {
  ethUsd: "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9",
  usdgUsd: "0x61b7e5650328764b076a108eff5fa7282a1b9ad2",
} as const;

export interface ListedAsset {
  symbol: string;
  name: string;
  token: `0x${string}`;
  decimals: number;
  kind: "stock" | "quote";
  feed: `0x${string}`; // Chainlink USD feed (24/5 for stocks)
  feedHeartbeat: number;
  feedThresholdPips: number; // the feed's deviation threshold, which sets the oracle-noise band
  closedFeed?: `0x${string}`; // Chainlink 24/7 feed, used while the market is closed
}

/** The real assets. Stock tokens: Robinhood's asset API (api.robinhood.com/rhj/assets, chain 4663) and the
 *  Chainlink feed directory for Robinhood Chain; USDG and WETH: Robinhood Chain's contract page. */
export const ASSETS: readonly ListedAsset[] = [
  { symbol: "USDG", name: "Global Dollar", token: "0x5fc5360d0400a0fd4f2af552add042d716f1d168", decimals: 6, kind: "quote", feed: "0x61b7e5650328764b076a108eff5fa7282a1b9ad2", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "WETH", name: "Wrapped Ether", token: "0x0bd7d308f8e1639fab988df18a8011f41eacad73", decimals: 18, kind: "quote", feed: "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "NVDA", name: "NVIDIA", token: "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", decimals: 18, kind: "stock", feed: "0x379ec4f7c378f34a1b47e4f3cbebcbac3e8e9f15", feedHeartbeat: 86400, feedThresholdPips: 5000, closedFeed: "0x321a36e441dfbada01aa6f9884f14a344e133d1f" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", token: "0x117cc2133c37b721f49de2a7a74833232b3b4c0c", decimals: 18, kind: "stock", feed: "0x319724394d3a0e3669269846abe664cd621f9f6a", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "TSLA", name: "Tesla", token: "0x322f0929c4625ed5bad873c95208d54e1c003b2d", decimals: 18, kind: "stock", feed: "0x4a1166a659a55625345e9515b32adecea5547c38", feedHeartbeat: 86400, feedThresholdPips: 5000, closedFeed: "0x39edf5ef54150a30d2c4f1b982fbb8f93050bc37" },
  { symbol: "COIN", name: "Coinbase", token: "0x6330d8c3178a418788df01a47479c0ce7ccf450b", decimals: 18, kind: "stock", feed: "0xa3a468a452940b7d6b69991207b508c609a98ef2", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "MSTR", name: "Strategy", token: "0xec262a75e413fafd0df80480274532c79d42da09", decimals: 18, kind: "stock", feed: "0x396118bdfb181e6240e74d243f266b061c0edc3d", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "CRCL", name: "Circle", token: "0xdf0992e440dd0be65bd8439b609d6d4366bf1cb5", decimals: 18, kind: "stock", feed: "0x6652edf64ba3731c4f2d3ce821a0fb1f1f6b482a", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "AAPL", name: "Apple", token: "0xaf3d76f1834a1d425780943c99ea8a608f8a93f9", decimals: 18, kind: "stock", feed: "0x6b22a786baa607d76728168703a39ea9c99f2cd0", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "QQQ", name: "Invesco QQQ", token: "0xd5f3879160bc7c32ebb4dc785f8a4f505888de68", decimals: 18, kind: "stock", feed: "0x80901d846d5d7b030f26b480776ee3b29374c2ae", feedHeartbeat: 86400, feedThresholdPips: 5000 },
];

export function assetBySymbol(symbol: string): ListedAsset | undefined {
  const s = symbol.toUpperCase();
  return ASSETS.find((a) => a.symbol === s);
}
export function assetByToken(token: string): ListedAsset | undefined {
  const t = token.toLowerCase();
  return ASSETS.find((a) => a.token === t);
}
