// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {PoolManager} from "v4-core/PoolManager.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/types/PoolId.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {BalanceDelta} from "v4-core/types/BalanceDelta.sol";
import {LPFeeLibrary} from "v4-core/libraries/LPFeeLibrary.sol";
import {TickMath} from "v4-core/libraries/TickMath.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/types/PoolOperation.sol";
import {PoolSwapTest} from "v4-core/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/test/PoolModifyLiquidityTest.sol";
import {FixedPointMathLib} from "solmate/src/utils/FixedPointMathLib.sol";

import {ParityHook} from "../../src/ParityHook.sol";
import {AssetRegistry} from "../../src/AssetRegistry.sol";
import {MarketClock} from "../../src/MarketClock.sol";
import {OracleLib} from "../../src/libraries/OracleLib.sol";
import {MockFeed, MockStockToken, MockToken} from "../mocks/Mocks.sol";

/// @notice Records every voter fee the hook sends.
contract FeeSink {
    struct Got {
        PoolId id;
        Currency currency;
        uint256 amount;
    }

    Got[] public got;

    function notifyFee(PoolId id, Currency currency, uint256 amount) external {
        got.push(Got(id, currency, amount));
    }

    function count() external view returns (uint256) {
        return got.length;
    }
}

/// @notice A local PoolManager, mock USDG and NVDA with Chainlink-style feeds, the registry, the clock with the real
///         exchange calendar, and the hook at an address carrying its permission bits.
abstract contract HookBase is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    // Tuesday 8 Dec 2026, 11:00 New York
    uint256 constant TUE_1100 = 1796745600;
    // Saturday 12 Dec 2026, 12:00 New York (closed since Friday 20:00, 16 hours)
    uint256 constant SAT_1200 = 1797094800;

    uint160 constant FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
        | Hooks.AFTER_SWAP_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    PoolManager manager;
    PoolSwapTest swapRouter;
    PoolModifyLiquidityTest lpRouter;
    AssetRegistry registry;
    MarketClock clock;
    ParityHook hook;
    MockToken usdg;
    MockStockToken nvda;
    MockFeed usdgFeed;
    MockFeed nvdaFeed;
    MockFeed nvda247;
    PoolKey key;
    PoolId id;
    bool stockIs0;

    address timelock = makeAddr("timelock");
    address guardian = makeAddr("guardian");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function _deployCore() internal {
        vm.warp(TUE_1100);
        manager = new PoolManager(address(this));
        swapRouter = new PoolSwapTest(manager);
        lpRouter = new PoolModifyLiquidityTest(manager);
        usdg = new MockToken("Global Dollar", "USDG", 6);
        nvda = new MockStockToken("NVIDIA", "NVDA");
        usdgFeed = new MockFeed(8, 1e8, "USDG / USD");
        nvdaFeed = new MockFeed(8, 130e8, "NVDA / USD");
        nvda247 = new MockFeed(8, 130e8, "NVDA (24/7)");
        registry = new AssetRegistry(timelock, guardian);
        clock = new MarketClock(timelock, guardian);
        vm.startPrank(timelock);
        registry.list(address(usdg), 2, address(usdgFeed), 86400, address(0), 0, 5000);
        registry.list(address(nvda), 1, address(nvdaFeed), 86400, address(nvda247), 86400, 5000);
        _loadCalendar();
        vm.stopPrank();
        address at = address(uint160(0xC0FFEE << 130) | FLAGS);
        deployCodeTo("ParityHook.sol:ParityHook", abi.encode(manager, registry, clock, timelock, guardian), at);
        hook = ParityHook(at);
        (address c0, address c1) = address(usdg) < address(nvda) ? (address(usdg), address(nvda)) : (address(nvda), address(usdg));
        stockIs0 = c0 == address(nvda);
        key = PoolKey(Currency.wrap(c0), Currency.wrap(c1), LPFeeLibrary.DYNAMIC_FEE_FLAG, 10, IHooks(address(hook)));
        id = key.toId();
        for (uint256 i; i < 3; i++) {
            address who = i == 0 ? address(this) : i == 1 ? alice : bob;
            usdg.mint(who, 100_000_000e6);
            nvda.mint(who, 1_000_000e18);
            vm.startPrank(who);
            usdg.approve(address(swapRouter), type(uint256).max);
            nvda.approve(address(swapRouter), type(uint256).max);
            usdg.approve(address(lpRouter), type(uint256).max);
            nvda.approve(address(lpRouter), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _loadCalendar() internal {
        string memory cal = vm.readFile("script/calendar.json");
        uint256[] memory d = vm.parseJsonUintArray(cal, ".days");
        uint256[] memory k = vm.parseJsonUintArray(cal, ".kinds");
        uint8[] memory kinds = new uint8[](k.length);
        for (uint256 i; i < k.length; i++) kinds[i] = uint8(k[i]);
        clock.setDays(d, kinds);
    }

    /// @dev The reference price in raw Q96, as the hook computes it.
    function _refX96() internal view returns (uint256) {
        (, int256 s,,,) = nvdaFeed.latestRoundData();
        (, int256 q,,,) = usdgFeed.latestRoundData();
        return stockIs0
            ? OracleLib.priceX96(uint256(s), 8, 18, uint256(q), 8, 6)
            : OracleLib.priceX96(uint256(q), 8, 6, uint256(s), 8, 18);
    }

    function _sqrtOf(uint256 priceX96) internal pure returns (uint160) {
        return uint160(FixedPointMathLib.sqrt(priceX96 * 2 ** 96));
    }

    function _openPool() internal {
        manager.initialize(key, _sqrtOf(_refX96()));
        _addLiquidity(1e17);
    }

    function _addLiquidity(int256 l) internal {
        lpRouter.modifyLiquidity(key, ModifyLiquidityParams({tickLower: -887270, tickUpper: 887270, liquidityDelta: l, salt: 0}), "");
    }

    /// @dev Buy the stock with `quoteIn` raw units of USDG (exact input), as `who` (origin and caller).
    function _buy(address who, uint256 quoteIn) internal returns (BalanceDelta d) {
        bool zf1 = !stockIs0;
        vm.startPrank(who, who);
        d = swapRouter.swap(
            key,
            SwapParams({zeroForOne: zf1, amountSpecified: -int256(quoteIn), sqrtPriceLimitX96: zf1 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();
    }

    /// @dev Sell `stockIn` raw units of the stock (exact input).
    function _sell(address who, uint256 stockIn) internal returns (BalanceDelta d) {
        bool zf1 = stockIs0;
        vm.startPrank(who, who);
        d = swapRouter.swap(
            key,
            SwapParams({zeroForOne: zf1, amountSpecified: -int256(stockIn), sqrtPriceLimitX96: zf1 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
        vm.stopPrank();
    }

    struct Fee {
        uint256 total;
        uint256 gap;
        uint256 guard;
        uint256 reversal;
        uint256 launch;
        uint8 session;
        uint256 gapPre;
        bool fault;
        uint256 voterFee;
    }

    function _lastFee() internal returns (Fee memory f) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("SwapFee(bytes32,address,bool,uint24,uint24,uint24,uint24,uint24,uint8,uint32,bool,uint256)");
        for (uint256 i = logs.length; i > 0; i--) {
            if (logs[i - 1].topics[0] == sig) {
                (, uint24 t, uint24 g, uint24 gd, uint24 r, uint24 l, uint8 s, uint32 gp, bool fl, uint256 v) =
                    abi.decode(logs[i - 1].data, (bool, uint24, uint24, uint24, uint24, uint24, uint8, uint32, bool, uint256));
                return Fee(t, g, gd, r, l, s, gp, fl, v);
            }
        }
        revert("no SwapFee");
    }

    /// @dev Move the feed's price and stamp it now.
    function _setPrice(int256 nvdaUsd8) internal {
        nvdaFeed.set(nvdaUsd8, block.timestamp);
        usdgFeed.set(1e8, block.timestamp);
    }
}
