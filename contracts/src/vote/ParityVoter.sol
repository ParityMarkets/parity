// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolId} from "v4-core/types/PoolId.sol";
import {ParityLock} from "./ParityLock.sol";

interface IPoolsView {
    function pools(PoolId id)
        external
        view
        returns (address stock, bool stockIs0, bool paused, uint40 createdAt, address quote, uint64 lastBlock, address lastOrigin);
}

/// @title ParityVoter
/// @notice Weekly votes on Parity pools. In epoch e a holder splits their voting power, as it is at the moment of
///         voting, across up to 10 pools by weight. Voting again in the same epoch replaces the earlier votes;
///         `repeatVote` applies last epoch's split with today's power. Votes last one epoch.
///         A vote needs the lock to last until the end of the epoch, so tokens cannot be withdrawn, moved and locked
///         again to vote twice in one epoch. Only pools that use the Parity hook can receive votes.
contract ParityVoter {
    uint256 public constant WEEK = 1 weeks;
    uint256 public constant MAX_POOLS = 10;

    ParityLock public immutable lock;
    IPoolsView public immutable hook;

    mapping(uint256 epoch => mapping(PoolId => uint256)) public totalVotes;
    mapping(uint256 epoch => mapping(PoolId => mapping(address => uint256))) public votes;
    mapping(uint256 epoch => uint256) public epochTotal;
    mapping(uint256 epoch => mapping(address => PoolId[])) internal _pools;
    mapping(uint256 epoch => mapping(address => uint256[])) internal _weights;

    event Voted(uint256 indexed epoch, address indexed voter, PoolId indexed id, uint256 votes);
    event Reset(uint256 indexed epoch, address indexed voter);

    error NoPower();
    error LockEndsInEpoch();
    error BadInput();
    error NotAParityPool();
    error NothingToRepeat();

    constructor(ParityLock lock_, IPoolsView hook_) {
        lock = lock_;
        hook = hook_;
    }

    function epochNow() public view returns (uint256) {
        return block.timestamp / WEEK;
    }

    function isPool(PoolId id) public view returns (bool) {
        (address stock,,,,,,) = hook.pools(id);
        return stock != address(0);
    }

    function votedPools(uint256 epoch, address who) external view returns (PoolId[] memory, uint256[] memory) {
        return (_pools[epoch][who], _weights[epoch][who]);
    }

    function vote(PoolId[] calldata ids, uint256[] calldata weights) external {
        _vote(msg.sender, ids, weights);
    }

    function repeatVote() external {
        uint256 e = epochNow();
        PoolId[] memory ids = _pools[e - 1][msg.sender];
        if (ids.length == 0) revert NothingToRepeat();
        _vote(msg.sender, ids, _weights[e - 1][msg.sender]);
    }

    function _vote(address who, PoolId[] memory ids, uint256[] memory weights) internal {
        if (ids.length == 0 || ids.length > MAX_POOLS || ids.length != weights.length) revert BadInput();
        uint256 e = epochNow();
        (, uint64 end) = lock.locks(who);
        if (end < (e + 1) * WEEK) revert LockEndsInEpoch();
        uint256 power = lock.powerAt(who, block.timestamp);
        if (power == 0) revert NoPower();
        _reset(e, who);
        uint256 sum;
        for (uint256 i; i < weights.length; i++) sum += weights[i];
        if (sum == 0) revert BadInput();
        for (uint256 i; i < ids.length; i++) {
            if (!isPool(ids[i])) revert NotAParityPool();
            for (uint256 j; j < i; j++) if (PoolId.unwrap(ids[j]) == PoolId.unwrap(ids[i])) revert BadInput();
            uint256 v = (power * weights[i]) / sum;
            if (v == 0) continue;
            votes[e][ids[i]][who] = v;
            totalVotes[e][ids[i]] += v;
            epochTotal[e] += v;
            _pools[e][who].push(ids[i]);
            _weights[e][who].push(weights[i]);
            emit Voted(e, who, ids[i], v);
        }
    }

    function _reset(uint256 e, address who) internal {
        PoolId[] storage ps = _pools[e][who];
        if (ps.length == 0) return;
        for (uint256 i; i < ps.length; i++) {
            uint256 v = votes[e][ps[i]][who];
            totalVotes[e][ps[i]] -= v;
            epochTotal[e] -= v;
            delete votes[e][ps[i]][who];
        }
        delete _pools[e][who];
        delete _weights[e][who];
        emit Reset(e, who);
    }
}
