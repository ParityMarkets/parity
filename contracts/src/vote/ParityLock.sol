// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";

/// @title ParityLock
/// @notice Lock the Parity token for 1 to 52 weeks for voting power. Every lock ends on an epoch boundary (Thursday
///         00:00 UTC). Power per token is the time left divided by 52 weeks, so it falls in a straight line to zero at
///         the end. One lock per address; it can be topped up and extended, never shortened, and is withdrawn in
///         full once it ends. Locks cannot be moved. Nothing here can mint the token.
///         The token is set once, after its launch, by the setter named at deployment.
contract ParityLock {
    using SafeTransferLib for ERC20;

    uint256 public constant WEEK = 1 weeks;
    uint256 public constant MAX_LOCK = 52 weeks;

    address public immutable setter;
    ERC20 public token;

    struct Lock {
        uint128 amount;
        uint64 end;
    }

    mapping(address => Lock) public locks;
    uint256 public totalLocked;
    uint256 private _locked = 1;

    event TokenSet(address indexed token);
    event Locked(address indexed who, uint256 amount, uint256 end);
    event Increased(address indexed who, uint256 amount);
    event Extended(address indexed who, uint256 end);
    event Withdrawn(address indexed who, uint256 amount);

    error NotSetter();
    error AlreadySet();
    error NotSet();
    error BadToken();
    error BadWeeks();
    error HasLock();
    error NoLock();
    error Ended();
    error NotEnded();
    error ZeroAmount();
    error NotLonger();
    error Reentered();

    modifier nonReentrant() {
        if (_locked != 1) revert Reentered();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address setter_) {
        setter = setter_;
    }

    function setToken(address t) external {
        if (msg.sender != setter) revert NotSetter();
        if (address(token) != address(0)) revert AlreadySet();
        if (t.code.length == 0) revert BadToken();
        (bool ok, bytes memory d) = t.staticcall(abi.encodeWithSignature("decimals()"));
        if (!ok || d.length < 32 || abi.decode(d, (uint8)) != 18) revert BadToken();
        (ok, d) = t.staticcall(abi.encodeWithSignature("totalSupply()"));
        if (!ok || d.length < 32 || abi.decode(d, (uint256)) == 0) revert BadToken();
        token = ERC20(t);
        emit TokenSet(t);
    }

    function epochOf(uint256 ts) public pure returns (uint256) {
        return ts / WEEK;
    }

    /// @notice The end of a lock of `weeks_` weeks started now: rounded down to an epoch boundary.
    function endFor(uint256 weeks_) public view returns (uint256 end) {
        if (weeks_ < 1 || weeks_ > 52) revert BadWeeks();
        end = ((block.timestamp + weeks_ * WEEK) / WEEK) * WEEK;
    }

    function powerAt(address who, uint256 ts) public view returns (uint256) {
        Lock memory l = locks[who];
        if (ts >= l.end) return 0;
        return (uint256(l.amount) * (l.end - ts)) / MAX_LOCK;
    }

    function powerOf(address who) external view returns (uint256) {
        return powerAt(who, block.timestamp);
    }

    function createLock(uint256 amount, uint256 weeks_) external nonReentrant {
        if (address(token) == address(0)) revert NotSet();
        if (amount == 0) revert ZeroAmount();
        if (locks[msg.sender].amount != 0) revert HasLock();
        uint256 end = endFor(weeks_);
        if (end <= block.timestamp) revert BadWeeks();
        uint256 got = _pull(amount);
        locks[msg.sender] = Lock(uint128(got), uint64(end));
        totalLocked += got;
        emit Locked(msg.sender, got, end);
    }

    function increaseAmount(uint256 amount) external nonReentrant {
        Lock storage l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert Ended();
        if (amount == 0) revert ZeroAmount();
        uint256 got = _pull(amount);
        l.amount += uint128(got);
        totalLocked += got;
        emit Increased(msg.sender, got);
    }

    function extend(uint256 weeks_) external nonReentrant {
        Lock storage l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert Ended();
        uint256 end = endFor(weeks_);
        if (end <= l.end) revert NotLonger();
        l.end = uint64(end);
        emit Extended(msg.sender, end);
    }

    function withdraw() external nonReentrant {
        Lock memory l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (block.timestamp < l.end) revert NotEnded();
        delete locks[msg.sender];
        totalLocked -= l.amount;
        token.safeTransfer(msg.sender, l.amount);
        emit Withdrawn(msg.sender, l.amount);
    }

    /// @dev Counts what actually arrived, so a token that takes a fee on transfer is locked at its real amount.
    function _pull(uint256 amount) internal returns (uint256 got) {
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        got = token.balanceOf(address(this)) - before;
        if (got == 0 || got > type(uint128).max) revert ZeroAmount();
    }
}
