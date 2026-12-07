// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {FeeMath} from "../src/libraries/FeeMath.sol";

/// @notice The Solidity fee formula and parity-sdk's computeFee agree on every one of 300 generated inputs
///         (packages/sdk/scripts/gen-vectors.mjs).
contract FeeMathTest is Test {
    function test_matchesTheSdk() public view {
        string memory v = vm.readFile("test/vectors/fee.json");
        uint256[] memory session = vm.parseJsonUintArray(v, ".session");
        uint256[] memory closedSeconds = vm.parseJsonUintArray(v, ".closedSeconds");
        uint256[] memory ref = vm.parseJsonUintArray(v, ".reference");
        uint256[] memory earnings = vm.parseJsonUintArray(v, ".earnings");
        uint256[] memory fault = vm.parseJsonUintArray(v, ".fault");
        uint256[] memory gapPre = vm.parseJsonUintArray(v, ".gapPre");
        uint256[] memory gapPost = vm.parseJsonUintArray(v, ".gapPost");
        uint256[] memory toward = vm.parseJsonUintArray(v, ".toward");
        uint256[] memory crosses = vm.parseJsonUintArray(v, ".crosses");
        uint256[] memory reversal = vm.parseJsonUintArray(v, ".reversal");
        uint256[] memory sinceLaunch = vm.parseJsonUintArray(v, ".sinceLaunch");
        uint256[] memory total = vm.parseJsonUintArray(v, ".total");
        uint256[] memory lpFee = vm.parseJsonUintArray(v, ".lpFee");
        FeeMath.Params memory p = FeeMath.defaults();
        assertEq(total.length, 300);
        for (uint256 k; k < total.length; k++) {
            FeeMath.Inputs memory i = FeeMath.Inputs({
                session: uint8(session[k]),
                closedFor: closedSeconds[k],
                refFeed: ref[k] == 1,
                earnings: earnings[k] == 1,
                fault: fault[k] == 1,
                gapPre: gapPre[k],
                gapPost: gapPost[k],
                toward: toward[k] == 1,
                crosses: crosses[k] == 1,
                reversal: reversal[k],
                sinceLaunch: sinceLaunch[k],
                band: 5000
            });
            FeeMath.Out memory o = FeeMath.compute(p, i);
            assertEq(o.total, total[k], vm.toString(k));
            assertEq(o.total - FeeMath.voterPart(p, o.total), lpFee[k], vm.toString(k));
        }
    }

    function testFuzz_boundedAndMonotoneInTheGap(uint32 g1, uint32 g2, uint8 s, uint32 closed) public pure {
        FeeMath.Params memory p = FeeMath.defaults();
        uint256 a = uint256(g1) % 300_000;
        uint256 b = uint256(g2) % 300_000;
        if (a > b) (a, b) = (b, a);
        FeeMath.Inputs memory i;
        i.session = s % 5;
        i.closedFor = closed;
        i.toward = true;
        i.band = 5000;
        i.sinceLaunch = 1 days;
        i.gapPre = a;
        uint256 fa = FeeMath.compute(p, i).total;
        i.gapPre = b;
        uint256 fb = FeeMath.compute(p, i).total;
        assertLe(fa, fb, "a bigger gap never costs less");
        assertLe(fb, p.maxFee);
        assertGe(fa, p.lowFee);
    }
}
