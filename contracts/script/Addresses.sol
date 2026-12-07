// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Robinhood Chain (4663) addresses Parity uses. Each one was read from a primary source and checked on the
///         live chain (code present; symbol, decimals or feed description as expected). How: docs/ADDRESSES.md.
library RH {
    uint256 internal constant CHAIN_ID = 4663;

    // Uniswap v4 (developers.uniswap.org, v4 deployments, Robinhood Chain)
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address internal constant POSITION_MANAGER = 0x58daec3116aae6D93017bAAea7749052E8a04fA7;
    address internal constant QUOTER = 0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94;
    address internal constant STATE_VIEW = 0xF3334192D15450CdD385c8B70e03f9A6bD9E673b;
    address internal constant UNIVERSAL_ROUTER = 0x204FAca1764B154221e35c0d20aBb3c525710498;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    // Tokens (Robinhood Chain contracts page; Robinhood asset API for stock tokens)
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address internal constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;
    address internal constant SPY = 0x117cc2133c37B721F49dE2A7a74833232B3B4C0C;
    address internal constant TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address internal constant COIN = 0x6330D8C3178a418788dF01a47479c0ce7CCF450b;
    address internal constant MSTR = 0xec262a75e413fAfD0dF80480274532C79D42da09;
    address internal constant CRCL = 0xdF0992E440dD0be65BD8439b609d6D4366bf1CB5;
    address internal constant AAPL = 0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9;
    address internal constant QQQ = 0xD5f3879160bc7c32ebb4dC785F8a4F505888de68;

    // Chainlink feeds (Chainlink feed directory for Robinhood Chain mainnet)
    address internal constant FEED_USDG_USD = 0x61B7e5650328764B076A108EFF5fa7282a1B9aD2;
    address internal constant FEED_ETH_USD = 0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9;
    address internal constant FEED_NVDA = 0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15;
    address internal constant FEED_NVDA_247 = 0x321A36e441DfBadA01Aa6f9884F14a344E133D1F;
    address internal constant FEED_SPY = 0x319724394D3A0e3669269846abE664Cd621f9f6A;
    address internal constant FEED_TSLA = 0x4A1166a659A55625345e9515b32adECea5547C38;
    address internal constant FEED_TSLA_247 = 0x39eDf5ef54150A30d2C4F1b982FbB8f93050BC37;
    address internal constant FEED_COIN = 0xA3a468A452940B7D6b69991207B508c609a98Ef2;
    address internal constant FEED_MSTR = 0x396118bdFB181e6240E74D243F266B061c0edc3D;
    address internal constant FEED_CRCL = 0x6652eDf64bA3731C4F2D3ce821A0Fb1f1f6b482a;
    address internal constant FEED_AAPL = 0x6B22A786bAa607d76728168703a39Ea9C99f2cD0;
    address internal constant FEED_QQQ = 0x80901d846d5D7B030F26B480776EE3b29374C2ae;

    uint32 internal constant HEARTBEAT = 86400;
    uint32 internal constant BAND = 5000; // 0.5% deviation threshold, in pips
}
