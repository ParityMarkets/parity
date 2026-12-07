// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {OracleLib} from "../src/libraries/OracleLib.sol";
import {MockFeed} from "./mocks/Mocks.sol";

contract OracleHarness {
    function read(address f) external view returns (OracleLib.Reading memory) {
        return OracleLib.read(f);
    }

    function seq(address f, uint256 g) external view returns (bool) {
        return OracleLib.sequencerUp(f, g);
    }

    function px(uint256 a0, uint8 f0, uint8 d0, uint256 a1, uint8 f1, uint8 d1) external pure returns (uint256) {
        return OracleLib.priceX96(a0, f0, d0, a1, f1, d1);
    }

    function gap(uint256 p, uint256 r) external pure returns (uint256) {
        return OracleLib.gapPips(p, r);
    }
}

contract RevertingFeed {
    function latestRoundData() external pure returns (uint80, int256, uint256, uint256, uint80) {
        revert("no");
    }
}

contract OracleLibTest is Test {
    OracleHarness h;
    MockFeed feed;

    function setUp() public {
        vm.warp(1_800_000_000);
        h = new OracleHarness();
        feed = new MockFeed(8, 130e8, "NVDA / USD");
    }

    function test_readsAGoodAnswer() public view {
        OracleLib.Reading memory r = h.read(address(feed));
        assertTrue(r.ok);
        assertEq(r.answer, 130e8);
        assertEq(r.updatedAt, block.timestamp);
    }

    function test_badAnswersAreNotOk() public {
        feed.set(0, block.timestamp);
        assertFalse(h.read(address(feed)).ok);
        feed.set(-1, block.timestamp);
        assertFalse(h.read(address(feed)).ok);
        feed.set(130e8, block.timestamp + 1);
        assertFalse(h.read(address(feed)).ok, "from the future");
        feed.set(130e8, 0);
        assertFalse(h.read(address(feed)).ok);
        assertFalse(h.read(address(new RevertingFeed())).ok);
        assertFalse(h.read(address(0)).ok);
        assertFalse(h.read(address(0xdead)).ok, "no code");
    }

    function test_sequencer() public {
        assertTrue(h.seq(address(0), 3600), "none configured");
        MockFeed s = new MockFeed(0, 0, "seq");
        s.set(0, block.timestamp); // MockFeed reports startedAt = updatedAt
        assertFalse(h.seq(address(s), 3600), "just came up");
        vm.warp(block.timestamp + 3601);
        assertTrue(h.seq(address(s), 3600));
        s.set(1, block.timestamp - 10_000);
        assertFalse(h.seq(address(s), 3600), "down");
        assertFalse(h.seq(address(new RevertingFeed()), 3600));
    }

    function test_priceX96() public view {
        // USDG (6 decimals) as token0, NVDA (18) as token1, NVDA = $130, USDG = $1:
        // raw price = NVDA raw per USDG raw = (1 / 130) * 1e18 / 1e6
        uint256 p = h.px(1e8, 8, 6, 130e8, 8, 18);
        assertApproxEqRel(p, (uint256(1e12) * 2 ** 96) / 130, uint256(1e9));
        // NVDA as token0: USDG raw per NVDA raw = 130 * 1e6 / 1e18
        uint256 q = h.px(130e8, 8, 18, 1e8, 8, 6);
        assertApproxEqRel(q, (uint256(130) * 2 ** 96) / 1e12, uint256(1e9));
    }

    function test_gap() public view {
        assertEq(h.gap(101, 100), 10_000);
        assertEq(h.gap(99, 100), 10_000);
        assertEq(h.gap(100, 100), 0);
        assertEq(h.gap(300, 100), 1e6);
        assertEq(h.gap(1, 0), 1e6);
    }

    function testFuzz_gapSymmetricAndBounded(uint128 p, uint128 r) public view {
        vm.assume(r > 0);
        uint256 g = h.gap(p, r);
        assertLe(g, 1e6);
        if (p == r) assertEq(g, 0);
    }
}
