// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {VoteBase} from "./utils/VoteBase.sol";
import {Bribes} from "../src/vote/Bribes.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {MockToken} from "./mocks/Mocks.sol";

contract BribesTest is VoteBase {
    MockToken reward;
    address briber = makeAddr("briber");

    function setUp() public {
        _deployVotes();
        reward = new MockToken("Reward", "RWD", 18);
        reward.mint(briber, 1_000e18);
        vm.prank(briber);
        reward.approve(address(bribes), type(uint256).max);
    }

    function _vote(address who, uint256 amount) internal {
        PoolId[] memory ids = new PoolId[](1);
        ids[0] = id;
        uint256[] memory w = new uint256[](1);
        w[0] = 1;
        vm.prank(who);
        lock.createLock(amount, 52);
        vm.prank(who);
        voter.vote(ids, w);
    }

    function _t() internal view returns (address[] memory t) {
        t = new address[](1);
        t[0] = address(reward);
    }

    function test_votersShareABribe() public {
        uint256 e = _epoch();
        vm.prank(briber);
        bribes.bribe(id, address(reward), 100e18, e);
        _vote(alice, 3_000e18);
        _vote(bob, 1_000e18);
        vm.warp((e + 1) * WEEK + 1);
        vm.prank(alice);
        bribes.claim(e, id, _t());
        vm.prank(bob);
        bribes.claim(e, id, _t());
        assertApproxEqRel(reward.balanceOf(alice), 75e18, 0.001e18);
        assertApproxEqRel(reward.balanceOf(bob), 25e18, 0.001e18);
    }

    function test_aBribeForAFutureEpochWaitsForIt() public {
        uint256 e = _epoch();
        vm.prank(briber);
        bribes.bribe(id, address(reward), 10e18, e + 2);
        vm.prank(briber);
        vm.expectRevert(Bribes.BadEpoch.selector);
        bribes.bribe(id, address(reward), 10e18, e + 5);
        vm.prank(briber);
        vm.expectRevert(Bribes.BadEpoch.selector);
        bribes.bribe(id, address(reward), 10e18, e - 1);
    }

    function test_noVotesTheBriberTakesItBack() public {
        uint256 e = _epoch();
        vm.prank(briber);
        bribes.bribe(id, address(reward), 40e18, e);
        vm.prank(briber);
        vm.expectRevert(Bribes.EpochNotOver.selector);
        bribes.refund(e, id, address(reward));
        vm.warp((e + 1) * WEEK + 1);
        vm.prank(briber);
        bribes.refund(e, id, address(reward));
        assertEq(reward.balanceOf(briber), 1_000e18);
    }

    function test_onlyParityPools() public {
        vm.prank(briber);
        vm.expectRevert(Bribes.NotAParityPool.selector);
        bribes.bribe(PoolId.wrap(bytes32(uint256(7))), address(reward), 1e18, _epoch());
    }
}
