"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { useAccount, useBalance, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { ELYSIUM, IS_LIVE, SITE } from "@/config/site";
import { erc20Abi } from "@/lib/abis";
import { oracle, pawn, useCoin, useNames, useTickers, ZERO } from "@/lib/coins";
import { explorerTx } from "@/lib/chain";
import { amount as fmt, short } from "@/lib/format";
import { confirmed, explain, useNow, useReadyWallet } from "@/lib/hooks";
import { interestPct, ltvPct, MAX_DURATION, MAX_OPEN, MIN_DURATION, MIN_OPEN, pctText, phase, priceText, scaleFor, span, toLoan, type LoanInfo, type Phase } from "@/lib/loans";

type Msg = { text: string; tx?: string } | null;
type Hash = `0x${string}`;
const chip = (on: boolean) => `chip cursor-pointer ${on ? "border-gold/60 text-gold" : "text-muted hover:text-soft"}`;
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const small = "num h-8 w-24 border border-line bg-panel-2 px-2 text-[12px] outline-none focus:border-gold/60";

/** Runs a write: wallet checks, confirmation, a message, and a refresh. */
export function useSend() {
  const qc = useQueryClient();
  const pc = usePublicClient({ chainId: ELYSIUM.id });
  const { ensure } = useReadyWallet();
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (steps: (w: typeof writeContractAsync, step: (s: string) => void) => Promise<Hash>, done: string) => {
    setMsg(null);
    try {
      setBusy("Preparing…");
      await ensure();
      setBusy("Confirm in your wallet…");
      const hash = await steps(writeContractAsync, setBusy);
      setBusy("Confirming…");
      await confirmed(pc!, hash);
      setMsg({ text: done, tx: hash });
      await qc.invalidateQueries();
      return true;
    } catch (e) {
      setMsg({ text: explain(e) });
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, msg, run, pc };
}

export function Note({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p className="num text-[12px] text-soft">
      {msg.text}{" "}
      {msg.tx && (
        <a href={explorerTx(msg.tx)} target="_blank" rel="noreferrer" className="text-sea hover:underline">
          tx ↗
        </a>
      )}
    </p>
  );
}

/** Reads loans by id. */
export function useLoans(ids: readonly bigint[]) {
  const data = useReadContract({ ...pawn, functionName: "getLoans", args: [ids as bigint[]], query: { enabled: IS_LIVE && ids.length > 0, refetchInterval: 15_000 } });
  const list = ((data.data as unknown[] | undefined) ?? []).map((x, i) => toLoan(ids[i], x));
  return { list, isLoading: data.isLoading && ids.length > 0 };
}

/** A coin's price in HYPE per whole coin (x1e18) from its Montra pool, via the Oracle. Undefined if it can't be read. */
export function useSpot(coin?: Address) {
  const q = useReadContract({
    ...oracle,
    functionName: "spot",
    args: [coin as Address],
    query: { enabled: !!SITE.addresses.oracle && !!coin, refetchInterval: 20_000, retry: 1 },
  });
  return (q.data as readonly [number, bigint] | undefined)?.[1];
}

/** Approves the coins if needed, then sends the transaction. */
async function withApproval(
  w: ReturnType<typeof useWriteContract>["writeContractAsync"],
  step: (s: string) => void,
  pc: ReturnType<typeof usePublicClient>,
  coin: Address,
  amount: bigint,
  allowance: bigint | undefined,
  then: () => Promise<Hash>,
) {
  if ((allowance ?? 0n) < amount) {
    const h = await w({ address: coin, abi: erc20Abi, functionName: "approve", args: [pawn.address, amount], chainId: ELYSIUM.id });
    step("Approving…");
    await confirmed(pc!, h);
    step("Confirm in your wallet…");
  }
  return then();
}

function Picks({ label, picks, value, onPick, custom, onCustom, unit, suffix = "%", hint }: {
  label: string;
  picks: readonly number[];
  value: number;
  onPick: (n: number) => void;
  custom: string;
  onCustom: (s: string) => void;
  unit: string;
  suffix?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <span className="label block">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {picks.map((x) => (
          <button key={x} type="button" onClick={() => (onPick(x), onCustom(""))} className={chip(!custom && value === x)}>
            {x}
            {suffix}
          </button>
        ))}
        <input value={custom} onChange={(e) => onCustom(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" aria-label={`${label} in ${unit}`} placeholder={unit} className={small} />
      </div>
      {hint && <p className="num text-[11.5px] text-dim">{hint}</p>}
    </div>
  );
}

/** Post a loan on a coin: as a borrower (lock the coins, ask for HYPE) or as a lender (lock HYPE, ask for coins). */
export function LoanForm({ coin }: { coin: Address }) {
  const { address } = useAccount();
  const c = useCoin(coin);
  const spot = useSpot(coin);
  const dec = c.decimals ?? 18;
  const sym = c.symbol ? `$${c.symbol}` : "coins";
  const L = SITE.loan;
  const [side, setSide] = useState<"borrow" | "lend">("borrow");
  const [qty, setQty] = useState("");
  const [ltv, setLtv] = useState<number>(L.ltvs[1]);
  const [loanIn, setLoanIn] = useState("");
  const [interest, setInterest] = useState<number>(L.interests[1]);
  const [repayIn, setRepayIn] = useState("");
  const [days, setDays] = useState<number>(L.days[1]);
  const [daysIn, setDaysIn] = useState("");
  const [open, setOpen] = useState<number>(L.openDays[1]);
  const [openIn, setOpenIn] = useState("");
  const { busy, msg, run, pc } = useSend();
  const q = { enabled: !!address, refetchInterval: 15_000 };
  const bal = useReadContract({ address: coin, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: ELYSIUM.id, query: q }).data as bigint | undefined;
  const allowance = useReadContract({ address: coin, abi: erc20Abi, functionName: "allowance", args: [address!, pawn.address], chainId: ELYSIUM.id, query: { ...q, enabled: q.enabled && IS_LIVE } })
    .data as bigint | undefined;
  const hype = useBalance({ address, chainId: ELYSIUM.id, query: q }).data?.value;
  const feeBps = (useReadContract({ ...pawn, functionName: "feeBps", query: { enabled: IS_LIVE } }).data as number | undefined) ?? 100;

  const parse = (s: string, d: number) => {
    try {
      return s ? parseUnits(s, d) : 0n;
    } catch {
      return 0n;
    }
  };
  const amt = parse(qty, dec);
  const value = spot != null ? (amt * spot) / 10n ** BigInt(dec) : undefined; // HYPE the coins are worth now
  const principal = loanIn ? parse(loanIn, 18) : value != null ? (value * BigInt(ltv)) / 100n : 0n;
  const repay = repayIn ? parse(repayIn, 18) : (principal * BigInt(Math.round((100 + interest) * 100))) / 10_000n;
  const duration = Math.round((daysIn ? Number(daysIn) : days) * 86_400);
  const openFor = Math.round((openIn ? Number(openIn) : open) * 86_400);
  const fee = repay > principal ? ((repay - principal) * BigInt(feeBps)) / 10_000n : 0n;
  const ltvNow = ltvPct(principal, amt, spot, dec);
  const borrowing = side === "borrow";

  const problem = !amt
    ? `How many ${sym}?`
    : borrowing && bal != null && amt > bal
      ? `You hold ${fmt(bal, dec)} ${sym}.`
      : !principal
        ? spot == null
          ? "Enter the loan in HYPE."
          : "The loan is zero."
        : !borrowing && hype != null && principal > hype
          ? `The loan is ${fmt(principal)} HYPE; you have ${fmt(hype)}.`
          : repay < principal
            ? "The repayment can't be less than the loan."
            : !Number.isFinite(duration) || duration < MIN_DURATION || duration > MAX_DURATION
              ? "Time to repay: 1 hour to 365 days."
              : !Number.isFinite(openFor) || openFor < MIN_OPEN || openFor > MAX_OPEN
                ? "Open for 1 hour to 90 days."
                : null;

  const submit = () =>
    run(async (w, step) => {
      // A couple of minutes of slack, so the contract's 1 hour to 90 days still holds when the block lands.
      const openUntil = Math.floor(Date.now() / 1000) + Math.min(Math.max(openFor, MIN_OPEN + 120), MAX_OPEN - 120);
      if (borrowing)
        return withApproval(w, step, pc, coin, amt, allowance, () => w({ ...pawn, functionName: "request", args: [coin, amt, principal, repay, duration, openUntil] }));
      return w({ ...pawn, functionName: "offer", args: [coin, amt, repay, duration, openUntil], value: principal });
    }, borrowing ? "Your request is up. A lender can fund it now." : "Your offer is up. A borrower can take it now.").then(
      (ok) => ok && (setQty(""), setLoanIn(""), setRepayIn("")),
    );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 border border-line">
        {(["borrow", "lend"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSide(s)} className={`num h-10 text-[12px] uppercase tracking-[0.1em] ${side === s ? "bg-gold text-[#03140d]" : "text-muted hover:text-text"}`}>
            {s === "borrow" ? `Borrow against ${sym}` : `Lend on ${sym}`}
          </button>
        ))}
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <span className="label">{borrowing ? "Coins you lock" : "Coins you ask for"}</span>
          {borrowing && bal != null && (
            <button type="button" onClick={() => setQty(formatUnits(bal, dec))} className="num text-[11px] text-dim hover:text-sea">
              you hold {fmt(bal, dec)} · max
            </button>
          )}
        </div>
        <input
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ""))}
          inputMode="decimal"
          aria-label="coins"
          placeholder="0"
          className="num mt-1 h-10 w-full border border-line bg-panel-2 px-3 text-[13px] outline-none focus:border-gold/60"
        />
        {value != null && amt > 0n && <p className="num mt-1 text-[11.5px] text-dim">worth {fmt(value)} HYPE at today&apos;s pool price</p>}
      </div>
      {spot != null ? (
        <Picks
          label="Loan, as a share of the coins' value"
          picks={L.ltvs}
          value={ltv}
          onPick={setLtv}
          custom={loanIn}
          onCustom={setLoanIn}
          unit="HYPE"
          hint={principal > 0n ? `${fmt(principal)} HYPE${loanIn && ltvNow != null ? ` · ${pctText(ltvNow)} of the coins' value` : ""}` : undefined}
        />
      ) : (
        <Picks label="Loan" picks={[]} value={0} onPick={() => {}} custom={loanIn} onCustom={setLoanIn} unit="HYPE" hint="This coin's price can't be read right now: enter the loan in HYPE." />
      )}
      <Picks
        label="Interest"
        picks={L.interests}
        value={interest}
        onPick={setInterest}
        custom={repayIn}
        onCustom={setRepayIn}
        unit="repay"
        hint={principal > 0n ? `repay ${fmt(repay)} HYPE${repayIn ? ` · ${pctText(interestPct({ principal, repay }))} interest` : ""}` : "Or type the whole repayment in HYPE."}
      />
      <Picks label="Time to repay" picks={L.days} value={days} onPick={setDays} custom={daysIn} onCustom={setDaysIn} unit="days" suffix="d" />
      <Picks label={borrowing ? "Open to lenders for" : "Open to borrowers for"} picks={L.openDays} value={open} onPick={setOpen} custom={openIn} onCustom={setOpenIn} unit="days" suffix="d" />

      <p className="text-[12px] leading-relaxed text-muted">
        {!principal
          ? borrowing
            ? "Lock coins and ask for HYPE: repay in time and they come back; if not, the lender keeps them."
            : "Lock HYPE and offer it against coins: you're repaid with interest, or you keep the coins."
          : borrowing
          ? `Your ${sym} stay locked until a lender funds this or you cancel. Once funded, you get ${fmt(principal)} HYPE at once and have ${span(duration)} to repay ${fmt(repay)} HYPE. Repay in time and the coins come back; if not, the lender keeps them, whatever they're worth by then.`
          : `Your ${fmt(principal)} HYPE stay locked until a borrower takes this or you cancel. Once taken, the borrower gets the HYPE and has ${span(duration)} to repay ${fmt(repay)} HYPE (you get ${fmt(repay - fee)} after the fee). If they don't, the ${sym} are yours, whatever they're worth by then.`}
      </p>
      <button onClick={() => void submit()} disabled={!IS_LIVE || !!busy || !!problem} className="btn btn-gold h-12 w-full">
        {busy ??
          (!IS_LIVE
            ? "Opens at launch"
            : (problem ?? (borrowing ? `${(allowance ?? 0n) < amt ? "Approve and ask" : "Ask"} for ${fmt(principal)} HYPE` : `Offer ${fmt(principal)} HYPE`)))}
      </button>
      <Note msg={msg} />
    </div>
  );
}

