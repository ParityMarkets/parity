// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {ParityLockerPot} from "../src/token/ParityLockerPot.sol";
import {ParitySplitter} from "../src/token/ParitySplitter.sol";
import {ParityLock} from "../src/vote/ParityLock.sol";
import {ILaunchFactory, ILaunchFeeEscrow} from "../src/token/ILaunch.sol";
import {MockEscrow, MockCurve, MockFactory} from "./mocks/LaunchMocks.sol";
import {MockFixedToken} from "./mocks/Mocks.sol";

/// @notice Tries to claim twice by calling claim again while its ETH arrives.
contract Reclaimer {
    ParityLockerPot pot;
    ParityLock lock;

    constructor(ParityLockerPot p, ParityLock l) {
        pot = p;
        lock = l;
    }

    function lockUp(MockFixedToken t, uint256 amount) external {
        t.approve(address(lock), amount);
        lock.createLock(amount, 52);
    }

    function claim() external {
        pot.claim(0, type(uint256).max);
    }

    receive() external payable {
        pot.claim(0, type(uint256).max);
    }
}

abstract contract PotBase is Test {
    uint256 constant WEEK = 1 weeks;
    uint256 constant SUPPLY = 1_000_000e18;

    MockEscrow escrow;
    MockFactory factory;
    ParityLock lock;
    ParityLockerPot pot;
    ParitySplitter splitter;
    MockFixedToken token;
    MockCurve curve;
    address bot = makeAddr("bot");
    address dev = makeAddr("dev");
    address payable payee = payable(makeAddr("payee"));
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");

    function _deploy() internal {
        // part way into an epoch: the pot's first epoch starts before any lock exists
        vm.warp(1_800_000_000);
        escrow = new MockEscrow();
        factory = new MockFactory(escrow, address(0), address(0));
        lock = new ParityLock(bot);
        uint64 n = vm.getNonce(address(this));
        pot = new ParityLockerPot(bot, ILaunchFactory(address(factory)), vm.computeCreateAddress(address(this), n + 1), dev, lock, 1000, 2000);
        splitter = new ParitySplitter(payee, payable(address(pot)), ILaunchFeeEscrow(address(escrow)), 9000, 1000);
        token = new MockFixedToken(address(this), SUPPLY);
        curve = new MockCurve(token, escrow, address(splitter));
        token.transfer(address(curve), SUPPLY / 4);
        _launch(dev, address(splitter), 300, false, address(0));
        vm.startPrank(bot);
        lock.setToken(address(token));
        pot.setToken(address(token));
        vm.stopPrank();
        address[3] memory who = [alice, bob, carol];
        for (uint256 i; i < 3; i++) {
            token.transfer(who[i], SUPPLY / 8);
            vm.prank(who[i]);
            token.approve(address(lock), type(uint256).max);
        }
    }

    function _launch(address deployer, address recipient, uint16 fee, bool buyback, address pair) internal {
        ILaunchFactory.Launch memory l;
        l.exists = true;
        l.token = address(token);
        l.curve = address(curve);
        l.deployer = deployer;
        l.creatorFeeRecipient = recipient;
        l.creatorTaxBps = fee;
        l.buybackEnabled = buyback;
        l.pairToken = pair;
        l.phase = ILaunchFactory.Phase.Curve;
        factory.set(address(token), l);
    }

    function _lock(address who, uint256 amount, uint256 weeks_) internal {
        vm.prank(who);
        lock.createLock(amount, weeks_);
    }

    function _epoch() internal view returns (uint256) {
        return vm.getBlockTimestamp() / WEEK;
    }

    /// @dev to the start of the epoch `k` epochs from now
    function _next(uint256 k) internal {
        vm.warp((vm.getBlockTimestamp() / WEEK + k) * WEEK);
    }

    function _claim(address who) internal returns (uint256 eth) {
        uint256 b = who.balance;
        vm.prank(who);
        pot.claim(0, type(uint256).max);
        eth = who.balance - b;
    }
}

