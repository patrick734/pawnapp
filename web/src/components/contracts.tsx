"use client";

import { SITE } from "@/config/site";
import { explorerAddress } from "@/lib/chain";
import { Section } from "./ui";

/** What the contracts guarantee, and every address worth checking. */
export function Contracts() {
  const a = SITE.addresses;
  const rows: [string, string][] = [
    ["Pawn", a.pawn],
    ["Fee vault", a.feeVault],
    ["$" + SITE.brand.ticker + " token", a.token],
  ];
  const rules = [
    "Every loan's terms are fixed when it's agreed: the coins, the HYPE lent, the HYPE to repay and the time to repay. Nothing reads a price and nobody is liquidated early.",
    "The coins stay locked in the contract until the loan ends. Repaid in time, they go back to the borrower; not repaid by the due time, they go to the lender, and only then.",
    "Requests and offers nobody took up can be cancelled any time by whoever posted them, and by anyone once they close; what was locked always goes back to its owner.",
    "The fee is 1% of the interest, paid only when a loan is repaid: half to the coin's creator, half to the fee vault. Loans, cancellations and defaults are never charged.",
    "The team can change only the fee (never above 5%) and the creator's share. Nobody can move locked coins or HYPE that's owed, including the Pawn team.",
  ];
  return (
    <Section id="contracts" index="04" title="Contracts & guarantees">
      <div className="grid gap-5 lg:grid-cols-2">
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-soft">
          {rules.map((r) => (
            <li key={r} className="flex gap-2.5">
              <span className="num text-gold">›</span>
              {r}
            </li>
          ))}
        </ul>
        <div className="divide-y divide-line self-start border border-line">
          {rows.map(([label, addr]) => (
            <div key={label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5">
              <span className="text-[13px] text-soft">{label}</span>
              {addr ? (
                <a href={explorerAddress(addr)} target="_blank" rel="noreferrer" className="num break-all text-[11.5px] text-sea hover:underline">
                  {addr} ↗
                </a>
              ) : (
                <span className="num text-[11.5px] text-dim">at launch</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
