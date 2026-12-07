# Pawn ($PAWN)

Loans in HYPE against any coin launched on Montra on **Elysium mainnet** (chain 99901). A loan is a set amount of HYPE
lent now against a set amount of a coin, with a set amount of HYPE to repay within a set time. Repaid in time, the coins
go back to the borrower; not repaid by the due time, the lender keeps them. Nothing reads a price while a loan runs, so
nobody is liquidated or margin-called early. Either side can post first: borrowers ask, lenders offer.

| Folder | What's in it |
|---|---|
| `contracts/` | Foundry: `Pawn`, `PawnFeeVault`, tests (incl. a fuzz test and a fork test on $ROOM), deploy and verify scripts |
| `web/` | Next.js site: every coin's loans (fund, take, repay, take the coins, cancel), borrow and lend forms with the loan suggested from the pool price, latest loans, your loans, claims, docs |
| `brand/` | Token image, X profile picture and banner |

## The contract

- **Ask.** `request(coin, collateral, principal, repay, duration, openUntil)`: the borrower locks `collateral` coins
  (approve first) and asks for `principal` HYPE, to repay `repay` (at least `principal`) within `duration` (1 hour to
  365 days) of being funded. Lenders can fund it until `openUntil` (1 hour to 90 days away).
- **Fund.** `fund(id)` (payable, exactly the principal): the HYPE goes straight to the borrower and the loan starts.
- **Offer.** `offer(coin, collateral, repay, duration, openUntil)` (payable: the principal): the lender locks HYPE
  against a set amount of coins.
- **Take.** `take(id)`: the borrower hands over exactly the coins the offer asks for (approve first; a coin that keeps
  part of a transfer reverts with `ShortDelivery`) and gets the HYPE at once.
- **Repay.** `repayLoan(id)` (payable, exactly `repay`), up to and including the due second: the coins go back to the
  borrower. Anyone may repay; the coins only go to the borrower.
- **Default.** `seize(id)`: after the due time, anyone can send the coins to the lender.
- **Cancel.** `cancel(id)`: a request or offer nobody took up goes back to whoever posted it (coins straight back, HYPE
  to claim). Its maker can cancel any time; anyone can once `openUntil` has passed.
- **Claim.** `claim(wallet)` (anyone may call; it pays that wallet): repayments, withdrawn offers and creators' fee
  shares are credited and pulled.
- **Fees.** `feeBps` (1% at launch, capped at 5%) is taken only from the interest, when a loan is repaid.
  `creatorShareBps` of it (half) goes to the coin's creator (`creator()` on Montra coins); the rest, or all of it for a
  coin without a creator, goes to the fee vault. Loans, cancellations and defaults are never charged.
- **Reading.** `getLoan(s)`, `loansForCoin`, `loansOf`, `loanCount`, `owed`, `earned`, `feeOn`, `totalLent`,
  `totalRepaid`; events `Requested`, `Offered`, `Lent`, `Repaid`, `Defaulted`, `Cancelled`, `Claimed`.
- **Owner:** can change only the fee and the creator's share. It can't touch locked coins or HYPE.

The site reads each coin's price from the [Oracle](https://github.com/patrick734/oracle-app) contract's `spot` (set as
`addresses.oracle` in `web/src/config/site.ts`) to suggest loan sizes and show what the coins are worth now. The
contract itself never reads a price.

## Tests

```bash
cd contracts && npm install && forge test        # 9 tests incl. a fuzz test: HYPE and coins always add up
ELYSIUM_RPC_URL=https://rpc.elysium.kinetiq.xyz forge test --match-contract PawnFork -vv   # real $ROOM and its creator
cd ../web && npm install && npm run typecheck && npm run build
```

On the fork, a borrower locked 10M $ROOM (0.42 HYPE at the pool price) and borrowed half of that for 7 days at 10%.
The lender funded it, the borrower repaid and got the $ROOM back, $ROOM's real creator was owed half the 1% fee on the
interest, and the contract was left empty.

The site was also tested end to end on a fork with $ROOM, using browser wallets:
- a borrower asked for 40% of 20M $ROOM's value at 10% for 7 days (approve, then ask); a lender funded it from the coin
  page; the borrower repaid and got the $ROOM back; the lender claimed the repayment from My loans;
- a lender offered 25% of 10M $ROOM's value at 5% for 3 days; the borrower took it (approve, then borrow); four days
  later the loan showed as overdue and the lender took the 10M $ROOM;
- no page errors, and no horizontal overflow on a phone.

## Launch runbook

1. **Deploy** from a fresh wallet: `forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --account <keystore>`.
   Optional env: `OWNER`, `TREASURY`, `FEE_BPS`, `CREATOR_SHARE_BPS`.
2. **Verify**: `OWNER=0x… ./script/verify.sh <vault> <pawn>`.
3. **Fill in `web/src/config/site.ts`** (`pawn`, `feeVault`, `deployBlock`) and put the site on Vercel (root `web`).
4. **Before launching $PAWN**: `python3 tools/launch-check.py bots` from the Flip repo; afterwards its `report` command.
5. **After $PAWN launches**: set `addresses.token`.