contract ParityLockerPotTest is PotBase {
    function setUp() public {
        _deploy();
    }

    // ---------- wiring and the token ----------

    function test_wiringAndParams() public view {
        assertEq(pot.splitter(), address(splitter));
        assertEq(splitter.pot(), address(pot));
        assertEq(address(pot.lock()), address(lock));
        assertEq(pot.weeklyRateBps(), 1000);
        assertEq(pot.targetShareBps(), 2000);
        assertEq(pot.nextEpoch(), pot.firstEpoch());
    }

    function test_constructorRefusesBadParams() public {
        vm.expectRevert(ParityLockerPot.BadParams.selector);
        new ParityLockerPot(bot, ILaunchFactory(address(factory)), address(splitter), dev, lock, 0, 2000);
        vm.expectRevert(ParityLockerPot.BadParams.selector);
        new ParityLockerPot(bot, ILaunchFactory(address(factory)), address(splitter), dev, lock, 1000, 10_001);
        vm.expectRevert(ParityLockerPot.ZeroAddress.selector);
        new ParityLockerPot(bot, ILaunchFactory(address(factory)), address(splitter), dev, ParityLock(address(0)), 1000, 2000);
    }

    function test_setTokenChecksEveryLaunchSettingAndTheLock() public {
        ParityLock lock2 = new ParityLock(bot);
        uint64 n = vm.getNonce(address(this));
        ParityLockerPot p = new ParityLockerPot(bot, ILaunchFactory(address(factory)), vm.computeCreateAddress(address(this), n + 1), dev, lock2, 1000, 2000);
        ParitySplitter s = new ParitySplitter(payee, payable(address(p)), ILaunchFeeEscrow(address(escrow)), 9000, 1000);
        vm.prank(bot);
        vm.expectRevert(ParityLockerPot.WrongLockToken.selector);
        p.setToken(address(token));
        vm.prank(bot);
        lock2.setToken(address(token));
        _launch(makeAddr("other"), address(s), 300, false, address(0));
        vm.prank(bot);
        vm.expectRevert(abi.encodeWithSelector(ParityLockerPot.WrongDeployer.selector, makeAddr("other")));
        p.setToken(address(token));
        _launch(dev, address(splitter), 300, false, address(0));
        vm.prank(bot);
        vm.expectRevert(abi.encodeWithSelector(ParityLockerPot.WrongRecipient.selector, address(splitter)));
        p.setToken(address(token));
        _launch(dev, address(s), 200, false, address(0));
        vm.prank(bot);
        vm.expectRevert(abi.encodeWithSelector(ParityLockerPot.WrongTax.selector, uint16(200)));
        p.setToken(address(token));
        _launch(dev, address(s), 300, true, address(0));
        vm.prank(bot);
        vm.expectRevert(ParityLockerPot.BuybackOn.selector);
        p.setToken(address(token));
        _launch(dev, address(s), 300, false, address(0xBEEF));
        vm.prank(bot);
        vm.expectRevert(ParityLockerPot.NotEthPaired.selector);
        p.setToken(address(token));
        _launch(dev, address(s), 300, false, address(0));
        vm.expectRevert(ParityLockerPot.NotSetter.selector);
        p.setToken(address(token));
        vm.prank(bot);
        p.setToken(address(token));
        vm.prank(bot);
        vm.expectRevert(ParityLockerPot.AlreadySet.selector);
        p.setToken(address(token));
    }

    function test_releaseWaitsForTheTokenAndForAnEndedEpoch() public {
        vm.expectRevert(ParityLockerPot.NothingToRelease.selector);
        pot.release();
        ParityLockerPot p = new ParityLockerPot(bot, ILaunchFactory(address(factory)), address(splitter), dev, lock, 1000, 2000);
        _next(1);
        vm.expectRevert(ParityLockerPot.NotSet.selector);
        p.release();
    }

    // ---------- release scaling ----------

    function _releaseAt(uint256 lockedAmount) internal returns (uint256 released) {
        if (lockedAmount > 0) _lock(alice, lockedAmount, 52);
        vm.deal(address(pot), 100 ether);
        _next(2);
        pot.release();
        (, released,) = pot.lastRelease();
    }

    function test_noLockersReleasesNothing() public {
        assertEq(_releaseAt(0), 0);
        assertEq(pot.potBalance(), 100 ether, "everything stays in the pot");
        assertEq(pot.owedEth(), 0);
    }

    function test_smallParticipationReleasesAScaledPart() public {
        // 2% locked against a 20% target: a tenth of the 10% weekly rate
        assertEq(_releaseAt(SUPPLY / 50), 1 ether);
        assertEq(pot.potBalance(), 99 ether);
    }

    function test_exactlyTargetReleasesTheFullRate() public {
        token.transfer(alice, SUPPLY / 4);
        assertEq(_releaseAt(SUPPLY / 5), 10 ether);
    }

    function test_aboveTargetIsCappedAtTheFullRate() public {
        token.transfer(alice, SUPPLY / 4);
        assertEq(_releaseAt(SUPPLY / 3), 10 ether);
    }

    function test_aSingleEarlyLockerGetsOnlyTheScaledAmount() public {
        // 1% of the supply locked: 10% * (1% / 20%) = 0.5% of the pot a week
        _lock(alice, SUPPLY / 100, 52);
        vm.deal(address(pot), 100 ether);
        _next(2);
        pot.release();
        uint256 got = _claim(alice);
        assertEq(got, 0.5 ether, "only the scaled part, not the pot");
        assertEq(address(pot).balance, 99.5 ether);
        // a second week releases 0.5% of what is left, and the rest keeps waiting for later lockers
        _next(1);
        pot.release();
        assertEq(_claim(alice), (99.5 ether * 1000 * (SUPPLY / 100)) / (SUPPLY * 2000));
        assertGt(address(pot).balance, 99 ether);
    }

    function test_theLockedShareIsTheShareLockedThroughTheEpoch() public {
        _lock(alice, SUPPLY / 50, 52);
        vm.deal(address(pot), 100 ether);
        _next(1);
        // bob locks a lot during the epoch: the release still uses what was locked at its start
        token.transfer(bob, SUPPLY / 4);
        _lock(bob, SUPPLY / 4, 52);
        _next(1);
        pot.release();
        (, uint256 released,) = pot.lastRelease();
        assertEq(released, 1 ether);
    }

    // ---------- shares, timing and gaming ----------

    function test_aLateLockRightBeforeTheReleaseGainsNothing() public {
        _lock(alice, 10_000e18, 52);
        vm.deal(address(pot), 100 ether);
        _next(1);
        uint256 e = _epoch();
        // one second before the epoch ends, bob locks far more
        vm.warp((e + 1) * WEEK - 1);
        _lock(bob, 100_000e18, 52);
        vm.warp((e + 1) * WEEK);
        pot.release();
        (uint256 eB,) = pot.claimable(bob, e, e + 1);
        assertEq(eB, 0, "bob was not locked in that epoch");
        (uint256 eA,) = pot.claimable(alice, e, e + 1);
        (, uint256 rel,) = pot.lastRelease();
        assertGt(rel, 0);
        assertApproxEqAbs(eA, rel, 1);
    }

    function test_aLockAfterTheEpochEndsButBeforeTheReleaseGainsNothing() public {
        _lock(alice, 10_000e18, 52);
        vm.deal(address(pot), 100 ether);
        _next(2);
        uint256 ended = _epoch() - 1;
        _lock(bob, 100_000e18, 52);
        pot.release();
        (uint256 eB,) = pot.claimable(bob, 0, type(uint256).max);
        assertEq(eB, 0);
        assertEq(_claim(bob), 0);
        (uint256 eA,) = pot.claimable(alice, ended, ended + 1);
        assertGt(eA, 0);
    }

    function test_aTopUpRightBeforeTheReleaseGainsNothingForThatEpoch() public {
        _lock(alice, 10_000e18, 52);
        _lock(bob, 10_000e18, 52);
        vm.deal(address(pot), 100 ether);
        _next(1);
        uint256 e = _epoch();
        vm.warp((e + 1) * WEEK - 1);
        vm.prank(bob);
        lock.increaseAmount(90_000e18);
        vm.prank(bob);
        lock.extend(52);
        vm.warp((e + 1) * WEEK);
        pot.release();
        (uint256 eA,) = pot.claimable(alice, e, e + 1);
        (uint256 eB,) = pot.claimable(bob, e, e + 1);
        assertGt(eA, 0);
        assertEq(eA, eB, "the top-up and extension count from the next epoch only");
        // the epoch after it does count them
        _next(1);
        pot.release();
        (eA,) = pot.claimable(alice, e + 1, e + 2);
        (eB,) = pot.claimable(bob, e + 1, e + 2);
        assertGt(eB, eA * 9);
    }

    function test_aLongerLockEarnsABiggerShare() public {
        _lock(alice, 10_000e18, 52);
        _lock(bob, 10_000e18, 4);
        vm.deal(address(pot), 100 ether);
        _next(1);
        uint256 e = _epoch();
        _next(1);
        pot.release();
        (uint256 eA,) = pot.claimable(alice, e, e + 1);
        (uint256 eB,) = pot.claimable(bob, e, e + 1);
        (, uint64 endA) = lock.locks(alice);
        (, uint64 endB) = lock.locks(bob);
        assertGt(eA, eB);
        // shares follow the time left at the epoch's start
        assertApproxEqRel(eA * (endB - e * WEEK), eB * (endA - e * WEEK), 1e12);
    }

    function test_moreTokensEarnABiggerShare() public {
        _lock(alice, 30_000e18, 26);
        _lock(bob, 10_000e18, 26);
        vm.deal(address(pot), 100 ether);
        _next(2);
        pot.release();
        uint256 a = _claim(alice);
        uint256 b = _claim(bob);
        assertApproxEqAbs(a, 3 * b, 3);
    }

    function test_multiEpochClaimsInOneCallAndNeverExpire() public {
        _lock(alice, 30_000e18, 52);
        _lock(bob, 10_000e18, 52);
        uint256 total;
        for (uint256 i; i < 6; i++) {
            vm.deal(address(pot), address(pot).balance + 10 ether);
            _next(1);
            if (i > 0) pot.release();
        }
        (uint256 owedA,) = pot.claimableAll(alice);
        assertGt(owedA, 0);
        // thirty weeks later the rewards are all still there
        vm.warp(vm.getBlockTimestamp() + 30 * WEEK);
        (uint256 later,) = pot.claimableAll(alice);
        assertEq(later, owedA);
        total = _claim(alice);
        assertEq(total, owedA);
        assertEq(_claim(alice), 0, "claimed once");
        (uint256 left,) = pot.claimableAll(alice);
        assertEq(left, 0);
        assertGt(_claim(bob), 0);
    }

    function test_claimingAPartOfTheRangeLeavesTheRest() public {
        _lock(alice, 30_000e18, 52);
        vm.deal(address(pot), 10 ether);
        _next(4);
        pot.release();
        uint256 first = pot.firstEpoch();
        (uint256 all,) = pot.claimableAll(alice);
        vm.prank(alice);
        (uint256 part,) = pot.claim(first, first + 2);
        (uint256 rest,) = pot.claimableAll(alice);
        assertEq(part + rest, all);
    }

    function test_aWithdrawnLockStillClaimsItsPastEpochs() public {
        _lock(alice, 10_000e18, 2);
        vm.deal(address(pot), 10 ether);
        (, uint64 end) = lock.locks(alice);
        vm.warp(end);
        vm.prank(alice);
        lock.withdraw();
        _next(1);
        pot.release();
        assertGt(_claim(alice), 0);
    }

    function test_releaseCatchesUpOnMissedEpochsInOrder() public {
        _lock(alice, SUPPLY / 10, 52);
        vm.deal(address(pot), 100 ether);
        _next(5);
        uint256 n = pot.release();
        assertEq(n, 5);
        assertEq(pot.nextEpoch(), pot.firstEpoch() + 5);
        assertEq(pot.nextEpoch(), _epoch());
        assertEq(pot.releasable(), 0);
        vm.expectRevert(ParityLockerPot.NothingToRelease.selector);
        pot.release();
    }

    function test_roundingDustStaysInThePot() public {
        _lock(alice, 1e18 + 1, 52);
        _lock(bob, 1e18 + 3, 27);
        _lock(carol, 7e18 + 7, 9);
        vm.deal(address(pot), 1 ether + 7);
        _next(2);
        pot.release();
        uint256 paid = _claim(alice) + _claim(bob) + _claim(carol);
        assertLe(paid, pot.totalReleasedEth());
        assertEq(address(pot).balance, 1 ether + 7 - paid);
        assertGe(address(pot).balance, pot.owedEth());
    }

    function test_aReenteringClaimerCannotClaimTwice() public {
        Reclaimer r = new Reclaimer(pot, lock);
        token.transfer(address(r), 10_000e18);
        r.lockUp(token, 10_000e18);
        vm.deal(address(pot), 10 ether);
        _next(2);
        pot.release();
        vm.expectRevert(ParityLockerPot.PayFailed.selector);
        r.claim();
        (uint256 still,) = pot.claimableAll(address(r));
        assertGt(still, 0);
    }

    // ---------- tokens that reach the pot ----------

    function test_parityTokensAreSharedOutNotBurned() public {
        token.transfer(alice, SUPPLY / 8);
        _lock(alice, SUPPLY / 5, 52);
        token.transfer(address(splitter), 1_000e18);
        splitter.claimToken();
        assertEq(token.balanceOf(address(pot)), 1_000e18);
        assertEq(pot.potTokens(), 1_000e18);
        _next(2);
        pot.release();
        uint256 supply = token.totalSupply();
        uint256 before = token.balanceOf(alice);
        vm.prank(alice);
        (, uint256 toks) = pot.claim(0, type(uint256).max);
        assertEq(token.balanceOf(alice) - before, toks);
        assertEq(toks, 100e18, "the same weekly rate as the ETH");
        assertEq(token.totalSupply(), supply, "nothing burned");
    }

    // ---------- end to end ----------

    function test_splitterNinetyTenIntoThePotAndOutToLockers() public {
        _lock(alice, SUPPLY / 10, 52);
        _lock(bob, SUPPLY / 10, 26);
        for (uint256 i; i < 5; i++) {
            vm.deal(address(this), 0.02 ether);
            curve.buy{value: 0.02 ether}(0.02 ether, 0, address(this));
        }
        splitter.sweep();
        uint256 fees = (0.1 ether * 300) / 10_000;
        assertEq(payee.balance, (fees * 9000) / 10_000);
        assertEq(address(pot).balance, fees - (fees * 9000) / 10_000);
        uint256 inPot = address(pot).balance;
        _next(2);
        pot.release();
        // the pot's first epoch started before the locks, so it pays nothing; the next one has 20% locked, the
        // target, and pays the full 10% of the pot
        uint256 expected = inPot / 10;
        assertEq(pot.totalReleasedEth(), expected);
        uint256 paid = _claim(alice) + _claim(bob);
        assertLe(paid, expected);
        assertGe(paid, expected - 4);
        (uint256 inPotNow,,,,,,) = pot.stats();
        assertEq(inPotNow, inPot - expected);
    }

    function test_viewsForTheSite() public {
        _lock(alice, SUPPLY / 10, 52);
        vm.deal(address(pot), 10 ether);
        (uint256 inPot, uint256 lastEpoch, uint256 lastPaid, uint256 nextAt, uint256 locked, uint256 supply, uint256 shareBps) = pot.stats();
        assertEq(inPot, 10 ether);
        assertEq(lastEpoch, 0);
        assertEq(lastPaid, 0);
        assertEq(nextAt, (pot.firstEpoch() + 1) * WEEK);
        assertEq(locked, SUPPLY / 10);
        assertEq(supply, SUPPLY);
        assertEq(shareBps, 1000);
        _next(2);
        (uint256 pe,) = pot.preview();
        assertEq(pe, 0, "the pot's first epoch started before the lock");
        pot.release();
        (inPot, lastEpoch, lastPaid, nextAt,,,) = pot.stats();
        assertEq(lastEpoch, _epoch() - 1);
        assertEq(lastPaid, 0.5 ether, "10% locked against a 20% target: 5% of the pot");
        (pe,) = pot.preview();
        assertEq(pe, 0.475 ether, "the epoch running now, from what is left");
        assertEq(nextAt, (_epoch() + 1) * WEEK);
        assertEq(inPot, 10 ether - pot.totalReleasedEth());
    }
}

