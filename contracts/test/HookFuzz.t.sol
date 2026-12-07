// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {HookBase, FeeSink} from "./utils/HookBase.sol";
import {ParityHook} from "../src/ParityHook.sol";
import {Currency} from "v4-core/types/Currency.sol";

contract HookFuzzTest is HookBase {
    function setUp() public {
        _deployCore();
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
    }

    /// @notice Whatever the price move, the time and the swap, the preview is what is charged and the fee stays in
    ///         its bounds.
    function testFuzz_previewIsChargedAndBounded(uint64 amountSeed, bool buy, int16 moveBps, uint32 later) public {
        vm.warp(block.timestamp + uint256(later) % 6 days);
        int256 price = 130e8 + (130e8 * int256(moveBps % 1500)) / 10_000;
        _setPrice(price);
        nvda247.set(price, block.timestamp);
        uint256 amount = buy ? 1e6 + uint256(amountSeed) % 200_000e6 : 1e15 + uint256(amountSeed) % 1_500e18;
        bool zf1 = buy ? !stockIs0 : stockIs0;
        ParityHook.Quote memory q = hook.previewFee(key, zf1, -int256(amount), alice);
        vm.recordLogs();
        if (buy) _buy(alice, amount);
        else _sell(alice, amount);
        Fee memory f = _lastFee();
        assertEq(f.total, q.total);
        assertGe(f.total, 500);
        assertLe(f.total, 100_000);
        if (!q.toward) assertEq(f.gap, 0);
    }
}

/// @notice Random sequences of swaps, price moves, liquidity changes and the passing of time. The hook must never
///         keep a token, every voter fee it reports must reach the distributor, and every fee stays in bounds.
contract HookHandler is HookBase {
    FeeSink public sink;
    uint256 public reported;
    uint256 public outOfBounds;
    uint256 public swaps;

    constructor() {
        _deployCore();
        sink = new FeeSink();
        vm.prank(timelock);
        hook.setDistributor(address(sink));
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
    }

    function swap(uint64 seed, bool buy) external {
        uint256 amount = buy ? 1e6 + uint256(seed) % 50_000e6 : 1e15 + uint256(seed) % 400e18;
        vm.recordLogs();
        try this.doSwap(buy, amount) {
            Fee memory f = _lastFee();
            reported += f.voterFee;
            if (f.total < 500 || f.total > 100_000) outOfBounds++;
            swaps++;
        } catch {}
    }

    function doSwap(bool buy, uint256 amount) external {
        if (buy) _buy(alice, amount);
        else _sell(alice, amount);
    }

    function move(int16 bps) external {
        int256 price = 130e8 + (130e8 * int256(bps % 1000)) / 10_000;
        _setPrice(price);
        nvda247.set(price, block.timestamp);
    }

    function wait(uint32 s) external {
        vm.warp(block.timestamp + uint256(s) % 3 days);
        (, int256 a,,,) = nvdaFeed.latestRoundData();
        _setPrice(a);
    }

    function liquidity(int64 l) external {
        int256 d = int256(l) % 1e16;
        if (d < 0) d = -d / 2;
        try this.doLiquidity(d) {} catch {}
    }

    function doLiquidity(int256 d) external {
        _addLiquidity(d);
    }

    function sinkBalance() external view returns (uint256) {
        return usdg.balanceOf(address(sink)) + nvda.balanceOf(address(sink));
    }

    function hookBalance() external view returns (uint256) {
        return usdg.balanceOf(address(hook)) + nvda.balanceOf(address(hook));
    }
}

contract HookInvariants is StdInvariant, HookBase {
    HookHandler h;

    function setUp() public {
        h = new HookHandler();
        targetContract(address(h));
        bytes4[] memory s = new bytes4[](4);
        s[0] = HookHandler.swap.selector;
        s[1] = HookHandler.move.selector;
        s[2] = HookHandler.wait.selector;
        s[3] = HookHandler.liquidity.selector;
        targetSelector(FuzzSelector(address(h), s));
    }

    function invariant_hookNeverHoldsTokens() public view {
        assertEq(h.hookBalance(), 0);
    }

    function invariant_everyVoterFeeReachesTheDistributor() public view {
        assertEq(h.sinkBalance(), h.reported());
    }

    function invariant_feesStayInBounds() public view {
        assertEq(h.outOfBounds(), 0);
    }

    /// @dev Each run really swapped: the invariants above are not true of an idle pool by accident.
    function afterInvariant() public view {
        assertGt(h.swaps(), 0);
    }
}
