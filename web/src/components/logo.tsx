import { SITE } from "@/config/site";

/** The Pawn mark: a chess pawn (orange) standing on the coins it's backed by (cyan). Drawn on a 64 grid. */
export const PIECE = "M32 5a10 10 0 1 1 0 20a10 10 0 1 1 0-20zM24 27h16l5 20H19z";
export const BASE = "M12 50h40v9H12z";

export function LogoMark({ size = 32, glow = false }: { size?: number; glow?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" style={glow ? { filter: "drop-shadow(0 0 10px rgba(251,146,60,0.45))" } : undefined}>
      <path d={PIECE} fill="#FB923C" />
      <path d={BASE} fill="#22D3EE" />
    </svg>
  );
}

/** The brand name as a logo, in orange. */
export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-semibold tracking-tight text-gold ${className}`}>{SITE.brand.name}</span>;
}
