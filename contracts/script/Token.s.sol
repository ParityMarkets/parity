// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {RH} from "./Addresses.sol";
import {ParityLockerPot} from "../src/token/ParityLockerPot.sol";
import {ParitySplitter} from "../src/token/ParitySplitter.sol";
import {ParityLock} from "../src/vote/ParityLock.sol";
import {ILaunchFactory, ILaunchFeeEscrow} from "../src/token/ILaunch.sol";

/// @notice The locker pot (deployer's next nonce) and the splitter (the one after), wired to each other, from the bot
///         wallet (--sender), which is also the pot's setter. The pot pays ParityLock's lockers (deployed by core.sh).
///         Env: PAYEE, DEV, FACTORY, LOCK, OUT.
contract Token is Script {
    uint16 internal constant PAYEE_BPS = 9000;
    uint16 internal constant POT_BPS = 1000;
    /// @dev 10% of the pot per week at full rate, full rate from 20% of the supply locked
    uint16 internal constant WEEKLY_RATE_BPS = 1000;
    uint16 internal constant TARGET_SHARE_BPS = 2000;

    function run() external returns (ParityLockerPot pot, ParitySplitter splitter) {
        require(block.chainid == RH.CHAIN_ID, "not Robinhood Chain");
        address payee = vm.envAddress("PAYEE");
        address dev = vm.envAddress("DEV");
        ILaunchFactory factory = ILaunchFactory(vm.envAddress("FACTORY"));
        ParityLock lock = ParityLock(vm.envAddress("LOCK"));
        string memory out = vm.envOr("OUT", string("broadcast/mainnet-token.env"));
        require(factory.poolManager() == RH.POOL_MANAGER, "not the launch factory on this chain");
        require(address(lock).code.length > 0 && lock.WEEK() == 1 weeks, "not the Parity lock");
        address bot = msg.sender;
        uint64 n = vm.getNonce(bot);
        address predicted = vm.computeCreateAddress(bot, n + 1);
        vm.startBroadcast(bot);
        pot = new ParityLockerPot(bot, factory, predicted, dev, lock, WEEKLY_RATE_BPS, TARGET_SHARE_BPS);
        splitter = new ParitySplitter(payable(payee), payable(address(pot)), ILaunchFeeEscrow(factory.feeEscrow()), PAYEE_BPS, POT_BPS);
        vm.stopBroadcast();
        require(address(splitter) == predicted, "splitter address");
        require(pot.splitter() == address(splitter) && splitter.pot() == address(pot), "wiring");
        require(pot.setter() == bot && pot.expectedDeployer() == dev && splitter.payee() == payee, "wallets");
        require(address(pot.lock()) == address(lock), "lock");
        require(splitter.payeeBps() == PAYEE_BPS && splitter.potBps() == POT_BPS, "shares");
        require(pot.weeklyRateBps() == WEEKLY_RATE_BPS && pot.targetShareBps() == TARGET_SHARE_BPS, "pot rates");
        vm.writeFile(out, string.concat("PARITY_LOCKER_POT=", vm.toString(address(pot)), "\nPARITY_SPLITTER=", vm.toString(address(splitter)), "\n"));
        console2.log("LOCKER_POT", address(pot));
        console2.log("SPLITTER", address(splitter));
    }
}

/// @notice After the launch, and after the token is set in ParityLock: the bot wallet records the token in the pot.
///         Every launch setting is checked on chain. Env: POT, TOKEN.
contract SetToken is Script {
    function run() external {
        ParityLockerPot pot = ParityLockerPot(payable(vm.envAddress("POT")));
        address token = vm.envAddress("TOKEN");
        vm.startBroadcast(msg.sender);
        pot.setToken(token);
        vm.stopBroadcast();
        require(address(pot.token()) == token, "not set");
        console2.log("TOKEN_SET", token);
    }
}
