// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "solmate/src/tokens/ERC20.sol";
import {SafeTransferLib} from "solmate/src/utils/SafeTransferLib.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {FullMath} from "v4-core/libraries/FullMath.sol";
import {SqrtPriceMath} from "v4-core/libraries/SqrtPriceMath.sol";
import {ModifyLiquidityParams} from "v4-core/types/PoolOperation.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";

import {ParityAuth} from "./governance/ParityAuth.sol";
import {ParityHook} from "./ParityHook.sol";
import {OracleLib} from "./libraries/OracleLib.sol";

/// @title ParityVault
/// @notice A managed liquidity position in one Parity pool, kept centred on the real price. Depositors receive shares;
///         the vault holds one v4 position plus whatever it could not place ("idle"), and the pool's fees.
///         - deposit: in kind, in the ratio of everything the vault holds, so a deposit can never take value from
///           existing holders whatever the pool's price is at that moment. The first deposit opens the range around
///           the real price.
///         - withdraw: in kind, a share of the position and a share of the idle tokens. Never paused.
///         - rebalance: anyone (the engine's keeper, normally) can move the range back around the real price once
///           the price has left it, or drifted past `driftBps` of its half-width, at most once per `cooldown`. It
///           only runs when the price feed can be trusted and the pool trades within `maxDeviationPips` of it, so a
///           manipulated or stale pool can never pick the new range.
///         The vault does not swap: what does not fit the new range waits idle and is added at the next deposit or
///         rebalance.
contract ParityVault is ERC20, IUnlockCallback, ParityAuth {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using SafeTransferLib for ERC20;

    uint256 public constant MIN_SHARES = 1_000; // locked in the vault on the first deposit
    uint24 public constant MAX_HALF_WIDTH = 20_000; // ticks
    uint32 public constant MAX_DEVIATION = 50_000; // pips

    IPoolManager public immutable poolManager;
    ParityHook public immutable hook;
    PoolId public immutable poolId;
    Currency public immutable currency0;
    Currency public immutable currency1;
    int24 public immutable tickSpacing;
    uint24 public immutable fee;

    int24 public tickLower;
    int24 public tickUpper;
    uint128 public liquidity;

    int24 public halfWidth; // ticks either side of the real price
    uint16 public driftBps; // re-centre when the centre is this share of the half-width away
    uint32 public maxDeviationPips; // pool price vs real price allowed for a rebalance or a first deposit
    uint32 public cooldown;
    uint64 public lastRebalance;
    bool public depositsPaused;

    uint256 private _locked = 1;

    enum Op {
        Poke,
        Add,
        Remove
    }

    event Deposit(address indexed who, uint256 shares, uint256 amount0, uint256 amount1);
    event Withdraw(address indexed who, uint256 shares, uint256 amount0, uint256 amount1);
    event Rebalanced(int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 refX96);
    event SettingsSet(int24 halfWidth, uint16 driftBps, uint32 maxDeviationPips, uint32 cooldown);
    event DepositsPaused(bool paused);

    error Reentered();
    error NotPoolManager();
    error Paused();
    error ZeroShares();
    error Slippage();
    error PriceUntrusted();
    error PoolOffPrice(uint256 gapPips);
    error NotNeeded();
    error TooSoon();
    error BadSettings();

    modifier nonReentrant() {
        if (_locked != 1) revert Reentered();
        _locked = 2;
        _;
        _locked = 1;
    }

    constructor(
        IPoolManager pm,
        ParityHook hook_,
        PoolKey memory key_,
        string memory name_,
        string memory symbol_,
        address owner_,
        address guardian_
    ) ERC20(name_, symbol_, 18) ParityAuth(owner_, guardian_) {
        poolManager = pm;
        hook = hook_;
        poolId = key_.toId();
        currency0 = key_.currency0;
        currency1 = key_.currency1;
        tickSpacing = key_.tickSpacing;
        fee = key_.fee;
        require(address(key_.hooks) == address(hook_), "not a Parity pool");
        halfWidth = (1_000 / key_.tickSpacing) * key_.tickSpacing; // about ±10% in price
        driftBps = 5_000;
        maxDeviationPips = 10_000; // 1%
        cooldown = 10 minutes;
    }

    function key() public view returns (PoolKey memory) {
        return PoolKey(currency0, currency1, fee, tickSpacing, hook);
    }

    // ---------- settings ----------

    function setSettings(int24 half, uint16 drift, uint32 maxDev, uint32 cool) external onlyOwner {
        if (half < tickSpacing || half > int24(MAX_HALF_WIDTH) || half % tickSpacing != 0) revert BadSettings();
        if (drift == 0 || drift > 10_000 || maxDev == 0 || maxDev > MAX_DEVIATION || cool > 1 days) revert BadSettings();
        halfWidth = half;
        driftBps = drift;
        maxDeviationPips = maxDev;
        cooldown = cool;
        emit SettingsSet(half, drift, maxDev, cool);
    }

    function pauseDeposits(bool p) external onlyGuardian {
        depositsPaused = p;
        emit DepositsPaused(p);
    }

    // ---------- views ----------

    function idle() public view returns (uint256 a0, uint256 a1) {
        a0 = currency0.balanceOf(address(this));
        a1 = currency1.balanceOf(address(this));
    }

    /// @notice Everything the vault holds at the pool's current price: the position plus idle (fees not yet
    ///         collected are left out; every deposit, withdrawal and rebalance collects them first).
    function totals() public view returns (uint256 t0, uint256 t1) {
        (t0, t1) = idle();
        if (liquidity > 0) {
            (uint160 sqrtP,,,) = poolManager.getSlot0(poolId);
            (uint256 p0, uint256 p1) = _amountsFor(sqrtP, TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), liquidity);
            t0 += p0;
            t1 += p1;
        }
    }

    /// @notice The real price as a tick, and whether a rebalance may run now (price trusted, pool close to it).
    function oracleTick() public view returns (int24 tick, uint256 refX96, bool usable, uint256 gapPips) {
        bool fault;
        (refX96, fault) = hook.referencePrice(poolId);
        if (refX96 == 0) return (0, 0, false, 1e6);
        uint256 s = FixedPointMathLib.sqrt(refX96 * OracleLib.Q96);
        if (s < TickMath.MIN_SQRT_PRICE || s >= TickMath.MAX_SQRT_PRICE) return (0, refX96, false, 1e6);
        tick = TickMath.getTickAtSqrtPrice(uint160(s));
        (uint160 sqrtP,,,) = poolManager.getSlot0(poolId);
        gapPips = OracleLib.gapPips(OracleLib.sqrtToPriceX96(sqrtP), refX96);
        usable = !fault && gapPips <= maxDeviationPips;
    }

    /// @notice Whether the range should move back around the real price now (what the keeper checks).
    function needsRebalance() public view returns (bool) {
        if (totalSupply == 0 || block.timestamp < lastRebalance + cooldown) return false;
        (int24 t, , bool usable,) = oracleTick();
        if (!usable) return false;
        if (liquidity == 0) return true;
        (, int24 cur,,) = poolManager.getSlot0(poolId);
        if (cur < tickLower || cur >= tickUpper) return true;
        int24 centre = (tickLower + tickUpper) / 2;
        int256 drift = int256(t) - int256(centre);
        if (drift < 0) drift = -drift;
        return uint256(drift) * 10_000 > uint256(int256(halfWidth)) * driftBps;
    }

    // ---------- deposit, withdraw, rebalance ----------

    function deposit(uint256 amount0Max, uint256 amount1Max, uint256 minShares) external nonReentrant returns (uint256 shares) {
        if (depositsPaused || hook.paused()) revert Paused();
        if (liquidity > 0) _unlock(Op.Poke, 0, 0, 0);
        uint256 supply = totalSupply;
        uint256 need0;
        uint256 need1;
        if (supply == 0) {
            (int24 t,, bool usable, uint256 g) = oracleTick();
            if (!usable) revert PoolOffPrice(g);
            need0 = amount0Max;
            need1 = amount1Max;
            _pull(need0, need1);
            (tickLower, tickUpper) = _rangeAround(t);
            _deploy();
            if (liquidity <= MIN_SHARES) revert ZeroShares();
            shares = liquidity - MIN_SHARES;
            _mint(address(this), MIN_SHARES);
            lastRebalance = uint64(block.timestamp);
        } else {
            (uint256 t0, uint256 t1) = totals();
            shares = type(uint256).max;
            if (t0 > 0) shares = FullMath.mulDiv(amount0Max, supply, t0);
            if (t1 > 0) {
                uint256 s1 = FullMath.mulDiv(amount1Max, supply, t1);
                if (s1 < shares) shares = s1;
            }
            if (shares == type(uint256).max || shares == 0) revert ZeroShares();
            need0 = FullMath.mulDivRoundingUp(t0, shares, supply);
            need1 = FullMath.mulDivRoundingUp(t1, shares, supply);
            if (need0 > amount0Max || need1 > amount1Max) revert Slippage();
            _pull(need0, need1);
            _deploy();
        }
        if (shares < minShares || shares == 0) revert Slippage();
        _mint(msg.sender, shares);
        emit Deposit(msg.sender, shares, need0, need1);
    }

    function withdraw(uint256 shares, uint256 min0, uint256 min1, address to) external nonReentrant returns (uint256 out0, uint256 out1) {
        if (shares == 0) revert ZeroShares();
        if (liquidity > 0) _unlock(Op.Poke, 0, 0, 0);
        uint256 supply = totalSupply;
        (uint256 i0, uint256 i1) = idle();
        out0 = FullMath.mulDiv(i0, shares, supply);
        out1 = FullMath.mulDiv(i1, shares, supply);
        uint128 l = uint128(FullMath.mulDiv(liquidity, shares, supply));
        _burn(msg.sender, shares);
        if (l > 0) {
            (uint256 b0, uint256 b1) = idle();
            _unlock(Op.Remove, tickLower, tickUpper, l);
            liquidity -= l;
            (uint256 a0, uint256 a1) = idle();
            out0 += a0 - b0;
            out1 += a1 - b1;
        }
        if (out0 < min0 || out1 < min1) revert Slippage();
        if (out0 > 0) ERC20(Currency.unwrap(currency0)).safeTransfer(to, out0);
        if (out1 > 0) ERC20(Currency.unwrap(currency1)).safeTransfer(to, out1);
        emit Withdraw(msg.sender, shares, out0, out1);
    }

    function rebalance() external nonReentrant {
        if (!needsRebalance()) revert NotNeeded();
        (int24 t, uint256 refX96,,) = oracleTick();
        if (liquidity > 0) {
            _unlock(Op.Remove, tickLower, tickUpper, liquidity);
            liquidity = 0;
        }
        (tickLower, tickUpper) = _rangeAround(t);
        _deploy();
        lastRebalance = uint64(block.timestamp);
        emit Rebalanced(tickLower, tickUpper, liquidity, refX96);
    }

    // ---------- internals ----------

    /// @dev Token amounts held by `l` between two sqrt prices at the current one, rounded down.
    function _amountsFor(uint160 sqrtP, uint160 a, uint160 b, uint128 l) internal pure returns (uint256 x, uint256 y) {
        if (sqrtP <= a) {
            x = SqrtPriceMath.getAmount0Delta(a, b, l, false);
        } else if (sqrtP < b) {
            x = SqrtPriceMath.getAmount0Delta(sqrtP, b, l, false);
            y = SqrtPriceMath.getAmount1Delta(a, sqrtP, l, false);
        } else {
            y = SqrtPriceMath.getAmount1Delta(a, b, l, false);
        }
    }

    function _rangeAround(int24 t) internal view returns (int24 lo, int24 hi) {
        int24 mid = (t / tickSpacing) * tickSpacing;
        lo = mid - halfWidth;
        hi = mid + halfWidth;
        int24 minT = (TickMath.MIN_TICK / tickSpacing + 1) * tickSpacing;
        int24 maxT = (TickMath.MAX_TICK / tickSpacing - 1) * tickSpacing;
        if (lo < minT) lo = minT;
        if (hi > maxT) hi = maxT;
    }

    function _pull(uint256 a0, uint256 a1) internal {
        if (a0 > 0) ERC20(Currency.unwrap(currency0)).safeTransferFrom(msg.sender, address(this), a0);
        if (a1 > 0) ERC20(Currency.unwrap(currency1)).safeTransferFrom(msg.sender, address(this), a1);
    }

    /// @dev Adds as much of the idle tokens as fit the current range.
    function _deploy() internal {
        (uint160 sqrtP,,,) = poolManager.getSlot0(poolId);
        (uint256 i0, uint256 i1) = idle();
        uint128 l = LiquidityAmounts.getLiquidityForAmounts(sqrtP, TickMath.getSqrtPriceAtTick(tickLower), TickMath.getSqrtPriceAtTick(tickUpper), i0, i1);
        if (l == 0) return;
        _unlock(Op.Add, tickLower, tickUpper, l);
        liquidity += l;
    }

    function _unlock(Op op, int24 lo, int24 hi, uint128 l) internal {
        poolManager.unlock(abi.encode(op, lo, hi, l));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (Op op, int24 lo, int24 hi, uint128 l) = abi.decode(data, (Op, int24, int24, uint128));
        int256 delta = op == Op.Add ? int256(uint256(l)) : op == Op.Remove ? -int256(uint256(l)) : int256(0);
        (int24 a, int24 b) = op == Op.Poke ? (tickLower, tickUpper) : (lo, hi);
        (BalanceDelta d,) = poolManager.modifyLiquidity(key(), ModifyLiquidityParams({tickLower: a, tickUpper: b, liquidityDelta: delta, salt: bytes32(0)}), "");
        _settle(currency0, d.amount0());
        _settle(currency1, d.amount1());
        return "";
    }

    function _settle(Currency c, int128 amt) internal {
        if (amt < 0) {
            poolManager.sync(c);
            ERC20(Currency.unwrap(c)).safeTransfer(address(poolManager), uint256(uint128(-amt)));
            poolManager.settle();
        } else if (amt > 0) {
            poolManager.take(c, address(this), uint256(uint128(amt)));
        }
    }
}
