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
  v3Factory: "0x1f7d7550b1b028f7571e69a784071f0205fd2efa",
  v3Quoter: "0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7",
  v2Factory: "0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f",
  v2Router: "0x89e5db8b5aa49aa85ac63f691524311aeb649eba",
} as const;

/** Other exchanges on Robinhood Chain that trade the listed stock tokens. Their factories were read from pools that
 *  trade the listed tokens and checked on chain (each pool's factory() and tokens). The real-price board reads their
 *  prices; the router does not send swaps to them, since Uniswap's Universal Router cannot reach their pools. */
export const OTHER_VENUES = [
  { kind: "aero", name: "Aero", factory: "0xc63d7338c178e805c544b8f897066bd3bbcbe136", lookup: "tickSpacing", tiers: [1, 10, 50, 100, 200, 2000] },
  { kind: "ramses", name: "Ramses", factory: "0xe0c4ceb92d08ca985bb70fe0a22feb121a9854a8", lookup: "tickSpacing", tiers: [1, 10, 50, 100, 200] },
  { kind: "up", name: "Up", factory: "0x1ac9db4a2608ba45d6127b1737949b51bb54b7f3", lookup: "tickSpacing", tiers: [1, 10, 60, 100, 200] },
  { kind: "alandale", name: "Alandale", factory: "0x16494a80e08bcb9285d87b67149d7b01774d82f8", lookup: "pair", tiers: [0] },
  { kind: "nami", name: "Nami", factory: "0xdedb80903df19f9db9b393eb66e07511cb9abda2", lookup: "pair", tiers: [0] },
] as const;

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
  { symbol: "AMD", name: "AMD", token: "0x86923f96303d656e4aa86d9d42d1e57ad2023fdc", decimals: 18, kind: "stock", feed: "0x943a29e7ae51a4798823ca9eed2ed533b2a22c72", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "AMZN", name: "Amazon", token: "0x12f190a9f9d7d37a250758b26824b97ce941bf54", decimals: 18, kind: "stock", feed: "0xd5a1508ced74c084ebf3cbe853e2c968fb2a651c", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "ASML", name: "ASML", token: "0x47f93d52cbec7c6d2cfc080e154002370a60daea", decimals: 18, kind: "stock", feed: "0xb4106147e8cce40b7d46124090d373a71b70f87d", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "BABA", name: "Alibaba", token: "0xad25ac6c84d497db898fa1e8387bf6af3532a1c4", decimals: 18, kind: "stock", feed: "0x62cc8f9b5f56a33c9c8a60c8b92779f523c4e984", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "CLSK", name: "CleanSpark", token: "0xcbb95bbf36099d34da091dc6fa6f49efa257cee3", decimals: 18, kind: "stock", feed: "0x810c12d3a554bc47fd39597fe3b3aac4941f50ef", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "CRWV", name: "CoreWeave", token: "0x5f10a1c971b69e47e059e1dc91901b59b3fb49c3", decimals: 18, kind: "stock", feed: "0xe1b3aabcafad1c94708dc1367dcff8aa4407487c", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "DELL", name: "Dell", token: "0x941ae714ec6d8130c7b75d67160ca08f1e7d11dd", decimals: 18, kind: "stock", feed: "0x1c6c8cadbe02e19129c39ddb92281ce4c0bf206b", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "EWY", name: "iShares MSCI South Korea ETF", token: "0x7f0abef0c07280f82c6a08ead09ded6bae2c13fc", decimals: 18, kind: "stock", feed: "0xefdf54610b62a7753ec30bdc380847c12d32e1d1", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "GME", name: "GameStop", token: "0x1b0e319c6a659f002271b69db8a7df2f911c153e", decimals: 18, kind: "stock", feed: "0x27c71df6a64fb476468edf256cf72c038bab5b67", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "GOOGL", name: "Alphabet", token: "0x2e0847e8910a9732eb3fb1bb4b70a580adad4fe3", decimals: 18, kind: "stock", feed: "0xf6f373a037c30f0e5010d854385ca89185ae638b", feedHeartbeat: 86400, feedThresholdPips: 5000, closedFeed: "0x53e040d2c8c9278cbc4b702328ac652068a0e063" },
  { symbol: "INTC", name: "Intel", token: "0xc72b96e0e48ecd4dc75e1e45396e26300bc39681", decimals: 18, kind: "stock", feed: "0x3f390c5c24628ac7c489515402235fead71d1913", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "IONQ", name: "IonQ", token: "0x558378e000d634a36593e338ebacdd6207640efe", decimals: 18, kind: "stock", feed: "0x22efec4919baf55f360e0edee4abeb26de4971eb", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "META", name: "Meta", token: "0xc0d6457c16cc70d6790dd43521c899c87ce02f35", decimals: 18, kind: "stock", feed: "0x7c38c00c30bee9378381e7b6135d7283356d71b1", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "MSFT", name: "Microsoft", token: "0xe93237c50d904957cf27e7b1133b510c669c2e74", decimals: 18, kind: "stock", feed: "0x45c3c877c15e6ba2ebb19ea114ea508d14c1af2e", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "MU", name: "Micron", token: "0xff080c8ce2e5feadaca0da81314ae59d232d4afd", decimals: 18, kind: "stock", feed: "0x425eefdcf05ed6526c3ce61af99429a228a6d596", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "NBIS", name: "Nebius", token: "0x9d9c6684f596f66a64c030b93a886d51fd4d7931", decimals: 18, kind: "stock", feed: "0xe1d87b116ba0fe898998f1d140339d1fa1e09705", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "ORCL", name: "Oracle", token: "0xb0992820e760d836549ba69bc7598b4af75dee03", decimals: 18, kind: "stock", feed: "0x0e6a64a2b58a6693a531e6c555f3a5d042eea844", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "PLTR", name: "Palantir", token: "0x894e1ec2d74ffe5aef8dc8a9e84686accb964f2a", decimals: 18, kind: "stock", feed: "0x820abedff239034956b7a9d2f0a331f9f075eb4c", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "RGTI", name: "Rigetti", token: "0x284358abc07f9359f19f4b5b4ac91901be2597ba", decimals: 18, kind: "stock", feed: "0x2a045cf1c49c61c166c036d2f06fa2d2d984f765", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "RKLB", name: "Rocket Lab", token: "0x3b14c39e89d60d627b42a1a4ca45b5bb45fc12e2", decimals: 18, kind: "stock", feed: "0x045477bf65aef6f4f2386ad0164579e48381cc74", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "SGOV", name: "iShares 0-3 Month Treasury Bond ETF", token: "0x92fd66527192e3e61d4ddd13322aa222de86f9b5", decimals: 18, kind: "stock", feed: "0xa0df4ee0fff975306345875e3548fcc519577a11", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "SLV", name: "iShares Silver Trust", token: "0x411efb0e7f985935daec3d4c3ebaea0d0ad7d89f", decimals: 18, kind: "stock", feed: "0x209b73908e92ae021826ed79609845451ecba2ce", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "SNDK", name: "Sandisk", token: "0xb90a19ff0af67f7779aff50a882a9cff42446400", decimals: 18, kind: "stock", feed: "0xfb133fa4b7b385802b693a293606682df47109a3", feedHeartbeat: 86400, feedThresholdPips: 5000, closedFeed: "0x7fa2c251b345b8492c039a59a42b38603a05ed9b" },
  { symbol: "SPCX", name: "SpaceX", token: "0x4a0e65a3eccec6dbe60ae065f2e7bb85fae35eea", decimals: 18, kind: "stock", feed: "0xb265810950ba6c5c0ff821c9963014a56fd8bffb", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "TSM", name: "TSMC", token: "0x58ffe4a942d3885baa22d7520691f611ef09e7aa", decimals: 18, kind: "stock", feed: "0x874cf94aa8ec88fd9560094dd065f2fb3e41fc2f", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "USAR", name: "USA Rare Earth", token: "0xd917b029c761d264c6a312bbbcda868658ef86a6", decimals: 18, kind: "stock", feed: "0xa994d3684e8400a6c8078226925779fdee682dd9", feedHeartbeat: 86400, feedThresholdPips: 5000 },
  { symbol: "USO", name: "United States Oil Fund", token: "0xa30fa36db767ad9ed3f7a60fc79526fb4d56d344", decimals: 18, kind: "stock", feed: "0x75a9c76ef439e2c7c2e5a34ab105ecfe3766431c", feedHeartbeat: 86400, feedThresholdPips: 5000 },
];

export function assetBySymbol(symbol: string): ListedAsset | undefined {
  const s = symbol.toUpperCase();
  return ASSETS.find((a) => a.symbol === s);
}
export function assetByToken(token: string): ListedAsset | undefined {
  const t = token.toLowerCase();
  return ASSETS.find((a) => a.token === t);
}
