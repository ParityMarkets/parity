// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";
import {FullMath} from "v4-core/libraries/FullMath.sol";
import {ILaunchFactory} from "./ILaunch.sol";
import {ParityLock} from "../vote/ParityLock.sol";

interface ISplitterView {
    function pot() external view returns (address);
}

/// @title ParityLockerPot
/// @notice Holds the lockers' part of the Parity token's trading fee income (ETH, from ParitySplitter) and pays it to
///         the people who lock the token in ParityLock, one weekly epoch at a time.
///
///         Release. When an epoch ends, anyone may release it. It takes a part of what is in the pot and not yet
///         promised to anyone:
///             released = unallocated * weeklyRate * min(1, lockedShare / targetShare)
///         where lockedShare is the token locked through the whole epoch (ParityLock, at the epoch's start) over the
///         token's total supply. With few tokens locked only a small part is released and the rest waits in the pot
///         for later lockers; at or above the target share the full weekly rate is released. Both numbers are fixed
///         at deployment.
///
///         Shares. An epoch's release is divided by lock weight at the epoch's start, `amount * (end - start)`: the
///         same measure as voting power, so more tokens or a longer lock earn a bigger share. A lock made or topped up
///         after an epoch has started does not count in that epoch, and no change made after its start can alter
///         what it pays (ParityLock keeps the history; see its notes). Rewards are claimed by the holder, for any
///         released epochs, at any time: they never expire. Rounding is always down; the dust stays here.
///
///         Parity tokens. Tokens that reach the pot (the splitter's `claimToken`, or sent directly) are not burned:
///         they are released and shared out exactly like the ETH, at the same rate and to the same lockers.
///
///         No owner and no withdrawal: ETH and tokens leave only as rewards claimed by lockers. The setter wallet
///         records the launched token once (`setToken`), after every launch setting is checked.
contract ParityLockerPot {
    using SafeTransferLib for ERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant WEEK = 1 weeks;
    uint16 public constant TAX_BPS = 300;
    /// @notice the most epochs one `release` call goes through; a later call continues
    uint256 public constant MAX_RELEASES = 52;

    address public immutable setter;
    address public immutable expectedDeployer;
    address public immutable splitter;
    ILaunchFactory public immutable factory;
    ParityLock public immutable lock;
    uint16 public immutable weeklyRateBps;
    uint16 public immutable targetShareBps;
    /// @notice the first epoch this pot releases: the one it was deployed in
    uint256 public immutable firstEpoch;

    ERC20 public token;
    /// @notice the next epoch to release; every epoch before it is released
    uint256 public nextEpoch;

    struct Release {
        uint256 eth;
        uint256 tokens;
        uint256 weight; // total lock weight at the epoch's start
        uint256 locked; // tokens locked through the epoch
        uint256 supply; // token supply when released
    }

    mapping(uint256 epoch => Release) public releases;
    mapping(uint256 epoch => mapping(address => bool)) public claimed;

    /// @notice released and not yet claimed
    uint256 public owedEth;
    uint256 public owedTokens;
    uint256 public totalReleasedEth;
    uint256 public totalReleasedTokens;
    uint256 public totalClaimedEth;
    uint256 public totalClaimedTokens;

    uint256 private _locked = 1;

    event TokenSet(address indexed token);
    event Released(uint256 indexed epoch, uint256 eth, uint256 tokens, uint256 locked, uint256 supply, uint256 weight);
    event Claimed(address indexed who, uint256 fromEpoch, uint256 toEpoch, uint256 eth, uint256 tokens);

    error NotSetter();
    error AlreadySet();
    error NotSet();
    error ZeroAddress();
    error BadParams();
    error SplitterNotWired();
    error WrongLockToken();
    error NotALaunch();
    error WrongDeployer(address deployer);
    error WrongRecipient(address recipient);
    error NotEthPaired();
    error WrongTax(uint16 bps);
    error BuybackOn();
    error NothingToRelease();
    error PayFailed();
    error Reentered();

    modifier nonReentrant() {
        if (_locked != 1) revert Reentered();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(
        address setter_,
        ILaunchFactory factory_,
        address splitter_,
        address expectedDeployer_,
        ParityLock lock_,
        uint16 weeklyRateBps_,
        uint16 targetShareBps_
    ) {
        if (
            setter_ == address(0) || address(factory_) == address(0) || splitter_ == address(0)
                || expectedDeployer_ == address(0) || address(lock_) == address(0)
        ) revert ZeroAddress();
        if (weeklyRateBps_ == 0 || weeklyRateBps_ > BPS || targetShareBps_ == 0 || targetShareBps_ > BPS) {
            revert BadParams();
        }
        setter = setter_;
        factory = factory_;
        splitter = splitter_;
        expectedDeployer = expectedDeployer_;
        lock = lock_;
        weeklyRateBps = weeklyRateBps_;
        targetShareBps = targetShareBps_;
        firstEpoch = block.timestamp / WEEK;
        nextEpoch = firstEpoch;
    }

    receive() external payable {}

    /// @notice The setter records the launched token, once. It must be the token ParityLock takes, launched by the
    ///         expected dev wallet with its fee paid to the splitter, 3%, paired with ETH, buyback off.
    function setToken(address t) external nonReentrant {
        if (msg.sender != setter) revert NotSetter();
        if (address(token) != address(0)) revert AlreadySet();
        if (t == address(0)) revert ZeroAddress();
        if (ISplitterView(splitter).pot() != address(this)) revert SplitterNotWired();
        if (address(lock.token()) != t) revert WrongLockToken();
        ILaunchFactory.Launch memory l = factory.getLaunchedToken(t);
        if (!l.exists || l.token != t) revert NotALaunch();
        if (l.deployer != expectedDeployer) revert WrongDeployer(l.deployer);
        if (l.creatorFeeRecipient != splitter) revert WrongRecipient(l.creatorFeeRecipient);
        if (l.pairToken != address(0)) revert NotEthPaired();
        if (l.creatorTaxBps != TAX_BPS) revert WrongTax(l.creatorTaxBps);
        if (l.buybackEnabled) revert BuybackOn();
        token = ERC20(t);
        emit TokenSet(t);
    }

    // ---------- release ----------

    /// @notice Releases every ended epoch not released yet, oldest first, up to MAX_RELEASES in one call. Anyone may
    ///         call it. Returns how many epochs it released.
    function release() external nonReentrant returns (uint256 count) {
        if (address(token) == address(0)) revert NotSet();
        uint256 current = block.timestamp / WEEK;
        uint256 start = nextEpoch;
        if (start >= current) revert NothingToRelease();
        lock.checkpoint();
        uint256 e = start;
        uint256 stop = current - e > MAX_RELEASES ? e + MAX_RELEASES : current;
        uint256 supply = token.totalSupply();
        uint256 freeEth = address(this).balance - owedEth;
        uint256 freeTokens = token.balanceOf(address(this)) - owedTokens;
        for (; e < stop; e++) {
            uint256 locked = lock.lockedAtEpochStart(e);
            uint256 weight = lock.totalWeightAtEpochStart(e);
            uint256 eth = _share(freeEth, locked, supply);
            uint256 toks = _share(freeTokens, locked, supply);
            if (weight == 0) (eth, toks) = (0, 0);
            releases[e] = Release(eth, toks, weight, locked, supply);
            freeEth -= eth;
            freeTokens -= toks;
            owedEth += eth;
            owedTokens += toks;
            totalReleasedEth += eth;
            totalReleasedTokens += toks;
            emit Released(e, eth, toks, locked, supply, weight);
        }
        nextEpoch = stop;
        count = stop - start;
    }

    // ---------- claim ----------

    /// @notice Claims the caller's rewards for every released epoch in [fromEpoch, toEpoch) not claimed yet. The range
    ///         is narrowed to the epochs this pot has released; later ones are left for later. ETH and tokens are sent
    ///         to the caller.
    function claim(uint256 fromEpoch, uint256 toEpoch) external nonReentrant returns (uint256 eth, uint256 toks) {
        if (fromEpoch < firstEpoch) fromEpoch = firstEpoch;
        if (toEpoch > nextEpoch) toEpoch = nextEpoch;
        for (uint256 e = fromEpoch; e < toEpoch; e++) {
            if (claimed[e][msg.sender]) continue;
            Release memory r = releases[e];
            if (r.weight == 0) continue;
            uint256 w = lock.weightAtEpochStart(msg.sender, e);
            if (w == 0) continue;
            claimed[e][msg.sender] = true;
            eth += FullMath.mulDiv(r.eth, w, r.weight);
            toks += FullMath.mulDiv(r.tokens, w, r.weight);
        }
        if (eth == 0 && toks == 0) return (0, 0);
        owedEth -= eth;
        owedTokens -= toks;
        totalClaimedEth += eth;
        totalClaimedTokens += toks;
        emit Claimed(msg.sender, fromEpoch, toEpoch, eth, toks);
        if (toks > 0) token.safeTransfer(msg.sender, toks);
        if (eth > 0) {
            (bool ok,) = msg.sender.call{value: eth}("");
            if (!ok) revert PayFailed();
        }
    }

    // ---------- views ----------

    /// @notice ETH in the pot that is not promised to anyone yet: what future epochs are released from.
    function potBalance() public view returns (uint256) {
        return address(this).balance - owedEth;
    }

    function potTokens() public view returns (uint256) {
        if (address(token) == address(0)) return 0;
        return token.balanceOf(address(this)) - owedTokens;
    }

    /// @notice The epoch running now; it can be released once it ends.
    function currentEpoch() public view returns (uint256) {
        return block.timestamp / WEEK;
    }

    /// @notice When the next epoch can be released: the end of the oldest epoch not released yet. At or before now
    ///         means it can be released now.
    function nextReleaseAt() public view returns (uint256) {
        return (nextEpoch + 1) * WEEK;
    }

    /// @notice How many ended epochs wait to be released.
    function releasable() external view returns (uint256) {
        uint256 c = currentEpoch();
        return c > nextEpoch ? c - nextEpoch : 0;
    }

    /// @notice The last released epoch and what it paid out (ETH and tokens). Zero before the first release.
    function lastRelease() public view returns (uint256 epoch, uint256 eth, uint256 toks) {
        if (nextEpoch == firstEpoch) return (0, 0, 0);
        epoch = nextEpoch - 1;
        Release memory r = releases[epoch];
        return (epoch, r.eth, r.tokens);
    }

    /// @notice Tokens in ParityLock locks that have not ended, the token's supply, and the locked share in basis
    ///         points. Zero before the token is set.
    function lockedShare() public view returns (uint256 locked, uint256 supply, uint256 shareBps) {
        if (address(token) == address(0)) return (0, 0, 0);
        locked = lock.lockedNow();
        supply = token.totalSupply();
        shareBps = supply == 0 ? 0 : (locked * BPS) / supply;
    }

    /// @notice What releasing the oldest waiting epoch would pay now, if it were ready.
    function preview() external view returns (uint256 eth, uint256 toks) {
        if (address(token) == address(0)) return (0, 0);
        uint256 e = nextEpoch;
        uint256 supply = token.totalSupply();
        // the epoch's own total once the lock has written it; before that, the locks of now as an estimate
        uint256 locked = e * WEEK <= lock.checkpointedTo() ? lock.lockedAtEpochStart(e) : lock.lockedNow();
        if (locked == 0) return (0, 0);
        return (_share(potBalance(), locked, supply), _share(potTokens(), locked, supply));
    }

    /// @notice Everything the site shows in one call.
    function stats()
        external
        view
        returns (
            uint256 inPot,
            uint256 lastEpoch,
            uint256 lastPaidEth,
            uint256 nextAt,
            uint256 locked,
            uint256 supply,
            uint256 shareBps
        )
    {
        inPot = potBalance();
        (lastEpoch, lastPaidEth,) = lastRelease();
        nextAt = nextReleaseAt();
        (locked, supply, shareBps) = lockedShare();
    }

    /// @notice What a holder can claim for released epochs in [fromEpoch, toEpoch).
    function claimable(address who, uint256 fromEpoch, uint256 toEpoch) public view returns (uint256 eth, uint256 toks) {
        if (fromEpoch < firstEpoch) fromEpoch = firstEpoch;
        if (toEpoch > nextEpoch) toEpoch = nextEpoch;
        for (uint256 e = fromEpoch; e < toEpoch; e++) {
            if (claimed[e][who]) continue;
            Release memory r = releases[e];
            if (r.weight == 0) continue;
            uint256 w = lock.weightAtEpochStart(who, e);
            if (w == 0) continue;
            eth += FullMath.mulDiv(r.eth, w, r.weight);
            toks += FullMath.mulDiv(r.tokens, w, r.weight);
        }
    }

    /// @notice What a holder can claim across every released epoch.
    function claimableAll(address who) external view returns (uint256 eth, uint256 toks) {
        return claimable(who, firstEpoch, nextEpoch);
    }

    // ---------- internals ----------

    /// @dev amount * weeklyRate * min(1, (locked / supply) / targetShare), rounded down
    function _share(uint256 amount, uint256 locked, uint256 supply) internal view returns (uint256) {
        if (amount == 0 || locked == 0 || supply == 0) return 0;
        uint256 rated = amount * weeklyRateBps;
        uint256 target = supply * targetShareBps;
        if (locked * BPS >= target) return rated / BPS;
        return FullMath.mulDiv(rated, locked, target);
    }
}
