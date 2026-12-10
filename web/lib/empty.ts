// The engine's state with nothing in it. A build or a page with no engine renders this: the real shape, no
// invented numbers.
import type { Contracts, EngineState } from "./types";

export const EMPTY_CONTRACTS: Contracts = {
  hook: null, registry: null, clock: null, timelock: null, lock: null, voter: null, distributor: null, bribes: null, splitter: null, lockerPot: null,
};

export const EMPTY_STATE: EngineState = {
  updatedAt: 0,
  chainBlock: null,
  clock: null,
  pools: [],
  assets: [],
  lookalikes: [],
  recentSwaps: [],
  epoch: null,
  contracts: EMPTY_CONTRACTS,
  stats: { volume24hUsd: "0", fees24hUsd: "0", gapFees24hUsd: "0", swaps24h: 0, tvlUsd: "0" },
};
