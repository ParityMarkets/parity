// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {console2} from "forge-std/console2.sol";
import {ForkBase} from "./ForkBase.sol";
import {RH} from "../../script/Addresses.sol";
import {DeployLib} from "../../script/DeployLib.sol";
import {AssetRegistry} from "../../src/AssetRegistry.sol";
import {MarketClock} from "../../src/MarketClock.sol";
import {ParityHook} from "../../src/ParityHook.sol";
import {OracleLib} from "../../src/libraries/OracleLib.sol";
import {IChainlinkFeed, IERC20Meta} from "../../src/interfaces/IExternal.sol";
import {FeeSink} from "../utils/HookBase.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {PoolSwapTest} from "v4-core/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/test/PoolModifyLiquidityTest.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";

/// @notice The hook on a copy of Robinhood Chain: the real PoolManager, the real NVDA and USDG tokens and their real
///         Chainlink feeds, deployed exactly the way the deploy script does it.
contract HookForkTest is ForkBase {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    IPoolManager pm = IPoolManager(RH.POOL_MANAGER);
    AssetRegistry registry;
    MarketClock clock;
    ParityHook hook;
    PoolSwapTest swapper;
    PoolModifyLiquidityTest lp;
    PoolKey key;
    address alice = makeAddr("alice");
    address guardian = makeAddr("guardian");
    bool stockIs0;

    bytes32 constant SWAP_FEE = keccak256("SwapFee(bytes32,address,bool,uint24,uint24,uint24,uint24,uint24,uint8,uint32,bool,uint256)");

    function _setUp() internal returns (bool) {
        if (!_fork()) return false;
        registry = new AssetRegistry(address(this), guardian);
        clock = new MarketClock(address(this), guardian);
        DeployLib.listVerifiedAssets(registry);
        DeployLib.loadCalendar(vm, clock, "script/calendar.json");
        hook = DeployLib.deployHook(address(registry), address(clock), address(this), guardian);
        swapper = new PoolSwapTest(pm);
        lp = new PoolModifyLiquidityTest(pm);
        stockIs0 = RH.NVDA < RH.USDG;
        (address c0, address c1) = stockIs0 ? (RH.NVDA, RH.USDG) : (RH.USDG, RH.NVDA);
        key = PoolKey(Currency.wrap(c0), Currency.wrap(c1), 0x800000, 10, IHooks(address(hook)));
        // fund from the PoolManager's own balances (a local copy only)
        vm.startPrank(RH.POOL_MANAGER);
        IERC20Meta(RH.USDG).transfer(address(this), 2_000_000e6);
        IERC20Meta(RH.NVDA).transfer(address(this), 10_000e18);
        IERC20Meta(RH.USDG).transfer(alice, 500_000e6);
        IERC20Meta(RH.NVDA).transfer(alice, 2_000e18);
        vm.stopPrank();
        IERC20Meta(RH.USDG).approve(address(lp), type(uint256).max);
        IERC20Meta(RH.NVDA).approve(address(lp), type(uint256).max);
        vm.startPrank(alice);
        IERC20Meta(RH.USDG).approve(address(swapper), type(uint256).max);
        IERC20Meta(RH.NVDA).approve(address(swapper), type(uint256).max);
        vm.stopPrank();
        return true;
    }

    function _ref() internal view returns (uint256) {
        (, int256 s,,,) = IChainlinkFeed(RH.FEED_NVDA).latestRoundData();
        (, int256 q,,,) = IChainlinkFeed(RH.FEED_USDG_USD).latestRoundData();
        return stockIs0 ? OracleLib.priceX96(uint256(s), 8, 18, uint256(q), 8, 6) : OracleLib.priceX96(uint256(q), 8, 6, uint256(s), 8, 18);
    }

    function _open() internal {
        pm.initialize(key, uint160(FixedPointMathLib.sqrt(_ref() * 2 ** 96)));
        // liquidity around the price: about 1,000,000 USDG a side
        lp.modifyLiquidity(key, ModifyLiquidityParams({tickLower: -887270, tickUpper: 887270, liquidityDelta: 8e16, salt: 0}), "");
        vm.warp(block.timestamp + 61);
    }

    function _swap(bool buyStock, uint256 amountIn) internal returns (uint256 total, uint256 gap, uint256 voterFee) {
        bool zf1 = buyStock ? !stockIs0 : stockIs0;
        vm.recordLogs();
        vm.prank(alice, alice);
        swapper.swap(key, SwapParams(zf1, -int256(amountIn), zf1 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == SWAP_FEE) {
                (, uint24 t, uint24 g,,,,,,, uint256 v) = abi.decode(logs[i].data, (bool, uint24, uint24, uint24, uint24, uint24, uint8, uint32, bool, uint256));
                return (t, g, v);
            }
        }
        revert("no SwapFee");
    }

    function test_deploysLikeTheScript() public {
        if (!_setUp()) return;
        assertEq(uint160(address(hook)) & 0x3fff, uint160(DeployLib.FLAGS));
        assertEq(address(hook.poolManager()), RH.POOL_MANAGER);
        assertTrue(registry.isListed(RH.NVDA));
    }

    function test_realPoolsGapAgainstChainlink() public {
        if (!_fork()) return;
        // the deepest NVDA/USDG pool on Robinhood Chain (no hook, 0.3% flat fee), found by engine/scripts/find-pools.ts
        PoolId deep = PoolId.wrap(0x3bb34a44f1b2b5f32c034c38a53065a521a47b199700fa9bd19d60985ff24bf1);
        (uint160 sqrtP,,,) = pm.getSlot0(deep);
        if (sqrtP == 0) return;
        stockIs0 = RH.NVDA < RH.USDG;
        uint256 poolX96 = OracleLib.sqrtToPriceX96(sqrtP);
        uint256 ref = _ref();
        uint256 g = stockIs0 ? OracleLib.gapPips(poolX96, ref) : OracleLib.gapPips(ref, poolX96);
        console2.log("deepest NVDA/USDG pool: gap to Chainlink in pips", g);
        assertLt(g, 200_000, "a live pool is within 20% of the feed");
    }

    function test_swapsAtParityPayTheLowFeeOrTheSessionGuard() public {
        if (!_setUp()) return;
        _open();
        ParityHook.Quote memory q = hook.previewFee(key, !stockIs0, -int256(1_000e6), alice);
        (uint256 total, uint256 gap,) = _swap(true, 1_000e6);
        assertEq(total, q.total);
        assertEq(gap, 0);
        assertGe(total, 500);
        assertLe(total, 500 + 7_500 + 5_000);
    }

    function test_aMovedFeedMakesTheStaleSwapPay() public {
        if (!_setUp()) return;
        _open();
        // the real feed answers 4% higher (a simulated move of the market while the pool stays put); the 24/7 feed
        // too, since the hook reads that one while the market is closed (a fork taken on a weekend)
        (uint80 r, int256 a,, uint256 at, uint80 ans) = IChainlinkFeed(RH.FEED_NVDA).latestRoundData();
        vm.mockCall(RH.FEED_NVDA, abi.encodeCall(IChainlinkFeed.latestRoundData, ()), abi.encode(r, (a * 104) / 100, at, at, ans));
        (uint80 r2, int256 a2,, uint256 at2, uint80 ans2) = IChainlinkFeed(RH.FEED_NVDA_247).latestRoundData();
        vm.mockCall(RH.FEED_NVDA_247, abi.encodeCall(IChainlinkFeed.latestRoundData, ()), abi.encode(r2, (a2 * 104) / 100, at2, at2, ans2));
        (uint256 total, uint256 gap,) = _swap(true, 1_000e6);
        assertGt(gap, 30_000);
        assertGe(total, 500 + gap);
        // and the other direction pays no gap
        (, uint256 gap2,) = _swap(false, 1e18);
        assertEq(gap2, 0);
    }

    function test_voterShareOnTheRealTokens() public {
        if (!_setUp()) return;
        FeeSink sink = new FeeSink();
        hook.setDistributor(address(sink));
        _open();
        uint256 before = IERC20Meta(RH.NVDA).balanceOf(address(sink));
        (uint256 total,, uint256 voterFee) = _swap(true, 10_000e6);
        assertGt(total, 0);
        assertGt(voterFee, 0);
        assertEq(IERC20Meta(RH.NVDA).balanceOf(address(sink)) - before, voterFee);
    }
}
