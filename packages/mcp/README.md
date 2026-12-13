# parity-markets-mcp

MCP server for [Parity](https://paritymarket.fun), the exchange for Robinhood stock tokens on Robinhood Chain.

Any MCP client can read the market clock, the fee, pools, prices and the rate tape, see every pool on Robinhood Chain against the real price, find the best route for a stock token across every venue on the chain (Uniswap and Parity pools, KyberSwap, OpenOcean, LI.FI) with any route more than 1% from the real price refused, try swaps in practice mode, check a swap with the swap guard, and prepare a swap. It never holds a key: a prepared swap comes back unsigned, for the user's own wallet.

```json
{
  "mcpServers": {
    "parity": {
      "command": "npx",
      "args": ["-y", "parity-markets-mcp"],
      "env": { "PARITY_ENGINE_URL": "https://paritymarket.fun/api/engine" }
    }
  }
}
```

Settings: `PARITY_ENGINE_URL` (the engine's API root, required) and `PARITY_RPC_URL` (optional).

All tools: https://paritymarket.fun/docs/mcp. Source: https://github.com/ParityMarkets/parity. MIT licence.
