// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice Rehearsal only: a price feed that always answers one price, stamped with the current block's time. Its
///         runtime code is copied over a real feed's address on a local fork (anvil_setCode) to move the market.
contract FixedFeed {
    int256 public immutable answer;
    uint8 public constant decimals = 8;

    constructor(int256 a) {
        answer = a;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, block.timestamp, block.timestamp, 1);
    }

    function description() external pure returns (string memory) {
        return "rehearsal";
    }
}
