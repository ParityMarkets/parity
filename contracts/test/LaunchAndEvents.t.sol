// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase} from "./utils/HookBase.sol";

/// @notice Anti-snipe: a new pool's launch fee steps down over its first minute.
contract LaunchFeeTest is HookBase {
    function setUp() public {
        _deployCore();
        _openPool(); // opened at TUE_1100
    }

    function _buyFee(uint256 at) internal returns (Fee memory) {
        vm.warp(at);
        _setPrice(130e8);
        vm.recordLogs();
        _buy(alice, 10e6);
        return _lastFee();
    }

    function test_theFirstMinuteStepsDown() public {
        uint256 t0 = TUE_1100;
        assertEq(_buyFee(t0).launch, 50_000);
        assertEq(_buyFee(t0 + 9).launch, 50_000);
        assertEq(_buyFee(t0 + 10).launch, uint256(50_000 * 5) / 6);
        assertEq(_buyFee(t0 + 35).launch, uint256(50_000 * 3) / 6);
        assertEq(_buyFee(t0 + 59).launch, uint256(50_000) / 6);
        assertEq(_buyFee(t0 + 60).launch, 0);
        assertEq(_buyFee(t0 + 60).total, 500);
    }
}

/// @notice Stock events: the issuer pauses the feed for a corporate action, splits and dividends move the token's
///         multiplier, and the guardian can halt a stock the feed does not flag.
contract StockEventsTest is HookBase {
    function setUp() public {
        _deployCore();
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
    }

    function test_aPausedFeedStopsSwapsAndLiquidityCanStillLeave() public {
        nvda.setOraclePaused(true);
        vm.expectRevert();
        _buy(alice, 100e6);
        vm.expectRevert();
        _sell(alice, 1e18);
        _addLiquidity(-1e15); // removal is never blocked
        nvda.setOraclePaused(false);
        _buy(alice, 100e6);
    }

    function test_aSplitIsNotAGap() public {
        // a 10-for-1 split: the multiplier goes to 10 and the feed keeps the token's price continuous
        nvda.setOraclePaused(true);
        nvda.setMultiplier(10e18);
        nvda.setOraclePaused(false);
        _setPrice(130e8); // the feed's token price is unchanged across the split
        vm.recordLogs();
        _buy(alice, 1_000e6);
        Fee memory f = _lastFee();
        assertEq(f.gap, 0);
        assertEq(f.total, 500);
    }

    function test_aDividendReinvestedIsASmallStepTheFeedCarries() public {
        // a 0.4% dividend: the multiplier steps up, the feed's token price with it, the pool lags by 0.4%
        nvda.setMultiplier(1.004e18);
        _setPrice(130.52e8);
        vm.recordLogs();
        _buy(alice, 100e6);
        Fee memory f = _lastFee();
        assertGt(f.gapPre, 3_000);
        assertEq(f.gap, 0, "inside the band: no gap fee for the dividend step");
    }

    function test_theGuardianHaltsAStockTheFeedDoesNotFlag() public {
        vm.prank(guardian);
        registry.setHalted(address(nvda), true);
        vm.expectRevert();
        _buy(alice, 100e6);
        // a halt stops swaps; liquidity stays free to leave
        _addLiquidity(-1e15);
    }

    function test_aDelistedStockStopsTrading() public {
        vm.prank(timelock);
        registry.delist(address(nvda));
        vm.expectRevert();
        _buy(alice, 100e6);
    }
}
