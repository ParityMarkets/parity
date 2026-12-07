// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/interfaces/IHooks.sol";
import {PoolKey} from "v4-core/types/PoolKey.sol";
import {Currency} from "v4-core/types/Currency.sol";
import {RH} from "./Addresses.sol";
import {ParityHook} from "../src/ParityHook.sol";
import {ParityVault} from "../src/ParityVault.sol";
import {ParityTimelock} from "../src/governance/ParityTimelock.sol";

/// @notice Managed vaults for the flagship pools, handed to the timelock. Env: PARITY_HOOK, PARITY_TIMELOCK, GUARDIAN.
contract Vaults is Script {
    function _key(address stock, address hook) internal pure returns (PoolKey memory) {
        (address c0, address c1) = stock < RH.USDG ? (stock, RH.USDG) : (RH.USDG, stock);
        return PoolKey(Currency.wrap(c0), Currency.wrap(c1), 0x800000, 10, IHooks(hook));
    }

    function run() external returns (ParityVault nvda, ParityVault spy) {
        require(block.chainid == RH.CHAIN_ID, "not Robinhood Chain");
        address hook = vm.envAddress("PARITY_HOOK");
        address timelock = vm.envAddress("PARITY_TIMELOCK");
        address guardian = vm.envAddress("GUARDIAN");
        string memory out = vm.envOr("OUT", string("broadcast/mainnet.env"));
        vm.startBroadcast(msg.sender);
        nvda = new ParityVault(IPoolManager(RH.POOL_MANAGER), ParityHook(hook), _key(RH.NVDA, hook), "Parity Vault NVDA/USDG", "pvNVDA", msg.sender, guardian);
        spy = new ParityVault(IPoolManager(RH.POOL_MANAGER), ParityHook(hook), _key(RH.SPY, hook), "Parity Vault SPY/USDG", "pvSPY", msg.sender, guardian);
        nvda.transferOwnership(timelock);
        spy.transferOwnership(timelock);
        if (ParityTimelock(payable(timelock)).admin() == msg.sender) {
            address[] memory t = new address[](2);
            t[0] = address(nvda);
            t[1] = address(spy);
            ParityTimelock(payable(timelock)).acceptOwnershipOf(t);
        }
        vm.stopBroadcast();
        require(address(nvda.hook()) == hook && address(spy.hook()) == hook, "wiring");
        vm.writeLine(out, string.concat("PARITY_VAULTS=", vm.toString(address(nvda)), ",", vm.toString(address(spy))));
        console2.log("VAULT_NVDA", address(nvda));
        console2.log("VAULT_SPY", address(spy));
    }
}
