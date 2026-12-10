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
///
///         History. Every change to a lock is recorded with its time, and at the start of every epoch the lock keeps
///         two totals: the amount locked, and the total lock weight. Weight is `amount * (end - t)`, which is voting
///         power times 52 weeks before its rounding. Reward contracts read both at an epoch's start, so whatever
///         happens after that moment (a new lock, a top-up, an extension) cannot change what that epoch pays.
/// @dev Why the totals are exact. A lock always ends on an epoch boundary, so between two boundaries nothing expires
///      on its own; the only changes are the calls below. Every call first writes the totals of each boundary that
///      has passed since the last call (`checkpoint`), from running sums of `amount` and `amount * end` over locks
///      that have not ended, after removing the locks that end on that boundary. A boundary's totals are therefore
///      written before any call made at or after it, and cover exactly the calls made before it. A holder's weight at
///      a boundary is read from the last change recorded strictly before it: the same set of calls. So the holders'
///      weights at a boundary add up to exactly the total weight written for it, with no rounding.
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

    /// @dev a holder's lock as it was from `ts` on (until the next point)
    struct Point {
        uint64 ts;
        uint64 end;
        uint128 amount;
    }

    mapping(address => Lock) public locks;
    /// @notice every token in the lock, ended locks not yet withdrawn included
    uint256 public totalLocked;

    mapping(address => Point[]) internal _history;
    /// @dev running sums over locks that have not ended as of `checkpointedTo`
    uint256 internal _activeAmount;
    uint256 internal _activeAmountEnd;
    /// @dev amount of the locks that end on a boundary
    mapping(uint256 boundary => uint256) public endingAt;
    /// @notice the latest epoch boundary whose totals are written
    uint256 public checkpointedTo;
    mapping(uint256 epoch => uint256) internal _epochLocked;
    mapping(uint256 epoch => uint256) internal _epochWeight;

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
    error NotCheckpointed();

    modifier nonReentrant() {
        if (_locked != 1) revert Reentered();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(address setter_) {
        setter = setter_;
        checkpointedTo = (block.timestamp / WEEK) * WEEK;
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

    /// @notice Lock weight `amount * (end - ts)`. For a time in the past it is read from the lock's history; from now
    ///         on, from the lock as it is.
    function weightAt(address who, uint256 ts) public view returns (uint256) {
        uint256 amount;
        uint256 end;
        if (ts >= block.timestamp) {
            Lock memory l = locks[who];
            (amount, end) = (l.amount, l.end);
        } else {
            (amount, end) = _before(who, ts);
        }
        return ts < end ? amount * (end - ts) : 0;
    }

    function powerAt(address who, uint256 ts) public view returns (uint256) {
        return weightAt(who, ts) / MAX_LOCK;
    }

    function powerOf(address who) external view returns (uint256) {
        return powerAt(who, block.timestamp);
    }

    /// @notice A holder's lock weight at the start of `epoch`, from the last change made before that moment. Added
    ///         up over every holder it is exactly `totalWeightAtEpochStart(epoch)`.
    function weightAtEpochStart(address who, uint256 epoch) public view returns (uint256) {
        uint256 start = epoch * WEEK;
        (uint256 amount, uint256 end) = _before(who, start);
        return start < end ? amount * (end - start) : 0;
    }

    /// @notice The tokens locked at the start of `epoch` in locks that had not ended. Every such lock lasts at least
    ///         to the end of that epoch, so this is what stayed locked through the whole epoch.
    function lockedAtEpochStart(uint256 epoch) external view returns (uint256) {
        if (epoch * WEEK > checkpointedTo) revert NotCheckpointed();
        return _epochLocked[epoch];
    }

    function totalWeightAtEpochStart(uint256 epoch) external view returns (uint256) {
        if (epoch * WEEK > checkpointedTo) revert NotCheckpointed();
        return _epochWeight[epoch];
    }

    function totalPowerAtEpochStart(uint256 epoch) external view returns (uint256) {
        if (epoch * WEEK > checkpointedTo) revert NotCheckpointed();
        return _epochWeight[epoch] / MAX_LOCK;
    }

    /// @notice Tokens in locks that have not ended, now.
    function lockedNow() public view returns (uint256 amount) {
        (amount,) = _activeNow();
    }

    /// @notice The total voting power now: the sum of every holder's power, before each holder's rounding.
    function totalPower() external view returns (uint256) {
        (uint256 amount, uint256 amountEnd) = _activeNow();
        return (amountEnd - amount * block.timestamp) / MAX_LOCK;
    }

    /// @notice How many changes are recorded for a holder, and one of them.
    function historyLength(address who) external view returns (uint256) {
        return _history[who].length;
    }

    function historyAt(address who, uint256 i) external view returns (Point memory) {
        return _history[who][i];
    }

    /// @notice Writes the totals of every epoch boundary that has passed. Anyone may call it; every change to a lock
    ///         calls it first.
    function checkpoint() public {
        uint256 b = checkpointedTo;
        uint256 last = (block.timestamp / WEEK) * WEEK;
        if (b >= last) return;
        uint256 amount = _activeAmount;
        uint256 amountEnd = _activeAmountEnd;
        while (b < last) {
            b += WEEK;
            uint256 ending = endingAt[b];
            if (ending != 0) {
                amount -= ending;
                amountEnd -= ending * b;
            }
            if (amount != 0) {
                uint256 e = b / WEEK;
                _epochLocked[e] = amount;
                _epochWeight[e] = amountEnd - amount * b;
            }
        }
        _activeAmount = amount;
        _activeAmountEnd = amountEnd;
        checkpointedTo = last;
    }

    function createLock(uint256 amount, uint256 weeks_) external nonReentrant {
        if (address(token) == address(0)) revert NotSet();
        if (amount == 0) revert ZeroAmount();
        if (locks[msg.sender].amount != 0) revert HasLock();
        uint256 end = endFor(weeks_);
        if (end <= block.timestamp) revert BadWeeks();
        checkpoint();
        uint256 got = _pull(amount);
        locks[msg.sender] = Lock(uint128(got), uint64(end));
        totalLocked += got;
        _activeAmount += got;
        _activeAmountEnd += got * end;
        endingAt[end] += got;
        _record(msg.sender, got, end);
        emit Locked(msg.sender, got, end);
    }

    function increaseAmount(uint256 amount) external nonReentrant {
        Lock storage l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert Ended();
        if (amount == 0) revert ZeroAmount();
        checkpoint();
        uint256 got = _pull(amount);
        uint256 total = uint256(l.amount) + got;
        if (total > type(uint128).max) revert ZeroAmount();
        l.amount = uint128(total);
        totalLocked += got;
        _activeAmount += got;
        _activeAmountEnd += got * l.end;
        endingAt[l.end] += got;
        _record(msg.sender, total, l.end);
        emit Increased(msg.sender, got);
    }

    function extend(uint256 weeks_) external nonReentrant {
        Lock storage l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert Ended();
        uint256 end = endFor(weeks_);
        if (end <= l.end) revert NotLonger();
        checkpoint();
        uint256 a = l.amount;
        endingAt[l.end] -= a;
        endingAt[end] += a;
        _activeAmountEnd += a * (end - l.end);
        l.end = uint64(end);
        _record(msg.sender, a, end);
        emit Extended(msg.sender, end);
    }

    /// @dev An ended lock has already left the running sums (at its end boundary), so only the holder's history and
    ///      the token count change here.
    function withdraw() external nonReentrant {
        Lock memory l = locks[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (block.timestamp < l.end) revert NotEnded();
        checkpoint();
        delete locks[msg.sender];
        totalLocked -= l.amount;
        _record(msg.sender, 0, 0);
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

    /// @dev Two changes in the same second keep one point: the later state.
    function _record(address who, uint256 amount, uint256 end) internal {
        Point[] storage h = _history[who];
        uint256 n = h.length;
        Point memory p = Point(uint64(block.timestamp), uint64(end), uint128(amount));
        if (n > 0 && h[n - 1].ts == block.timestamp) h[n - 1] = p;
        else h.push(p);
    }

    /// @dev The lock as it was just before `ts`: the last point recorded strictly before it (binary search).
    function _before(address who, uint256 ts) internal view returns (uint256 amount, uint256 end) {
        Point[] storage h = _history[who];
        uint256 lo;
        uint256 hi = h.length;
        while (lo < hi) {
            uint256 mid = (lo + hi) / 2;
            if (h[mid].ts < ts) lo = mid + 1;
            else hi = mid;
        }
        if (lo == 0) return (0, 0);
        Point memory p = h[lo - 1];
        return (p.amount, p.end);
    }

    /// @dev The running sums as they would be after a checkpoint now.
    function _activeNow() internal view returns (uint256 amount, uint256 amountEnd) {
        amount = _activeAmount;
        amountEnd = _activeAmountEnd;
        uint256 last = (block.timestamp / WEEK) * WEEK;
        for (uint256 b = checkpointedTo + WEEK; b <= last; b += WEEK) {
            uint256 ending = endingAt[b];
            amount -= ending;
            amountEnd -= ending * b;
        }
    }
}
