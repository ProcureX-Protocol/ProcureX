export const TEIZA_NEXA_DEVNET = {
  chainId: 36854461,
  chainIdHex: "0x232541d",
  name: "TEIZA NEXA Devnet",
  shortName: "TEIZA Devnet",
  rpcUrl: process.env.NEXT_PUBLIC_TEIZA_RPC_URL || "https://rpc.devnet.teiza.com",
  explorerUrl: process.env.NEXT_PUBLIC_TEIZA_EXPLORER_URL || "https://explorer.devnet.teiza.com",
  faucetUrl: "https://faucet.devnet.teiza.com",
  faucetDocsUrl: "https://teiza.gitbook.io/teiza/for-developers/devnet-faucet",
  nativeCurrency: {
    name: "TEIZA",
    symbol: "TTT",
    decimals: 18,
  },
  finalityLabel: "<3s",
  targetTps: "10,000+",
} as const;

export type TokenSymbol = "MYRC" | "USDC" | "USDT" | "TTT" | "SUKUK" | "XAUm";

export type ComplianceTier = "Permissionless" | "SSDID Verified";
export type TokenStandard = "ERC-20" | "ERC-3643";
export type PoolCategory = "Sovereign FX" | "Core" | "RWA & Sukuk" | "ERC-3643";

export interface TeizaToken {
  symbol: TokenSymbol;
  name: string;
  shortLabel: string;
  description: string;
  decimals: number;
  priceUsd: number;
  standard: TokenStandard;
  shariahCertified: boolean;
  complianceTier: ComplianceTier;
  issuer: string;
  logoUrl?: string;
  logoPad?: boolean;
  isAccentMark?: boolean;
}

export const TEIZA_TOKENS: Record<TokenSymbol, TeizaToken> = {
  MYRC: {
    symbol: "MYRC",
    name: "Malaysian Ringgit Coin",
    shortLabel: "RM",
    description: "Shariah-certified 1:1 Ringgit stablecoin for TEIZA Digital Trade Corridors.",
    decimals: 18,
    priceUsd: 0.2252, // Reference ~4.44 MYR per USD
    standard: "ERC-20",
    shariahCertified: true,
    complianceTier: "Permissionless",
    issuer: "BLOX",
    logoUrl: "/tokens/myrc.png",
    isAccentMark: true,
  },
  USDC: {
    symbol: "USDC",
    name: "USD Coin",
    shortLabel: "US",
    description: "Global dollar settlement liquidity bridged into TEIZA NEXA.",
    decimals: 6,
    priceUsd: 1.0,
    standard: "ERC-20",
    shariahCertified: false,
    complianceTier: "Permissionless",
    issuer: "Circle Bridged",
    logoUrl: "/tokens/usdc.png",
  },
  USDT: {
    symbol: "USDT",
    name: "Tether USD",
    shortLabel: "UT",
    description: "Regional trade and remittance dollar liquidity.",
    decimals: 6,
    priceUsd: 1.0,
    standard: "ERC-20",
    shariahCertified: false,
    complianceTier: "Permissionless",
    issuer: "Tether Bridged",
    logoUrl: "/tokens/usdt.png",
  },
  TTT: {
    symbol: "TTT",
    name: "TEIZA Native Token",
    shortLabel: "TT",
    description: "Native TEIZA NEXA gas & settlement asset (auto-wrapped via WTTT for pools and Launchpad V2.10).",
    decimals: 18,
    priceUsd: 22.52,
    standard: "ERC-20",
    shariahCertified: true,
    complianceTier: "Permissionless",
    issuer: "TEIZA Protocol",
    logoUrl: "/tokens/teiza.svg",
    logoPad: true,
    isAccentMark: true,
  },
  SUKUK: {
    symbol: "SUKUK",
    name: "Tokenized Wakalah Sukuk",
    shortLabel: "SK",
    description: "Institutional sovereign-backed fractional sukuk certificate (ERC-3643).",
    decimals: 18,
    priceUsd: 102.4,
    standard: "ERC-3643",
    shariahCertified: true,
    complianceTier: "SSDID Verified",
    issuer: "MYDC Consortium",
  },
  XAUm: {
    symbol: "XAUm",
    name: "Allocated Gold Token",
    shortLabel: "AU",
    description: "1:1 physical Shariah-audited gold bullion liquidity token.",
    decimals: 18,
    priceUsd: 2640.0,
    standard: "ERC-3643",
    shariahCertified: true,
    complianceTier: "SSDID Verified",
    issuer: "Regional Vault",
    logoUrl: "/tokens/xaum.png",
  },
};

export const TOKEN_LIST: TeizaToken[] = Object.values(TEIZA_TOKENS);

