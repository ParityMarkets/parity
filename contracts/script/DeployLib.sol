// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Vm} from "forge-std/Vm.sol";
import {IPoolManager} from "v4-core/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/libraries/Hooks.sol";
import {RH} from "./Addresses.sol";
import {AssetRegistry} from "../src/AssetRegistry.sol";
import {MarketClock} from "../src/MarketClock.sol";
import {ParityHook} from "../src/ParityHook.sol";

/// @notice The core deployment, shared by the deploy script and the fork tests so both do exactly the same thing:
///         registry with the verified assets, clock with the exchange calendar, and the hook at a CREATE2 address
///         whose low bits carry its permissions, deployed through the standard CREATE2 deployer.
library DeployLib {
    uint160 internal constant FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
        | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    error HookAddressNotFound();
    error HookDeployFailed();

    /// @notice Find a salt whose CREATE2 address carries exactly the hook's permission bits and has no code yet.
    function mineSalt(address deployer, bytes memory initCode) internal view returns (bytes32 salt, address at) {
        bytes32 h = keccak256(initCode);
        for (uint256 i; i < 400_000; i++) {
            salt = bytes32(i);
            at = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), deployer, salt, h)))));
            if (uint160(at) & Hooks.ALL_HOOK_MASK == FLAGS && at.code.length == 0) return (salt, at);
        }
        revert HookAddressNotFound();
    }

    function hookInitCode(address registry, address clock, address owner, address guardian)
        internal
        pure
        returns (bytes memory)
    {
        return abi.encodePacked(
            type(ParityHook).creationCode, abi.encode(IPoolManager(RH.POOL_MANAGER), registry, clock, owner, guardian)
        );
    }

    /// @notice Deploys the hook through the CREATE2 deployer (a plain call carrying salt ++ init code).
    function deployHook(address registry, address clock, address owner, address guardian)
        internal
        returns (ParityHook hook)
    {
        bytes memory init = hookInitCode(registry, clock, owner, guardian);
        (bytes32 salt, address at) = mineSalt(RH.CREATE2_DEPLOYER, init);
        (bool ok,) = RH.CREATE2_DEPLOYER.call(abi.encodePacked(salt, init));
        if (!ok || at.code.length == 0) revert HookDeployFailed();
        hook = ParityHook(at);
    }

    function listVerifiedAssets(AssetRegistry reg) internal {
        reg.list(RH.USDG, 2, RH.FEED_USDG_USD, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.WETH, 2, RH.FEED_ETH_USD, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.NVDA, 1, RH.FEED_NVDA, RH.HEARTBEAT, RH.FEED_NVDA_247, RH.HEARTBEAT, RH.BAND);
        reg.list(RH.SPY, 1, RH.FEED_SPY, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.TSLA, 1, RH.FEED_TSLA, RH.HEARTBEAT, RH.FEED_TSLA_247, RH.HEARTBEAT, RH.BAND);
        reg.list(RH.COIN, 1, RH.FEED_COIN, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.MSTR, 1, RH.FEED_MSTR, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.CRCL, 1, RH.FEED_CRCL, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.AAPL, 1, RH.FEED_AAPL, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.QQQ, 1, RH.FEED_QQQ, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.AMD, 1, RH.FEED_AMD, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.AMZN, 1, RH.FEED_AMZN, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.ASML, 1, RH.FEED_ASML, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.BABA, 1, RH.FEED_BABA, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.CLSK, 1, RH.FEED_CLSK, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.CRWV, 1, RH.FEED_CRWV, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.DELL, 1, RH.FEED_DELL, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.EWY, 1, RH.FEED_EWY, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.GME, 1, RH.FEED_GME, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.GOOGL, 1, RH.FEED_GOOGL, RH.HEARTBEAT, RH.FEED_GOOGL_247, RH.HEARTBEAT, RH.BAND);
        reg.list(RH.INTC, 1, RH.FEED_INTC, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.IONQ, 1, RH.FEED_IONQ, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.META, 1, RH.FEED_META, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.MSFT, 1, RH.FEED_MSFT, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.MU, 1, RH.FEED_MU, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.NBIS, 1, RH.FEED_NBIS, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.ORCL, 1, RH.FEED_ORCL, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.PLTR, 1, RH.FEED_PLTR, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.RGTI, 1, RH.FEED_RGTI, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.RKLB, 1, RH.FEED_RKLB, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.SGOV, 1, RH.FEED_SGOV, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.SLV, 1, RH.FEED_SLV, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.SNDK, 1, RH.FEED_SNDK, RH.HEARTBEAT, RH.FEED_SNDK_247, RH.HEARTBEAT, RH.BAND);
        reg.list(RH.SPCX, 1, RH.FEED_SPCX, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.TSM, 1, RH.FEED_TSM, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.USAR, 1, RH.FEED_USAR, RH.HEARTBEAT, address(0), 0, RH.BAND);
        reg.list(RH.USO, 1, RH.FEED_USO, RH.HEARTBEAT, address(0), 0, RH.BAND);
    }

    function loadCalendar(Vm vm, MarketClock clock, string memory path) internal {
        string memory cal = vm.readFile(path);
        uint256[] memory d = vm.parseJsonUintArray(cal, ".days");
        uint256[] memory k = vm.parseJsonUintArray(cal, ".kinds");
        uint8[] memory kinds = new uint8[](k.length);
        for (uint256 i; i < k.length; i++) kinds[i] = uint8(k[i]);
        clock.setDays(d, kinds);
    }
}
