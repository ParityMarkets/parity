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

## Uniswap v2 and v3, for the router

Checked 11 December 2026: code present on chain, and each one's `factory()` read back where it has one. The source is
Uniswap's deployments feed (`developers.uniswap.org/deployments.json`, records for Robinhood Chain).

| Contract | Address | Source | On-chain check |
|---|---|---|---|
| UniswapV3Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | U | code 24 KB; fee tiers 100, 500, 3000 and 10000 (`feeAmountTickSpacing`) |
| QuoterV2 | `0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7` | U | code 8 KB, `factory()` is the v3 factory |
| UniswapV2Factory | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | U | code 14 KB |
| UniswapV2Router02 | `0x89e5DB8B5aA49aA85AC63f691524311AEB649eba` | U | code 22 KB, `factory()` is the v2 factory, `WETH()` is WETH |
| VolatilePairHook (v4) | `0x987E330F00B79864a07FE81dFaC344D0078ABCC0` | U | code present (a proxy); the only v4 hook besides Parity's the router swaps through |

The Universal Router swapped through the v3 factory's pools on a fork of mainnet (`scripts/rehearsal`, stage
`router`), which also confirms the factory and pool code hash it was built with.

## Other exchanges, read by the price board

Not routed. Each factory was read from a pool that trades a listed stock token (the pool's `factory()`), and checked
by looking a pair up through it and reading the pool's tokens back.

| Exchange | Factory | Pool lookup | On-chain check |
|---|---|---|---|
| Aero | `0xc63d7338c178e805c544B8f897066bD3BBcBE136` | `getPool(a, b, tickSpacing)` | code 9.5 KB; NVDA/USDG at spacing 10 is `0xA1513DA56f71b83D98124D645828A14a191b8010` |
| Ramses | `0xE0c4ceb92d08CA985bB70fe0a22fEb121A9854A8` | `getPool(a, b, tickSpacing)` | code 3.4 KB; NVDA/USDG at spacing 10 is `0xdac1904D823F7d6bcAaF431ceEe40c934fEd321b` |
| Up | `0x1ac9dB4a2608ba45D6127B1737949b51Bb54B7F3` | `getPool(a, b, tickSpacing)` | code 4.9 KB; NVDA/USDG at spacing 60 is `0x18A5aF4E442F8be68968Cc1f00D537F8af2D12Cd` |
| Alandale | `0x16494A80E08Bcb9285D87b67149d7b01774D82F8` | `poolByPair(a, b)` | code 2.2 KB; NVDA/USDG is `0xF253847c7F46c7Ba100cdC316a0Df6B0e9b0A840` |
| Nami | `0xDeDB80903df19f9dB9b393eb66E07511CB9ABdA2` | `poolByPair(a, b)` | code 10.7 KB; NVDA/USDG is `0x942Eb2607Eb6d7E3210f7ad987e409185a24c7af` |

## The router fee

| What | Address | Check |
|---|---|---|
| Router fee recipient | `0x63f840B0bbD179c65a1151A9c27BCaF1e0e6b289` | the team's wallet, an ordinary account (no code), given by the owner |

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
| AMD | `0x86923f96303D656E4aa86D9d42D1e57ad2023fdC` | R | symbol `AMD`, 18 decimals |
| AMZN | `0x12f190a9F9d7D37a250758b26824B97CE941bF54` | R | symbol `AMZN`, 18 decimals |
| ASML | `0x47F93d52cBeC7C6D2CfC080e154002370a60dAEA` | R | symbol `ASML`, 18 decimals |
| BABA | `0xad25Ac6C84D497db898fa1E8387bf6Af3532a1c4` | R | symbol `BABA`, 18 decimals |
| CLSK | `0xcBB95BBF36099d34dA091dc6Fa6F49EfA257Cee3` | R | symbol `CLSK`, 18 decimals |
| CRWV | `0x5f10A1C971B69e47e059e1dC91901B59b3fB49C3` | R | symbol `CRWV`, 18 decimals |
| DELL | `0x941AE714EC6D8130c7B75d67160Ca08f1e7d11Dd` | R | symbol `DELL`, 18 decimals |
| EWY | `0x7f0aBeF0C07280F82c6a08ead09dEd6BAE2C13Fc` | R | symbol `EWY`, 18 decimals |
| GME | `0x1b0E319c6A659F002271B69dB8A7df2F911c153E` | R | symbol `GME`, 18 decimals |
| GOOGL | `0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3` | R | symbol `GOOGL`, 18 decimals |
| INTC | `0xc72b96e0E48ecd4DC75E1e45396e26300BC39681` | R | symbol `INTC`, 18 decimals |
| IONQ | `0x558378E000D634A36593E338eBacdd6207640EfE` | R | symbol `IONQ`, 18 decimals |
| META | `0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35` | R | symbol `META`, 18 decimals |
| MSFT | `0xe93237C50D904957Cf27E7B1133b510C669c2e74` | R | symbol `MSFT`, 18 decimals |
| MU | `0xfF080c8ce2E5feadaCa0Da81314Ae59D232d4afD` | R | symbol `MU`, 18 decimals |
| NBIS | `0x9D9c6684F596F66a64C030B93A886D51Fd4D7931` | R | symbol `NBIS`, 18 decimals |
| ORCL | `0xb0992820E760d836549ba69BC7598b4af75dEE03` | R | symbol `ORCL`, 18 decimals |
| PLTR | `0x894E1EC2D74FFE5AEF8Dc8A9e84686acCB964F2A` | R | symbol `PLTR`, 18 decimals |
| RGTI | `0x284358abc07F9359f19f4b5b4aC91901Be2597Ba` | R | symbol `RGTI`, 18 decimals |
| RKLB | `0x3b14C39E89D60D627b42a1A4CA45b5bb45Fc12e2` | R | symbol `RKLB`, 18 decimals |
| SGOV | `0x92FD66527192E3e61d4DDd13322Aa222DE86F9B5` | R | symbol `SGOV`, 18 decimals |
| SLV | `0x411eFb0E7f985935DAec3D4C3ebaEa0d0AD7D89f` | R | symbol `SLV`, 18 decimals |
| SNDK | `0xB90A19fF0Af67f7779afF50A882A9CfF42446400` | R | symbol `SNDK`, 18 decimals |
| SPCX | `0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa` | R | symbol `SPCX`, 18 decimals |
| TSM | `0x58FfE4a942d3885bAa22D7520691F611EF09e7AA` | R | symbol `TSM`, 18 decimals |
| USAR | `0xd917B029C761D264c6A312BBbcDA868658eF86a6` | R | symbol `USAR`, 18 decimals |
| USO | `0xa30FA36Db767ad9eD3f7a60fC79526fB4d56D344` | R | symbol `USO`, 18 decimals |

The 27 stock tokens after QQQ were added and checked on chain on 9 December 2026: symbol and decimals on the token,
`description()` and a fresh `latestRoundData()` on each feed. Robinhood lists more stock tokens on the chain (205 on
that date), but only these 35 have a Chainlink feed. A token without a feed cannot be priced, so Parity does not list
it. Each new feed Chainlink adds can be listed through the timelock.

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
| AMD / USD | `0x943A29E7ae51A4798823ca9eEd2ed533B2A22C72` | CL | `RHAMD / USD` |
| AMZN / USD | `0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C` | CL | `Robinhood AMZN / USD` |
| ASML / USD | `0xB4106147E8cce40b7d46124090d373A71b70f87D` | CL | `Robinhood ASML / USD` |
| BABA / USD | `0x62Cc8F9b5f56a33c9C8A60c8B92779f523c4E984` | CL | `Robinhood BABA / USD` |
| CLSK / USD | `0x810c12D3a554Bc47fd39597Fe3b3AAC4941F50eF` | CL | `Robinhood CLSK / USD` |
| CRWV / USD | `0xe1b3aABCAFAd1c94708dc1367dcfF8Aa4407487C` | CL | `Robinhood CRWV / USD` |
| DELL / USD | `0x1C6c8cADBe02E19129c39dDB92281cE4c0bf206b` | CL | `Robinhood DELL-USD` |
| EWY / USD | `0xEFdf54610B62A7753Ec30bDc380847c12D32e1D1` | CL | `Robinhood EWY / USD` |
| GME / USD | `0x27C71df6A64fB476468EdF256CF72c038baB5B67` | CL | `Robinhood GME / USD` |
| GOOGL / USD (24/5) | `0xF6f373a037c30F0e5010d854385cA89185AE638b` | CL | `Robinhood GOOGL / USD` |
| GOOGL (24/7) | `0x53e040D2C8c9278cBc4b702328aC652068a0E063` | CL | `Robinhood GOOGL (24/7)` |
| INTC / USD | `0x3f390C5C24628Ac7C489515402235FeAD71D1913` | CL | `RHINTC / USD` |
| IONQ / USD | `0x22EfeC4919baf55F360E0EDee4AbEB26DE4971eb` | CL | `Robinhood IONQ / USD` |
| META / USD | `0x7C38C00C30BEe9378381E7B6135d7283356D71b1` | CL | `Robinhood META / USD` |
| MSFT / USD | `0x45C3C877C15E6BA2EBB19eA114Ea508d14C1Af2E` | CL | `RHMSFT / USD` |
| MU / USD | `0x425EEFdCf05ed6526C3cE61Af99429A228a6d596` | CL | `RHMU / USD` |
| NBIS / USD | `0xE1D87B116Ba0fe898998f1D140339D1fA1E09705` | CL | `Robinhood NBIS / USD` |
| ORCL / USD | `0x0e6a64a2B58A6693a531E6c555f3A5d042eEA844` | CL | `Robinhood ORCL / USD` |
| PLTR / USD | `0x820ABedFF239034956B7A9d2F0a331f9F075eB4c` | CL | `Robinhood PLTR / USD` |
| RGTI / USD | `0x2A045cF1C49c61c166C036d2f06FA2D2d984f765` | CL | `Robinhood RGTI / USD` |
| RKLB / USD | `0x045477BF65Aef6f4F2386ad0164579e48381CC74` | CL | `Robinhood RKLB / USD` |
| SGOV / USD | `0xa0DF4ee0fFf975306345875E3548Fcc519577A11` | CL | `Robinhood SGOV-USD` |
| SLV / USD | `0x209b73908e92Ae021826eD79609845451Ecba2ce` | CL | `Robinhood SLV / USD` |
| SNDK / USD (24/5) | `0xfb133Fa4B7b385802B693a293606682Df47109A3` | CL | `RHSNDK / USD` |
| SNDK (24/7) | `0x7FA2c251b345b8492C039a59a42b38603a05Ed9b` | CL | `Robinhood SNDK (24/7)` |
| SPCX / USD | `0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb` | CL | `Robinhood SPCX / USD` |
| TSM / USD | `0x874cF94aa8eC88Fd9560094dD065f2fB3E41Fc2F` | CL | `Robinhood TSM / USD` |
| USAR / USD | `0xA994d3684e8400A6c8078226925779FdeE682DD9` | CL | `Robinhood USAR-USD` |
| USO / USD | `0x75a9c76Ef439e2C7c2E5a34Ab105EcFe3766431c` | CL | `RHUSO / USD` |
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
