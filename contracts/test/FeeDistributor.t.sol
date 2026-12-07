// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {VoteBase} from "./utils/VoteBase.sol";
import {FeeDistributor} from "../src/vote/FeeDistributor.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";

contract FeeDistributorTest is VoteBase {
    function setUp() public {
        _deployVotes();
    }

    function _ids() internal view returns (PoolId[] memory x) {
        x = new PoolId[](1);
        x[0] = id;
    }

    function _w(uint256 a) internal pure returns (uint256[] memory x) {
        x = new uint256[](1);
        x[0] = a;
    }

    function _tokens() internal view returns (address[] memory t) {
        t = new address[](2);
        t[0] = address(usdg);
        t[1] = address(nvda);
    }

    function test_realSwapFeesReachVotersProRata() public {
        vm.prank(alice);
        lock.createLock(3_000e18, 52);
        vm.prank(bob);
        lock.createLock(1_000e18, 52);
        vm.prank(alice);
        voter.vote(_ids(), _w(1));
        vm.prank(bob);
        voter.vote(_ids(), _w(1));
        uint256 e = _epoch();
        // trading in this epoch pays the voter share into the distributor
        _buyAs(10_000e6);
        _sellAs(70e18);
        uint256 feeN = dist.fees(e, id, address(nvda));
        uint256 feeU = dist.fees(e, id, address(usdg));
        assertGt(feeN, 0);
        assertGt(feeU, 0);
        vm.prank(alice);
        vm.expectRevert(FeeDistributor.EpochNotOver.selector);
        dist.claim(e, id, _tokens());
        vm.warp((e + 1) * WEEK + 1);
        uint256 a0 = nvda.balanceOf(alice);
        vm.prank(alice);
        dist.claim(e, id, _tokens());
        vm.prank(bob);
        dist.claim(e, id, _tokens());
        uint256 aliceGot = nvda.balanceOf(alice) - a0;
        uint256 total = voter.totalVotes(e, id);
        assertEq(aliceGot, (feeN * voter.votes(e, id, alice)) / total);
        // a second claim pays nothing
        vm.prank(alice);
        uint256[] memory again = dist.claim(e, id, _tokens());
        assertEq(again[0] + again[1], 0);
        // what is left is only rounding dust
        assertLe(nvda.balanceOf(address(dist)), 2);
    }

    function _buyAs(uint256 amt) internal {
        usdg.mint(makeAddr("trader1"), amt);
        vm.prank(makeAddr("trader1"));
        usdg.approve(address(swapRouter), type(uint256).max);
        _buy(makeAddr("trader1"), amt);
    }

    function _sellAs(uint256 amt) internal {
        nvda.mint(makeAddr("trader2"), amt);
        vm.prank(makeAddr("trader2"));
        nvda.approve(address(swapRouter), type(uint256).max);
        _sell(makeAddr("trader2"), amt);
    }

    function test_unvotedFeesRollForward() public {
        uint256 e = _epoch();
        _buyAs(10_000e6);
        uint256 f = dist.fees(e, id, address(nvda));
        assertGt(f, 0);
        vm.warp((e + 1) * WEEK + 1);
        dist.rollover(e, id, address(nvda));
        assertEq(dist.fees(e, id, address(nvda)), 0);
        assertEq(dist.fees(e + 1, id, address(nvda)), f);
    }

    function test_onlyTheHookCredits() public {
        vm.expectRevert(FeeDistributor.NotHook.selector);
        dist.notifyFee(id, Currency.wrap(address(usdg)), 1);
    }
}
