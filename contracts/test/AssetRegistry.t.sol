// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {AssetRegistry} from "../src/AssetRegistry.sol";
import {ParityAuth} from "../src/governance/ParityAuth.sol";
import {MockFeed, MockStockToken, MockToken} from "./mocks/Mocks.sol";

contract AssetRegistryTest is Test {
    AssetRegistry reg;
    address owner = makeAddr("timelock");
    address guardian = makeAddr("guardian");
    MockStockToken nvda;
    MockToken usdg;
    MockFeed nvdaFeed;
    MockFeed usdgFeed;

    function setUp() public {
        vm.warp(1_800_000_000);
        reg = new AssetRegistry(owner, guardian);
        nvda = new MockStockToken("NVIDIA", "NVDA");
        usdg = new MockToken("Global Dollar", "USDG", 6);
        nvdaFeed = new MockFeed(8, 130e8, "NVDA / USD");
        usdgFeed = new MockFeed(8, 1e8, "USDG / USD");
    }

    function _listBoth() internal {
        vm.startPrank(owner);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
        reg.list(address(usdg), 2, address(usdgFeed), 86400, address(0), 0, 5000);
        vm.stopPrank();
    }

    function test_listAndPair() public {
        _listBoth();
        (bool ok, bool stockIsA) = reg.pairAllowed(address(nvda), address(usdg));
        assertTrue(ok);
        assertTrue(stockIsA);
        (ok, stockIsA) = reg.pairAllowed(address(usdg), address(nvda));
        assertTrue(ok);
        assertFalse(stockIsA);
        AssetRegistry.Asset memory a = reg.asset(address(usdg));
        assertEq(a.decimals, 6);
        assertEq(a.feedDecimals, 8);
        assertEq(reg.tokenCount(), 2);
    }

    function test_lookalikeHasNoListing() public {
        _listBoth();
        MockStockToken fake = new MockStockToken("NVIDIA", "NVDA");
        (bool ok,) = reg.pairAllowed(address(fake), address(usdg));
        assertFalse(ok);
        MockToken fakeUsdg = new MockToken("Global Dollar", "USDG", 6);
        (ok,) = reg.pairAllowed(address(nvda), address(fakeUsdg));
        assertFalse(ok);
    }

    function test_twoStocksOrTwoQuotesCannotPair() public {
        _listBoth();
        MockStockToken spy = new MockStockToken("SPY", "SPY");
        MockFeed f = new MockFeed(8, 600e8, "SPY / USD");
        vm.prank(owner);
        reg.list(address(spy), 1, address(f), 86400, address(0), 0, 5000);
        (bool ok,) = reg.pairAllowed(address(spy), address(nvda));
        assertFalse(ok);
    }

    function test_onlyOwnerLists() public {
        vm.expectRevert(ParityAuth.NotOwner.selector);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
    }

    function test_refusesDeadOrBadFeeds() public {
        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(AssetRegistry.NoCode.selector, address(0xBEEF)));
        reg.list(address(nvda), 1, address(0xBEEF), 86400, address(0), 0, 5000);
        nvdaFeed.set(0, block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(AssetRegistry.BadFeed.selector, address(nvdaFeed)));
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
        nvdaFeed.set(130e8, block.timestamp);
        vm.expectRevert(AssetRegistry.BadBand.selector);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 0);
        vm.expectRevert(AssetRegistry.BadHeartbeat.selector);
        reg.list(address(nvda), 1, address(nvdaFeed), 60, address(0), 0, 5000);
        vm.expectRevert(AssetRegistry.BadKind.selector);
        reg.list(address(nvda), 3, address(nvdaFeed), 86400, address(0), 0, 5000);
        vm.expectRevert(abi.encodeWithSelector(AssetRegistry.NoCode.selector, address(0xCAFE)));
        reg.list(address(0xCAFE), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
        vm.stopPrank();
    }

    function test_guardianHaltsButCannotList() public {
        _listBoth();
        vm.prank(guardian);
        reg.setHalted(address(nvda), true);
        assertTrue(reg.asset(address(nvda)).halted);
        vm.prank(guardian);
        reg.setHalted(address(nvda), false);
        assertFalse(reg.asset(address(nvda)).halted);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(ParityAuth.NotGuardian.selector);
        reg.setHalted(address(nvda), true);
    }

    function test_delistBlocksNewPairs() public {
        _listBoth();
        vm.prank(owner);
        reg.delist(address(nvda));
        (bool ok,) = reg.pairAllowed(address(nvda), address(usdg));
        assertFalse(ok);
        // relisting does not duplicate the token in the list
        vm.prank(owner);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(0), 0, 5000);
        assertEq(reg.tokenCount(), 2);
    }

    function test_closedFeedOptional() public {
        MockFeed f247 = new MockFeed(8, 129e8, "NVDA (24/7)");
        vm.prank(owner);
        reg.list(address(nvda), 1, address(nvdaFeed), 86400, address(f247), 86400, 5000);
        AssetRegistry.Asset memory a = reg.asset(address(nvda));
        assertEq(a.closedFeed, address(f247));
        assertEq(a.closedHeartbeat, 86400);
    }

    function test_twoStepOwnership() public {
        address next = makeAddr("next");
        vm.prank(owner);
        reg.transferOwnership(next);
        assertEq(reg.owner(), owner);
        vm.expectRevert(ParityAuth.NotPendingOwner.selector);
        reg.acceptOwnership();
        vm.prank(next);
        reg.acceptOwnership();
        assertEq(reg.owner(), next);
    }
}
