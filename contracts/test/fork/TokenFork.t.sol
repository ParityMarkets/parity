// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ForkBase} from "./ForkBase.sol";
import {ParityLockerPot} from "../../src/token/ParityLockerPot.sol";
import {ParitySplitter} from "../../src/token/ParitySplitter.sol";
import {ParityLock} from "../../src/vote/ParityLock.sol";
import {ILaunchFactory, ILaunchFeeEscrow, IParityToken} from "../../src/token/ILaunch.sol";

interface ICurveBuy {
    function buy(uint256, uint256, address) external payable returns (uint256);
}

interface IApprove {
    function approve(address, uint256) external returns (bool);
}

/// @notice The splitter and the locker pot against the real launch factory on a copy of Robinhood Chain: a token
///         launched the way the Parity token will be (from the dev wallet, fee to the splitter), real trades paying
///         the 3% fee, the sweep dividing it, and the pot paying a locker after an epoch ends.
///         The factory's address is not kept in this repository: set LAUNCH_FACTORY (the rehearsal reads it from the
///         owner's private notes). Without it these tests skip.
contract TokenForkTest is ForkBase {
    ILaunchFactory factory;
    ParityLock lock;
    ParityLockerPot pot;
    ParitySplitter splitter;
    address bot = makeAddr("bot");
    address dev = makeAddr("dev");
    address payable owner = payable(makeAddr("owner"));
    address buyer = makeAddr("buyer");

    function _setUp() internal returns (bool) {
        address f = vm.envOr("LAUNCH_FACTORY", address(0));
        if (f == address(0)) {
            vm.skip(true);
            return false;
        }
        if (!_fork()) return false;
        factory = ILaunchFactory(f);
        vm.startPrank(bot);
        lock = new ParityLock(bot);
        uint64 n = vm.getNonce(bot);
        pot = new ParityLockerPot(bot, factory, vm.computeCreateAddress(bot, n + 1), dev, lock, 1000, 2000);
        splitter = new ParitySplitter(owner, payable(address(pot)), ILaunchFeeEscrow(factory.feeEscrow()), 9000, 1000);
        vm.stopPrank();
        vm.deal(buyer, 50 ether);
        return true;
    }

    function _launch(address from, address recipient, uint16 fee) internal returns (address t) {
        ILaunchFactory.TokenParams memory p;
        p.name = "Rehearsal";
        p.symbol = "RHRSL";
        p.logo = "";
        p.description = "fork test";
        p.creatorFeeRecipient = recipient;
        p.creatorTaxBps = fee;
        p.salt = keccak256(abi.encode(from, recipient, fee, block.timestamp));
        uint256 launchFee = factory.launchFee();
        vm.deal(from, launchFee + 1 ether);
        address[] memory ex = new address[](1);
        ex[0] = from;
        vm.prank(from);
        (t,) = factory.launchToken{value: launchFee}(p, 0, address(0), ex);
    }

    function test_setTokenOnARealLaunch() public {
        if (!_setUp()) return;
        address wrong = _launch(makeAddr("someone else"), address(splitter), 300);
        vm.prank(bot);
        lock.setToken(wrong);
        vm.prank(bot);
        vm.expectRevert(abi.encodeWithSelector(ParityLockerPot.WrongDeployer.selector, makeAddr("someone else")));
        pot.setToken(wrong);
    }

    function test_realFeesSplitAndLockersArePaid() public {
        if (!_setUp()) return;
        address t = _launch(dev, address(splitter), 300);
        vm.startPrank(bot);
        lock.setToken(t);
        pot.setToken(t);
        vm.stopPrank();
        ICurveBuy curve = ICurveBuy(factory.getLaunchedToken(t).curve);
        vm.warp(block.timestamp + 60); // past the launch-second fee
        for (uint256 i; i < 6; i++) {
            vm.prank(buyer);
            curve.buy{value: 0.2 ether}(0.2 ether, 0, buyer);
        }
        uint256 before = owner.balance;
        splitter.sweep();
        uint256 toOwner = owner.balance - before;
        uint256 toPot = address(pot).balance;
        assertGt(toOwner, 0);
        assertGt(toPot, 0);
        assertApproxEqAbs(toOwner * 1000, toPot * 9000, 9000 * 3);
        // the buyer locks; the epoch after the lock starts is paid out once it ends
        uint256 held = IParityToken(t).balanceOf(buyer);
        vm.startPrank(buyer);
        IApprove(t).approve(address(lock), held);
        lock.createLock(held, 52);
        vm.stopPrank();
        vm.warp((block.timestamp / 1 weeks + 2) * 1 weeks);
        pot.release();
        uint256 owed = pot.owedEth();
        assertGt(owed, 0);
        assertLe(owed, toPot / 10);
        uint256 b = buyer.balance;
        vm.prank(buyer);
        (uint256 eth,) = pot.claim(pot.firstEpoch(), pot.nextEpoch());
        assertEq(buyer.balance - b, eth);
        assertGt(eth, 0);
        assertLe(eth, owed);
    }
}