// ---------- fuzz and invariants ----------

contract ParityLockerPotFuzzTest is PotBase {
    function setUp() public {
        _deploy();
    }

    function testFuzz_neverPaysMoreThanReleasedOrReceived(uint96 a, uint96 b, uint96 c, uint8 wa, uint8 wb, uint8 wc, uint96 eth, uint8 epochs) public {
        address[3] memory who = [alice, bob, carol];
        uint96[3] memory amt = [a, b, c];
        uint8[3] memory wk = [wa, wb, wc];
        for (uint256 i; i < 3; i++) {
            uint256 x = bound(amt[i], 0, SUPPLY / 8);
            if (x == 0) continue;
            _lock(who[i], x, bound(wk[i], 1, 52));
        }
        uint256 funded = bound(eth, 0, 1_000_000 ether);
        vm.deal(address(pot), funded);
        _next(bound(epochs, 1, 60));
        pot.release();
        assertLe(pot.totalReleasedEth(), funded);
        uint256 paid;
        for (uint256 i; i < 3; i++) paid += _claim(who[i]);
        assertLe(paid, pot.totalReleasedEth());
        assertEq(address(pot).balance, funded - paid);
        assertGe(address(pot).balance, pot.owedEth());
    }

    function testFuzz_releaseFollowsTheFormula(uint96 lockedAmt, uint96 eth) public {
        uint256 x = bound(lockedAmt, 1, SUPPLY / 8);
        uint256 funded = bound(eth, 0, 1_000_000 ether);
        _lock(alice, x, 52);
        vm.deal(address(pot), funded);
        _next(2);
        pot.release();
        (uint256 first,,,,) = pot.releases(pot.firstEpoch());
        assertEq(first, 0, "the lock came after the first epoch started");
        (uint256 rel,,, uint256 locked,) = pot.releases(_epoch() - 1);
        assertEq(locked, x);
        uint256 want = (funded * 1000) / 10_000;
        if (x * 10_000 < SUPPLY * 2000) want = (funded * 1000 * x) / (SUPPLY * 2000);
        assertEq(rel, want);
    }
}

