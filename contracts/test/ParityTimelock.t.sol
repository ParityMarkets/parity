// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase} from "./utils/HookBase.sol";
import {ParityTimelock} from "../src/governance/ParityTimelock.sol";
import {ParityHook} from "../src/ParityHook.sol";
import {ParityAuth} from "../src/governance/ParityAuth.sol";
import {FeeMath} from "../src/libraries/FeeMath.sol";

contract ParityTimelockTest is HookBase {
    ParityTimelock tl;
    address admin = makeAddr("admin");

    function setUp() public {
        _deployCore();
        tl = new ParityTimelock(admin, 48 hours);
        // the deploy hands every protocol contract to the timelock
        vm.prank(timelock);
        hook.transferOwnership(address(tl));
        _viaTimelock(address(hook), abi.encodeCall(ParityAuth.acceptOwnership, ()), true);
    }

    /// @dev acceptOwnership must be called by the new owner, the timelock itself, so it too waits out the delay.
    function _viaTimelock(address target, bytes memory data, bool wait) internal returns (uint256 eta) {
        eta = block.timestamp + tl.delay();
        vm.prank(admin);
        tl.queue(target, 0, data, eta);
        if (wait) {
            vm.warp(eta);
            vm.prank(admin);
            tl.execute(target, 0, data, eta);
        }
    }

    function test_theTimelockOwnsTheHook() public view {
        assertEq(hook.owner(), address(tl));
    }

    function test_aParamChangeWaitsOutTheDelay() public {
        FeeMath.Params memory p = hook.params();
        p.lowFee = 700;
        bytes memory data = abi.encodeCall(ParityHook.setParams, (p));
        uint256 eta = _viaTimelock(address(hook), data, false);
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.NotReady.selector);
        tl.execute(address(hook), 0, data, eta);
        vm.warp(eta);
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(ParityTimelock.NotAdmin.selector);
        tl.execute(address(hook), 0, data, eta);
        vm.prank(admin);
        tl.execute(address(hook), 0, data, eta);
        assertEq(hook.params().lowFee, 700);
        // the same call cannot run twice
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.NotQueued.selector);
        tl.execute(address(hook), 0, data, eta);
    }

    function test_theAdminCannotSkipTheTimelock() public {
        FeeMath.Params memory p = hook.params();
        vm.prank(admin);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        hook.setParams(p);
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.EtaTooSoon.selector);
        tl.queue(address(hook), 0, abi.encodeCall(ParityHook.setParams, (p)), block.timestamp + 1 hours);
    }

    function test_cancelAndExpiry() public {
        bytes memory data = abi.encodeCall(ParityHook.setDistributor, (address(1)));
        uint256 eta = _viaTimelock(address(hook), data, false);
        bytes32 id = tl.idOf(address(hook), 0, data, eta);
        vm.prank(admin);
        tl.cancel(id);
        vm.warp(eta);
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.NotQueued.selector);
        tl.execute(address(hook), 0, data, eta);
        eta = _viaTimelock(address(hook), data, false);
        vm.warp(eta + tl.GRACE() + 1);
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.Expired.selector);
        tl.execute(address(hook), 0, data, eta);
    }

    function test_delayAndAdminChangeOnlyThroughItself() public {
        vm.prank(admin);
        vm.expectRevert(ParityTimelock.NotSelf.selector);
        tl.setDelay(30 hours);
        _viaTimelock(address(tl), abi.encodeCall(ParityTimelock.setDelay, (30 hours)), true);
        assertEq(tl.delay(), 30 hours);
        bytes memory tooShort = abi.encodeCall(ParityTimelock.setDelay, (1 hours));
        uint256 eta = _viaTimelock(address(tl), tooShort, false);
        vm.warp(eta);
        vm.prank(admin);
        vm.expectRevert(); // CallFailed(BadDelay)
        tl.execute(address(tl), 0, tooShort, eta);
        address next = makeAddr("next admin");
        _viaTimelock(address(tl), abi.encodeCall(ParityTimelock.setPendingAdmin, (next)), true);
        assertEq(tl.admin(), admin);
        vm.prank(next);
        tl.acceptAdmin();
        assertEq(tl.admin(), next);
    }

    function test_guardianActsAtOnceWithoutTheTimelock() public {
        _setPrice(130e8);
        _openPool();
        vm.prank(guardian);
        hook.pause(true);
        assertTrue(hook.paused());
        vm.prank(guardian);
        hook.pause(false);
        // but cannot change what only the owner can
        FeeMath.Params memory p = hook.params();
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        hook.setParams(p);
        // the timelock replaces a guardian
        _viaTimelock(address(hook), abi.encodeCall(ParityAuth.setGuardian, (address(0xBEEF))), true);
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotGuardian.selector);
        hook.pause(true);
    }

    function test_constructorBounds() public {
        vm.expectRevert(ParityTimelock.BadDelay.selector);
        new ParityTimelock(admin, 1 hours);
        vm.expectRevert(ParityTimelock.BadDelay.selector);
        new ParityTimelock(admin, 31 days);
        vm.expectRevert(ParityTimelock.ZeroAddress.selector);
        new ParityTimelock(address(0), 2 days);
    }
}
