// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {LiquidityAmounts} from "v4-periphery/src/libraries/LiquidityAmounts.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";
import {RH} from "./Addresses.sol";
import {OracleLib} from "../src/libraries/OracleLib.sol";
import {IChainlinkFeed, IERC20Meta} from "../src/interfaces/IExternal.sol";

interface IPermit2Approve {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface IPositionManagerLike {
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
}

/// @notice Opens the flagship pools, NVDA/USDG and SPY/USDG, through the Parity hook at the real price read from
///         Chainlink in this same transaction, and optionally seeds each with a position of ±25% around that price
///         through Uniswap's PositionManager. Seed amounts are raw units from the environment (0 or unset: no seed).
contract Pools is Script {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    int24 internal constant SPACING = 10;
    int24 internal constant HALF_RANGE = 2230; // ticks: about ±25% in price

    struct Flagship {
        string name;
        address stock;
        address feed;
        uint256 stockAmount;
        uint256 usdgAmount;
    }

    function keyOf(address stock, address hook) public pure returns (PoolKey memory k, bool stockIs0) {
        stockIs0 = stock < RH.USDG;
        (address c0, address c1) = stockIs0 ? (stock, RH.USDG) : (RH.USDG, stock);
        k = PoolKey(Currency.wrap(c0), Currency.wrap(c1), 0x800000, SPACING, IHooks(hook));
    }

    function refSqrt(address feed, bool stockIs0) public view returns (uint160) {
        (, int256 s,,,) = IChainlinkFeed(feed).latestRoundData();
        (, int256 q,,,) = IChainlinkFeed(RH.FEED_USDG_USD).latestRoundData();
        uint256 px = stockIs0
            ? OracleLib.priceX96(uint256(s), 8, 18, uint256(q), 8, 6)
            : OracleLib.priceX96(uint256(q), 8, 6, uint256(s), 8, 18);
        return uint160(FixedPointMathLib.sqrt(px * 2 ** 96));
    }

    function run() external {
        require(block.chainid == RH.CHAIN_ID, "not Robinhood Chain");
        address hook = vm.envAddress("PARITY_HOOK");
        Flagship[2] memory f = [
            Flagship("NVDA/USDG", RH.NVDA, RH.FEED_NVDA, vm.envOr("NVDA_SEED_STOCK", uint256(0)), vm.envOr("NVDA_SEED_USDG", uint256(0))),
            Flagship("SPY/USDG", RH.SPY, RH.FEED_SPY, vm.envOr("SPY_SEED_STOCK", uint256(0)), vm.envOr("SPY_SEED_USDG", uint256(0)))
        ];
        IPoolManager pm = IPoolManager(RH.POOL_MANAGER);
        vm.startBroadcast(msg.sender);
        for (uint256 i; i < 2; i++) {
            (PoolKey memory k, bool stockIs0) = keyOf(f[i].stock, hook);
            PoolId id = k.toId();
            (uint160 existing,,,) = pm.getSlot0(id);
            if (existing == 0) pm.initialize(k, refSqrt(f[i].feed, stockIs0));
            if (f[i].stockAmount > 0 && f[i].usdgAmount > 0) _seed(k, stockIs0, f[i].stockAmount, f[i].usdgAmount);
            console2.log(f[i].name);
            console2.logBytes32(PoolId.unwrap(id));
        }
        vm.stopBroadcast();
        for (uint256 i; i < 2; i++) {
            (PoolKey memory k,) = keyOf(f[i].stock, hook);
            (uint160 sqrtP,,,) = pm.getSlot0(k.toId());
            require(sqrtP != 0, "pool not open");
        }
    }

    function _seed(PoolKey memory k, bool stockIs0, uint256 stockAmount, uint256 usdgAmount) internal {
        IPoolManager pm = IPoolManager(RH.POOL_MANAGER);
        (uint160 sqrtP, int24 tick,,) = pm.getSlot0(k.toId());
        int24 mid = (tick / SPACING) * SPACING;
        int24 lo = mid - HALF_RANGE;
        int24 hi = mid + HALF_RANGE;
        (uint256 a0, uint256 a1) = stockIs0 ? (stockAmount, usdgAmount) : (usdgAmount, stockAmount);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(sqrtP, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1);
        address[2] memory toks = [Currency.unwrap(k.currency0), Currency.unwrap(k.currency1)];
        for (uint256 j; j < 2; j++) {
            IERC20Meta(toks[j]).approve(RH.PERMIT2, type(uint256).max);
            IPermit2Approve(RH.PERMIT2).approve(toks[j], RH.POSITION_MANAGER, type(uint160).max, uint48(block.timestamp + 1 hours));
        }
        bytes memory actions = abi.encodePacked(uint8(0x02), uint8(0x0d)); // MINT_POSITION, SETTLE_PAIR
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(k, lo, hi, uint256(liq), uint128(a0 + 1), uint128(a1 + 1), msg.sender, bytes(""));
        params[1] = abi.encode(k.currency0, k.currency1);
        IPositionManagerLike(RH.POSITION_MANAGER).modifyLiquidities(abi.encode(actions, params), block.timestamp + 600);
    }
}
