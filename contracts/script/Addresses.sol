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

    // Tokens (Robinhood Chain contracts page; Robinhood asset API for stock tokens). Every Robinhood stock token
    // that has a Chainlink feed on Robinhood Chain, checked on chain 9 December 2026.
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
    address internal constant AMD = 0x86923f96303D656E4aa86D9d42D1e57ad2023fdC;
    address internal constant AMZN = 0x12f190a9F9d7D37a250758b26824B97CE941bF54;
    address internal constant ASML = 0x47F93d52cBeC7C6D2CfC080e154002370a60dAEA;
    address internal constant BABA = 0xad25Ac6C84D497db898fa1E8387bf6Af3532a1c4;
    address internal constant CLSK = 0xcBB95BBF36099d34dA091dc6Fa6F49EfA257Cee3;
    address internal constant CRWV = 0x5f10A1C971B69e47e059e1dC91901B59b3fB49C3;
    address internal constant DELL = 0x941AE714EC6D8130c7B75d67160Ca08f1e7d11Dd;
    address internal constant EWY = 0x7f0aBeF0C07280F82c6a08ead09dEd6BAE2C13Fc;
    address internal constant GME = 0x1b0E319c6A659F002271B69dB8A7df2F911c153E;
    address internal constant GOOGL = 0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3;
    address internal constant INTC = 0xc72b96e0E48ecd4DC75E1e45396e26300BC39681;
    address internal constant IONQ = 0x558378E000D634A36593E338eBacdd6207640EfE;
    address internal constant META = 0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35;
    address internal constant MSFT = 0xe93237C50D904957Cf27E7B1133b510C669c2e74;
    address internal constant MU = 0xfF080c8ce2E5feadaCa0Da81314Ae59D232d4afD;
    address internal constant NBIS = 0x9D9c6684F596F66a64C030B93A886D51Fd4D7931;
    address internal constant ORCL = 0xb0992820E760d836549ba69BC7598b4af75dEE03;
    address internal constant PLTR = 0x894E1EC2D74FFE5AEF8Dc8A9e84686acCB964F2A;
    address internal constant RGTI = 0x284358abc07F9359f19f4b5b4aC91901Be2597Ba;
    address internal constant RKLB = 0x3b14C39E89D60D627b42a1A4CA45b5bb45Fc12e2;
    address internal constant SGOV = 0x92FD66527192E3e61d4DDd13322Aa222DE86F9B5;
    address internal constant SLV = 0x411eFb0E7f985935DAec3D4C3ebaEa0d0AD7D89f;
    address internal constant SNDK = 0xB90A19fF0Af67f7779afF50A882A9CfF42446400;
    address internal constant SPCX = 0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa;
    address internal constant TSM = 0x58FfE4a942d3885bAa22D7520691F611EF09e7AA;
    address internal constant USAR = 0xd917B029C761D264c6A312BBbcDA868658eF86a6;
    address internal constant USO = 0xa30FA36Db767ad9eD3f7a60fC79526fB4d56D344;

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
    address internal constant FEED_AMD = 0x943A29E7ae51A4798823ca9eEd2ed533B2A22C72;
    address internal constant FEED_AMZN = 0xD5a1508ceD74c084eBf3cBe853e2C968fB2a651C;
    address internal constant FEED_ASML = 0xB4106147E8cce40b7d46124090d373A71b70f87D;
    address internal constant FEED_BABA = 0x62Cc8F9b5f56a33c9C8A60c8B92779f523c4E984;
    address internal constant FEED_CLSK = 0x810c12D3a554Bc47fd39597Fe3b3AAC4941F50eF;
    address internal constant FEED_CRWV = 0xe1b3aABCAFAd1c94708dc1367dcfF8Aa4407487C;
    address internal constant FEED_DELL = 0x1C6c8cADBe02E19129c39dDB92281cE4c0bf206b;
    address internal constant FEED_EWY = 0xEFdf54610B62A7753Ec30bDc380847c12D32e1D1;
    address internal constant FEED_GME = 0x27C71df6A64fB476468EdF256CF72c038baB5B67;
    address internal constant FEED_GOOGL = 0xF6f373a037c30F0e5010d854385cA89185AE638b;
    address internal constant FEED_GOOGL_247 = 0x53e040D2C8c9278cBc4b702328aC652068a0E063;
    address internal constant FEED_INTC = 0x3f390C5C24628Ac7C489515402235FeAD71D1913;
    address internal constant FEED_IONQ = 0x22EfeC4919baf55F360E0EDee4AbEB26DE4971eb;
    address internal constant FEED_META = 0x7C38C00C30BEe9378381E7B6135d7283356D71b1;
    address internal constant FEED_MSFT = 0x45C3C877C15E6BA2EBB19eA114Ea508d14C1Af2E;
    address internal constant FEED_MU = 0x425EEFdCf05ed6526C3cE61Af99429A228a6d596;
    address internal constant FEED_NBIS = 0xE1D87B116Ba0fe898998f1D140339D1fA1E09705;
    address internal constant FEED_ORCL = 0x0e6a64a2B58A6693a531E6c555f3A5d042eEA844;
    address internal constant FEED_PLTR = 0x820ABedFF239034956B7A9d2F0a331f9F075eB4c;
    address internal constant FEED_RGTI = 0x2A045cF1C49c61c166C036d2f06FA2D2d984f765;
    address internal constant FEED_RKLB = 0x045477BF65Aef6f4F2386ad0164579e48381CC74;
    address internal constant FEED_SGOV = 0xa0DF4ee0fFf975306345875E3548Fcc519577A11;
    address internal constant FEED_SLV = 0x209b73908e92Ae021826eD79609845451Ecba2ce;
    address internal constant FEED_SNDK = 0xfb133Fa4B7b385802B693a293606682Df47109A3;
    address internal constant FEED_SNDK_247 = 0x7FA2c251b345b8492C039a59a42b38603a05Ed9b;
    address internal constant FEED_SPCX = 0xB265810950ba6c5C0Ff821c9963014a56fD8Bffb;
    address internal constant FEED_TSM = 0x874cF94aa8eC88Fd9560094dD065f2fB3E41Fc2F;
    address internal constant FEED_USAR = 0xA994d3684e8400A6c8078226925779FdeE682DD9;
    address internal constant FEED_USO = 0x75a9c76Ef439e2C7c2E5a34Ab105EcFe3766431c;

    uint32 internal constant HEARTBEAT = 86400;
    uint32 internal constant BAND = 5000; // 0.5% deviation threshold, in pips
}
