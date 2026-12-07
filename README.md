# Parity

An open source DEX for Robinhood stock tokens on Robinhood Chain. A Uniswap v4 hook reads the real price from
Chainlink and the New York market clock before every swap: a fair swap pays a low fee, a swap that takes a stale
price pays for the gap it takes.

| Folder | What |
|---|---|
| `contracts` | Foundry: the hook, registry, market clock, timelock, vaults, lock and vote, deploy scripts |
| `engine` | Node + TypeScript: indexer, live rates, keepers, JSON API and stream |
| `web` | Next.js site and app |
| `packages/sdk` | `parity-sdk`: clock, fee model, quotes, swaps, liquidity, practice mode |
| `packages/mcp` | `parity-mcp`: MCP server for AI agents |
| `docs/specs` | fee, tokenomics, clock, owner and emergency, site and design specs |

```sh
npm install
npm run build -w packages/sdk
npm test                                   # forbidden words, SDK, engine, MCP, site smoke and browser tests
cd contracts && forge test                 # unit, fuzz, invariant and fork tests (RPC_URL="" skips fork tests)
node scripts/rehearsal/run.mjs             # the whole deployment and use, on a local fork of mainnet
```

Use at your own risk. Nothing here is advice. Parity is independent and is not part of Robinhood.