export interface LiquidityPool {
  id: string;
  pairLabel: string;
  tokenA: TokenSymbol;
  tokenB: TokenSymbol;
  category: PoolCategory;
  feeBps: number; // 5 = 0.05%, 30 = 0.30%
  pointsMultiplier: number;
  stableCurve: boolean;
  complianceMode: "Open" | "ERC-3643 / SSDID";
  shariahAligned: boolean;
  description: string;
  reserveRatioNote: string;
}

const RAW_POOLS: Array<Omit<LiquidityPool, "pairLabel">> = [
  {
    id: "myrc-usdc",
    tokenA: "MYRC",
    tokenB: "USDC",
    category: "Sovereign FX",
    feeBps: 5,
    pointsMultiplier: 4.0,
    stableCurve: true,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Primary Ringgit and Dollar FX rail connecting TEIZA NEXA liquidity to Digital Trade Corridors.",
    reserveRatioNote: "StableSwap A=50 · Normalized 6/18 decimals",
  },
  {
    id: "myrc-usdt",
    tokenA: "MYRC",
    tokenB: "USDT",
    category: "Sovereign FX",
    feeBps: 5,
    pointsMultiplier: 3.5,
    stableCurve: true,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Low-slippage ASEAN and Central Asia corridor pool for regional stablecoin settlement.",
    reserveRatioNote: "StableSwap A=50 · Normalized 6/18 decimals",
  },
  {
    id: "ttt-myrc",
    tokenA: "TTT",
    tokenB: "MYRC",
    category: "Core",
    feeBps: 30,
    pointsMultiplier: 3.0,
    stableCurve: false,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Native TTT liquidity (auto-wrapped via WTTT) anchored against BLOX's Shariah-certified Ringgit stablecoin.",
    reserveRatioNote: "Constant product (x * y = k)",
  },
  {
    id: "ttt-usdc",
    tokenA: "TTT",
    tokenB: "USDC",
    category: "Core",
    feeBps: 30,
    pointsMultiplier: 3.0,
    stableCurve: false,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Global dollar price discovery pool for the native TEIZA gas token (TTT / WTTT).",
    reserveRatioNote: "Constant product (x * y = k)",
  },
  {
    id: "sukuk-myrc",
    tokenA: "SUKUK",
    tokenB: "MYRC",
    category: "ERC-3643",
    feeBps: 10,
    pointsMultiplier: 3.5,
    stableCurve: false,
    complianceMode: "ERC-3643 / SSDID",
    shariahAligned: true,
    description:
      "Permissioned secondary market for tokenized sovereign sukuk settled in MYRC. Transfer-gated via SSDID registry.",
    reserveRatioNote: "Identity-gated · Constant product",
  },
  {
    id: "xaum-myrc",
    tokenA: "XAUm",
    tokenB: "MYRC",
    category: "RWA & Sukuk",
    feeBps: 15,
    pointsMultiplier: 2.5,
    stableCurve: false,
    complianceMode: "ERC-3643 / SSDID",
    shariahAligned: true,
    description:
      "Physical gold liquidity paired against MYRC for real-time hedging and accumulation.",
    reserveRatioNote: "Identity-gated · Constant product",
  },
];

export const LIQUIDITY_POOLS: LiquidityPool[] = RAW_POOLS.map((p) => ({
  ...p,
  pairLabel: `${p.tokenA} / ${p.tokenB}`,
}));

export interface YieldVault {
  id: string;
  name: string;
  symbol: string;
  asset: TokenSymbol;
  strategyType: "FX Fee Share" | "Wakalah Sukuk" | "Allocated Gold Liquidity";
  prizeMultiplier: number;
  liquidityLabel: "Instant";
  shariahStructure: string;
  complianceMode: "Open" | "ERC-3643 / SSDID";
  summary: string;
}

export const YIELD_VAULTS: YieldVault[] = [
  {
    id: "myrc-sovereign-vault",
    name: "MYRC Sovereign Vault",
    symbol: "swMYRC",
    asset: "MYRC",
    strategyType: "FX Fee Share",
    prizeMultiplier: 2.0,
    liquidityLabel: "Instant",
    shariahStructure: "1:1 Principal Protected (Zero Riba)",
    complianceMode: "Open",
    summary:
      "Lock MYRC 1:1 on-chain to receive weekly No Loss Prize tickets funded by 30% of real protocol swap fees. Principal stays withdrawable anytime.",
  },
  {
    id: "tokenized-sukuk-vault",
    name: "Tokenized Sukuk Vault",
    symbol: "swSUKUK",
    asset: "SUKUK",
    strategyType: "Wakalah Sukuk",
    prizeMultiplier: 2.5,
    liquidityLabel: "Instant",
    shariahStructure: "Wakalah Bil Istithmar (1:1 Protected)",
    complianceMode: "ERC-3643 / SSDID",
    summary:
      "Hold tokenized sovereign sukuk 1:1 inside an SSDID-gated vault to earn 2.5x weighted prize tickets. Withdraw principal anytime, even if deposits pause.",
  },
  {
    id: "xaum-gold-vault",
    name: "XAUm Gold Prize Vault",
    symbol: "swXAUm",
    asset: "XAUm",
    strategyType: "Allocated Gold Liquidity",
    prizeMultiplier: 1.5,
    liquidityLabel: "Instant",
    shariahStructure: "1:1 Gold Custody (Zero Riba)",
    complianceMode: "ERC-3643 / SSDID",
    summary:
      "Keep 1:1 allocated gold exposure inside a principal-protected vault while accumulating weekly No Loss Prize tickets.",
  },
];

