// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {HookBase} from "./utils/HookBase.sol";
import {ParityVault} from "../src/ParityVault.sol";
import {ParityAuth} from "../src/governance/ParityAuth.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {StateLibrary} from "v4-core/libraries/StateLibrary.sol";
import {ERC20} from "solmate/src/tokens/ERC20.sol";

contract ParityVaultTest is HookBase {
    using StateLibrary for IPoolManager;

    ParityVault vault;

    function setUp() public {
        _deployCore();
        _openPool();
        vm.warp(block.timestamp + 61);
        _setPrice(130e8);
        vault = new ParityVault(manager, hook, key, "Parity Vault NVDA/USDG", "pvNVDA", timelock, guardian);
        for (uint256 i; i < 2; i++) {
            address who = i == 0 ? alice : bob;
            vm.startPrank(who);
            usdg.approve(address(vault), type(uint256).max);
            nvda.approve(address(vault), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _amounts() internal view returns (uint256 a0, uint256 a1) {
        // about 13,000 USDG and 100 NVDA
        (a0, a1) = stockIs0 ? (uint256(100e18), uint256(13_000e6)) : (uint256(13_000e6), uint256(100e18));
    }

    function _first() internal returns (uint256 shares) {
        (uint256 a0, uint256 a1) = _amounts();
        vm.prank(alice);
        shares = vault.deposit(a0, a1, 1);
    }

    function test_firstDepositOpensARangeAroundTheRealPrice() public {
        uint256 shares = _first();
        assertGt(shares, 0);
        assertGt(vault.liquidity(), 0);
        (int24 t,,,) = vault.oracleTick();
        int24 centre = (vault.tickLower() + vault.tickUpper()) / 2;
        assertLe(centre > t ? centre - t : t - centre, int24(10));
        assertEq(vault.balanceOf(address(vault)), vault.MIN_SHARES());
    }

    function test_depositsAndWithdrawalsArePaidInKind() public {
        _first();
        (uint256 a0, uint256 a1) = _amounts();
        (uint256 t0, uint256 t1) = vault.totals();
        vm.prank(bob);
        uint256 s = vault.deposit(a0 / 2, a1 / 2, 1);
        (uint256 u0, uint256 u1) = vault.totals();
        // bob's share of what the vault holds equals what he put in, in both tokens
        assertApproxEqRel(u0 - t0, (u0 * s) / vault.totalSupply(), 1e15);
        assertApproxEqRel(u1 - t1, (u1 * s) / vault.totalSupply(), 1e15);
        uint256 before0 = ERC20(address(usdg)).balanceOf(bob);
        vm.prank(bob);
        (uint256 o0, uint256 o1) = vault.withdraw(s, 0, 0, bob);
        assertGt(o0, 0);
        assertGt(o1, 0);
        assertGt(ERC20(address(usdg)).balanceOf(bob), before0);
    }

    function test_rebalanceFollowsTheRealPriceOnlyOnceThePoolIsBackAtIt() public {
        _first();
        vm.warp(block.timestamp + 11 minutes);
        assertFalse(vault.needsRebalance(), "centred");
        // the market jumps 15%: the range no longer holds the real price, but the pool still sits at the old one
        _setPrice(14950e6);
        assertFalse(vault.needsRebalance(), "pool far from the real price: no rebalance");
        vm.expectRevert(ParityVault.NotNeeded.selector);
        vault.rebalance();
        // arbitrage brings the pool to the real price, paying the gap fee on the way
        for (uint256 i; i < 40 && !vault.needsRebalance(); i++) _buy(bob, 20_000e6);
        assertTrue(vault.needsRebalance());
        int24 oldLower = vault.tickLower();
        vm.prank(makeAddr("anyone"));
        vault.rebalance();
        assertTrue(vault.tickLower() != oldLower);
        (int24 t,,,) = vault.oracleTick();
        int24 centre = (vault.tickLower() + vault.tickUpper()) / 2;
        assertLe(centre > t ? centre - t : t - centre, int24(10));
        // and not again before the cooldown
        assertFalse(vault.needsRebalance());
    }

    function test_feesAccrueToTheVault() public {
        _first();
        (uint256 t0, uint256 t1) = vault.totals();
        uint256 v0 = stockIs0 ? t1 + (t0 * 130) / 1e12 : t0 + (t1 * 130) / 1e12;
        for (uint256 i; i < 10; i++) {
            _buy(bob, 5_000e6);
            _sell(bob, 38e18);
        }
        // a withdrawal collects the fees; the vault's holdings in USDG terms went up
        vm.prank(alice);
        vault.withdraw(1, 0, 0, alice);
        (t0, t1) = vault.totals();
        uint256 v1 = stockIs0 ? t1 + (t0 * 130) / 1e12 : t0 + (t1 * 130) / 1e12;
        assertGt(v1 + 2, v0);
    }

    function test_pausesStopDepositsNotWithdrawals() public {
        uint256 shares = _first();
        vm.prank(guardian);
        vault.pauseDeposits(true);
        (uint256 a0, uint256 a1) = _amounts();
        vm.prank(bob);
        vm.expectRevert(ParityVault.Paused.selector);
        vault.deposit(a0, a1, 1);
        vm.prank(guardian);
        vault.pauseDeposits(false);
        vm.prank(guardian);
        hook.pause(true);
        vm.prank(bob);
        vm.expectRevert(ParityVault.Paused.selector);
        vault.deposit(a0, a1, 1);
        vm.prank(alice);
        vault.withdraw(shares, 0, 0, alice);
        assertEq(vault.balanceOf(alice), 0);
    }

    function test_firstDepositRefusesAnOffPricePool() public {
        _setPrice(14000e6); // pool still at 130
        (uint256 a0, uint256 a1) = _amounts();
        vm.prank(alice);
        vm.expectRevert();
        vault.deposit(a0, a1, 1);
    }

    function test_settingsAreBounded() public {
        vm.prank(guardian);
        vm.expectRevert(ParityAuth.NotOwner.selector);
        vault.setSettings(1000, 5000, 10000, 600);
        vm.startPrank(timelock);
        vm.expectRevert(ParityVault.BadSettings.selector);
        vault.setSettings(1005, 5000, 10000, 600);
        vm.expectRevert(ParityVault.BadSettings.selector);
        vault.setSettings(1000, 5000, 60_000, 600);
        vault.setSettings(2000, 4000, 5_000, 300);
        vm.stopPrank();
        assertEq(vault.halfWidth(), 2000);
    }
}
