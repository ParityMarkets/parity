// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {ILaunchFactory} from "../../src/token/ILaunch.sol";

/// @notice Rehearsal only: launches a stand-in token on the launch factory of a local fork, the way the real launch
///         is set up (from the dev wallet, tax to the splitter, 3%, ETH pair, buyback off). Env: FACTORY, SPLITTER.
contract Launch is Script {
    function run() external returns (address token) {
        ILaunchFactory f = ILaunchFactory(vm.envAddress("FACTORY"));
        ILaunchFactory.TokenParams memory p;
        p.name = "Rehearsal Token";
        p.symbol = "RHRSL";
        p.description = "local rehearsal";
        p.creatorFeeRecipient = vm.envAddress("SPLITTER");
        p.creatorTaxBps = 300;
        p.salt = keccak256(abi.encode(msg.sender, block.timestamp));
        address[] memory ex = new address[](1);
        ex[0] = msg.sender;
        uint256 fee = f.launchFee();
        vm.startBroadcast(msg.sender);
        (token,) = f.launchToken{value: fee}(p, 0, address(0), ex);
        vm.stopBroadcast();
        console2.log("TOKEN", token);
    }
}
