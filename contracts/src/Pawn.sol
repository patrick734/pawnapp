// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Montra coins expose the wallet that launched them.
interface ICreatorToken {
    function creator() external view returns (address);
}

/**
 * @title Pawn
 * @notice Loans in HYPE against Montra coins, with fixed terms and no liquidations.
 *
 *         A loan is `principal` HYPE lent now against `collateral` coins, with `repay` HYPE due within `duration`. If
 *         the borrower repays in time, the coins go back to them; if not, the lender can take the coins. Nothing reads a
 *         price and nothing is liquidated early: both sides know the worst case when they agree.
 *
 *         Either side can post first. A borrower `request`s a loan by locking the coins, and a lender `fund`s it. A lender
 *         `offer`s a loan by locking the HYPE, and a borrower `take`s it by handing over the coins. Until it's taken up,
 *         a post can be cancelled by whoever made it, or by anyone once its `openUntil` has passed (it always goes back
 *         to its maker).
 *
 *         The fee (`feeBps`, 1% at launch, at most 5%) is taken only from the interest, when a loan is repaid:
 *         `creatorShareBps` of it goes to the coin's creator and the rest to the fee vault. Lenders' and creators' HYPE
 *         is credited and claimed with `claim`. The owner can change only the fee and the creator's share.
 */
