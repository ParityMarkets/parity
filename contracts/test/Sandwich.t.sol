// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase} from "./utils/HookBase.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";

/// @notice The sandwich guard: a trader who reverses their own swap in the same block, after someone else traded in
///         between, pays the victim's price move back.
contract SandwichTest is HookBase {
    address attacker = makeAddr("attacker");
    address victim = makeAddr("victim");

    function setUp() public {
        _deployCore();
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
        for (uint256 i; i < 2; i++) {
            address who = i == 0 ? attacker : victim;
            usdg.mint(who, 10_000_000e6);
            nvda.mint(who, 100_000e18);
            vm.startPrank(who);
            usdg.approve(address(swapRouter), type(uint256).max);
            nvda.approve(address(swapRouter), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _stockOut(BalanceDelta d) internal view returns (uint256) {
        int128 a = stockIs0 ? d.amount0() : d.amount1();
        return uint256(uint128(a));
    }

    function _quoteOut(BalanceDelta d) internal view returns (uint256) {
        int128 a = stockIs0 ? d.amount1() : d.amount0();
        return uint256(uint128(a));
    }

    function test_aSandwichPaysTheVictimsMoveBack() public {
        uint256 u0 = usdg.balanceOf(attacker);
        BalanceDelta front = _buy(attacker, 50_000e6);
        _buy(victim, 50_000e6); // the victim's buy moves the price up
        vm.recordLogs();
        _sell(attacker, _stockOut(front));
        Fee memory back = _lastFee();
        assertGt(back.reversal, 1_000, "the back-run pays the victim's move");
        uint256 u1 = usdg.balanceOf(attacker);
        assertLt(u1, u0, "the sandwich loses money");
    }

    function test_aSmallReversingSwapFirstDoesNotHideTheBackRun() public {
        BalanceDelta front = _buy(attacker, 50_000e6);
        _buy(victim, 50_000e6);
        _sell(attacker, 1e15); // a tiny reversing swap, paying the reversal on almost nothing
        vm.recordLogs();
        _sell(attacker, _stockOut(front) - 1e15);
        assertGt(_lastFee().reversal, 1_000, "the big back-run still pays the move since the front-run");
    }

    function test_aSmallSameSideSwapBeforeTheFrontRunDoesNotHideIt() public {
        _sell(attacker, 1e15); // marks the sell side first
        BalanceDelta front = _buy(attacker, 50_000e6);
        _buy(victim, 50_000e6);
        vm.recordLogs();
        _sell(attacker, _stockOut(front));
        assertGt(_lastFee().reversal, 1_000);
    }

    function test_aRoundTripWithNobodyBetweenPaysNoReversal() public {
        BalanceDelta d = _buy(attacker, 10_000e6);
        vm.recordLogs();
        _sell(attacker, _stockOut(d));
        assertEq(_lastFee().reversal, 0);
    }

    function test_theNextBlockIsNotASandwich() public {
        BalanceDelta front = _buy(attacker, 50_000e6);
        _buy(victim, 50_000e6);
        vm.roll(block.number + 1);
        vm.recordLogs();
        _sell(attacker, _stockOut(front));
        assertEq(_lastFee().reversal, 0);
    }

    function test_withoutTheGuardTheSameSandwichWouldProfit() public {
        // the same three trades, with the attacker's back-run in the next block: the move is there to take
        uint256 u0 = usdg.balanceOf(attacker);
        BalanceDelta front = _buy(attacker, 300_000e6);
        _buy(victim, 300_000e6);
        vm.roll(block.number + 1);
        _sell(attacker, _stockOut(front));
        assertGt(usdg.balanceOf(attacker), u0, "an unguarded sandwich of this size profits");
    }
}
