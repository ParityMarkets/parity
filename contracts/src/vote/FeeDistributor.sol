// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";
import {PoolId} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {ParityVoter} from "./ParityVoter.sol";

/// @title FeeDistributor
/// @notice The voter share of every swap fee, kept by pool and by the epoch it was paid in, and paid to that pool's
///         voters of that epoch once it ends, pro rata to their votes (rounded down; dust stays here). Fees of a pool
///         that got no votes in an epoch are carried to the pool's current epoch by anyone (`rollover`). Only the
///         hook can credit fees, and only after sending the tokens here. There is no admin.
contract FeeDistributor {
    using SafeTransferLib for ERC20;

    uint256 public constant WEEK = 1 weeks;

    address public immutable hook;
    ParityVoter public immutable voter;

    mapping(uint256 epoch => mapping(PoolId => mapping(address token => uint256))) public fees;
    mapping(uint256 epoch => mapping(PoolId => mapping(address token => mapping(address => bool)))) public claimed;
    mapping(uint256 epoch => mapping(PoolId => address[])) internal _tokens;

    event FeeCredited(uint256 indexed epoch, PoolId indexed id, address indexed token, uint256 amount);
    event Claimed(uint256 indexed epoch, PoolId indexed id, address indexed token, address voter, uint256 amount);
    event RolledOver(uint256 indexed from, uint256 indexed to, PoolId indexed id, address token, uint256 amount);

    error NotHook();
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

    constructor(address hook_, ParityVoter voter_) {
        hook = hook_;
        voter = voter_;
    }

    function epochNow() public view returns (uint256) {
        return block.timestamp / WEEK;
    }

    function tokensOf(uint256 epoch, PoolId id) external view returns (address[] memory) {
        return _tokens[epoch][id];
    }

    function notifyFee(PoolId id, Currency currency, uint256 amount) external {
        if (msg.sender != hook) revert NotHook();
        _credit(epochNow(), id, Currency.unwrap(currency), amount);
    }

    function _credit(uint256 e, PoolId id, address token, uint256 amount) internal {
        if (amount == 0) return;
        if (fees[e][id][token] == 0) {
            address[] storage ts = _tokens[e][id];
            bool seen;
            for (uint256 i; i < ts.length; i++) if (ts[i] == token) seen = true;
            if (!seen) ts.push(token);
        }
        fees[e][id][token] += amount;
        emit FeeCredited(e, id, token, amount);
    }

    function claimable(uint256 epoch, PoolId id, address token, address who) public view returns (uint256) {
        if (epoch >= epochNow() || claimed[epoch][id][token][who]) return 0;
        uint256 total = voter.totalVotes(epoch, id);
        if (total == 0) return 0;
        return (fees[epoch][id][token] * voter.votes(epoch, id, who)) / total;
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

    /// @notice Fees of an ended epoch in which the pool got no votes move to its current epoch.
    function rollover(uint256 epoch, PoolId id, address token) external nonReentrant {
        uint256 now_ = epochNow();
        if (epoch >= now_) revert EpochNotOver();
        if (voter.totalVotes(epoch, id) != 0) revert HasVotes();
        uint256 a = fees[epoch][id][token];
        if (a == 0) return;
        fees[epoch][id][token] = 0;
        _credit(now_, id, token, a);
        emit RolledOver(epoch, now_, id, token, a);
    }
}