contract Pawn is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint16 public constant BPS = 10_000;
    uint16 public constant MAX_FEE_BPS = 500;
    uint256 public constant MIN_DURATION = 1 hours;
    uint256 public constant MAX_DURATION = 365 days;
    uint256 public constant MIN_OPEN = 1 hours;
    uint256 public constant MAX_OPEN = 90 days;

    enum State {
        Requested, // a borrower locked the coins and waits for a lender
        Offered, // a lender locked the HYPE and waits for a borrower
        Active, // lent: the borrower owes `repay` by `dueAt`
        Repaid, // repaid in time: the coins went back to the borrower
        Defaulted, // not repaid in time: the coins went to the lender
        Cancelled // never taken up: what was locked went back to its maker
    }

    struct Loan {
        address coin;
        address borrower; // zero for an offer nobody took yet
        address lender; // zero for a request nobody funded yet
        uint40 createdAt;
        uint40 openUntil; // a request or offer can be taken up until then
        uint40 startedAt; // zero until lent
        uint40 dueAt; // zero until lent
        uint32 duration; // seconds from lending to the due time
        State state;
        uint256 collateral; // coins
        uint256 principal; // HYPE lent
        uint256 repay; // HYPE due, principal and interest
    }

    address payable public immutable feeVault;
    uint16 public feeBps;
    uint16 public creatorShareBps;

    Loan[] private _loans;
    mapping(address coin => uint256[]) private _byCoin;
    mapping(address wallet => uint256[]) private _byWallet; // loans the wallet posted, funded or took

    mapping(address wallet => uint256) public owed;
    mapping(address wallet => uint256) public earned; // lenders' interest after fees, and creators' fee shares
    uint256 public totalLent;
    uint256 public totalRepaid;

    event Requested(uint256 indexed id, address indexed coin, address indexed borrower, uint256 collateral, uint256 principal, uint256 repay, uint32 duration, uint40 openUntil);
    event Offered(uint256 indexed id, address indexed coin, address indexed lender, uint256 collateral, uint256 principal, uint256 repay, uint32 duration, uint40 openUntil);
    event Lent(uint256 indexed id, address indexed borrower, address indexed lender, uint40 dueAt);
    event Repaid(uint256 indexed id, address indexed by, uint256 repay, uint256 toLender, uint256 toCreator, uint256 toVault);
    event Defaulted(uint256 indexed id, address indexed lender);
    event Cancelled(uint256 indexed id);
    event Claimed(address indexed wallet, uint256 amount);
    event SettingsSet(uint16 feeBps, uint16 creatorShareBps);

    error InvalidConfig();
    error BadLoan();
    error BadTerms();
    error ShortDelivery();
    error WrongState();
    error WrongValue();
    error NotAllowed();
    error TooLate();
    error TooEarly();
    error NothingOwed();
    error TransferFailed();

    constructor(address owner_, address payable feeVault_, uint16 feeBps_, uint16 creatorShareBps_) Ownable(owner_) {
        if (feeVault_ == address(0)) revert InvalidConfig();
        feeVault = feeVault_;
        _set(feeBps_, creatorShareBps_);
    }

    // -------------------------------------------------------------- borrowers

    /// @notice Locks `collateral` of `coin` (approve it first) and asks for a loan of `principal` HYPE, to repay `repay`
    ///         HYPE within `duration` of being funded. Lenders can fund it until `openUntil`.
    function request(address coin, uint256 collateral, uint256 principal, uint256 repay, uint32 duration, uint40 openUntil)
        external
        nonReentrant
        returns (uint256 id)
    {
        _check(coin, collateral, principal, repay, duration, openUntil);
        uint256 got = _pull(coin, collateral);
        id = _push(coin, msg.sender, address(0), openUntil, duration, State.Requested, got, principal, repay);
        emit Requested(id, coin, msg.sender, got, principal, repay, duration, openUntil);
    }

    /// @notice Takes up offer `id`: hands over its collateral (approve it first) and receives its principal now.
    function take(uint256 id) external nonReentrant {
        Loan storage l = _get(id);
        if (l.state != State.Offered) revert WrongState();
        if (block.timestamp >= l.openUntil) revert TooLate();
        if (msg.sender == l.lender) revert NotAllowed();
        if (_pull(l.coin, l.collateral) != l.collateral) revert ShortDelivery();
        l.borrower = msg.sender;
        _byWallet[msg.sender].push(id);
        _start(id, l);
    }

    /// @notice Repays active loan `id` before it's due: send exactly `repay`. The coins go back to the borrower. Anyone
    ///         can repay a loan; the coins only go to its borrower.
    function repayLoan(uint256 id) external payable nonReentrant {
        Loan storage l = _get(id);
        if (l.state != State.Active) revert WrongState();
        if (block.timestamp > l.dueAt) revert TooLate();
        if (msg.value != l.repay) revert WrongValue();
        l.state = State.Repaid;
        totalRepaid += msg.value;

        (uint256 fee, uint256 toCreator) = feeOn(l.coin, l.repay - l.principal);
        uint256 toLender = msg.value - fee;
        owed[l.lender] += toLender;
        earned[l.lender] += toLender - l.principal;
        if (toCreator != 0) {
            address creator = _creatorOf(l.coin);
            owed[creator] += toCreator;
            earned[creator] += toCreator;
        }
        emit Repaid(id, msg.sender, msg.value, toLender, toCreator, fee - toCreator);
        IERC20(l.coin).safeTransfer(l.borrower, l.collateral);
        if (fee - toCreator != 0) _sendHype(feeVault, fee - toCreator);
    }

    // ---------------------------------------------------------------- lenders

    /// @notice Locks `msg.value` HYPE and offers it as a loan against `collateral` of `coin`, to be repaid as `repay`
    ///         within `duration` of being taken. Borrowers can take it until `openUntil`.
    function offer(address coin, uint256 collateral, uint256 repay, uint32 duration, uint40 openUntil) external payable nonReentrant returns (uint256 id) {
        _check(coin, collateral, msg.value, repay, duration, openUntil);
        id = _push(coin, address(0), msg.sender, openUntil, duration, State.Offered, collateral, msg.value, repay);
        emit Offered(id, coin, msg.sender, collateral, msg.value, repay, duration, openUntil);
    }

    /// @notice Funds request `id`: send exactly its principal, which goes to the borrower now.
    function fund(uint256 id) external payable nonReentrant {
        Loan storage l = _get(id);
        if (l.state != State.Requested) revert WrongState();
        if (block.timestamp >= l.openUntil) revert TooLate();
        if (msg.sender == l.borrower) revert NotAllowed();
        if (msg.value != l.principal) revert WrongValue();
        l.lender = msg.sender;
        _byWallet[msg.sender].push(id);
        _start(id, l);
    }

    /// @notice After an active loan is due and unpaid, sends its coins to the lender. Anyone can call it.
    function seize(uint256 id) external nonReentrant {
        Loan storage l = _get(id);
        if (l.state != State.Active) revert WrongState();
        if (block.timestamp <= l.dueAt) revert TooEarly();
        l.state = State.Defaulted;
        emit Defaulted(id, l.lender);
        IERC20(l.coin).safeTransfer(l.lender, l.collateral);
    }

    // ----------------------------------------------------------------- anyone

    /// @notice Withdraws a request or offer nobody took up: the coins or HYPE go back to whoever posted it. Its maker can
    ///         do this any time; anyone can once `openUntil` has passed.
    function cancel(uint256 id) external nonReentrant {
        Loan storage l = _get(id);
        address maker = l.state == State.Requested ? l.borrower : l.state == State.Offered ? l.lender : address(0);
        if (maker == address(0)) revert WrongState();
        if (msg.sender != maker && block.timestamp < l.openUntil) revert NotAllowed();
        State was = l.state;
        l.state = State.Cancelled;
        emit Cancelled(id);
        if (was == State.Requested) IERC20(l.coin).safeTransfer(maker, l.collateral);
        else owed[maker] += l.principal;
    }

    /// @notice Sends `wallet` the HYPE it's owed (repayments as a lender, withdrawn offers, fee shares as a coin
    ///         creator). Anyone can call it; the HYPE only goes to `wallet`.
    function claim(address wallet) external nonReentrant returns (uint256 amount) {
        amount = owed[wallet];
        if (amount == 0) revert NothingOwed();
        owed[wallet] = 0;
        emit Claimed(wallet, amount);
        _sendHype(wallet, amount);
    }

    // ------------------------------------------------------------------ views

    /// @notice The fee on `interest` for a loan against `coin`, and how much of it goes to the coin's creator.
    function feeOn(address coin, uint256 interest) public view returns (uint256 fee, uint256 toCreator) {
        fee = (interest * feeBps) / BPS;
        if (_creatorOf(coin) != address(0)) toCreator = (fee * creatorShareBps) / BPS;
    }

    function loanCount() external view returns (uint256) {
        return _loans.length;
    }

    function getLoan(uint256 id) external view returns (Loan memory) {
        return _get(id);
    }

    function getLoans(uint256[] calldata ids) external view returns (Loan[] memory out) {
        out = new Loan[](ids.length);
        for (uint256 i; i < ids.length; ++i) out[i] = _get(ids[i]);
    }

    function loansForCoin(address coin) external view returns (uint256[] memory) {
        return _byCoin[coin];
    }

    /// @notice Every loan `wallet` requested, offered, funded or took.
    function loansOf(address wallet) external view returns (uint256[] memory) {
        return _byWallet[wallet];
    }

    // ------------------------------------------------------------------ owner

    /// @notice Changes the fee on interest and the coin creator's share of it.
    function setSettings(uint16 feeBps_, uint16 creatorShareBps_) external onlyOwner {
        _set(feeBps_, creatorShareBps_);
    }

    // --------------------------------------------------------------- internal

    function _check(address coin, uint256 collateral, uint256 principal, uint256 repay, uint32 duration, uint40 openUntil) private view {
        if (coin.code.length == 0) revert BadTerms();
        if (collateral == 0 || principal == 0 || repay < principal) revert BadTerms();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert BadTerms();
        if (openUntil < block.timestamp + MIN_OPEN || openUntil > block.timestamp + MAX_OPEN) revert BadTerms();
    }

    /// Takes `amount` of `coin` from the sender and returns how much actually arrived.
    function _pull(address coin, uint256 amount) private returns (uint256 got) {
        uint256 before = IERC20(coin).balanceOf(address(this));
        IERC20(coin).safeTransferFrom(msg.sender, address(this), amount);
        got = IERC20(coin).balanceOf(address(this)) - before;
        if (got == 0) revert ShortDelivery();
    }

    function _push(
        address coin,
        address borrower,
        address lender,
        uint40 openUntil,
        uint32 duration,
        State state,
        uint256 collateral,
        uint256 principal,
        uint256 repay
    ) private returns (uint256 id) {
        id = _loans.length;
        _loans.push(
            Loan({
                coin: coin,
                borrower: borrower,
                lender: lender,
                createdAt: uint40(block.timestamp),
                openUntil: openUntil,
                startedAt: 0,
                dueAt: 0,
                duration: duration,
                state: state,
                collateral: collateral,
                principal: principal,
                repay: repay
            })
        );
        _byCoin[coin].push(id);
        _byWallet[msg.sender].push(id);
    }

    /// Lends: the loan starts now and the principal goes to the borrower.
    function _start(uint256 id, Loan storage l) private {
        l.state = State.Active;
        l.startedAt = uint40(block.timestamp);
        l.dueAt = uint40(block.timestamp + l.duration);
        totalLent += l.principal;
        emit Lent(id, l.borrower, l.lender, l.dueAt);
        _sendHype(l.borrower, l.principal);
    }

    function _set(uint16 feeBps_, uint16 creatorShareBps_) private {
        if (feeBps_ > MAX_FEE_BPS || creatorShareBps_ > BPS) revert InvalidConfig();
        feeBps = feeBps_;
        creatorShareBps = creatorShareBps_;
        emit SettingsSet(feeBps_, creatorShareBps_);
    }

    function _get(uint256 id) private view returns (Loan storage) {
        if (id >= _loans.length) revert BadLoan();
        return _loans[id];
    }

    function _creatorOf(address coin) private view returns (address) {
        try ICreatorToken(coin).creator() returns (address c) {
            return c;
        } catch {
            return address(0);
        }
    }

    function _sendHype(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
