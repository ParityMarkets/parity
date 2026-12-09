// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ForkBase} from "./ForkBase.sol";
import {RH} from "../../script/Addresses.sol";
import {AssetRegistry} from "../../src/AssetRegistry.sol";
import {DeployLib} from "../../script/DeployLib.sol";
import {IChainlinkFeed, IERC20Meta, IStockToken} from "../../src/interfaces/IExternal.sol";

/// @notice The verified addresses, read on the live chain: every token is the token it should be and every feed is
///         the feed it should be, and the registry accepts them all.
contract RegistryForkTest is ForkBase {
    function _eq(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    /// @dev True when `hay` contains `needle` followed by a non-letter ("RHMU / USD" names MU, "MSTR" does not name MS).
    function _contains(string memory hay, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(hay);
        bytes memory n = bytes(needle);
        for (uint256 i; i + n.length <= h.length; i++) {
            bool hit = true;
            for (uint256 j; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    hit = false;
                    break;
                }
            }
            if (hit && (i + n.length == h.length || h[i + n.length] < 0x41 || h[i + n.length] > 0x5a)) return true;
        }
        return false;
    }

    function test_realTokensAndFeeds() public {
        if (!_fork()) return;
        address[35] memory stocks = [RH.NVDA, RH.SPY, RH.TSLA, RH.COIN, RH.MSTR, RH.CRCL, RH.AAPL, RH.QQQ, RH.AMD, RH.AMZN, RH.ASML, RH.BABA, RH.CLSK, RH.CRWV, RH.DELL, RH.EWY, RH.GME, RH.GOOGL, RH.INTC, RH.IONQ, RH.META, RH.MSFT, RH.MU, RH.NBIS, RH.ORCL, RH.PLTR, RH.RGTI, RH.RKLB, RH.SGOV, RH.SLV, RH.SNDK, RH.SPCX, RH.TSM, RH.USAR, RH.USO];
        string[35] memory syms = ["NVDA", "SPY", "TSLA", "COIN", "MSTR", "CRCL", "AAPL", "QQQ", "AMD", "AMZN", "ASML", "BABA", "CLSK", "CRWV", "DELL", "EWY", "GME", "GOOGL", "INTC", "IONQ", "META", "MSFT", "MU", "NBIS", "ORCL", "PLTR", "RGTI", "RKLB", "SGOV", "SLV", "SNDK", "SPCX", "TSM", "USAR", "USO"];
        address[35] memory feeds = [RH.FEED_NVDA, RH.FEED_SPY, RH.FEED_TSLA, RH.FEED_COIN, RH.FEED_MSTR, RH.FEED_CRCL, RH.FEED_AAPL, RH.FEED_QQQ, RH.FEED_AMD, RH.FEED_AMZN, RH.FEED_ASML, RH.FEED_BABA, RH.FEED_CLSK, RH.FEED_CRWV, RH.FEED_DELL, RH.FEED_EWY, RH.FEED_GME, RH.FEED_GOOGL, RH.FEED_INTC, RH.FEED_IONQ, RH.FEED_META, RH.FEED_MSFT, RH.FEED_MU, RH.FEED_NBIS, RH.FEED_ORCL, RH.FEED_PLTR, RH.FEED_RGTI, RH.FEED_RKLB, RH.FEED_SGOV, RH.FEED_SLV, RH.FEED_SNDK, RH.FEED_SPCX, RH.FEED_TSM, RH.FEED_USAR, RH.FEED_USO];
        for (uint256 i; i < 35; i++) {
            assertGt(stocks[i].code.length, 0);
            assertTrue(_eq(IERC20Meta(stocks[i]).symbol(), syms[i]), syms[i]);
            assertEq(IERC20Meta(stocks[i]).decimals(), 18);
            assertGt(IStockToken(stocks[i]).uiMultiplier(), 0);
            assertEq(IChainlinkFeed(feeds[i]).decimals(), 8);
            assertTrue(_contains(IChainlinkFeed(feeds[i]).description(), syms[i]), syms[i]);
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
        assertTrue(_eq(IChainlinkFeed(RH.FEED_GOOGL_247).description(), "Robinhood GOOGL (24/7)"));
        assertTrue(_eq(IChainlinkFeed(RH.FEED_SNDK_247).description(), "Robinhood SNDK (24/7)"));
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

    /// @notice The deployment's own listing, run against the live chain: every one of the 35 stocks lists, and each
    ///         pairs with USDG.
    function test_deployListsEveryStock() public {
        if (!_fork()) return;
        AssetRegistry reg = new AssetRegistry(address(this), address(this));
        DeployLib.listVerifiedAssets(reg);
        address[35] memory stocks = [RH.NVDA, RH.SPY, RH.TSLA, RH.COIN, RH.MSTR, RH.CRCL, RH.AAPL, RH.QQQ, RH.AMD, RH.AMZN, RH.ASML, RH.BABA, RH.CLSK, RH.CRWV, RH.DELL, RH.EWY, RH.GME, RH.GOOGL, RH.INTC, RH.IONQ, RH.META, RH.MSFT, RH.MU, RH.NBIS, RH.ORCL, RH.PLTR, RH.RGTI, RH.RKLB, RH.SGOV, RH.SLV, RH.SNDK, RH.SPCX, RH.TSM, RH.USAR, RH.USO];
        for (uint256 i; i < 35; i++) {
            assertTrue(reg.isListed(stocks[i]));
            (bool ok,) = reg.pairAllowed(stocks[i], RH.USDG);
            assertTrue(ok);
        }
    }
}
