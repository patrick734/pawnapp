import type { Metadata } from "next";
import { Bullets, DocLayout, type DocSection } from "@/components/doc-layout";
import { ELYSIUM, SITE } from "@/config/site";
import { explorerAddress } from "@/lib/chain";

export const metadata: Metadata = { title: `Docs · ${SITE.brand.name}` };

function A({ address }: { address?: string }) {
  if (!address) return <span className="num text-[12px] text-dim">at launch</span>;
  return (
    <a href={explorerAddress(address)} target="_blank" rel="noreferrer" className="num break-all text-[12px] text-sea hover:underline">
      {address} ↗
    </a>
  );
}

export default function Docs() {
  const t = SITE.brand.ticker;
  const sections: DocSection[] = [
    {
      id: "what",
      title: "What Pawn does",
      body: (
        <p>
          Pawn is for loans in HYPE against coins launched on Montra on Elysium (chain {ELYSIUM.id}). A loan is a set amount of HYPE lent now against a set amount of a
          coin, with a set amount of HYPE to repay within a set time. If the borrower repays in time, the coins go back to them; if not, the lender keeps the coins.
          Nothing reads a price while the loan runs, so nobody is liquidated or margin-called early.
        </p>
      ),
    },
    {
      id: "borrow",
      title: "Borrowing",
      body: (
        <Bullets
          items={[
            <>Ask for a loan: open a coin you hold, choose how many to lock, the loan (the site suggests it as a share of what the coins are worth now), the interest, the time to repay, and how long lenders have to fund it. Your coins are locked until it&apos;s funded or you cancel.</>,
            <>Or take an offer a lender posted: hand over the coins it asks for, and its HYPE comes to your wallet at once.</>,
            <>Once funded, repay the full amount before the due time and your coins come straight back. The due time is fixed: after it, the lender can take the coins, whatever they&apos;re worth.</>,
            <>A friend can repay for you; the coins still only go back to you.</>,
          ]}
        />
      ),
    },
    {
      id: "lend",
      title: "Lending",
      body: (
        <Bullets
          items={[
            <>Fund a request: send the HYPE it asks for, which goes straight to the borrower. Or post an offer: lock HYPE against a set amount of coins, for a borrower to take.</>,
            <>If the borrower repays in time, you&apos;re owed the repayment less 1% of the interest; claim it under My loans.</>,
            <>If they don&apos;t, you (or anyone) can send the coins to you once the loan is due. New coins can fall fast and far: the coins may be worth much less than what you lent by then. Only lend what you&apos;re willing to have turned into those coins.</>,
            <>An offer nobody took can be cancelled any time; its HYPE is yours to claim.</>,
          ]}
        />
      ),
    },
    {
      id: "creators",
      title: "For coin creators",
      body: (
        <Bullets items={[<>Half of the fee on the interest of every loan repaid against your coin is yours. Claim it any time under My loans.</>]} />
      ),
    },
    {
      id: "token",
      title: `Fees and $${t}`,
      body: (
        <p>
          The only fee is 1% of the interest, when a loan is repaid: half to the coin&apos;s creator, half to the fee vault, which sends it only to the treasury. Loans,
          cancellations and defaults are never charged. The owner can change the fee (up to 5%) and the creator&apos;s share, and nothing else. ${t} is Pawn&apos;s token
          on Montra.
        </p>
      ),
    },
    {
      id: "contracts",
      title: "Contracts & addresses",
      body: (
        <div className="space-y-2">
          {[
            ["Pawn", SITE.addresses.pawn],
            ["Fee vault", SITE.addresses.feeVault],
            [`$${t} token`, SITE.addresses.token],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2">
              <span className="text-text">{k}</span>
              <A address={v || undefined} />
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "devs",
      title: "For developers",
      body: (
        <p>
          <span className="num">request(coin, collateral, principal, repay, duration, openUntil)</span> (approve the coin first),{" "}
          <span className="num">offer(coin, collateral, repay, duration, openUntil)</span> (payable: the principal), <span className="num">fund(id)</span> (payable, exact
          principal), <span className="num">take(id)</span> (approve the coin first), <span className="num">repayLoan(id)</span> (payable, exact repay),{" "}
          <span className="num">seize(id)</span>, <span className="num">cancel(id)</span>, <span className="num">claim(wallet)</span>. Reads:{" "}
          <span className="num">getLoan(s)</span>, <span className="num">loansForCoin</span>, <span className="num">loansOf</span>, <span className="num">loanCount</span>,{" "}
          <span className="num">owed</span>, <span className="num">earned</span>, <span className="num">feeOn</span>. Events: <span className="num">Requested</span>,{" "}
          <span className="num">Offered</span>, <span className="num">Lent</span>, <span className="num">Repaid</span>, <span className="num">Defaulted</span>,{" "}
          <span className="num">Cancelled</span>, <span className="num">Claimed</span>.
        </p>
      ),
    },
  ];
  return (
    <DocLayout
      label="Docs"
      title={`How ${SITE.brand.name} works`}
      summary={<p>Loans in HYPE against Montra coins, with fixed terms: repay in time and the coins come back; if not, the lender keeps them. No liquidations.</p>}
      sections={sections}
    />
  );
}
