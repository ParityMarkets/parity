// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {ParityVoter} from "./ParityVoter.sol";

/// @title Bribes
/// @notice Anyone can add an ERC-20 reward for a Parity pool's voters in the current epoch or up to four epochs ahead.
///         After the epoch ends the pool's voters claim it pro rata to their votes, like fees. If the pool got no votes
///         that epoch, each briber takes their own amount back. What arrives is measured, so a token that takes a fee
///         on transfer is credited at what it really delivered. There is no admin.
contract Bribes {
    using SafeTransferLib for ERC20;

    uint256 public constant WEEK = 1 weeks;
    uint256 public constant MAX_AHEAD = 4;
    uint256 public constant MAX_TOKENS = 16;

    ParityVoter public immutable voter;

    mapping(uint256 epoch => mapping(PoolId => mapping(address token => uint256))) public amounts;
    mapping(uint256 epoch => mapping(PoolId => mapping(address token => mapping(address briber => uint256)))) public byBriber;
    mapping(uint256 epoch => mapping(PoolId => mapping(address token => mapping(address => bool)))) public claimed;
    mapping(uint256 epoch => mapping(PoolId => address[])) internal _tokens;

    event Bribed(uint256 indexed epoch, PoolId indexed id, address indexed token, address briber, uint256 amount);
    event Claimed(uint256 indexed epoch, PoolId indexed id, address indexed token, address voter, uint256 amount);
    event Refunded(uint256 indexed epoch, PoolId indexed id, address indexed token, address briber, uint256 amount);

    error BadEpoch();
    error NotAParityPool();
    error ZeroAmount();
    error TooManyTokens();
    error EpochNotOver();
    error Reentered();

    uint256 private _locked = 1;

    /// @dev Tokens are external code; nothing here can be re-entered while one of them runs.
    modifier nonReentrant() {
        if (_locked != 1) revert Reentered();
        _locked = 2;
        _;
        _locked = 1;
    }
    error HasVotes();

    constructor(ParityVoter voter_) {
        voter = voter_;
    }

    function epochNow() public view returns (uint256) {
        return block.timestamp / WEEK;
    }

    function tokensOf(uint256 epoch, PoolId id) external view returns (address[] memory) {
        return _tokens[epoch][id];
    }

    function bribe(PoolId id, address token, uint256 amount, uint256 epoch) external nonReentrant returns (uint256 got) {
        uint256 e = epochNow();
        if (epoch < e || epoch > e + MAX_AHEAD) revert BadEpoch();
        if (!voter.isPool(id)) revert NotAParityPool();
        if (amount == 0) revert ZeroAmount();
        uint256 before = ERC20(token).balanceOf(address(this));
        ERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        got = ERC20(token).balanceOf(address(this)) - before;
        if (got == 0) revert ZeroAmount();
        if (amounts[epoch][id][token] == 0) {
            address[] storage ts = _tokens[epoch][id];
            bool seen;
            for (uint256 i; i < ts.length; i++) if (ts[i] == token) seen = true;
            if (!seen) {
                if (ts.length >= MAX_TOKENS) revert TooManyTokens();
                ts.push(token);
            }
        }
        amounts[epoch][id][token] += got;
        byBriber[epoch][id][token][msg.sender] += got;
        emit Bribed(epoch, id, token, msg.sender, got);
    }

    function claimable(uint256 epoch, PoolId id, address token, address who) public view returns (uint256) {
        if (epoch >= epochNow() || claimed[epoch][id][token][who]) return 0;
        uint256 total = voter.totalVotes(epoch, id);
        if (total == 0) return 0;
        return (amounts[epoch][id][token] * voter.votes(epoch, id, who)) / total;
    }

    function claim(uint256 epoch, PoolId id, address[] calldata tokens) external nonReentrant returns (uint256[] memory out) {
        if (epoch >= epochNow()) revert EpochNotOver();
        out = new uint256[](tokens.length);
        for (uint256 i; i < tokens.length; i++) {
            uint256 a = claimable(epoch, id, tokens[i], msg.sender);
            if (a == 0) continue;
            claimed[epoch][id][tokens[i]][msg.sender] = true;
            out[i] = a;
            ERC20(tokens[i]).safeTransfer(msg.sender, a);
            emit Claimed(epoch, id, tokens[i], msg.sender, a);
        }
    }

    function refund(uint256 epoch, PoolId id, address token) external nonReentrant returns (uint256 a) {
        if (epoch >= epochNow()) revert EpochNotOver();
        if (voter.totalVotes(epoch, id) != 0) revert HasVotes();
        a = byBriber[epoch][id][token][msg.sender];
        if (a == 0) return 0;
        byBriber[epoch][id][token][msg.sender] = 0;
        amounts[epoch][id][token] -= a;
        ERC20(token).safeTransfer(msg.sender, a);
        emit Refunded(epoch, id, token, msg.sender, a);
    }
}