const BADGE: Record<Phase, [string, string]> = {
  requested: ["wants a lender", "border-gold/60 text-gold"],
  offered: ["HYPE on offer", "border-sea/60 text-sea"],
  stale: ["closed", "border-line-2 text-muted"],
  active: ["lent", "border-sea/60 text-sea"],
  overdue: ["overdue", "border-amber/60 text-amber"],
  repaid: ["repaid", "border-gold/60 text-gold"],
  defaulted: ["coins to lender", "border-line-2 text-muted"],
  cancelled: ["cancelled", "border-line-2 text-muted"],
};

/** One loan: its terms against today's price, and what the connected wallet can do with it. */
export function LoanRow({ l, showCoin = false }: { l: LoanInfo; showCoin?: boolean }) {
  const { address } = useAccount();
  const now = useNow();
  const c = useCoin(l.coin);
  const spot = useSpot(l.coin);
  const tickers = useTickers(showCoin ? [l.coin] : []);
  const names = useNames([l.borrower, l.lender].filter((a) => a !== ZERO));
  const q = { enabled: !!address, refetchInterval: 15_000 };
  const hype = useBalance({ address, chainId: ELYSIUM.id, query: q }).data?.value;
  const bal = useReadContract({ address: l.coin, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: ELYSIUM.id, query: q }).data as bigint | undefined;
  const allowance = useReadContract({ address: l.coin, abi: erc20Abi, functionName: "allowance", args: [address!, pawn.address], chainId: ELYSIUM.id, query: q }).data as
    | bigint
    | undefined;
  const { busy, msg, run, pc } = useSend();
  const p = phase(l, now);
  const [label, cls] = BADGE[p];
  const dec = c.decimals ?? 18;
  const sym = c.symbol ? `$${c.symbol}` : "coins";
  const value = spot != null ? (l.collateral * spot) / 10n ** BigInt(dec) : undefined;
  const ltv = ltvPct(l.principal, l.collateral, spot, dec);
  const isBorrower = same(address, l.borrower);
  const isLender = same(address, l.lender);
  const maker = l.state === 0 ? l.borrower : l.lender;
  const who = (a: Address) => (same(a, address) ? "you" : (names(a) ?? short(a)));
  const id = l.id;

  const when =
    p === "requested" || p === "offered"
      ? `open ${span(l.openUntil - now)} more`
      : p === "active"
        ? `due in ${span(l.dueAt - now)}`
        : p === "overdue"
          ? `due ${span(now - l.dueAt)} ago`
          : p === "stale"
            ? "nobody took it up in time"
            : new Date((l.dueAt || l.createdAt) * 1000).toLocaleDateString();

  return (
    <div className="space-y-2.5 border border-line bg-panel-2 p-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="num text-[11px] text-dim">#{String(id)}</span>
        {showCoin && (
          <Link href={`/coin/${l.coin}`} className="num text-[12px] text-sea hover:underline">
            {tickers(l.coin) ?? short(l.coin)}
          </Link>
        )}
        <span className={`num border px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${cls}`}>{label}</span>
        <span className="num text-[11.5px] text-muted">{when}</span>
        <span className="num ml-auto text-[11px] text-dim">
          {l.borrower !== ZERO && `borrower ${who(l.borrower)}`}
          {l.borrower !== ZERO && l.lender !== ZERO && " · "}
          {l.lender !== ZERO && `lender ${who(l.lender)}`}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-4">
        <div>
          <span className="label block">Coins</span>
          <span className="num">
            {fmt(l.collateral, dec)} {sym}
          </span>
        </div>
        <div>
          <span className="label block">Loan</span>
          <span className="num">{fmt(l.principal)} HYPE</span>
        </div>
        <div>
          <span className="label block">Repay</span>
          <span className="num">
            {fmt(l.repay)} HYPE <span className="text-dim">({pctText(interestPct(l))})</span>
          </span>
        </div>
        <div>
          <span className="label block">Time to repay</span>
          <span className="num">{span(l.duration)}</span>
        </div>
      </div>
      {(p === "requested" || p === "offered" || p === "active" || p === "overdue") && (
        <p className="num text-[11.5px] text-dim">
          coins worth {value != null ? `${fmt(value)} HYPE` : "—"} now
          {ltv != null ? ` · loan is ${pctText(ltv)} of that` : ""}
          {spot != null ? ` · ${priceText(spot, scaleFor(spot))}` : ""}
        </p>
      )}

      {p === "requested" && !isBorrower && (
        <div className="space-y-1">
          <button
            onClick={() => void run((w) => w({ ...pawn, functionName: "fund", args: [id], value: l.principal }), "Lent. The borrower has the HYPE; you're owed the repayment or the coins.")}
            disabled={!!busy || (hype != null && hype < l.principal)}
            className="btn btn-gold h-10 w-full"
          >
            {busy ?? (hype != null && hype < l.principal ? "Not enough HYPE" : `Lend ${fmt(l.principal)} HYPE`)}
          </button>
          <p className="text-[11.5px] leading-relaxed text-muted">
            The borrower gets the HYPE now. Within {span(l.duration)} you get {fmt(l.repay)} HYPE back (less the fee on the interest), or the {fmt(l.collateral, dec)} {sym}
            {value != null ? `, worth ${fmt(value)} HYPE today` : ""}. New coins can fall fast, so the coins may be worth less than the loan by then.
          </p>
        </div>
      )}
      {p === "offered" && !isLender && (
        <div className="space-y-1">
          <button
            onClick={() =>
              void run(
                (w, step) => withApproval(w, step, pc, l.coin, l.collateral, allowance, () => w({ ...pawn, functionName: "take", args: [id] })),
                `Borrowed. ${fmt(l.principal)} HYPE is in your wallet; repay ${fmt(l.repay)} in time to get your coins back.`,
              )
            }
            disabled={!!busy || (bal != null && bal < l.collateral)}
            className="btn btn-gold h-10 w-full"
          >
            {busy ??
              (bal != null && bal < l.collateral
                ? `Needs ${fmt(l.collateral, dec)} ${sym}`
                : `${(allowance ?? 0n) < l.collateral ? "Approve and borrow" : "Borrow"} ${fmt(l.principal)} HYPE`)}
          </button>
          <p className="text-[11.5px] leading-relaxed text-muted">
            You hand over {fmt(l.collateral, dec)} {sym} and get {fmt(l.principal)} HYPE now. Repay {fmt(l.repay)} HYPE within {span(l.duration)} to get them back; if you
            don&apos;t, the lender keeps them.
          </p>
        </div>
      )}
      {(p === "requested" || p === "offered") && same(address, maker) && (
        <button
          onClick={() => void run((w) => w({ ...pawn, functionName: "cancel", args: [id] }), p === "requested" ? "Cancelled. Your coins are back." : "Cancelled. Claim your HYPE below.")}
          disabled={!!busy}
          className="btn h-10 w-full"
        >
          {busy ?? (p === "requested" ? "Cancel and take the coins back" : "Cancel and take the HYPE back")}
        </button>
      )}
      {p === "stale" && (
        <button
          onClick={() => void run((w) => w({ ...pawn, functionName: "cancel", args: [id] }), "Done. It went back to whoever posted it.")}
          disabled={!!busy}
          className="btn h-10 w-full"
        >
          {busy ?? (same(address, maker) ? `Take your ${l.state === 0 ? "coins" : "HYPE"} back` : `Send the ${l.state === 0 ? "coins" : "HYPE"} back to whoever posted it`)}
        </button>
      )}
      {p === "active" && isBorrower && (
        <div className="space-y-1">
          <button
            onClick={() => void run((w) => w({ ...pawn, functionName: "repayLoan", args: [id], value: l.repay }), `Repaid. Your ${sym} are back in your wallet.`)}
            disabled={!!busy || (hype != null && hype < l.repay)}
            className="btn btn-gold h-10 w-full"
          >
            {busy ?? (hype != null && hype < l.repay ? `Repaying takes ${fmt(l.repay)} HYPE` : `Repay ${fmt(l.repay)} HYPE`)}
          </button>
          <p className="text-[11.5px] text-muted">
            Due {new Date(l.dueAt * 1000).toLocaleString()}. After that the lender can take the coins.
          </p>
        </div>
      )}
      {p === "active" && isLender && <p className="text-[11.5px] text-muted">If it isn&apos;t repaid by {new Date(l.dueAt * 1000).toLocaleString()}, you can take the coins.</p>}
      {p === "overdue" && (
        <button
          onClick={() => void run((w) => w({ ...pawn, functionName: "seize", args: [id] }), `Done. The ${sym} went to the lender.`)}
          disabled={!!busy}
          className="btn btn-gold h-10 w-full"
        >
          {busy ?? (isLender ? `Take the ${fmt(l.collateral, dec)} ${sym}` : "Send the coins to the lender")}
        </button>
      )}
      <Note msg={msg} />
    </div>
  );
}

