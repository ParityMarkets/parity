// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {RH} from "./Addresses.sol";
import {DeployLib} from "./DeployLib.sol";
import {ParityTimelock} from "../src/governance/ParityTimelock.sol";
import {AssetRegistry} from "../src/AssetRegistry.sol";
import {MarketClock} from "../src/MarketClock.sol";
import {ParityHook} from "../src/ParityHook.sol";
import {ParityLock} from "../src/vote/ParityLock.sol";
import {ParityVoter, IPoolsView} from "../src/vote/ParityVoter.sol";
import {FeeDistributor} from "../src/vote/FeeDistributor.sol";
import {Bribes} from "../src/vote/Bribes.sol";

/// @notice Deploys Parity's protocol contracts on Robinhood Chain from the deployer wallet (--sender):
///         timelock, registry (with the verified assets), clock (with the exchange calendar and the keeper), the hook
///         at its CREATE2 address, and then hands every contract to the timelock. Wallets come from the environment
///         (ADMIN, GUARDIAN, KEEPER), set by deploy/core.sh. Addresses are written to OUT (an .env file).
contract Deploy is Script {
    // ADMIN, GUARDIAN, KEEPER, LOCK_SETTER from deploy/core.sh
    struct Out {
        ParityTimelock timelock;
        AssetRegistry registry;
        MarketClock clock;
        ParityHook hook;
        ParityLock lock;
        ParityVoter voter;
        FeeDistributor distributor;
        Bribes bribes;
    }

    function run() external returns (Out memory o) {
        require(block.chainid == RH.CHAIN_ID, "not Robinhood Chain");
        address admin = vm.envAddress("ADMIN");
        address guardian = vm.envAddress("GUARDIAN");
        address keeper = vm.envAddress("KEEPER");
        address lockSetter = vm.envAddress("LOCK_SETTER");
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
        o.lock = new ParityLock(lockSetter);
        o.voter = new ParityVoter(o.lock, IPoolsView(address(o.hook)));
        o.distributor = new FeeDistributor(address(o.hook), o.voter);
        o.bribes = new Bribes(o.voter);
        o.hook.setDistributor(address(o.distributor));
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
        require(o.hook.distributor() == address(o.distributor) && o.distributor.hook() == address(o.hook), "distributor");
        require(address(o.voter.lock()) == address(o.lock) && address(o.bribes.voter()) == address(o.voter), "votes");
        require(o.lock.setter() == lockSetter, "lock setter");
        require(uint160(address(o.hook)) & 0x3fff == uint160(DeployLib.FLAGS), "hook flags");
        require(o.registry.isListed(RH.NVDA) && o.registry.isListed(RH.SPY) && o.registry.isListed(RH.USDG), "listing");
        address owner = admin == deployer ? address(o.timelock) : deployer;
        require(o.hook.owner() == owner && o.registry.owner() == owner && o.clock.owner() == owner, "owner");

        string memory env = string.concat(
            "PARITY_TIMELOCK=", vm.toString(address(o.timelock)), "\n",
            "PARITY_REGISTRY=", vm.toString(address(o.registry)), "\n",
            "PARITY_CLOCK=", vm.toString(address(o.clock)), "\n",
            "PARITY_HOOK=", vm.toString(address(o.hook)), "\n",
            "PARITY_LOCK=", vm.toString(address(o.lock)), "\n",
            "PARITY_VOTER=", vm.toString(address(o.voter)), "\n",
            "PARITY_DISTRIBUTOR=", vm.toString(address(o.distributor)), "\n",
            "PARITY_BRIBES=", vm.toString(address(o.bribes)), "\n"
        );
        vm.writeFile(out, env);
        // constructor arguments, for explorer verification (deploy/verify-inputs.sh)
        string memory args = string.concat(
            "ARGS_ParityTimelock=", vm.toString(abi.encode(admin, delay)), "\n",
            "ARGS_AssetRegistry=", vm.toString(abi.encode(deployer, guardian)), "\n",
            "ARGS_MarketClock=", vm.toString(abi.encode(deployer, guardian)), "\n",
            "ARGS_ParityHook=", vm.toString(abi.encode(RH.POOL_MANAGER, address(o.registry), address(o.clock), deployer, guardian)), "\n",
            "ARGS_ParityLock=", vm.toString(abi.encode(lockSetter)), "\n",
            "ARGS_ParityVoter=", vm.toString(abi.encode(address(o.lock), address(o.hook))), "\n",
            "ARGS_FeeDistributor=", vm.toString(abi.encode(address(o.hook), address(o.voter))), "\n",
            "ARGS_Bribes=", vm.toString(abi.encode(address(o.voter))), "\n"
        );
        vm.writeFile(vm.envOr("ARGS_OUT", string("broadcast/mainnet-args.env")), args);
        console2.log("TIMELOCK", address(o.timelock));
        console2.log("REGISTRY", address(o.registry));
        console2.log("CLOCK", address(o.clock));
        console2.log("HOOK", address(o.hook));
        console2.log("LOCK", address(o.lock));
        console2.log("VOTER", address(o.voter));
        console2.log("DISTRIBUTOR", address(o.distributor));
        console2.log("BRIBES", address(o.bribes));
    }
}

/// @notice After the Parity token launches: its address goes into the lock, once, from the lock's setter.
///         Env: PARITY_LOCK, TOKEN.
contract SetLockToken is Script {
    function run() external {
        ParityLock l = ParityLock(vm.envAddress("PARITY_LOCK"));
        address t = vm.envAddress("TOKEN");
        vm.startBroadcast(msg.sender);
        l.setToken(t);
        vm.stopBroadcast();
        require(address(l.token()) == t, "not set");
        console2.log("LOCK_TOKEN", t);
    }
}
