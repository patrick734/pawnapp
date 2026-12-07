import type { Address } from "viem";
import { amount } from "./format";

export type LoanInfo = {
  id: bigint;
  coin: Address;
  borrower: Address;
  lender: Address;
  createdAt: number;
  openUntil: number;
  startedAt: number;
  dueAt: number;
  duration: number;
  state: number;
  collateral: bigint;
  principal: bigint;
  repay: bigint;
};

export const toLoan = (id: bigint, x: unknown): LoanInfo => {
  const o = x as Record<string, unknown>;
  return {
    id,
    coin: o.coin as Address,
    borrower: o.borrower as Address,
    lender: o.lender as Address,
    createdAt: Number(o.createdAt),
    openUntil: Number(o.openUntil),
    startedAt: Number(o.startedAt),
    dueAt: Number(o.dueAt),
    duration: Number(o.duration),
    state: Number(o.state),
    collateral: o.collateral as bigint,
    principal: o.principal as bigint,
    repay: o.repay as bigint,
  };
};

/** Same limits as the contract. */
export const MIN_DURATION = 3600;
export const MAX_DURATION = 365 * 86_400;
export const MIN_OPEN = 3600;
export const MAX_OPEN = 90 * 86_400;

/**
 * The contract's states, plus "stale" for a request or offer past its `openUntil` that hasn't been sent back yet, and
 * "overdue" for a loan past its due time whose coins haven't been taken yet.
 */
export type Phase = "requested" | "offered" | "stale" | "active" | "overdue" | "repaid" | "defaulted" | "cancelled";

export function phase(l: LoanInfo, now: number): Phase {
  if (l.state === 3) return "repaid";
  if (l.state === 4) return "defaulted";
  if (l.state === 5) return "cancelled";
  if (l.state === 2) return now > l.dueAt ? "overdue" : "active";
  if (now >= l.openUntil) return "stale";
  return l.state === 0 ? "requested" : "offered";
}

/** The interest as a percent of the loan. */
export const interestPct = (l: Pick<LoanInfo, "principal" | "repay">) => (l.principal ? (Number(l.repay - l.principal) / Number(l.principal)) * 100 : 0);

/** The loan as a percent of what the coins are worth at `priceE18` (HYPE per coin, x1e18). */
export const ltvPct = (principal: bigint, collateral: bigint, priceE18: bigint | undefined, decimals = 18) => {
  if (!priceE18 || !collateral) return undefined;
  const value = (collateral * priceE18) / 10n ** BigInt(decimals);
  return value ? (Number(principal) / Number(value)) * 100 : undefined;
};

/** "3d 4h", "5h 10m", "12m". */
export function span(seconds: number) {
  const s = Math.max(0, seconds);
  if (s >= 86_400) return `${Math.floor(s / 86_400)}d${Math.floor((s % 86_400) / 3600) ? ` ${Math.floor((s % 86_400) / 3600)}h` : ""}`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)}m` : ""}`;
  return `${Math.max(1, Math.ceil(s / 60))}m`;
}

/** How many coins a price is quoted per, so that a tiny per-coin price still reads well: 1, 1K, 1M or 1B. */
const SCALES: [bigint, string][] = [
  [1n, ""],
  [1_000n, "1K"],
  [1_000_000n, "1M"],
  [1_000_000_000n, "1B"],
];

/** Picks the smallest quote size at which `priceE18` (HYPE per coin) is at least 0.001 HYPE. */
export function scaleFor(priceE18: bigint | undefined): [bigint, string] {
  if (!priceE18) return SCALES[2];
  for (const s of SCALES) if (priceE18 * s[0] >= 10n ** 15n) return s;
  return SCALES[SCALES.length - 1];
}

/** "0.0423 HYPE per 1M": `priceE18` (HYPE per coin) quoted per `scale` coins. */
export const priceText = (priceE18: bigint | undefined, [scale, label]: [bigint, string]) =>
  priceE18 == null ? "—" : `${amount(priceE18 * scale, 18, 4)} HYPE${label ? ` per ${label}` : " each"}`;

export const pctText = (p: number | undefined) => (p == null || !Number.isFinite(p) ? "—" : `${p.toFixed(p < 10 ? 1 : 0)}%`);