/// @notice Random locks, top-ups, extensions, withdrawals, income, time, releases and claims.
contract PotHandler is Test {
    ParityLockerPot pot;
    ParityLock lock;
    MockFixedToken token;
    address[4] public actors;
    uint256 public funded;
    uint256 public paid;

    constructor(ParityLockerPot p, ParityLock l, MockFixedToken t, address[4] memory a) {
        pot = p;
        lock = l;
        token = t;
        actors = a;
    }

    function _who(uint256 i) internal view returns (address) {
        return actors[i % 4];
    }

    function createLock(uint256 i, uint256 amount, uint256 weeks_) external {
        address w = _who(i);
        (uint128 have,) = lock.locks(w);
        if (have != 0) return;
        amount = bound(amount, 1, token.balanceOf(w) / 4 + 1);
        if (token.balanceOf(w) < amount) return;
        vm.prank(w);
        lock.createLock(amount, bound(weeks_, 1, 52));
    }

    function increase(uint256 i, uint256 amount) external {
        address w = _who(i);
        (uint128 have, uint64 end) = lock.locks(w);
        if (have == 0 || end <= vm.getBlockTimestamp()) return;
        amount = bound(amount, 1, token.balanceOf(w) / 4 + 1);
        if (token.balanceOf(w) < amount) return;
        vm.prank(w);
        lock.increaseAmount(amount);
    }

    function extend(uint256 i, uint256 weeks_) external {
        address w = _who(i);
        (uint128 have, uint64 end) = lock.locks(w);
        if (have == 0 || end <= vm.getBlockTimestamp()) return;
        uint256 newEnd = lock.endFor(bound(weeks_, 1, 52));
        if (newEnd <= end) return;
        vm.prank(w);
        lock.extend(bound(weeks_, 1, 52));
    }

    function withdraw(uint256 i) external {
        address w = _who(i);
        (uint128 have, uint64 end) = lock.locks(w);
        if (have == 0 || end > vm.getBlockTimestamp()) return;
        vm.prank(w);
        lock.withdraw();
    }

    function fund(uint256 amount) external {
        amount = bound(amount, 0, 100 ether);
        vm.deal(address(this), amount);
        (bool ok,) = address(pot).call{value: amount}("");
        require(ok);
        funded += amount;
    }

    function wait(uint256 secs) external {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 3 weeks));
    }

    function release() external {
        if (pot.releasable() == 0) return;
        pot.release();
    }

    function claim(uint256 i) external {
        address w = _who(i);
        uint256 b = w.balance;
        vm.prank(w);
        pot.claim(0, type(uint256).max);
        paid += w.balance - b;
    }
}

