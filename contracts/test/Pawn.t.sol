// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {PawnFeeVault} from "../src/PawnFeeVault.sol";
import {Pawn} from "../src/Pawn.sol";

contract MockCoin is ERC20 {
    address public creator;

    constructor(address creator_) ERC20("Mock", "MOCK") {
        creator = creator_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// A coin with no creator(): the whole fee goes to the vault.
contract PlainCoin is ERC20 {
    constructor() ERC20("Plain", "PLAIN") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// A coin that keeps 1% of every transfer.
contract TaxCoin is ERC20 {
    constructor() ERC20("Tax", "TAX") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            super._update(from, address(0xdead), value / 100);
            value -= value / 100;
        }
        super._update(from, to, value);
    }
}

contract PawnTest is Test {
    PawnFeeVault vault;
    Pawn pawn;
    MockCoin coin;
    address creator = makeAddr("creator");
    address alice = makeAddr("alice"); // borrows
    address bob = makeAddr("bob"); // lends
    address carol = makeAddr("carol");
    uint256 constant COINS = 1_000_000 ether;

    function setUp() public {
        vault = new PawnFeeVault(address(this), makeAddr("treasury"));
        pawn = new Pawn(address(this), payable(address(vault)), 100, 5000);
        coin = new MockCoin(creator);
        coin.mint(alice, 10 * COINS);
        vm.prank(alice);
        coin.approve(address(pawn), type(uint256).max);
        vm.deal(bob, 100 ether);
        vm.deal(alice, 100 ether);
    }

    function _request() internal returns (uint256 id) {
        vm.prank(alice);
        id = pawn.request(address(coin), COINS, 1 ether, 1.1 ether, 7 days, uint40(block.timestamp + 3 days));
    }

    function test_requestFundRepay() public {
        uint256 id = _request();
        assertEq(coin.balanceOf(address(pawn)), COINS);
        vm.prank(bob);
        vm.expectRevert(Pawn.WrongValue.selector);
        pawn.fund{value: 0.9 ether}(id);
        vm.prank(alice);
        vm.expectRevert(Pawn.NotAllowed.selector);
        pawn.fund{value: 1 ether}(id);

        vm.prank(bob);
        pawn.fund{value: 1 ether}(id);
        assertEq(alice.balance, 101 ether);
        Pawn.Loan memory l = pawn.getLoan(id);
        assertEq(uint8(l.state), uint8(Pawn.State.Active));
        assertEq(l.lender, bob);
        assertEq(l.dueAt, block.timestamp + 7 days);

        vm.warp(block.timestamp + 7 days); // still in time at the due second
        vm.prank(alice);
        vm.expectRevert(Pawn.WrongValue.selector);
        pawn.repayLoan{value: 1 ether}(id);
        vm.prank(alice);
        pawn.repayLoan{value: 1.1 ether}(id);
        // Interest 0.1, fee 1% of it = 0.001: half to the creator, half to the vault.
        assertEq(pawn.owed(bob), 1.099 ether);
        assertEq(pawn.earned(bob), 0.099 ether);
        assertEq(pawn.owed(creator), 0.0005 ether);
        assertEq(address(vault).balance, 0.0005 ether);
        assertEq(coin.balanceOf(alice), 10 * COINS);
        pawn.claim(bob);
        assertEq(bob.balance, 100.099 ether);
        assertEq(pawn.totalLent(), 1 ether);
        assertEq(pawn.totalRepaid(), 1.1 ether);
    }

    function test_defaultGoesToLender() public {
        uint256 id = _request();
        vm.prank(bob);
        pawn.fund{value: 1 ether}(id);
        vm.expectRevert(Pawn.TooEarly.selector);
        pawn.seize(id);
        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(alice);
        vm.expectRevert(Pawn.TooLate.selector);
        pawn.repayLoan{value: 1.1 ether}(id);
        vm.prank(carol); // anyone can trigger it; the coins only go to the lender
        pawn.seize(id);
        assertEq(coin.balanceOf(bob), COINS);
        assertEq(uint8(pawn.getLoan(id).state), uint8(Pawn.State.Defaulted));
        vm.expectRevert(Pawn.WrongState.selector);
        pawn.seize(id);
    }

    function test_offerTake() public {
        vm.prank(bob);
        uint256 id = pawn.offer{value: 2 ether}(address(coin), 3 * COINS, 2.2 ether, 14 days, uint40(block.timestamp + 1 days));
        assertEq(address(pawn).balance, 2 ether);
        vm.prank(bob);
        vm.expectRevert(Pawn.NotAllowed.selector);
        pawn.take(id);
        vm.prank(alice);
        pawn.take(id);
        assertEq(alice.balance, 102 ether);
        assertEq(coin.balanceOf(address(pawn)), 3 * COINS);
        assertEq(pawn.getLoan(id).borrower, alice);
        vm.prank(carol); // a friend repays: the coins still go to the borrower
        vm.deal(carol, 3 ether);
        pawn.repayLoan{value: 2.2 ether}(id);
        assertEq(coin.balanceOf(alice), 10 * COINS);
        assertEq(pawn.owed(bob), 2.198 ether);
        assertEq(pawn.loansOf(alice).length, 1);
        assertEq(pawn.loansOf(bob).length, 1);
        assertEq(pawn.loansForCoin(address(coin)).length, 1);
    }

    function test_cancelAndWindows() public {
        uint256 id = _request();
        vm.prank(bob);
        vm.expectRevert(Pawn.NotAllowed.selector);
        pawn.cancel(id);
        vm.prank(alice);
        pawn.cancel(id);
        assertEq(coin.balanceOf(alice), 10 * COINS);
        vm.prank(bob);
        vm.expectRevert(Pawn.WrongState.selector);
        pawn.fund{value: 1 ether}(id);

        // An offer nobody took: after openUntil anyone can send the HYPE back to the lender's balance.
        vm.prank(bob);
        uint256 o = pawn.offer{value: 1 ether}(address(coin), COINS, 1 ether, 1 days, uint40(block.timestamp + 2 hours));
        vm.warp(block.timestamp + 2 hours);
        vm.prank(alice);
        vm.expectRevert(Pawn.TooLate.selector);
        pawn.take(o);
        vm.prank(carol);
        pawn.cancel(o);
        assertEq(pawn.owed(bob), 1 ether);

        // A request past openUntil can't be funded.
        uint256 r = _request();
        vm.warp(block.timestamp + 3 days);
        vm.prank(bob);
        vm.expectRevert(Pawn.TooLate.selector);
        pawn.fund{value: 1 ether}(r);
    }

    function test_zeroInterestAndPlainCoin() public {
        PlainCoin plain = new PlainCoin();
        plain.mint(alice, COINS);
        vm.startPrank(alice);
        plain.approve(address(pawn), COINS);
        uint256 id = pawn.request(address(plain), COINS, 1 ether, 1 ether, 1 hours, uint40(block.timestamp + 1 hours));
        vm.stopPrank();
        vm.prank(bob);
        pawn.fund{value: 1 ether}(id);
        vm.prank(alice);
        pawn.repayLoan{value: 1 ether}(id);
        assertEq(pawn.owed(bob), 1 ether);
        assertEq(address(vault).balance, 0);

        (uint256 fee, uint256 toCreator) = pawn.feeOn(address(plain), 1 ether);
        assertEq(fee, 0.01 ether);
        assertEq(toCreator, 0);
    }

    function test_taxCoin() public {
        TaxCoin tax = new TaxCoin();
        tax.mint(alice, 2 * COINS);
        vm.prank(alice);
        tax.approve(address(pawn), type(uint256).max);
        // A request records what actually arrived.
        vm.prank(alice);
        uint256 id = pawn.request(address(tax), COINS, 1 ether, 1 ether, 1 hours, uint40(block.timestamp + 1 hours));
        assertEq(pawn.getLoan(id).collateral, (COINS * 99) / 100);
        // An offer needs the full amount to arrive, so a taxed coin can't take it.
        vm.prank(bob);
        uint256 o = pawn.offer{value: 1 ether}(address(tax), COINS / 2, 1 ether, 1 hours, uint40(block.timestamp + 1 hours));
        vm.prank(alice);
        vm.expectRevert(Pawn.ShortDelivery.selector);
        pawn.take(o);
    }

    function test_badTerms() public {
        uint40 open = uint40(block.timestamp + 1 days);
        vm.startPrank(alice);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), 0, 1 ether, 1 ether, 1 days, open);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 0, 0, 1 days, open);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 1 ether, 0.9 ether, 1 days, open); // repay below principal
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 1 ether, 1 ether, 59 minutes, open);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 1 ether, 1 ether, 366 days, open);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 1 ether, 1 ether, 1 days, uint40(block.timestamp + 10 minutes));
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(address(coin), COINS, 1 ether, 1 ether, 1 days, uint40(block.timestamp + 91 days));
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.request(makeAddr("eoa"), COINS, 1 ether, 1 ether, 1 days, open);
        vm.expectRevert(Pawn.BadTerms.selector);
        pawn.offer{value: 0}(address(coin), COINS, 1 ether, 1 days, open);
        vm.stopPrank();
        vm.expectRevert(Pawn.BadLoan.selector);
        pawn.getLoan(0);
        vm.expectRevert(Pawn.NothingOwed.selector);
        pawn.claim(alice);
    }

    function test_owner() public {
        vm.expectRevert(Pawn.InvalidConfig.selector);
        pawn.setSettings(501, 0);
        vm.expectRevert(Pawn.InvalidConfig.selector);
        pawn.setSettings(100, 10_001);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        pawn.setSettings(0, 0);
        pawn.setSettings(200, 10_000);
        (uint256 fee, uint256 toCreator) = pawn.feeOn(address(coin), 1 ether);
        assertEq(fee, 0.02 ether);
        assertEq(toCreator, 0.02 ether);
    }

    /// However loans end, every wei of HYPE that came in is owed, went to a borrower, or went to the vault, and the
    /// contract holds exactly the coins of loans still open.
    function testFuzz_accounting(uint96 principal, uint96 interest, uint96 collateral, uint8 path, bool viaOffer) public {
        principal = uint96(bound(principal, 1, 50 ether));
        interest = uint96(bound(interest, 0, 10 ether));
        collateral = uint96(bound(collateral, 1, 10 * COINS));
        uint256 repay = uint256(principal) + interest;
        uint40 open = uint40(block.timestamp + 1 days);
        uint256 id;
        if (viaOffer) {
            vm.prank(bob);
            id = pawn.offer{value: principal}(address(coin), collateral, repay, 1 days, open);
        } else {
            vm.prank(alice);
            id = pawn.request(address(coin), collateral, principal, repay, 1 days, open);
        }
        uint256 aliceHype = alice.balance;
        path = path % 4;
        if (path == 0) {
            vm.prank(viaOffer ? bob : alice);
            pawn.cancel(id);
        } else {
            if (viaOffer) {
                vm.prank(alice);
                pawn.take(id);
            } else {
                vm.prank(bob);
                pawn.fund{value: principal}(id);
            }
            assertEq(alice.balance, aliceHype + principal);
            if (path == 1) {
                vm.deal(alice, alice.balance + repay);
                vm.prank(alice);
                pawn.repayLoan{value: repay}(id);
            } else if (path == 2) {
                vm.warp(block.timestamp + 1 days + 1);
                pawn.seize(id);
            }
        }
        assertEq(address(pawn).balance, pawn.owed(bob) + pawn.owed(creator));
        bool open_ = path == 3;
        assertEq(coin.balanceOf(address(pawn)), open_ ? collateral : 0);
        assertEq(coin.balanceOf(alice) + coin.balanceOf(bob) + coin.balanceOf(address(pawn)), 10 * COINS);
        if (path == 1) assertEq(pawn.owed(bob) + pawn.owed(creator) + address(vault).balance, repay);
    }
}
