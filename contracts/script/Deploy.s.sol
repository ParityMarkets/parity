// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {RH} from "./Addresses.sol";
import {DeployLib} from "./DeployLib.sol";
import {ParityTimelock} from "../src/governance/ParityTimelock.sol";
import {AssetRegistry} from "../src/AssetRegistry.sol";
import {MarketClock} from "../src/MarketClock.sol";
import {ParityHook} from "../src/ParityHook.sol";

/// @notice Deploys Parity's protocol contracts on Robinhood Chain from the deployer wallet (--sender):
///         timelock, registry (with the verified assets), clock (with the exchange calendar and the keeper), the hook
///         at its CREATE2 address, and then hands every contract to the timelock. Wallets come from the environment
///         (ADMIN, GUARDIAN, KEEPER), set by deploy/core.sh. Addresses are written to OUT (an .env file).
contract Deploy is Script {
    struct Out {
        ParityTimelock timelock;
        AssetRegistry registry;
        MarketClock clock;
        ParityHook hook;
    }

    function run() external returns (Out memory o) {
        require(block.chainid == RH.CHAIN_ID, "not Robinhood Chain");
        address admin = vm.envAddress("ADMIN");
        address guardian = vm.envAddress("GUARDIAN");
        address keeper = vm.envAddress("KEEPER");
        uint256 delay = vm.envOr("TIMELOCK_DELAY", uint256(48 hours));
        string memory out = vm.envOr("OUT", string("broadcast/mainnet.env"));
        address deployer = msg.sender;

        vm.startBroadcast(deployer);
        o.timelock = new ParityTimelock(admin, delay);
        o.registry = new AssetRegistry(deployer, guardian);
        DeployLib.listVerifiedAssets(o.registry);
        o.clock = new MarketClock(deployer, guardian);
        DeployLib.loadCalendar(vm, o.clock, "script/calendar.json");
        o.clock.setKeeper(keeper);
        o.hook = DeployLib.deployHook(address(o.registry), address(o.clock), deployer, guardian);
        o.hook.setSharedRouter(RH.UNIVERSAL_ROUTER, true);
        o.registry.transferOwnership(address(o.timelock));
        o.clock.transferOwnership(address(o.timelock));
        o.hook.transferOwnership(address(o.timelock));
        if (admin == deployer) {
            address[] memory t = new address[](3);
            t[0] = address(o.registry);
            t[1] = address(o.clock);
            t[2] = address(o.hook);
            o.timelock.acceptOwnershipOf(t);
        }
        vm.stopBroadcast();

        // read back what the chain now says
        require(o.timelock.admin() == admin && o.timelock.delay() == delay, "timelock");
        require(o.hook.guardian() == guardian && o.registry.guardian() == guardian && o.clock.guardian() == guardian, "guardian");
        require(o.clock.keeper() == keeper, "keeper");
        require(uint160(address(o.hook)) & 0x3fff == uint160(DeployLib.FLAGS), "hook flags");
        require(o.registry.isListed(RH.NVDA) && o.registry.isListed(RH.SPY) && o.registry.isListed(RH.USDG), "listing");
        address owner = admin == deployer ? address(o.timelock) : deployer;
        require(o.hook.owner() == owner && o.registry.owner() == owner && o.clock.owner() == owner, "owner");

        string memory env = string.concat(
            "PARITY_TIMELOCK=", vm.toString(address(o.timelock)), "\n",
            "PARITY_REGISTRY=", vm.toString(address(o.registry)), "\n",
            "PARITY_CLOCK=", vm.toString(address(o.clock)), "\n",
            "PARITY_HOOK=", vm.toString(address(o.hook)), "\n"
        );
        vm.writeFile(out, env);
        console2.log("TIMELOCK", address(o.timelock));
        console2.log("REGISTRY", address(o.registry));
        console2.log("CLOCK", address(o.clock));
        console2.log("HOOK", address(o.hook));
    }
}