/** Loans, newest first; with `openFirst`, requests and offers still open to take up come before the rest. */
export function LoanList({ list, showCoin = false, openFirst = false, empty }: { list: readonly LoanInfo[]; showCoin?: boolean; openFirst?: boolean; empty: string }) {
  const now = useNow();
  const rank = (l: LoanInfo) => (openFirst && ["requested", "offered"].includes(phase(l, now)) ? 1 : 0);
  if (!list.length) return <p className="text-[13px] text-muted">{empty}</p>;
  return (
    <div className="space-y-2.5">
      {[...list]
        .sort((a, b) => rank(b) - rank(a) || (b.id > a.id ? 1 : -1))
        .map((l) => (
          <LoanRow key={String(l.id)} l={l} showCoin={showCoin} />
        ))}
    </div>
  );
}

/** HYPE the connected wallet is owed: repayments as a lender, withdrawn offers, fee shares as a coin creator. */
export function ClaimBox() {
  const { address } = useAccount();
  const owed = useReadContract({ ...pawn, functionName: "owed", args: [address!], query: { enabled: IS_LIVE && !!address, refetchInterval: 15_000 } }).data as bigint | undefined;
  const { busy, msg, run } = useSend();
  if (!owed && !msg) return null;
  return (
    <div className="space-y-2 border border-gold/40 bg-panel-2 p-3.5">
      <span className="label block">To claim</span>
      <p className="text-[13px] text-soft">Repayments on your loans, HYPE from offers you withdrew, and your share of fees on coins you launched: {fmt(owed ?? 0n)} HYPE.</p>
      <button onClick={() => void run((w) => w({ ...pawn, functionName: "claim", args: [address!] }), "Claimed.")} disabled={!!busy || !owed} className="btn btn-gold h-10 w-full">
        {busy ?? `Claim ${fmt(owed ?? 0n)} HYPE`}
      </button>
      <Note msg={msg} />
    </div>
  );
}
