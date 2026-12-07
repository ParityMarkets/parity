// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "v4-core/types/BeforeSwapDelta.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {SqrtPriceMath} from "v4-core/libraries/SqrtPriceMath.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";

import {ParityAuth} from "./governance/ParityAuth.sol";
import {AssetRegistry} from "./AssetRegistry.sol";
import {MarketClock} from "./MarketClock.sol";
import {OracleLib} from "./libraries/OracleLib.sol";
import {FeeMath} from "./libraries/FeeMath.sol";
import {IStockToken} from "./interfaces/IExternal.sol";

interface IFeeSink {
    function notifyFee(PoolId id, Currency currency, uint256 amount) external;
}

/// @title ParityHook
/// @notice A Uniswap v4 hook for Robinhood stock tokens. Before every swap it reads the real price (Chainlink, through
///         the AssetRegistry) and the market clock (MarketClock), and sets the swap's fee:
///           - every swap pays the low fee
///           - a swap that moves the pool toward the real price (it takes a stale price) pays the average gap along
///             its path beyond the feed's own noise band
///           - while the market cannot check the price, a swap that pushes the pool away from it pays a guard that
///             depends on the session and grows with the hours closed, plus more around earnings
///           - a trader who reverses their own swap in the same block, after someone else traded in between, pays the
///             price move back (sandwich guard)
///           - new pools start with a launch fee that steps down to nothing over their first minute
///         The fee is split inside the swap: the LP fee through v4's dynamic fee override, the voter share taken as a
///         hook fee and sent to the FeeDistributor. docs/specs/fee.md explains every number.
///
///         Real tokens only: a pool can open only for a listed stock and a listed quote token (USDG, WETH), only with
///         a dynamic fee, and only at a starting price close to the real one. Swaps stop when the stock is halted, its
///         price feed is paused by the issuer, or the guardian pauses the pool or the hook. Removing liquidity is never
///         stopped.
contract ParityHook is IHooks, ParityAuth {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    // hard bounds on what the timelock can set (docs/specs/fee.md)
    uint32 public constant MAX_LOW_FEE = 3_000;
    uint32 public constant MAX_GUARD = 20_000;
    uint32 public constant MAX_CLOSED_GUARD = 30_000;
    uint32 public constant MAX_PER_HOUR = 1_000;
    uint32 public constant MAX_TOTAL_FEE = 150_000;
    uint32 public constant MAX_GAP_BOUND = 500_000;
    uint32 public constant MAX_VOTER_SHARE_BPS = 3_000;
    uint32 public constant MAX_LAUNCH_FEE = 100_000;
    uint32 public constant MAX_LAUNCH_WINDOW = 3_600;
    uint256 public constant SEQUENCER_GRACE = 1 hours;

    IPoolManager public immutable poolManager;
    AssetRegistry public immutable registry;
    MarketClock public immutable clock;

    FeeMath.Params internal _params;
    address public distributor;
    address public sequencerFeed;
    bool public paused;
    mapping(address => bool) public sharedRouter;

    struct PoolInfo {
        address stock;
        bool stockIs0;
        bool paused;
        uint40 createdAt;
        address quote;
        uint64 lastBlock;
        address lastOrigin;
    }

    mapping(PoolId => PoolInfo) public pools;
    /// @dev Per pool and trader: the block, the direction and the price right after their last swap.
    mapping(PoolId => mapping(address => uint256)) internal _marks;

    // transient slot that carries the fee from beforeSwap to afterSwap within the same swap
    bytes32 internal constant FEE_SLOT = keccak256("parity.hook.fee");

    struct Quote {
        uint256 total;
        uint256 low;
        uint256 gap;
        uint256 guard;
        uint256 reversal;
        uint256 launch;
        uint256 voterPips;
        bool fault;
        bool toward;
        uint8 session;
        uint256 gapPre;
        uint256 refX96;
        uint256 poolX96;
    }

    event PoolOpened(PoolId indexed id, address indexed stock, address indexed quote, bool stockIs0);
    event SwapFee(
        PoolId indexed id,
        address indexed trader,
        bool zeroForOne,
        uint24 total,
        uint24 gap,
        uint24 guard,
        uint24 reversal,
        uint24 launch,
        uint8 session,
        uint32 gapPre,
        bool fault,
        uint256 voterFee
    );
    event ParamsSet(FeeMath.Params params);
    event DistributorSet(address distributor);
    event SequencerFeedSet(address feed);
    event SharedRouterSet(address router, bool shared);
    event Paused(bool paused);
    event PoolPaused(PoolId indexed id, bool paused);

    error NotPoolManager();
    error NotThisHook();
    error NotDynamicFee();
    error PairNotListed();
    error PriceUnavailable();
    error StartPriceOff(uint256 gapPips);
    error SwapsPaused();
    error StockHalted();
    error BadParams();
    error UnknownPool();
    error HookNotImplemented();

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        _;
    }

    constructor(IPoolManager pm, AssetRegistry registry_, MarketClock clock_, address owner_, address guardian_)
        ParityAuth(owner_, guardian_)
    {
        poolManager = pm;
        registry = registry_;
        clock = clock_;
        _params = FeeMath.defaults();
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: true,
            afterInitialize: false,
            beforeAddLiquidity: true,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false,
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: true,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // ---------- settings ----------

    function params() external view returns (FeeMath.Params memory) {
        return _params;
    }

    function setParams(FeeMath.Params calldata p) external onlyOwner {
        if (
            p.lowFee > MAX_LOW_FEE || p.capturePips > 1e6 || p.guardPre > MAX_GUARD || p.guardAfter > MAX_GUARD
                || p.guardOvernight > MAX_GUARD || p.guardClosedStart > MAX_GUARD || p.guardClosedPerHour > MAX_PER_HOUR
                || p.guardClosedMax > MAX_CLOSED_GUARD || p.guardWithReference > MAX_GUARD
                || p.guardEarnings > MAX_CLOSED_GUARD || p.maxFee > MAX_TOTAL_FEE || p.faultFee > p.maxFee
                || p.maxGapPips > MAX_GAP_BOUND || p.maxGapPips == 0 || p.voterShareBps > MAX_VOTER_SHARE_BPS
                || p.launchFeeStart > MAX_LAUNCH_FEE || p.launchWindow > MAX_LAUNCH_WINDOW || p.initGapPips > MAX_GAP_BOUND
                || p.lowFee > p.maxFee || (p.launchWindow > 0 && p.launchSteps == 0)
        ) revert BadParams();
        _params = p;
        emit ParamsSet(p);
    }

    function setDistributor(address d) external onlyOwner {
        distributor = d;
        emit DistributorSet(d);
    }

    function setSequencerFeed(address f) external onlyOwner {
        sequencerFeed = f;
        emit SequencerFeedSet(f);
    }

    /// @notice A router many people swap through (the Universal Router): the sandwich guard then keys on the
    ///         transaction's origin only, never on the router itself.
    function setSharedRouter(address r, bool shared) external onlyOwner {
        sharedRouter[r] = shared;
        emit SharedRouterSet(r, shared);
    }

    function pause(bool p) external onlyGuardian {
        paused = p;
        emit Paused(p);
    }

    function pausePool(PoolId id, bool p) external onlyGuardian {
        if (pools[id].stock == address(0)) revert UnknownPool();
        pools[id].paused = p;
        emit PoolPaused(id, p);
    }

    // ---------- hooks ----------

    function beforeInitialize(address, PoolKey calldata key, uint160 sqrtPriceX96)
        external
        onlyPoolManager
        returns (bytes4)
    {
        if (address(key.hooks) != address(this)) revert NotThisHook();
        if (key.fee != LPFeeLibrary.DYNAMIC_FEE_FLAG) revert NotDynamicFee();
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        (bool ok, bool stockIs0) = registry.pairAllowed(c0, c1);
        if (!ok) revert PairNotListed();
        PoolInfo memory p = PoolInfo({
            stock: stockIs0 ? c0 : c1,
            stockIs0: stockIs0,
            paused: false,
            createdAt: uint40(block.timestamp),
            quote: stockIs0 ? c1 : c0,
            lastBlock: 0,
            lastOrigin: address(0)
        });
        // the opening price must be close to the real one: a pool cannot start life mispriced
        (uint256 refX96,,, bool fault) = _reference(p);
        if (fault || refX96 == 0) revert PriceUnavailable();
        uint256 g = _gap(OracleLib.sqrtToPriceX96(sqrtPriceX96), refX96, stockIs0);
        if (g > _params.initGapPips) revert StartPriceOff(g);
        PoolId id = key.toId();
        pools[id] = p;
        emit PoolOpened(id, p.stock, p.quote, stockIs0);
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address, PoolKey calldata key, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (paused || pools[key.toId()].paused) revert SwapsPaused();
        return IHooks.beforeAddLiquidity.selector;
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata sp, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        PoolInfo storage p = pools[id];
        Quote memory q = _quoteView(id, p, sp.zeroForOne, sp.amountSpecified, sp.sqrtPriceLimitX96, tx.origin, sender);
        uint256 lpFee = q.total - q.voterPips;
        uint256 packed = q.total | (q.gap << 24) | (q.guard << 48) | (q.reversal << 72) | (q.launch << 96)
            | (uint256(q.session) << 120) | ((q.gapPre > type(uint32).max ? type(uint32).max : q.gapPre) << 128)
            | ((q.fault ? uint256(1) : 0) << 160) | (q.voterPips << 168) | (uint256(1) << 255);
        bytes32 slot = FEE_SLOT;
        assembly ("memory-safe") {
            tstore(slot, packed)
        }
        return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, uint24(lpFee) | LPFeeLibrary.OVERRIDE_FEE_FLAG);
    }

    function afterSwap(address sender, PoolKey calldata key, SwapParams calldata sp, BalanceDelta delta, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, int128)
    {
        bytes32 slot = FEE_SLOT;
        uint256 packed;
        assembly ("memory-safe") {
            packed := tload(slot)
            tstore(slot, 0)
        }
        PoolId id = key.toId();
        uint256 voterPips = (packed >> 168) & 0xffffff;
        uint256 hookFee;
        address d = distributor;
        if (voterPips > 0 && d != address(0)) {
            // the unspecified side: the output of an exact-input swap, the input of an exact-output swap
            bool specifiedIs0 = (sp.amountSpecified < 0) == sp.zeroForOne;
            int128 amt = specifiedIs0 ? delta.amount1() : delta.amount0();
            uint256 abs = amt < 0 ? uint256(uint128(-amt)) : uint256(uint128(amt));
            hookFee = (abs * voterPips) / 1e6;
            if (hookFee > 0) {
                Currency c = specifiedIs0 ? key.currency1 : key.currency0;
                poolManager.take(c, d, hookFee);
                IFeeSink(d).notifyFee(id, c, hookFee);
            }
        }
        _mark(id, sender, sp.zeroForOne);
        emit SwapFee(
            id,
            tx.origin,
            sp.zeroForOne,
            uint24(packed),
            uint24(packed >> 24),
            uint24(packed >> 48),
            uint24(packed >> 72),
            uint24(packed >> 96),
            uint8(packed >> 120),
            uint32(packed >> 128),
            ((packed >> 160) & 1) == 1,
            hookFee
        );
        return (IHooks.afterSwap.selector, int128(int256(hookFee)));
    }

    // ---------- the fee ----------

    /// @notice What a swap would pay right now, part by part, for the site, the SDK and the engine. The sandwich part
    ///         is computed for `trader` as if it sent the swap itself.
    function previewFee(PoolKey calldata key, bool zeroForOne, int256 amountSpecified, address trader)
        external
        view
        returns (Quote memory q)
    {
        PoolId id = key.toId();
        PoolInfo storage p = pools[id];
        if (p.stock == address(0)) revert UnknownPool();
        uint160 limit = zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        q = _quoteView(id, p, zeroForOne, amountSpecified, limit, trader, trader);
    }

    /// @notice The pool's reference price (raw token1 per token0, Q96) and whether it cannot be trusted right now.
    ///         Managed vaults centre their range on it.
    function referencePrice(PoolId id) external view returns (uint256 refX96, bool fault) {
        PoolInfo memory p = pools[id];
        if (p.stock == address(0)) revert UnknownPool();
        (refX96,,, fault) = _reference(p);
    }

    function _quoteView(
        PoolId id,
        PoolInfo storage p,
        bool zeroForOne,
        int256 amountSpecified,
        uint160 limit,
        address origin,
        address sender
    ) internal view returns (Quote memory q) {
        if (p.stock == address(0)) revert UnknownPool();
        if (paused || p.paused) revert SwapsPaused();
        PoolInfo memory pm = p;
        (AssetRegistry.Asset memory s, AssetRegistry.Asset memory qa) = registry.pair(pm.stock, pm.quote);
        if (s.halted || !s.listed || !qa.listed || _tokenPaused(pm.stock)) revert StockHalted();

        FeeMath.Inputs memory i;
        (uint8 session, uint256 closedFor, bool earnings) = clock.context(pm.stock, block.timestamp);
        i.session = session;
        i.closedFor = closedFor;
        i.earnings = earnings;
        i.band = s.bandPips;
        (q.refX96, i.refFeed,, i.fault) = _reference(pm);

        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        q.poolX96 = OracleLib.sqrtToPriceX96(sqrtP);
        if (q.refX96 > 0) {
            i.gapPre = _gap(q.poolX96, q.refX96, pm.stockIs0);
            if (i.gapPre > _params.maxGapPips) i.fault = true;
            i.toward = (q.poolX96 > q.refX96 && zeroForOne) || (q.poolX96 < q.refX96 && !zeroForOne);
            uint160 post = _estimate(sqrtP, poolManager.getLiquidity(id), zeroForOne, amountSpecified, limit);
            uint256 postX96 = OracleLib.sqrtToPriceX96(post);
            i.gapPost = _gap(postX96, q.refX96, pm.stockIs0);
            i.crosses = i.toward && postX96 != q.refX96 && ((q.poolX96 > q.refX96) != (postX96 > q.refX96));
        } else {
            i.fault = true;
        }
        i.reversal = _reversal(id, pm, sqrtP, zeroForOne, origin, sender);
        i.sinceLaunch = block.timestamp - pm.createdAt;

        FeeMath.Params memory prm = _params;
        FeeMath.Out memory o = FeeMath.compute(prm, i);
        q.total = o.total;
        q.low = o.low;
        q.gap = o.gap;
        q.guard = o.guard;
        q.reversal = o.reversal;
        q.launch = o.launch;
        q.voterPips = distributor == address(0) ? 0 : FeeMath.voterPart(prm, o.total);
        q.fault = i.fault;
        q.toward = i.toward;
        q.session = session;
        q.gapPre = i.gapPre;
    }

    /// @dev The gap in the stock's own price (quote per stock), whichever side of the pool the stock is on. The raw
    ///      price is token1 per token0, so when the stock is token1 the raw price is its inverse:
    ///      |1/pool - 1/ref| / (1/ref) = |ref - pool| / pool.
    function _gap(uint256 poolX96, uint256 refX96, bool stockIs0) internal pure returns (uint256) {
        return stockIs0 ? OracleLib.gapPips(poolX96, refX96) : OracleLib.gapPips(refX96, poolX96);
    }

    /// @dev The reference price of the pool in raw Q96 (token1 per token0), whether it came from the 24/7 feed, and
    ///      whether it cannot be trusted. Never reverts.
    function _reference(PoolInfo memory p)
        internal
        view
        returns (uint256 refX96, bool refFeed, uint8 session, bool fault)
    {
        (AssetRegistry.Asset memory s, AssetRegistry.Asset memory q) = registry.pair(p.stock, p.quote);
        session = clock.sessionAt(block.timestamp);
        OracleLib.Reading memory qr = OracleLib.read(q.feed);
        if (!qr.ok || block.timestamp - qr.updatedAt > q.heartbeat) fault = true;
        if (!OracleLib.sequencerUp(sequencerFeed, SEQUENCER_GRACE)) fault = true;

        OracleLib.Reading memory sr;
        uint8 sDec = s.feedDecimals;
        if (session == FeeMath.CLOSED && s.closedFeed != address(0)) {
            OracleLib.Reading memory cr = OracleLib.read(s.closedFeed);
            if (cr.ok && block.timestamp - cr.updatedAt <= s.closedHeartbeat) {
                sr = cr;
                sDec = s.closedFeedDecimals;
                refFeed = true;
            }
        }
        if (!refFeed) {
            sr = OracleLib.read(s.feed);
            if (!sr.ok) {
                fault = true;
            } else if (block.timestamp - sr.updatedAt > s.heartbeat) {
                // the wall clock says old; count only the time the market was live
                if (clock.liveSecondsBetween(sr.updatedAt, block.timestamp) > s.heartbeat) fault = true;
            }
        }
        if (!sr.ok || !qr.ok) return (0, refFeed, session, true);
        refX96 = p.stockIs0
            ? OracleLib.priceX96(sr.answer, sDec, s.decimals, qr.answer, q.feedDecimals, q.decimals)
            : OracleLib.priceX96(qr.answer, q.feedDecimals, q.decimals, sr.answer, sDec, s.decimals);
    }

    /// @dev The price after the swap, from the in-range liquidity only, never past the swap's own price limit. An
    ///      amount the math cannot place (no liquidity, more than the range holds) ends at the limit.
    function _estimate(uint160 sqrtP, uint128 liquidity, bool zeroForOne, int256 amountSpecified, uint160 limit)
        internal
        view
        returns (uint160 post)
    {
        post = limit;
        if (liquidity == 0 || amountSpecified == 0) return amountSpecified == 0 ? sqrtP : limit;
        try this.estimatePost(sqrtP, liquidity, zeroForOne, amountSpecified) returns (uint160 e) {
            post = e;
        } catch {}
        if (zeroForOne ? post < limit : post > limit) post = limit;
    }

    /// @notice Pure helper for _estimate, external so a failure can be caught.
    function estimatePost(uint160 sqrtP, uint128 liquidity, bool zeroForOne, int256 amountSpecified)
        external
        pure
        returns (uint160)
    {
        if (amountSpecified < 0) {
            return SqrtPriceMath.getNextSqrtPriceFromInput(sqrtP, liquidity, uint256(-amountSpecified), zeroForOne);
        }
        return SqrtPriceMath.getNextSqrtPriceFromOutput(sqrtP, liquidity, uint256(amountSpecified), zeroForOne);
    }

    /// @dev The sandwich guard. If this trader (by origin, or by direct caller unless it is a shared router) swapped
    ///      the other way earlier in this block and someone else has swapped since, the move since their own swap is
    ///      charged back.
    function _reversal(PoolId id, PoolInfo memory p, uint160 sqrtP, bool zeroForOne, address origin, address sender)
        internal
        view
        returns (uint256)
    {
        if (p.lastBlock == block.number && p.lastOrigin == origin) return 0; // nobody traded in between
        uint256 best = _reversalOf(_marks[id][origin], sqrtP, zeroForOne);
        if (sender != origin && !sharedRouter[sender]) {
            uint256 viaSender = _reversalOf(_marks[id][sender], sqrtP, zeroForOne);
            if (viaSender > best) best = viaSender;
        }
        return best;
    }

    function _reversalOf(uint256 mark, uint160 sqrtP, bool zeroForOne) internal view returns (uint256) {
        if (mark == 0 || uint64(mark) != uint64(block.number)) return 0;
        bool earlierZeroForOne = ((mark >> 64) & 1) == 1;
        if (earlierZeroForOne == zeroForOne) return 0;
        uint160 then = uint160(mark >> 65);
        return OracleLib.gapPips(OracleLib.sqrtToPriceX96(sqrtP), OracleLib.sqrtToPriceX96(then));
    }

    function _mark(PoolId id, address sender, bool zeroForOne) internal {
        (uint160 sqrtAfter,,,) = poolManager.getSlot0(id);
        uint256 m = uint256(uint64(block.number)) | ((zeroForOne ? uint256(1) : 0) << 64) | (uint256(sqrtAfter) << 65);
        _marks[id][tx.origin] = m;
        if (sender != tx.origin && !sharedRouter[sender]) _marks[id][sender] = m;
        PoolInfo storage p = pools[id];
        p.lastBlock = uint64(block.number);
        p.lastOrigin = tx.origin;
    }

    /// @dev Robinhood's stock tokens expose the issuer's pauses. A token without these functions is not paused.
    function _tokenPaused(address token) internal view returns (bool) {
        (bool ok, bytes memory r) = token.staticcall(abi.encodeCall(IStockToken.oraclePaused, ()));
        if (ok && r.length >= 32 && abi.decode(r, (bool))) return true;
        (ok, r) = token.staticcall(abi.encodeCall(IStockToken.paused, ()));
        return ok && r.length >= 32 && abi.decode(r, (bool));
    }

    // ---------- unused hook points (their permission bits are off, so the PoolManager never calls them) ----------

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
