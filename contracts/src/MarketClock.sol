// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ParityAuth} from "./governance/ParityAuth.sol";

/// @title MarketClock
/// @notice Which session the New York stock market is in at any second, computed on chain from the timestamp: New
///         York time with US daylight saving, weekends, and an exchange calendar of holidays and half days stored
///         here. The same rules as packages/sdk/src/clock.ts, checked against it second by second in the tests.
///
///         A trading day D is a weekday that is not a full holiday (or an emergency closure). Its live window runs from
///         20:00 New York on the evening before D to the end of D's after-hours session:
///           overnight 20:00 (evening before) to 04:00 | pre 04:00 to 09:30 | regular 09:30 to 16:00 (13:00 on a
///           half day) | after to 20:00 (17:00 on a half day)
///         Everything outside every trading day's window is closed.
///
///         Why computed here and not pushed by a keeper: the hook needs the session on every swap, and a keeper that
///         is late would leave the hook with the wrong one. Arithmetic on the block's own timestamp cannot be late.
///         Only two things come from outside: the calendar (known a year ahead, set through the timelock) and
///         earnings windows (set by a keeper, bounded, and they can only raise a fee).
contract MarketClock is ParityAuth {
    uint8 public constant CLOSED = 0;
    uint8 public constant OVERNIGHT = 1;
    uint8 public constant PRE = 2;
    uint8 public constant REGULAR = 3;
    uint8 public constant AFTER = 4;

    uint8 public constant DAY_CLOSED = 1;
    uint8 public constant DAY_HALF = 2;

    uint256 internal constant H = 3600;
    uint256 internal constant DAY = 86400;
    uint256 internal constant OPEN_SEC = 9 * H + 30 minutes;
    uint256 internal constant PRE_SEC = 4 * H;
    uint256 internal constant EVENING = 20 * H;
    /// @notice How far the live-time and closed-since walks look back or forward, in days.
    uint256 public constant WALK_DAYS = 15;

    uint256 public constant MAX_WINDOWS = 8;
    uint256 public constant MAX_WINDOW_LENGTH = 3 days;
    uint256 public constant MAX_WINDOW_AHEAD = 120 days;

    struct Window {
        uint40 start;
        uint40 end;
    }

    /// @notice Calendar by day number (days since 1970-01-01, New York date): 1 closed, 2 half day.
    mapping(uint256 day => uint8) public dayKind;
    /// @notice Days the guardian has closed at short notice (a national day of mourning, an exchange outage).
    mapping(uint256 day => bool) public emergencyClosed;
    mapping(address token => Window[]) internal _earnings;
    address public keeper;

    event DaySet(uint256 indexed day, uint8 kind);
    event EmergencyClosure(uint256 indexed day, bool closed);
    event KeeperSet(address indexed keeper);
    event EarningsAdded(address indexed token, uint256 start, uint256 end);
    event EarningsRemoved(address indexed token, uint256 start, uint256 end);

    error BadKind();
    error LengthMismatch();
    error NotKeeper();
    error BadWindow();
    error TooManyWindows();
    error WindowStarted();

    constructor(address owner_, address guardian_) ParityAuth(owner_, guardian_) {}

    // ---------- settings ----------

    function setDays(uint256[] calldata days_, uint8[] calldata kinds) external onlyOwner {
        if (days_.length != kinds.length) revert LengthMismatch();
        for (uint256 i; i < days_.length; i++) {
            if (kinds[i] > DAY_HALF) revert BadKind();
            dayKind[days_[i]] = kinds[i];
            emit DaySet(days_[i], kinds[i]);
        }
    }

    function setKeeper(address k) external onlyOwner {
        keeper = k;
        emit KeeperSet(k);
    }

    /// @notice The guardian closes a day at short notice. Closing only ever raises the guard.
    function setEmergencyClosure(uint256 day, bool closed) external onlyGuardian {
        emergencyClosed[day] = closed;
        emit EmergencyClosure(day, closed);
    }

    /// @notice The keeper records a stock's earnings window. At most 3 days long, ending in the future, starting
    ///         within 120 days. Expired windows are dropped as new ones arrive.
    function addEarnings(address token, uint40 start, uint40 end) external {
        if (msg.sender != keeper && msg.sender != owner) revert NotKeeper();
        if (end <= start || end - start > MAX_WINDOW_LENGTH || end <= block.timestamp) revert BadWindow();
        if (start > block.timestamp + MAX_WINDOW_AHEAD) revert BadWindow();
        Window[] storage w = _earnings[token];
        for (uint256 i = w.length; i > 0; i--) {
            if (w[i - 1].end <= block.timestamp) {
                w[i - 1] = w[w.length - 1];
                w.pop();
            }
        }
        if (w.length >= MAX_WINDOWS) revert TooManyWindows();
        w.push(Window(start, end));
        emit EarningsAdded(token, start, end);
    }

    /// @notice The keeper removes a window that has not started yet (a date that moved). A running window stays:
    ///         removing it would lower a fee.
    function removeEarnings(address token, uint256 index) external {
        if (msg.sender != keeper && msg.sender != owner) revert NotKeeper();
        Window[] storage w = _earnings[token];
        Window memory x = w[index];
        if (x.start <= block.timestamp) revert WindowStarted();
        w[index] = w[w.length - 1];
        w.pop();
        emit EarningsRemoved(token, x.start, x.end);
    }

    function earningsWindows(address token) external view returns (Window[] memory) {
        return _earnings[token];
    }

    function earningsActive(address token, uint256 ts) public view returns (bool) {
        Window[] storage w = _earnings[token];
        for (uint256 i; i < w.length; i++) {
            if (w[i].start <= ts && ts < w[i].end) return true;
        }
        return false;
    }

    // ---------- calendar arithmetic ----------

    /// @notice Days since 1970-01-01 of a civil date (H. Hinnant's algorithm, valid for every date after 1970).
    function daysFromCivil(uint256 y, uint256 m, uint256 d) public pure returns (uint256) {
        if (m <= 2) y -= 1;
        uint256 era = y / 400;
        uint256 yoe = y - era * 400;
        uint256 doy = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1;
        uint256 doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        return era * 146097 + doe - 719468;
    }

    function yearOf(uint256 day) public pure returns (uint256) {
        uint256 z = day + 719468;
        uint256 era = z / 146097;
        uint256 doe = z - era * 146097;
        uint256 yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        uint256 y = yoe + era * 400;
        uint256 doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        uint256 mp = (5 * doy + 2) / 153;
        return mp >= 10 ? y + 1 : y;
    }

    /// @notice New York's offset from UTC at a unix second: daylight time from 07:00 UTC on the second Sunday of March
    ///         to 06:00 UTC on the first Sunday of November.
    function nyOffset(uint256 ts) public pure returns (uint256) {
        uint256 y = yearOf(ts / DAY);
        uint256 mar1 = daysFromCivil(y, 3, 1);
        uint256 marSun2 = mar1 + (7 - (mar1 + 4) % 7) % 7 + 7;
        uint256 nov1 = daysFromCivil(y, 11, 1);
        uint256 novSun1 = nov1 + (7 - (nov1 + 4) % 7) % 7;
        return ts >= marSun2 * DAY + 7 * H && ts < novSun1 * DAY + 6 * H ? 4 * H : 5 * H;
    }

    function nyToUnix(uint256 day, uint256 sec) public pure returns (uint256) {
        uint256 local = day * DAY + sec;
        return local + nyOffset(local + 5 * H);
    }

    function nyDayAndSecond(uint256 ts) public pure returns (uint256 day, uint256 sec) {
        uint256 local = ts - nyOffset(ts);
        day = local / DAY;
        sec = local % DAY;
    }

    function weekday(uint256 day) public pure returns (uint256) {
        return (day + 4) % 7; // 0 = Sunday
    }

    function isTradingDay(uint256 day) public view returns (bool) {
        uint256 w = weekday(day);
        return w >= 1 && w <= 5 && dayKind[day] != DAY_CLOSED && !emergencyClosed[day];
    }

    function isHalfDay(uint256 day) public view returns (bool) {
        return dayKind[day] == DAY_HALF && isTradingDay(day);
    }

    function _close(uint256 day) internal view returns (uint256) {
        return isHalfDay(day) ? 13 * H : 16 * H;
    }

    function _extEnd(uint256 day) internal view returns (uint256) {
        return isHalfDay(day) ? 17 * H : 20 * H;
    }

    // ---------- sessions ----------

    function sessionAt(uint256 ts) public view returns (uint8) {
        (uint256 day, uint256 sec) = nyDayAndSecond(ts);
        if (isTradingDay(day)) {
            if (sec < PRE_SEC) return OVERNIGHT;
            if (sec < OPEN_SEC) return PRE;
            if (sec < _close(day)) return REGULAR;
            if (sec < _extEnd(day)) return AFTER;
        }
        if (sec >= EVENING && isTradingDay(day + 1)) return OVERNIGHT;
        return CLOSED;
    }

    function liveWindow(uint256 day) public view returns (uint256 start, uint256 end) {
        return (nyToUnix(day - 1, EVENING), nyToUnix(day, _extEnd(day)));
    }

    /// @notice Seconds of [a, b) inside a live window. Walks at most WALK_DAYS days; anything beyond counts as
    ///         closed, which only makes a staleness check stricter.
    function liveSecondsBetween(uint256 a, uint256 b) public view returns (uint256 live) {
        if (b <= a) return 0;
        (uint256 first,) = nyDayAndSecond(a);
        (uint256 lastDay,) = nyDayAndSecond(b);
        uint256 last = lastDay + 1;
        if (last > first + WALK_DAYS) last = first + WALK_DAYS;
        for (uint256 d = first; d <= last; d++) {
            if (!isTradingDay(d)) continue;
            (uint256 s, uint256 e) = liveWindow(d);
            uint256 lo = s > a ? s : a;
            uint256 hi = e < b ? e : b;
            if (hi > lo) live += hi - lo;
        }
    }

    /// @notice When the current closed period began, or 0 while the market is live.
    function closedSince(uint256 ts) public view returns (uint256) {
        if (sessionAt(ts) != CLOSED) return 0;
        (uint256 day,) = nyDayAndSecond(ts);
        for (uint256 d = day; d + WALK_DAYS > day; d--) {
            if (!isTradingDay(d)) continue;
            (, uint256 e) = liveWindow(d);
            if (e <= ts) return e;
        }
        return ts - WALK_DAYS * DAY;
    }

    /// @notice Everything the hook needs in one call: the session, how long the market has been closed (0 when
    ///         live), and whether the token is inside an earnings window.
    function context(address token, uint256 ts) external view returns (uint8 session, uint256 closedFor, bool earnings) {
        session = sessionAt(ts);
        if (session == CLOSED) closedFor = ts - closedSince(ts);
        earnings = earningsActive(token, ts);
    }
}
