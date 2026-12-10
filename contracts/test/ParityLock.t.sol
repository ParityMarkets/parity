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
        assertLe(end, vm.getBlockTimestamp() + 52 * WEEK);
        uint256 p0 = lock.powerOf(alice);
        assertApproxEqRel(p0, 52_000e18, 0.02e18);
        vm.warp(vm.getBlockTimestamp() + 26 * WEEK);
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
        vm.assume(end > vm.getBlockTimestamp());
        vm.prank(alice);
        lock.createLock(amount, weeks_);
        vm.warp(vm.getBlockTimestamp() + uint256(later) % (60 * WEEK));
        assertLe(lock.powerOf(alice), amount);
    }

    // ---------- history ----------

    function _two() internal returns (address bob) {
        _set();
        bob = makeAddr("bob");
        vm.prank(alice);
        par.transfer(bob, 100_000e18);
        vm.prank(bob);
        par.approve(address(lock), type(uint256).max);
    }

    function test_pastWeightDoesNotChangeAfterATopUpOrExtension() public {
        _two();
        vm.prank(alice);
        lock.createLock(1_000e18, 10);
        uint256 e = vm.getBlockTimestamp() / WEEK + 1;
        vm.warp(e * WEEK + 3 days);
        uint256 before = lock.weightAtEpochStart(alice, e);
        (uint128 amount, uint64 end) = lock.locks(alice);
        assertEq(before, uint256(amount) * (end - e * WEEK));
        vm.startPrank(alice);
        lock.increaseAmount(9_000e18);
        lock.extend(52);
        vm.stopPrank();
        assertEq(lock.weightAtEpochStart(alice, e), before, "the epoch's start is history");
        assertGt(lock.weightAtEpochStart(alice, e + 1), before * 10);
        // a moment in the past reads the history, now reads the lock
        assertEq(lock.weightAt(alice, e * WEEK + 1 days), uint256(amount) * (end - e * WEEK - 1 days));
        assertEq(lock.powerAt(alice, vm.getBlockTimestamp()), lock.powerOf(alice));
    }

    function test_aLockMadeAtTheBoundaryCountsFromTheNextEpoch() public {
        _set();
        uint256 e = vm.getBlockTimestamp() / WEEK + 1;
        vm.warp(e * WEEK);
        vm.prank(alice);
        lock.createLock(1_000e18, 4);
        assertEq(lock.weightAtEpochStart(alice, e), 0);
        assertEq(lock.lockedAtEpochStart(e), 0);
        vm.warp((e + 1) * WEEK);
        lock.checkpoint();
        assertEq(lock.lockedAtEpochStart(e + 1), 1_000e18);
        assertEq(lock.weightAtEpochStart(alice, e + 1), lock.totalWeightAtEpochStart(e + 1));
    }

    function test_totalsAtEpochStartsAddUpExactly() public {
        address bob = _two();
        vm.prank(alice);
        lock.createLock(1_234e18 + 7, 52);
        vm.prank(bob);
        lock.createLock(55e18 + 3, 3);
        uint256 e0 = vm.getBlockTimestamp() / WEEK;
        for (uint256 k = 1; k <= 6; k++) {
            vm.warp((e0 + k) * WEEK + 1 hours);
            if (k == 2) {
                vm.prank(alice);
                lock.increaseAmount(1e18 + 1);
            }
            if (k == 5) {
                vm.prank(bob);
                lock.withdraw();
                vm.prank(bob);
                lock.createLock(10e18, 7);
            }
            lock.checkpoint();
            uint256 e = e0 + k;
            assertEq(lock.weightAtEpochStart(alice, e) + lock.weightAtEpochStart(bob, e), lock.totalWeightAtEpochStart(e));
        }
        // bob's 3 week lock was not counted after it ended
        (uint256 aAmt,) = lock.locks(alice);
        assertEq(lock.lockedAtEpochStart(e0 + 4), aAmt);
    }

    function test_checkpointCatchesUpAfterALongQuietSpell() public {
        _set();
        vm.prank(alice);
        lock.createLock(1_000e18, 3);
        assertEq(lock.lockedNow(), 1_000e18);
        vm.warp(vm.getBlockTimestamp() + 100 * WEEK);
        assertEq(lock.lockedNow(), 0, "an ended lock is not locked any more");
        assertEq(lock.totalLocked(), 1_000e18, "until it is withdrawn");
        assertEq(lock.totalPower(), 0);
        lock.checkpoint();
        assertEq(lock.checkpointedTo(), (vm.getBlockTimestamp() / WEEK) * WEEK);
        vm.prank(alice);
        lock.withdraw();
        assertEq(lock.totalLocked(), 0);
    }

    function test_pastEpochsMustBeWrittenFirst() public {
        _set();
        uint256 e = vm.getBlockTimestamp() / WEEK + 1;
        vm.expectRevert(ParityLock.NotCheckpointed.selector);
        lock.totalWeightAtEpochStart(e);
    }

    function testFuzz_totalPowerIsTheSumOfEveryLock(uint96 a, uint96 b, uint8 wa, uint8 wb, uint32 later) public {
        address bob = _two();
        a = uint96(bound(a, 1, 100_000e18));
        b = uint96(bound(b, 1, 100_000e18));
        vm.prank(alice);
        lock.createLock(a, bound(wa, 1, 52));
        vm.prank(bob);
        lock.createLock(b, bound(wb, 1, 52));
        vm.warp(vm.getBlockTimestamp() + uint256(later) % (60 * WEEK));
        uint256 sum = lock.weightAt(alice, vm.getBlockTimestamp()) + lock.weightAt(bob, vm.getBlockTimestamp());
        assertEq(lock.totalPower(), sum / lock.MAX_LOCK());
        assertGe(lock.totalPower(), lock.powerOf(alice) + lock.powerOf(bob));
    }
}
