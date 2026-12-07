// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ParityLock} from "../src/vote/ParityLock.sol";
import {MockFixedToken, MockToken} from "./mocks/Mocks.sol";

contract ParityLockTest is Test {
    ParityLock lock;
    MockFixedToken par;
    address setter = makeAddr("setter");
    address alice = makeAddr("alice");
    uint256 constant WEEK = 1 weeks;

    function setUp() public {
        vm.warp(1_800_000_000);
        lock = new ParityLock(setter);
        par = new MockFixedToken(alice, 1_000_000e18);
        vm.prank(alice);
        par.approve(address(lock), type(uint256).max);
    }

    function _set() internal {
        vm.prank(setter);
        lock.setToken(address(par));
    }

    function test_tokenIsSetOnceBySetter() public {
        vm.expectRevert(ParityLock.NotSetter.selector);
        lock.setToken(address(par));
        vm.prank(alice);
        vm.expectRevert(ParityLock.NotSet.selector);
        lock.createLock(1e18, 4);
        MockToken six = new MockToken("x", "X", 6);
        vm.prank(setter);
        vm.expectRevert(ParityLock.BadToken.selector);
        lock.setToken(address(six));
        _set();
        vm.prank(setter);
        vm.expectRevert(ParityLock.AlreadySet.selector);
        lock.setToken(address(par));
    }

    function test_powerDecaysToZeroAtAnEpochBoundary() public {
        _set();
        vm.prank(alice);
        lock.createLock(52_000e18, 52);
        (uint128 amount, uint64 end) = lock.locks(alice);
        assertEq(amount, 52_000e18);
        assertEq(end % WEEK, 0, "ends on a Thursday 00:00 UTC");
        assertLe(end, block.timestamp + 52 * WEEK);
        uint256 p0 = lock.powerOf(alice);
        assertApproxEqRel(p0, 52_000e18, 0.02e18);
        vm.warp(block.timestamp + 26 * WEEK);
        assertApproxEqRel(lock.powerOf(alice), p0 / 2, 0.03e18);
        vm.warp(end);
        assertEq(lock.powerOf(alice), 0);
    }

    function test_rangeAndNoEarlyExit() public {
        _set();
        vm.startPrank(alice);
        vm.expectRevert(ParityLock.BadWeeks.selector);
        lock.createLock(1e18, 0);
        vm.expectRevert(ParityLock.BadWeeks.selector);
        lock.createLock(1e18, 53);
        lock.createLock(100e18, 4);
        vm.expectRevert(ParityLock.HasLock.selector);
        lock.createLock(1e18, 4);
        vm.expectRevert(ParityLock.NotEnded.selector);
        lock.withdraw();
        lock.increaseAmount(50e18);
        lock.extend(10);
        vm.expectRevert(ParityLock.NotLonger.selector);
        lock.extend(2);
        (, uint64 end) = lock.locks(alice);
        vm.warp(end);
        uint256 before = par.balanceOf(alice);
        lock.withdraw();
        assertEq(par.balanceOf(alice) - before, 150e18);
        assertEq(lock.totalLocked(), 0);
        vm.stopPrank();
    }

    function test_nothingMintsTheToken() public {
        _set();
        uint256 supply = par.totalSupply();
        vm.prank(alice);
        lock.createLock(10e18, 1);
        assertEq(par.totalSupply(), supply);
    }

    function testFuzz_powerNeverAboveAmount(uint96 amount, uint8 w, uint32 later) public {
        _set();
        amount = uint96(bound(amount, 1, 1_000_000e18));
        uint256 weeks_ = bound(w, 1, 52);
        uint256 end = lock.endFor(weeks_);
        vm.assume(end > block.timestamp);
        vm.prank(alice);
        lock.createLock(amount, weeks_);
        vm.warp(block.timestamp + uint256(later) % (60 * WEEK));
        assertLe(lock.powerOf(alice), amount);
    }
}
