// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {MarketClock} from "../src/MarketClock.sol";
import {ParityAuth} from "../src/governance/ParityAuth.sol";

contract MarketClockTest is Test {
    MarketClock clock;
    address owner = makeAddr("timelock");
    address guardian = makeAddr("guardian");
    address keeper = makeAddr("keeper");
    address nvda = makeAddr("nvda");

    function setUp() public {
        clock = new MarketClock(owner, guardian);
        string memory cal = vm.readFile("script/calendar.json");
        uint256[] memory d = vm.parseJsonUintArray(cal, ".days");
        uint256[] memory k = vm.parseJsonUintArray(cal, ".kinds");
        uint8[] memory kinds = new uint8[](k.length);
        for (uint256 i; i < k.length; i++) kinds[i] = uint8(k[i]);
        vm.prank(owner);
        clock.setDays(d, kinds);
        vm.prank(owner);
        clock.setKeeper(keeper);
    }

    /// @notice Every sampled second from 2026 to 2030 gives the same session, closed-since and live time as the
    ///         SDK's clock (packages/sdk/scripts/gen-vectors.mjs writes the vectors).
    function test_matchesTheSdkClock() public view {
        string memory v = vm.readFile("test/vectors/clock.json");
        uint256[] memory ts = vm.parseJsonUintArray(v, ".ts");
        uint256[] memory session = vm.parseJsonUintArray(v, ".session");
        uint256[] memory since = vm.parseJsonUintArray(v, ".closedSince");
        uint256[] memory to = vm.parseJsonUintArray(v, ".liveTo");
        uint256[] memory live = vm.parseJsonUintArray(v, ".live");
        assertGt(ts.length, 400);
        for (uint256 i; i < ts.length; i++) {
            assertEq(clock.sessionAt(ts[i]), session[i], vm.toString(ts[i]));
            assertEq(clock.closedSince(ts[i]), since[i], vm.toString(ts[i]));
            assertEq(clock.liveSecondsBetween(ts[i], to[i]), live[i], vm.toString(ts[i]));
        }
    }

    function test_knownMoments() public view {
        // Monday 7 Dec 2026, 13:17 UTC = 08:17 New York: pre-market
        assertEq(clock.sessionAt(1796649420), clock.PRE());
        // Saturday 12 Dec 2026 noon New York
        assertEq(clock.sessionAt(1797094800), clock.CLOSED());
        // Christmas Day 2026
        assertEq(clock.sessionAt(1798218000), clock.CLOSED());
        assertTrue(clock.isHalfDay(clock.daysFromCivil(2026, 12, 24)));
        assertFalse(clock.isTradingDay(clock.daysFromCivil(2026, 12, 25)));
        assertEq(clock.nyOffset(1796649420), 5 hours);
    }

    function test_emergencyClosure() public {
        uint256 day = clock.daysFromCivil(2026, 12, 9); // a Wednesday
        uint256 noon = clock.nyToUnix(day, 12 hours);
        assertEq(clock.sessionAt(noon), clock.REGULAR());
        vm.prank(guardian);
        clock.setEmergencyClosure(day, true);
        assertEq(clock.sessionAt(noon), clock.CLOSED());
        // the evening before no longer opens an overnight session for that day
        assertEq(clock.sessionAt(clock.nyToUnix(day - 1, 21 hours)), clock.CLOSED());
        vm.prank(makeAddr("x"));
        vm.expectRevert(ParityAuth.NotGuardian.selector);
        clock.setEmergencyClosure(day, false);
    }

    function test_earningsWindows() public {
        vm.warp(1_800_000_000);
        vm.prank(keeper);
        clock.addEarnings(nvda, 1_800_000_100, 1_800_086_400);
        assertFalse(clock.earningsActive(nvda, 1_800_000_050));
        assertTrue(clock.earningsActive(nvda, 1_800_000_100));
        (,, bool e) = clock.context(nvda, 1_800_000_200);
        assertTrue(e);
        vm.startPrank(keeper);
        vm.expectRevert(MarketClock.BadWindow.selector);
        clock.addEarnings(nvda, 1_800_000_100, 1_800_000_100 + 4 days);
        vm.expectRevert(MarketClock.BadWindow.selector);
        clock.addEarnings(nvda, 1_700_000_000, 1_700_000_100); // ended
        vm.stopPrank();
        vm.warp(1_800_000_200);
        vm.prank(keeper);
        vm.expectRevert(MarketClock.WindowStarted.selector);
        clock.removeEarnings(nvda, 0);
        vm.prank(makeAddr("x"));
        vm.expectRevert(MarketClock.NotKeeper.selector);
        clock.addEarnings(nvda, 1_800_100_000, 1_800_110_000);
    }

    function test_earningsWindowsArePrunedAndBounded() public {
        vm.warp(1_800_000_000);
        vm.startPrank(keeper);
        for (uint40 i; i < 8; i++) clock.addEarnings(nvda, 1_800_000_000 + i * 1000, 1_800_000_500 + i * 1000);
        vm.expectRevert(MarketClock.TooManyWindows.selector);
        clock.addEarnings(nvda, 1_800_100_000, 1_800_110_000);
        vm.warp(1_800_020_000);
        clock.addEarnings(nvda, 1_800_100_000, 1_800_110_000);
        vm.stopPrank();
        assertEq(clock.earningsWindows(nvda).length, 1);
    }

    function test_onlyOwnerSetsTheCalendar() public {
        uint256[] memory d = new uint256[](1);
        uint8[] memory k = new uint8[](1);
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        clock.setDays(d, k);
    }

    function testFuzz_liveTimeNeverExceedsWallTime(uint32 a, uint32 span) public view {
        uint256 start = 1_767_225_600 + uint256(a) % (5 * 365 days);
        uint256 end = start + uint256(span) % (20 days);
        assertLe(clock.liveSecondsBetween(start, end), end - start);
    }

    function testFuzz_sessionIsClosedIffClosedSinceIsSet(uint32 a) public view {
        uint256 t = 1_767_225_600 + uint256(a) % (5 * 365 days);
        bool closed = clock.sessionAt(t) == clock.CLOSED();
        uint256 since = clock.closedSince(t);
        assertEq(closed, since != 0);
        if (closed) assertLe(since, t);
    }
}
