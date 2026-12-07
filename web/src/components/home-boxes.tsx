"use client";

import type { Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { IS_LIVE, SITE } from "@/config/site";
import { lastIds, pawn } from "@/lib/coins";
import { amount as fmt } from "@/lib/format";
import { ClaimBox, LoanList, useLoans } from "./pawn-boxes";
import { Section } from "./ui";

/** The newest loans, across every coin. */
export function LatestLoans({ index }: { index: string }) {
  const q = { enabled: IS_LIVE, refetchInterval: 15_000 };
  const count = useReadContract({ ...pawn, functionName: "loanCount", query: q }).data as bigint | undefined;
  const lent = useReadContract({ ...pawn, functionName: "totalLent", query: q }).data as bigint | undefined;
  const repaid = useReadContract({ ...pawn, functionName: "totalRepaid", query: q }).data as bigint | undefined;
  const { list, isLoading } = useLoans(lastIds(count, SITE.loansShown));
  return (
    <Section
      id="loans"
      index={index}
      title="Latest loans"
      right={
        <span className="num text-[11.5px] text-muted">
          {String(count ?? 0n)} posted · {fmt(lent ?? 0n)} HYPE lent · {fmt(repaid ?? 0n)} HYPE repaid
        </span>
      }
    >
      <LoanList list={list} showCoin empty={!IS_LIVE ? "Loans appear here once Pawn is live." : isLoading ? "Loading…" : "No loans yet. Open any coin above to post the first."} />
    </Section>
  );
}

/** The loans the connected wallet borrowed, lent or posted, and its HYPE to claim. */
export function Mine({ index }: { index: string }) {
  const { address } = useAccount();
  const ids =
    (useReadContract({ ...pawn, functionName: "loansOf", args: [address as Address], query: { enabled: IS_LIVE && !!address, refetchInterval: 15_000 } }).data as
      | readonly bigint[]
      | undefined) ?? [];
  const { list } = useLoans([...new Set(ids)]);
  const me = address?.toLowerCase();
  const borrowed = list.filter((l) => l.borrower.toLowerCase() === me);
  const lent = list.filter((l) => l.lender.toLowerCase() === me);
  return (
    <Section id="mine" index={index} title="My loans">
      {!address ? (
        <p className="text-[13px] text-muted">Connect a wallet to see what you borrowed and lent, and to claim repayments.</p>
      ) : (
        <div className="space-y-4">
          <ClaimBox />
          <div className="space-y-2">
            <span className="label block">Borrowing</span>
            <LoanList list={borrowed} showCoin empty="You haven't borrowed or asked for a loan." />
          </div>
          <div className="space-y-2">
            <span className="label block">Lending</span>
            <LoanList list={lent} showCoin empty="You haven't lent or offered a loan." />
          </div>
        </div>
      )}
    </Section>
  );
}
