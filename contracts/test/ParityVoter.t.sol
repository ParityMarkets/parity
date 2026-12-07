// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {VoteBase} from "./utils/VoteBase.sol";
import {ParityVoter} from "../src/vote/ParityVoter.sol";
import {PoolId} from "v4-core/types/PoolId.sol";

contract ParityVoterTest is VoteBase {
    function setUp() public {
        _deployVotes();
    }

    function _ids(PoolId a) internal pure returns (PoolId[] memory x) {
        x = new PoolId[](1);
        x[0] = a;
    }

    function _w(uint256 a) internal pure returns (uint256[] memory x) {
        x = new uint256[](1);
        x[0] = a;
    }

    function test_votesCarryThePowerAtVoteTime() public {
        vm.prank(alice);
        lock.createLock(52_000e18, 52);
        uint256 e = _epoch();
        vm.prank(alice);
        voter.vote(_ids(id), _w(1));
        assertEq(voter.votes(e, id, alice), lock.powerOf(alice));
        assertEq(voter.totalVotes(e, id), lock.powerOf(alice));
    }

    function test_votingAgainReplaces() public {
        vm.prank(alice);
        lock.createLock(1_000e18, 10);
        vm.prank(alice);
        voter.vote(_ids(id), _w(1));
        uint256 e = _epoch();
        uint256 first = voter.totalVotes(e, id);
        vm.prank(alice);
        voter.vote(_ids(id), _w(5));
        assertEq(voter.totalVotes(e, id), first, "replaced, not added");
        assertEq(voter.epochTotal(e), first);
    }

    function test_aLockMustLastTheEpoch() public {
        // a 1-week lock created late in an epoch ends at that epoch's end: it can vote
        vm.prank(alice);
        lock.createLock(1_000e18, 1);
        vm.prank(alice);
        voter.vote(_ids(id), _w(1));
        // after it ends, no power
        (, uint64 end) = lock.locks(alice);
        vm.warp(end + 1);
        vm.prank(alice);
        vm.expectRevert(ParityVoter.LockEndsInEpoch.selector);
        voter.vote(_ids(id), _w(1));
    }

    function test_onlyParityPoolsAndNoPowerNoVote() public {
        vm.prank(bob);
        vm.expectRevert();
        voter.vote(_ids(id), _w(1));
        vm.prank(alice);
        lock.createLock(1_000e18, 10);
        vm.prank(alice);
        vm.expectRevert(ParityVoter.NotAParityPool.selector);
        voter.vote(_ids(PoolId.wrap(bytes32(uint256(1)))), _w(1));
    }

    function test_repeatVoteUsesLastEpochsSplit() public {
        vm.prank(alice);
        lock.createLock(1_000e18, 20);
        vm.prank(alice);
        voter.vote(_ids(id), _w(3));
        vm.warp(block.timestamp + WEEK);
        vm.prank(alice);
        voter.repeatVote();
        assertEq(voter.votes(_epoch(), id, alice), lock.powerOf(alice));
    }
}
