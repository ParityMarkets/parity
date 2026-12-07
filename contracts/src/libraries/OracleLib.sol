// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {FullMath} from "v4-core/libraries/FullMath.sol";
import {IChainlinkFeed} from "../interfaces/IExternal.sol";

/// @title OracleLib
/// @notice Reads Chainlink feeds without ever reverting: a feed that fails, answers zero or less, answers from the
///         future or reports an unfinished round gives `ok = false`, and the caller treats the price as a fault.
library OracleLib {
    uint256 internal constant Q96 = 2 ** 96;

    struct Reading {
        bool ok;
        uint256 answer;
        uint256 updatedAt;
    }

    function read(address feed) internal view returns (Reading memory r) {
        // a call to an address without code reverts before try/catch can see it
        if (feed.code.length == 0) return r;
        try IChainlinkFeed(feed).latestRoundData() returns (
            uint80 roundId, int256 answer, uint256, uint256 updatedAt, uint80 answeredInRound
        ) {
            if (answer > 0 && updatedAt != 0 && updatedAt <= block.timestamp && answeredInRound >= roundId) {
                r = Reading(true, uint256(answer), updatedAt);
            }
        } catch {}
    }

    /// @notice Chainlink's L2 sequencer uptime feed: answer 0 is up, 1 is down; `startedAt` is when it last changed.
    ///         No feed configured means there is nothing to check. Up for less than `grace` seconds counts as down,
    ///         so prices have time to catch up after an outage.
    function sequencerUp(address feed, uint256 grace) internal view returns (bool) {
        if (feed == address(0)) return true;
        if (feed.code.length == 0) return false;
        try IChainlinkFeed(feed).latestRoundData() returns (uint80, int256 answer, uint256 startedAt, uint256, uint80) {
            return answer == 0 && startedAt != 0 && startedAt <= block.timestamp && block.timestamp - startedAt > grace;
        } catch {
            return false;
        }
    }

    /// @notice The pool's raw price (token1 raw units per token0 raw unit) as a Q96 fixed-point number, from each
    ///         token's USD price: answer `a` with `f` feed decimals, token decimals `d`.
    ///         price = (a0 / 10^f0) / (a1 / 10^f1) * 10^d1 / 10^d0
    function priceX96(uint256 a0, uint8 f0, uint8 d0, uint256 a1, uint8 f1, uint8 d1)
        internal
        pure
        returns (uint256)
    {
        // feed answers are below 2^128 in practice and decimals are at most 18 + 18, so both sides fit in 256 bits
        uint256 num = a0 * 10 ** (uint256(f1) + d1);
        uint256 den = a1 * 10 ** (uint256(f0) + d0);
        return FullMath.mulDiv(num, Q96, den);
    }

    /// @notice A sqrt price (Q64.96) as a raw price in Q96.
    function sqrtToPriceX96(uint160 sqrtPriceX96) internal pure returns (uint256) {
        return FullMath.mulDiv(sqrtPriceX96, sqrtPriceX96, Q96);
    }

    /// @notice |price - ref| / ref in pips (1e6 = 100%), capped at 100%.
    function gapPips(uint256 price, uint256 ref) internal pure returns (uint256 g) {
        if (ref == 0) return 1e6;
        uint256 diff = price > ref ? price - ref : ref - price;
        if (diff >= ref) return 1e6;
        g = FullMath.mulDiv(diff, 1e6, ref);
    }
}
