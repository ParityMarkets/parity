// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ParityAuth} from "./governance/ParityAuth.sol";
import {IChainlinkFeed, IERC20Meta} from "./interfaces/IExternal.sol";

/// @title AssetRegistry
/// @notice The real tokens Parity accepts, by contract address, each with the Chainlink feed that prices it. The hook
///         asks this registry before a pool can open: a pool needs one listed stock token and one listed quote token
///         (USDG, WETH). A lookalike token has a different address, so it is simply not here.
///         The timelock lists and delists; the guardian can halt a stock at once (an exchange halt the feed does not
///         flag) and lift its own halt.
contract AssetRegistry is ParityAuth {
    uint8 public constant STOCK = 1;
    uint8 public constant QUOTE = 2;
    uint32 public constant MAX_BAND = 20_000; // pips
    uint32 public constant MIN_HEARTBEAT = 1 hours;
    uint32 public constant MAX_HEARTBEAT = 7 days;

    struct Asset {
        bool listed;
        bool halted;
        uint8 kind;
        uint8 decimals;
        uint8 feedDecimals;
        uint8 closedFeedDecimals;
        uint32 heartbeat;
        uint32 closedHeartbeat;
        uint32 bandPips; // the feed's deviation threshold: a gap inside it is noise
        address feed; // Chainlink USD feed (24/5 for stocks, 24/7 for quote tokens)
        address closedFeed; // optional Chainlink 24/7 feed used while the market is closed
    }

    mapping(address token => Asset) internal _assets;
    address[] public tokens;

    event Listed(address indexed token, uint8 kind, address feed, address closedFeed, uint32 heartbeat, uint32 bandPips);
    event Delisted(address indexed token);
    event Halted(address indexed token, bool halted);

    error NoCode(address account);
    error BadKind();
    error BadBand();
    error BadHeartbeat();
    error BadFeed(address feed);
    error NotListed(address token);

    constructor(address owner_, address guardian_) ParityAuth(owner_, guardian_) {}

    /// @notice List a token, or update a listed token's feeds. The token and every feed must have code, and each feed
    ///         must answer a positive price now, so a typo cannot list a dead address.
    function list(
        address token,
        uint8 kind,
        address feed,
        uint32 heartbeat,
        address closedFeed,
        uint32 closedHeartbeat,
        uint32 bandPips
    ) external onlyOwner {
        if (token.code.length == 0) revert NoCode(token);
        if (kind != STOCK && kind != QUOTE) revert BadKind();
        if (bandPips == 0 || bandPips > MAX_BAND) revert BadBand();
        if (heartbeat < MIN_HEARTBEAT || heartbeat > MAX_HEARTBEAT) revert BadHeartbeat();
        uint8 fd = _checkFeed(feed);
        uint8 cfd;
        if (closedFeed != address(0)) {
            if (closedHeartbeat < MIN_HEARTBEAT || closedHeartbeat > MAX_HEARTBEAT) revert BadHeartbeat();
            cfd = _checkFeed(closedFeed);
        }
        Asset storage a = _assets[token];
        if (a.kind == 0) tokens.push(token);
        a.listed = true;
        a.kind = kind;
        a.decimals = IERC20Meta(token).decimals();
        a.feed = feed;
        a.feedDecimals = fd;
        a.heartbeat = heartbeat;
        a.closedFeed = closedFeed;
        a.closedFeedDecimals = cfd;
        a.closedHeartbeat = closedFeed == address(0) ? 0 : closedHeartbeat;
        a.bandPips = bandPips;
        emit Listed(token, kind, feed, closedFeed, heartbeat, bandPips);
    }

    function delist(address token) external onlyOwner {
        if (!_assets[token].listed) revert NotListed(token);
        _assets[token].listed = false;
        emit Delisted(token);
    }

    /// @notice The guardian (or the timelock) halts or resumes a stock. A halted stock's pools take no swaps.
    function setHalted(address token, bool halted) external onlyGuardian {
        if (_assets[token].kind == 0) revert NotListed(token);
        _assets[token].halted = halted;
        emit Halted(token, halted);
    }

    function asset(address token) external view returns (Asset memory) {
        return _assets[token];
    }

    function isListed(address token) external view returns (bool) {
        return _assets[token].listed;
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    /// @notice Whether a pool of these two tokens may open: one listed stock and one listed quote token, in either
    ///         order. Returns which side is the stock.
    function pairAllowed(address a, address b) public view returns (bool ok, bool stockIsA) {
        Asset storage x = _assets[a];
        Asset storage y = _assets[b];
        if (!x.listed || !y.listed) return (false, false);
        if (x.kind == STOCK && y.kind == QUOTE) return (true, true);
        if (x.kind == QUOTE && y.kind == STOCK) return (true, false);
        return (false, false);
    }

    /// @notice Both assets of a pair in one call, for the hook.
    function pair(address stock, address quote) external view returns (Asset memory s, Asset memory q) {
        return (_assets[stock], _assets[quote]);
    }

    function _checkFeed(address feed) internal view returns (uint8 dec) {
        if (feed.code.length == 0) revert NoCode(feed);
        try IChainlinkFeed(feed).decimals() returns (uint8 d) {
            dec = d;
        } catch {
            revert BadFeed(feed);
        }
        try IChainlinkFeed(feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
            if (answer <= 0 || updatedAt == 0 || dec > 18) revert BadFeed(feed);
        } catch {
            revert BadFeed(feed);
        }
    }
}
