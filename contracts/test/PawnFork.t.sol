// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PawnFeeVault} from "../src/PawnFeeVault.sol";
import {Pawn} from "../src/Pawn.sol";

interface IOracle {
    function spot(address coin) external view returns (int24 tick, uint256 priceE18);
}

/// A loan against real $ROOM on a fork of Elysium, sized from the pool's spot price. Skipped unless ELYSIUM_RPC_URL is set.
///   ELYSIUM_RPC_URL=https://rpc.elysium.kinetiq.xyz forge test --match-contract PawnFork -vv
contract PawnForkTest is Test {
    address constant ROOM = 0x431387f7f22370553B15cC561cD325CFd0b70ac1;
    address constant ROOM_CREATOR = 0xB08Abe37b9Dd68cc6916061f05b8e75C4c5B5f31;
    address constant ORACLE = 0xB6be33897B40B163753Ea0076ECf0c191Dd89C20;

    function setUp() public {
        string memory url = vm.envOr("ELYSIUM_RPC_URL", string(""));
        if (bytes(url).length == 0) vm.skip(true);
        vm.createSelectFork(url);
    }

    function test_roomLoan() public {
        PawnFeeVault vault = new PawnFeeVault(address(this), makeAddr("treasury"));
        Pawn pawn = new Pawn(address(this), payable(address(vault)), 100, 5000);
        address borrower = makeAddr("borrower");
        address lender = makeAddr("lender");
        uint256 amount = 10_000_000 ether;
        deal(ROOM, borrower, amount);
        vm.deal(lender, 100 ether);
        vm.deal(borrower, 1 ether);

        // Borrow half of what the coins are worth now, repay 10% more within 7 days.
        (, uint256 price) = IOracle(ORACLE).spot(ROOM);
        uint256 value = (amount * price) / 1e18;
        uint256 principal = value / 2;
        uint256 repay = (principal * 110) / 100;
        console2.log("10M ROOM worth (HYPE wei):", value);

        vm.startPrank(borrower);
        IERC20(ROOM).approve(address(pawn), amount);
        uint256 id = pawn.request(ROOM, amount, principal, repay, 7 days, uint40(block.timestamp + 1 days));
        vm.stopPrank();
        assertEq(pawn.getLoan(id).collateral, amount);

        vm.prank(lender);
        pawn.fund{value: principal}(id);
        assertEq(borrower.balance, 1 ether + principal);

        vm.prank(borrower);
        pawn.repayLoan{value: repay}(id);
        assertEq(IERC20(ROOM).balanceOf(borrower), amount);
        uint256 fee = (repay - principal) / 100;
        assertEq(pawn.owed(ROOM_CREATOR), fee / 2);
        assertEq(pawn.owed(lender), repay - fee);
        pawn.claim(ROOM_CREATOR);
        pawn.claim(lender);
        assertEq(address(pawn).balance, 0);
        assertEq(IERC20(ROOM).balanceOf(address(pawn)), 0);
    }
}