contract ParityLockerPotInvariantTest is PotBase {
    PotHandler handler;
    address dave = makeAddr("dave");

    function setUp() public {
        _deploy();
        token.transfer(dave, SUPPLY / 8);
        vm.prank(dave);
        token.approve(address(lock), type(uint256).max);
        handler = new PotHandler(pot, lock, token, [alice, bob, carol, dave]);
        targetContract(address(handler));
    }

    function invariant_neverPaysMoreThanItReceived() public view {
        assertLe(pot.totalClaimedEth(), pot.totalReleasedEth());
        assertLe(pot.totalReleasedEth(), handler.funded());
        assertEq(handler.paid(), pot.totalClaimedEth());
        assertEq(address(pot).balance, handler.funded() - handler.paid());
        assertGe(address(pot).balance, pot.owedEth());
        assertEq(pot.owedEth(), pot.totalReleasedEth() - pot.totalClaimedEth());
    }

    /// @dev the holders' weights at every written epoch start add up to exactly the lock's total for it
    function invariant_weightsAddUpToTheTotal() public view {
        uint256 last = lock.checkpointedTo() / WEEK;
        uint256 from = last > 8 ? last - 8 : 0;
        for (uint256 e = from; e <= last; e++) {
            uint256 sum;
            for (uint256 i; i < 4; i++) sum += lock.weightAtEpochStart(handler.actors(i), e);
            assertEq(sum, lock.totalWeightAtEpochStart(e));
        }
    }
}
