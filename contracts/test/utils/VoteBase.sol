// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase} from "./HookBase.sol";
import {ParityLock} from "../../src/vote/ParityLock.sol";
import {ParityVoter, IPoolsView} from "../../src/vote/ParityVoter.sol";
import {FeeDistributor} from "../../src/vote/FeeDistributor.sol";
import {Bribes} from "../../src/vote/Bribes.sol";
import {MockFixedToken} from "../mocks/Mocks.sol";

/// @notice The hook and pool of HookBase, plus the lock, votes, fee distributor and bribes, wired as the deploy
///         script wires them, with a fixed-supply stand-in for the Parity token.
abstract contract VoteBase is HookBase {
    ParityLock lock;
    ParityVoter voter;
    FeeDistributor dist;
    Bribes bribes;
    MockFixedToken par;
    address setter = makeAddr("setter");
    uint256 constant WEEK = 1 weeks;

    function _deployVotes() internal {
        _deployCore();
        lock = new ParityLock(setter);
        voter = new ParityVoter(lock, IPoolsView(address(hook)));
        dist = new FeeDistributor(address(hook), voter);
        bribes = new Bribes(voter);
        vm.prank(timelock);
        hook.setDistributor(address(dist));
        par = new MockFixedToken(address(this), 1_000_000_000e18);
        vm.prank(setter);
        lock.setToken(address(par));
        for (uint256 i; i < 2; i++) {
            address who = i == 0 ? alice : bob;
            par.transfer(who, 10_000_000e18);
            vm.prank(who);
            par.approve(address(lock), type(uint256).max);
        }
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
    }

    function _epoch() internal view returns (uint256) {
        return block.timestamp / WEEK;
    }

    function _one(bytes32 id) internal pure returns (bytes32[] memory a) {
        a = new bytes32[](1);
        a[0] = id;
    }
}
