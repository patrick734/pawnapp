/**
 * Every setting for the Pawn site lives here. Until Pawn's address is set, the site shows its pre-launch state.
 */

export const SITE = {
  brand: {
    name: "Pawn",
    ticker: "PAWN",
    tagline: "Loans in HYPE against Montra coins on Elysium. Borrow against coins you hold, or lend HYPE for interest. Fixed terms, no liquidations.",
  },

  /** On-chain addresses on Elysium mainnet (chain 99901). Empty = not deployed yet. */
  addresses: {
    pawn: "0x0A9C130826AdA275f4c51839a361557B15eEcA32" as `0x${string}` | "",
    feeVault: "0xEe4BB510233332e9928113904150355c901bE712" as `0x${string}` | "",
    /** The $PAWN token, once launched on Montra. */
    token: "" as `0x${string}` | "",
    /** Oracle (oracle-app), read for each coin's spot price from its Montra pool. Empty = prices aren't shown. */
    oracle: "0xB6be33897B40B163753Ea0076ECf0c191Dd89C20" as `0x${string}` | "",
  },
  /** Block Pawn was deployed at. */
  deployBlock: 19125048,

  /** ElyNames on Elysium, for showing names next to wallets. */
  elyNames: {
    resolver: "0xa4E247B5ACE7c8dCD0215018B296e6FBE2AD0B25" as `0x${string}`,
    reverse: "0xCa82F7456C08E7412F5F861D1eBA488428D9f283" as `0x${string}`,
  },

  /** How ipfs:// links (coin metadata and images) are fetched. */
  ipfsGateway: "https://ipfs.io/ipfs/",
  /** Quick picks when posting a loan. */
  loan: {
    /** The loan as a percent of what the coins are worth now. */
    ltvs: [25, 40, 50, 70],
    /** Interest, as a percent of the loan. */
    interests: [5, 10, 20],
    /** How long the borrower has to repay, in days. */
    days: [3, 7, 14, 30],
    /** How long the request or offer stays open to be taken up, in days. */
    openDays: [1, 3, 7],
  },
  /** How many of the newest loans the home page lists. */
  loansShown: 30,

  links: {
    /** The site's own address: share cards and links on X use it. NEXT_PUBLIC_SITE_URL overrides it. */
    site: process.env.NEXT_PUBLIC_SITE_URL || "https://pawn.example",
    montraTrade: "https://montramarkets.xyz",
    x: "",
    telegram: "",
  },
} as const;

/** Elysium mainnet (Kinetiq's Hyperliquid L2). */
export const ELYSIUM = {
  id: 99901,
  name: "Elysium",
  rpc: process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz",
  explorer: "https://elysium.kinetiq.xyz/explorer",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11" as `0x${string}`,
} as const;

/** Live once Pawn's address is set. */
export const IS_LIVE = Boolean(SITE.addresses.pawn);