export interface SwapQuote {
  tokenIn: TokenSymbol;
  tokenOut: TokenSymbol;
  amountIn: number;
  amountOut: number;
  rate: number;
  inverseRate: number;
  usdValue: number;
  feeBps: number;
  feeUsd: number;
  priceImpactBps: number;
  bankFxSavingsUsd: number;
  gasLabel: string;
  routeLabel: string;
  poolId: string | null;
  pointsEarned: number;
  complianceRequired: boolean;
}

export function findDirectPool(a: TokenSymbol, b: TokenSymbol): LiquidityPool | null {
  return (
    LIQUIDITY_POOLS.find(
      (p) => (p.tokenA === a && p.tokenB === b) || (p.tokenA === b && p.tokenB === a)
    ) ?? null
  );
}

function isMyrcFxPair(a: TokenSymbol, b: TokenSymbol): boolean {
  return (
    (a === "MYRC" && (b === "USDC" || b === "USDT")) ||
    (b === "MYRC" && (a === "USDC" || a === "USDT"))
  );
}

export function computeSwapQuote(
  tokenIn: TokenSymbol,
  tokenOut: TokenSymbol,
  amountIn: number,
  slippageBps = 50,
  livePoolTvlUsd?: number,
  livePriceInUsd?: number,
  livePriceOutUsd?: number
): SwapQuote | null {
  if (!amountIn || amountIn <= 0 || tokenIn === tokenOut) return null;
  const inMeta = TEIZA_TOKENS[tokenIn];
  const outMeta = TEIZA_TOKENS[tokenOut];
  const priceIn = livePriceInUsd && livePriceInUsd > 0 ? livePriceInUsd : inMeta.priceUsd;
  const priceOut = livePriceOutUsd && livePriceOutUsd > 0 ? livePriceOutUsd : outMeta.priceUsd;
  const direct = findDirectPool(tokenIn, tokenOut);

  const feeBps = direct ? direct.feeBps : 15;
  const usdValue = amountIn * priceIn;
  const feeUsd = (usdValue * feeBps) / 10_000;

  const poolDepthUsd = livePoolTvlUsd && livePoolTvlUsd > 0 ? livePoolTvlUsd : 0;
  const priceImpactBps =
    poolDepthUsd > 0
      ? Math.min(
          500,
          Math.max(1, Number(((usdValue / poolDepthUsd) * (direct?.stableCurve ? 1800 : 8500)).toFixed(1)))
        )
      : 0;

  const netUsd = usdValue * (1 - feeBps / 10_000) * (1 - priceImpactBps / 10_000);
  const amountOut = netUsd / priceOut;
  const rate = amountOut / amountIn;
  const inverseRate = amountIn / Math.max(amountOut, 1e-12);

  // Compare against 2.60% traditional bank FX spread only for MYRC/USD stable FX pairs
  const bankFxSavingsUsd = isMyrcFxPair(tokenIn, tokenOut)
    ? Math.max(0, usdValue * 0.026 - feeUsd - usdValue * (priceImpactBps / 10_000))
    : 0;

  const routeLabel = direct
    ? `${tokenIn} → ${tokenOut}`
    : tokenIn !== "MYRC" && tokenOut !== "MYRC"
      ? `${tokenIn} → MYRC → ${tokenOut}`
      : `${tokenIn} → USDC → ${tokenOut}`;

  const hops = direct ? 1 : 2;
  const pointsEarned = Math.min(500, hops * 25);

  void slippageBps;

  return {
    tokenIn,
    tokenOut,
    amountIn,
    amountOut,
    rate,
    inverseRate,
    usdValue,
    feeBps,
    feeUsd,
    priceImpactBps,
    bankFxSavingsUsd,
    gasLabel: "Paid in TTT",
    routeLabel,
    poolId: direct?.id ?? null,
    pointsEarned,
    complianceRequired: Boolean(
      inMeta.standard === "ERC-3643" || outMeta.standard === "ERC-3643"
    ),
  };
}

export interface LeaderboardEntry {
  rank: number;
  address: string;
  fullAddress?: string;
  tier: "Sovereign" | "Vanguard" | "Genesis";
  streakDays: number;
  referralsCount?: number;
  swapPoints?: number;
  verifiedTrader?: boolean;
  volumeUsd: number;
  points: number;
}
