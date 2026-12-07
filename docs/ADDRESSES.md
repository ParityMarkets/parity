# Verified addresses (Robinhood Chain, chain id 4663)

Every address Parity uses, where it was read from, and how it was checked on the live chain. Checked 7 December 2026
against `https://rpc.mainnet.chain.robinhood.com` with `cast`, and again by `contracts/test/fork/RegistryFork.t.sol`
on every fork test run. Nothing here was typed from memory.

Sources:

- **[R]** Robinhood's asset API, `GET https://api.robinhood.com/rhj/assets` (the endpoint Robinhood's stock token
  docs point to), entries with `chainId: 4663`.
- **[RC]** Robinhood Chain docs, contracts page (`docs.robinhood.com/chain/contracts`).
- **[CL]** Chainlink's feed directory for Robinhood Chain mainnet (`reference-data-directory.vercel.app/feeds-robinhood-mainnet.json`, the data behind `docs.chain.link/data-feeds/price-feeds/addresses?network=robinhood`).
- **[U]** Uniswap's v4 deployments page (`developers.uniswap.org/docs/protocols/v4/deployments`), section "Robinhood Chain: 4663".

## Uniswap v4

| Contract | Address | Source | On-chain check |
|---|---|---|---|
| PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` | U | code 24 KB |
| PositionManager | `0x58daec3116aae6D93017bAAea7749052E8a04fA7` | U | code 24 KB |
| V4Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` | U | code present |
| StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` | U | code present |
| Universal Router 2.1.2 | `0x204FAca1764B154221e35c0d20aBb3c525710498` | U | code 24 KB |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | U | code present |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | the standard Multicall3 deployment | code present, `getBlockNumber()` answers |
| CREATE2 deployer | `0x4e59b44847b379578588920cA78FbF26c0B4956C` | the standard deterministic deployer | code present (69 bytes) |

## Tokens

| Token | Address | Source | On-chain check |
|---|---|---|---|
| USDG | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | RC | symbol `USDG`, name `Global Dollar`, **6 decimals** |
| WETH | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | RC | symbol `WETH`, 18 decimals |
| NVDA | `0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC` | R | symbol `NVDA`, name `NVIDIA • Robinhood Token`, 18 decimals, `uiMultiplier` 1.00188, `oraclePaused` false |
| SPY | `0x117cc2133c37B721F49dE2A7a74833232B3B4C0C` | R | symbol `SPY`, 18 decimals, `uiMultiplier` 1.00172 |
| TSLA | `0x322F0929c4625eD5bAd873c95208D54E1c003b2d` | R | symbol `TSLA`, 18 decimals |
| COIN | `0x6330D8C3178a418788dF01a47479c0ce7CCF450b` | R | symbol `COIN`, 18 decimals |
| MSTR | `0xec262a75e413fAfD0dF80480274532C79D42da09` | R | symbol `MSTR`, 18 decimals |
| CRCL | `0xdF0992E440dD0be65BD8439b609d6D4366bf1CB5` | R | symbol `CRCL`, 18 decimals |
| AAPL | `0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9` | R | symbol `AAPL`, 18 decimals |
| QQQ | `0xD5f3879160bc7c32ebb4dC785F8a4F505888de68` | R | symbol `QQQ`, 18 decimals |

HIMS is a real Robinhood stock token (`0xCceE82fE024c36fA15E1005edE3E9e4787e23D09`, source R) but has **no Chainlink
feed** on Robinhood Chain, so Parity cannot price it and does not list it.

## Chainlink feeds (all 8 decimals, heartbeat 86,400 s, deviation 0.5%)

| Feed | Proxy | Source | On-chain check (`description()`) |
|---|---|---|---|
| NVDA / USD (24/5) | `0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15` | CL | `RHNVDA / USD`, answer 130.08 |
| NVDA (24/7) | `0x321A36e441DfBadA01Aa6f9884F14a344E133D1F` | CL | `Robinhood NVDA (24/7)` |
| SPY / USD | `0x319724394D3A0e3669269846abE664Cd621f9f6A` | CL | `RHSPY / USD`, answer 720.68 |
| TSLA / USD (24/5) | `0x4A1166a659A55625345e9515b32adECea5547C38` | CL | `RHTSLA / USD` |
| TSLA (24/7) | `0x39eDf5ef54150A30d2C4F1b982FbB8f93050BC37` | CL | `Robinhood TSLA (24/7)` |
| COIN / USD | `0xA3a468A452940B7D6b69991207B508c609a98Ef2` | CL | `Robinhood COIN / USD` |
| MSTR / USD | `0x396118bdFB181e6240E74D243F266B061c0edc3D` | CL | `Robinhood MSTR / USD` |
| CRCL / USD | `0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a` | CL | `Robinhood CRCL / USD` |
| AAPL / USD | `0x6B22A786bAa607d76728168703a39Ea9C99f2cD0` | CL | `Robinhood AAPL / USD` |
| QQQ / USD | `0x80901d846d5D7B030F26B480776EE3b29374C2ae` | CL | `Robinhood QQQ / USD` |
| USDG / USD | `0x61B7e5650328764B076A108EFF5fa7282a1B9aD2` | CL | `USDG / USD`, answer 1.0004 |
| ETH / USD | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` | CL | `ETH / USD` |

The stock feeds are Chainlink's "Robinhood tokenized equity" feeds: the price already includes the token's
`uiMultiplier`, they publish across the regular, pre, after and overnight sessions (24/5), and they hold their last
price while the market is closed.

**Sequencer uptime feed: none.** Chainlink's L2 sequencer feed list does not include Robinhood Chain (checked 7 Dec
2026; Chainlink is no longer adding networks to that list). Parity's hook accepts one through a timelocked setting.

## Parity's own contracts

Not deployed on mainnet yet. `contracts/broadcast/mainnet.env` is written by the deploy script and read back from
the chain when they are.
