"use client";

import type { Address } from "viem";
import { useReadContract } from "wagmi";
import { IS_LIVE } from "@/config/site";
import { pawn, useCoin } from "@/lib/coins";
import { explorerAddress } from "@/lib/chain";
import { short } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { phase, priceText, scaleFor } from "@/lib/loans";
import { CoinArt } from "./coin-art";
import { LoanForm, LoanList, useLoans, useSpot } from "./pawn-boxes";

/** A coin's loans: its price now, the form to post a loan, open requests and offers, and loans already made. */
export function CoinView({ coin }: { coin: Address }) {
  const c = useCoin(coin);
  const spot = useSpot(coin);
  const now = useNow();
  const ids = (useReadContract({ ...pawn, functionName: "loansForCoin", args: [coin], query: { enabled: IS_LIVE, refetchInterval: 15_000 } }).data as readonly bigint[] | undefined) ?? [];
  const { list } = useLoans(ids);
  const sym = c.symbol ? `$${c.symbol}` : "this coin";
  const open = list.filter((l) => ["requested", "offered"].includes(phase(l, now))).length;
  return (
    <div className="space-y-4">
      <div className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-4">
          <CoinArt src={c.image} symbol={c.symbol} size={72} />
          <div className="min-w-0 flex-1">
            <span className="label">Pawn</span>
            <h1 className="mt-1 break-words text-[24px] font-semibold tracking-tight sm:text-[32px]">
              {c.name ?? "…"} <span className="text-gold">{c.symbol ? `$${c.symbol}` : ""}</span>
            </h1>
            <a href={explorerAddress(coin)} target="_blank" rel="noreferrer" className="num text-[12px] text-muted hover:text-sea">
              {short(coin)} ↗
            </a>
          </div>
          <div className="w-full sm:w-auto sm:text-right">
            <span className="label block">Price now</span>
            <span className="num text-[15px] text-soft">{spot != null ? priceText(spot, scaleFor(spot)) : "—"}</span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="panel p-4 sm:p-5">
          <span className="label block">Loans on {sym}</span>
          <p className="mt-1 text-[12.5px] text-muted">
            Open requests (borrowers waiting for a lender) and offers (lenders waiting for a borrower) first{open ? ` · ${open} open now` : ""}.
          </p>
          <div className="mt-3">
            <LoanList list={list} openFirst empty={!IS_LIVE ? "Loans appear here once Pawn is live." : "Nothing on this coin yet. Post the first request or offer."} />
          </div>
        </div>
        <div className="panel self-start p-4 sm:p-5">
          <LoanForm coin={coin} />
        </div>
      </div>
    </div>
  );
}
