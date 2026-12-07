// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @title FeeMath
/// @notice The fee formula of docs/specs/fee.md, as pure arithmetic. ParityHook gathers the inputs; this library turns
///         them into a fee. packages/sdk/src/fee.ts is the same function in TypeScript, and test/FeeMath.t.sol runs
///         both on the same 300 inputs. Rates are in pips (1e6 = 100%).
library FeeMath {
    uint256 internal constant PIPS = 1e6;

    uint8 internal constant CLOSED = 0;
    uint8 internal constant OVERNIGHT = 1;
    uint8 internal constant PRE = 2;
    uint8 internal constant REGULAR = 3;
    uint8 internal constant AFTER = 4;

    struct Params {
        uint32 lowFee;
        uint32 capturePips;
        uint32 guardPre;
        uint32 guardAfter;
        uint32 guardOvernight;
        uint32 guardClosedStart;
        uint32 guardClosedPerHour;
        uint32 guardClosedMax;
        uint32 guardWithReference;
        uint32 guardEarnings;
        uint32 maxFee;
        uint32 faultFee;
        uint32 maxGapPips;
        uint32 voterShareBps;
        uint32 launchFeeStart;
        uint32 launchWindow;
        uint32 launchSteps;
        uint32 initGapPips;
    }

    struct Inputs {
        uint8 session;
        uint256 closedFor; // seconds the market has been closed
        bool refFeed; // closed, priced from a fresh 24/7 feed
        bool earnings;
        bool fault;
        uint256 gapPre; // pips
        uint256 gapPost; // pips, estimated
        bool toward;
        bool crosses;
        uint256 reversal; // pips
        uint256 sinceLaunch; // seconds
        uint256 band; // pips
    }

    struct Out {
        uint256 low;
        uint256 gap;
        uint256 guard;
        uint256 reversal;
        uint256 launch;
        uint256 total;
    }

    function defaults() internal pure returns (Params memory) {
        return Params({
            lowFee: 500,
            capturePips: 1_000_000,
            guardPre: 1_000,
            guardAfter: 1_000,
            guardOvernight: 1_500,
            guardClosedStart: 1_000,
            guardClosedPerHour: 100,
            guardClosedMax: 7_500,
            guardWithReference: 1_000,
            guardEarnings: 5_000,
            maxFee: 100_000,
            faultFee: 30_000,
            maxGapPips: 250_000,
            voterShareBps: 2_000,
            launchFeeStart: 50_000,
            launchWindow: 60,
            launchSteps: 6,
            initGapPips: 20_000
        });
    }

    function guardFor(Params memory p, uint8 session, uint256 closedFor, bool ref, bool earnings)
        internal
        pure
        returns (uint256 g)
    {
        if (session == PRE) g = p.guardPre;
        else if (session == AFTER) g = p.guardAfter;
        else if (session == OVERNIGHT) g = p.guardOvernight;
        else if (session == CLOSED) {
            if (ref) {
                g = p.guardWithReference;
            } else {
                g = uint256(p.guardClosedStart) + uint256(p.guardClosedPerHour) * (closedFor / 3600);
                if (g > p.guardClosedMax) g = p.guardClosedMax;
            }
        }
        if (earnings) g += p.guardEarnings;
    }

    function launchPart(Params memory p, uint256 sinceLaunch) internal pure returns (uint256) {
        if (p.launchWindow == 0 || p.launchSteps == 0 || sinceLaunch >= p.launchWindow) return 0;
        uint256 step = (sinceLaunch * p.launchSteps) / p.launchWindow;
        return (uint256(p.launchFeeStart) * (p.launchSteps - step)) / p.launchSteps;
    }

    function compute(Params memory p, Inputs memory i) internal pure returns (Out memory o) {
        o.low = p.lowFee;
        if (i.toward) {
            uint256 post = i.crosses ? 0 : i.gapPost;
            uint256 mean = (i.gapPre + post) / 2;
            if (mean > i.band) o.gap = ((mean - i.band) * p.capturePips) / PIPS;
        }
        uint256 a = i.toward ? 0 : i.gapPre;
        uint256 b = (i.toward && !i.crosses) ? 0 : i.gapPost;
        uint256 far = a > b ? a : b;
        if (far > i.band) o.guard = guardFor(p, i.session, i.closedFor, i.refFeed, i.earnings);
        o.reversal = i.reversal;
        o.launch = launchPart(p, i.sinceLaunch);
        uint256 t = o.low + o.gap + o.guard + o.reversal + o.launch;
        if (i.fault && t < p.faultFee) t = p.faultFee;
        if (t > p.maxFee) t = p.maxFee;
        o.total = t;
    }

    /// @notice The voter share of a total fee; the rest is the LP fee.
    function voterPart(Params memory p, uint256 total) internal pure returns (uint256) {
        return (total * p.voterShareBps) / 10_000;
    }
}
