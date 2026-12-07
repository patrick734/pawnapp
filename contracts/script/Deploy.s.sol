// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PawnFeeVault} from "../src/PawnFeeVault.sol";
import {Pawn} from "../src/Pawn.sol";

/**
 * Deploys Pawn on Elysium mainnet: the fee vault and the loans contract. The fee on interest is FEE_BPS (1%), split
 * CREATOR_SHARE_BPS (half) to the coin's creator and the rest to the vault.
 *
 *   forge script script/Deploy.s.sol --rpc-url <elysium rpc> --broadcast --account <keystore>
 */
contract Deploy is Script {
    function run() external returns (PawnFeeVault vault, Pawn pawn) {
        if (block.chainid != 99901 && !vm.envOr("ALLOW_OTHER_CHAIN", false)) {
            revert("Not Elysium mainnet (chain 99901)");
        }
        vm.startBroadcast();
        address owner = vm.envOr("OWNER", msg.sender);
        address treasury = vm.envOr("TREASURY", owner);
        vault = new PawnFeeVault(owner, treasury);
        pawn = new Pawn(owner, payable(address(vault)), uint16(vm.envOr("FEE_BPS", uint256(100))), uint16(vm.envOr("CREATOR_SHARE_BPS", uint256(5000))));
        vm.stopBroadcast();
        console2.log("PawnFeeVault:", address(vault));
        console2.log("Pawn:          ", address(pawn));
        console2.log("Owner:", owner, "Treasury:", treasury);
        console2.log("Deployed at block (approx):", block.number);
    }
}
