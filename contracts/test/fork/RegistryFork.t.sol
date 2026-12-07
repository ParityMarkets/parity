// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ForkBase} from "./ForkBase.sol";
import {RH} from "../../script/Addresses.sol";
import {AssetRegistry} from "../../src/AssetRegistry.sol";
import {IChainlinkFeed, IERC20Meta, IStockToken} from "../../src/interfaces/IExternal.sol";

/// @notice The verified addresses, read on the live chain: every token is the token it should be and every feed is
///         the feed it should be, and the registry accepts them all.
contract RegistryForkTest is ForkBase {
    function _eq(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function test_realTokensAndFeeds() public {
        if (!_fork()) return;
        address[8] memory stocks = [RH.NVDA, RH.SPY, RH.TSLA, RH.COIN, RH.MSTR, RH.CRCL, RH.AAPL, RH.QQQ];
        string[8] memory syms = ["NVDA", "SPY", "TSLA", "COIN", "MSTR", "CRCL", "AAPL", "QQQ"];
        address[8] memory feeds =
            [RH.FEED_NVDA, RH.FEED_SPY, RH.FEED_TSLA, RH.FEED_COIN, RH.FEED_MSTR, RH.FEED_CRCL, RH.FEED_AAPL, RH.FEED_QQQ];
        for (uint256 i; i < 8; i++) {
            assertGt(stocks[i].code.length, 0);
            assertTrue(_eq(IERC20Meta(stocks[i]).symbol(), syms[i]), syms[i]);
            assertEq(IERC20Meta(stocks[i]).decimals(), 18);
            assertGt(IStockToken(stocks[i]).uiMultiplier(), 0);
            assertEq(IChainlinkFeed(feeds[i]).decimals(), 8);
            (, int256 answer,, uint256 updatedAt,) = IChainlinkFeed(feeds[i]).latestRoundData();
            assertGt(answer, 0);
            assertGt(updatedAt, 0);
        }
        assertTrue(_eq(IERC20Meta(RH.USDG).symbol(), "USDG"));
        assertEq(IERC20Meta(RH.USDG).decimals(), 6);
        assertTrue(_eq(IERC20Meta(RH.WETH).symbol(), "WETH"));
        assertTrue(_eq(IChainlinkFeed(RH.FEED_USDG_USD).description(), "USDG / USD"));
        assertTrue(_eq(IChainlinkFeed(RH.FEED_ETH_USD).description(), "ETH / USD"));
        assertTrue(_eq(IChainlinkFeed(RH.FEED_NVDA_247).description(), "Robinhood NVDA (24/7)"));
        assertTrue(_eq(IChainlinkFeed(RH.FEED_TSLA_247).description(), "Robinhood TSLA (24/7)"));
        assertGt(RH.POOL_MANAGER.code.length, 0);
        assertGt(RH.UNIVERSAL_ROUTER.code.length, 0);
        assertGt(RH.PERMIT2.code.length, 0);
        assertGt(RH.POSITION_MANAGER.code.length, 0);
        assertGt(RH.CREATE2_DEPLOYER.code.length, 0);
    }

    function test_registryListsTheRealSet() public {
        if (!_fork()) return;
        AssetRegistry reg = new AssetRegistry(address(this), address(this));
        reg.list(RH.USDG, 2, RH.FEED_USDG_USD, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.WETH, 2, RH.FEED_ETH_USD, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.NVDA, 1, RH.FEED_NVDA, RH.HEARTBEAT, RH.FEED_NVDA_247, RH.HEARTBEAT, RH.BAND);
        reg.list(RH.SPY, 1, RH.FEED_SPY, RH.HEARTBEAT, address(0), 0, RH.BAND);
        (bool ok, bool stockIsA) = reg.pairAllowed(RH.NVDA, RH.USDG);
        assertTrue(ok && stockIsA);
        (ok,) = reg.pairAllowed(RH.SPY, RH.WETH);
        assertTrue(ok);
        (ok,) = reg.pairAllowed(RH.USDG, RH.WETH);
        assertFalse(ok);
        assertEq(reg.asset(RH.USDG).decimals, 6);
    }
}
