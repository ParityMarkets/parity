// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase, FeeSink} from "./utils/HookBase.sol";
import {ParityHook} from "../src/ParityHook.sol";
import {ParityAuth} from "../src/governance/ParityAuth.sol";
import {FeeMath} from "../src/libraries/FeeMath.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";
import {CustomRevert} from "v4-core/libraries/CustomRevert.sol";
import {MockToken} from "./mocks/Mocks.sol";

contract ParityHookTest is HookBase {
    function setUp() public {
        _deployCore();
    }

    function _opened() internal {
        _openPool();
        vm.warp(block.timestamp + 61); // past the launch minute
        _setPrice(130e8);
    }

    function _wrapped(bytes4 inner) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector, address(hook), IHooks.beforeSwap.selector, abi.encodeWithSelector(inner), abi.encodeWithSelector(bytes4(keccak256("HookCallFailed()")))
        );
    }

    // ---------- opening a pool ----------

    function test_opensAListedPairAtTheRealPrice() public {
        _openPool();
        (address stock, bool s0,, uint40 createdAt, address quote,,) = hook.pools(id);
        assertEq(stock, address(nvda));
        assertEq(quote, address(usdg));
        assertEq(s0, stockIs0);
        assertEq(createdAt, block.timestamp);
    }

    function test_refusesALookalikeToken() public {
        MockToken fake = new MockToken("Global Dollar", "USDG", 6);
        (address c0, address c1) = address(fake) < address(nvda) ? (address(fake), address(nvda)) : (address(nvda), address(fake));
        PoolKey memory k = PoolKey(Currency.wrap(c0), Currency.wrap(c1), 0x800000, 10, IHooks(address(hook)));
        uint160 start = _sqrtOf(_refX96());
        vm.expectRevert();
        manager.initialize(k, start);
    }

    function test_refusesAStaticFee() public {
        PoolKey memory k = key;
        k.fee = 3000;
        uint160 start = _sqrtOf(_refX96());
        vm.expectRevert();
        manager.initialize(k, start);
    }

    function test_refusesAMispricedStart() public {
        uint160 off = _sqrtOf((_refX96() * 105) / 100);
        vm.expectRevert();
        manager.initialize(key, off);
        // within 2% opens
        manager.initialize(key, _sqrtOf((_refX96() * 1015) / 1000));
    }

    // ---------- the fee ----------

    function test_fairSwapPaysTheLowFee() public {
        _opened();
        vm.recordLogs();
        _buy(alice, 1_000e6);
        Fee memory f = _lastFee();
        assertEq(f.total, 500);
        assertEq(f.session, 3); // regular
        assertFalse(f.fault);
    }

    function test_staleTakingSwapPaysTheGap() public {
        _opened();
        // the real price jumps 4% while the pool still quotes the old one
        _setPrice(13520e6);
        vm.recordLogs();
        _buy(alice, 1_000e6); // buying the cheap stock takes the stale price
        Fee memory f = _lastFee();
        assertApproxEqAbs(f.gapPre, 38_461, 50); // the pool is 3.85% under a price 4% higher
        // a small swap barely moves the pool: the average gap is about the starting gap, less the 0.5% band
        assertApproxEqAbs(f.gap, f.gapPre - 5_000, 1_000);
        assertLt(f.gap, f.gapPre - 5_000, "the swap closes some of the gap itself");
        assertEq(f.total, 500 + f.gap);
        assertEq(f.guard, 0);
    }

    function test_theOtherDirectionPaysTheLowFeeInOpenHours() public {
        _opened();
        _setPrice(13520e6);
        vm.recordLogs();
        _sell(alice, 1e18);
        Fee memory f = _lastFee();
        assertEq(f.gap, 0);
        assertEq(f.guard, 0, "no guard while the market is open");
        assertEq(f.total, 500);
    }

    function test_closedMarketGuardsAwaySwapsAndGrowsWithTheHours() public {
        _opened();
        vm.warp(SAT_1200);
        _setPrice(130e8);
        nvda247.set(130e8, 1); // a stale 24/7 feed is not used
        vm.recordLogs();
        _sell(alice, 500e18); // a big push away from the real price
        Fee memory f = _lastFee();
        assertEq(f.session, 0);
        assertEq(f.guard, 1_000 + 16 * 100);
        vm.warp(SAT_1200 + 10 hours);
        _setPrice(130e8);
        vm.recordLogs();
        _sell(alice, 500e18);
        assertEq(_lastFee().guard, 1_000 + 26 * 100);
    }

    function test_aFresh247FeedLowersTheClosedGuard() public {
        _opened();
        vm.warp(SAT_1200);
        _setPrice(130e8);
        nvda247.set(130e8, block.timestamp - 60);
        vm.recordLogs();
        _sell(alice, 500e18);
        assertEq(_lastFee().guard, 1_000);
    }

    function test_smallClosedSwapsStayInsideTheBand() public {
        _opened();
        vm.warp(SAT_1200);
        _setPrice(130e8);
        nvda247.set(130e8, 1);
        vm.recordLogs();
        _sell(alice, 1e18);
        assertEq(_lastFee().total, 500);
    }

    function test_earningsWindowAddsTheEarningsGuard() public {
        _opened();
        vm.prank(timelock);
        clock.setKeeper(address(this));
        clock.addEarnings(address(nvda), uint40(block.timestamp - 10), uint40(block.timestamp + 1 days));
        vm.recordLogs();
        _sell(alice, 500e18);
        assertEq(_lastFee().guard, 5_000); // regular session: only the earnings part
    }

    function test_aStaleFeedInOpenHoursIsAFault() public {
        _opened();
        nvdaFeed.set(130e8, block.timestamp - 2 days); // two live days without an update
        vm.recordLogs();
        _buy(alice, 100e6);
        Fee memory f = _lastFee();
        assertTrue(f.fault);
        assertEq(f.total, 30_000);
    }

    function test_mondayMorningWithAFridayPriceIsNotAFault() public {
        _opened();
        // Friday 11 Dec 19:59 New York, then Monday 14 Dec 10:00
        nvdaFeed.set(130e8, 1797037140);
        vm.warp(1797260400);
        usdgFeed.set(1e8, block.timestamp);
        vm.recordLogs();
        _buy(alice, 100e6);
        Fee memory f = _lastFee();
        assertFalse(f.fault);
        assertEq(f.total, 500);
    }

    function test_previewMatchesTheCharge() public {
        _opened();
        _setPrice(13390e6);
        bool zf1 = !stockIs0;
        ParityHook.Quote memory q = hook.previewFee(key, zf1, -int256(5_000e6), alice);
        vm.recordLogs();
        _buy(alice, 5_000e6);
        Fee memory f = _lastFee();
        assertEq(q.total, f.total);
        assertEq(q.gap, f.gap);
        assertTrue(q.toward);
    }

    function test_aBiggerSwapPaysTheAverageGap() public {
        _opened();
        _setPrice(13520e6);
        bool zf1 = !stockIs0;
        ParityHook.Quote memory small = hook.previewFee(key, zf1, -int256(10e6), alice);
        ParityHook.Quote memory big = hook.previewFee(key, zf1, -int256(1_000_000e6), alice);
        assertLt(big.gap, small.gap, "a swap that closes much of the gap pays the average, not the start");
    }

    // ---------- the voter share ----------

    function test_voterShareGoesToTheDistributor() public {
        FeeSink sink = new FeeSink();
        vm.prank(timelock);
        hook.setDistributor(address(sink));
        _opened();
        _setPrice(13520e6);
        uint256 before = Currency.unwrap(stockIs0 ? key.currency0 : key.currency1) == address(nvda) ? nvda.balanceOf(address(sink)) : 0;
        vm.recordLogs();
        _buy(alice, 10_000e6);
        Fee memory f = _lastFee();
        assertGt(f.voterFee, 0);
        assertEq(sink.count(), 1);
        (, Currency c, uint256 amount) = sink.got(0);
        assertEq(amount, f.voterFee);
        // exact input of USDG: the fee is taken from the NVDA that comes out
        assertEq(Currency.unwrap(c), address(nvda));
        assertEq(nvda.balanceOf(address(sink)) - before, f.voterFee);
    }

    function test_noDistributorNoVoterShare() public {
        _opened();
        vm.recordLogs();
        _buy(alice, 1_000e6);
        assertEq(_lastFee().voterFee, 0);
    }

    // ---------- halts and pauses ----------

    function test_issuerOraclePauseStopsSwaps() public {
        _opened();
        nvda.setOraclePaused(true);
        vm.expectRevert();
        _buy(alice, 100e6);
        nvda.setOraclePaused(false);
        nvda.setPaused(true);
        vm.expectRevert();
        _buy(alice, 100e6);
    }

    function test_guardianHaltAndPause() public {
        _opened();
        vm.prank(guardian);
        registry.setHalted(address(nvda), true);
        vm.expectRevert();
        _buy(alice, 100e6);
        vm.prank(guardian);
        registry.setHalted(address(nvda), false);
        _buy(alice, 100e6);
        vm.prank(guardian);
        hook.pausePool(id, true);
        vm.expectRevert();
        _buy(alice, 100e6);
        // adding liquidity stops, removing never does
        vm.expectRevert();
        _addLiquidity(1e12);
        _addLiquidity(-1e12);
        vm.prank(guardian);
        hook.pausePool(id, false);
        vm.prank(guardian);
        hook.pause(true);
        vm.expectRevert();
        _buy(alice, 100e6);
    }

    // ---------- settings ----------

    function test_paramsAreBoundedAndOwnerOnly() public {
        FeeMath.Params memory p = hook.params();
        p.lowFee = 600;
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        hook.setParams(p);
        vm.prank(timelock);
        hook.setParams(p);
        assertEq(hook.params().lowFee, 600);
        p.maxFee = 200_000;
        vm.prank(timelock);
        vm.expectRevert(ParityHook.BadParams.selector);
        hook.setParams(p);
        p.maxFee = 100_000;
        p.voterShareBps = 3_001;
        vm.prank(timelock);
        vm.expectRevert(ParityHook.BadParams.selector);
        hook.setParams(p);
    }

    function test_onlyThePoolManagerCallsTheHook() public {
        vm.expectRevert(ParityHook.NotPoolManager.selector);
        hook.beforeInitialize(address(this), key, 1);
    }

    function test_aHigherFeeGivesLessOut() public {
        _opened();
        BalanceDelta a = _buy(alice, 1_000e6);
        _sell(alice, 7e18); // put the price back near where it was
        _setPrice(13520e6);
        BalanceDelta b = _buy(bob, 1_000e6);
        int128 outA = stockIs0 ? a.amount0() : a.amount1();
        int128 outB = stockIs0 ? b.amount0() : b.amount1();
        assertLt(outB, outA);
    }
}
