// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {MockERC20} from "solmate/src/test/utils/mocks/MockERC20.sol";
import {ERC20} from "solmate/src/tokens/ERC20.sol";

/// @notice A Chainlink feed whose answer and time the test sets.
contract MockFeed {
    uint8 public decimals;
    string public description;
    int256 public answer;
    uint256 public updatedAt;
    uint80 public round = 1;
    bool public broken;

    constructor(uint8 d, int256 a, string memory desc) {
        decimals = d;
        answer = a;
        description = desc;
        updatedAt = block.timestamp;
    }

    function set(int256 a, uint256 at) external {
        answer = a;
        updatedAt = at;
        round++;
    }

    function setBroken(bool b) external {
        broken = b;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        require(!broken, "feed down");
        return (round, answer, updatedAt, updatedAt, round);
    }
}

/// @notice An ERC-20 with the switches Robinhood's stock tokens expose.
contract MockStockToken is MockERC20 {
    bool public oraclePaused;
    bool public paused;
    uint256 public uiMultiplier = 1e18;

    constructor(string memory n, string memory s) MockERC20(n, s, 18) {}

    function setOraclePaused(bool p) external {
        oraclePaused = p;
    }

    function setPaused(bool p) external {
        paused = p;
    }

    function setMultiplier(uint256 m) external {
        uiMultiplier = m;
    }
}

/// @notice A plain ERC-20 with chosen decimals (USDG has 6).
contract MockToken is MockERC20 {
    constructor(string memory n, string memory s, uint8 d) MockERC20(n, s, d) {}
}

/// @notice A fixed-supply token with burn(): what the Parity token looks like to Parity's contracts. Everything is
///         minted once in the constructor; burn() lowers totalSupply.
contract MockFixedToken is ERC20 {
    constructor(address to, uint256 supply) ERC20("Fixed", "FIX", 18) {
        _mint(to, supply);
    }

    function burn(uint256 amount) external {
        _burn(msg.sender, amount);
    }
}
