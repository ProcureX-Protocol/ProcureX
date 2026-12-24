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

export type TokenSymbol = "MYRC" | "USDC" | "USDT" | "TEIZA" | "SUKUK" | "XAUm";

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
  faucetAmount: number;
  isAccentMark?: boolean;
}

export const TEIZA_TOKENS: Record<TokenSymbol, TeizaToken> = {
  MYRC: {
    symbol: "MYRC",
    name: "Malaysian Ringgit Coin",
    shortLabel: "RM",
    description: "Shariah-certified 1:1 Ringgit stablecoin for TEIZA Digital Trade Corridors.",
    decimals: 18,
    priceUsd: 0.2252, // ~4.44 MYR per USD
    standard: "ERC-20",
    shariahCertified: true,
    complianceTier: "Permissionless",
    issuer: "BLOX",
    faucetAmount: 25_000,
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
    faucetAmount: 10_000,
  },
  USDT: {
    symbol: "USDT",
    name: "Tether USD",
    shortLabel: "UT",
    description: "High-depth regional trade & remittance dollar liquidity.",
    decimals: 6,
    priceUsd: 1.0,
    standard: "ERC-20",
    shariahCertified: false,
    complianceTier: "Permissionless",
    issuer: "Tether Bridged",
    faucetAmount: 10_000,
  },
  TEIZA: {
    symbol: "TEIZA",
    name: "TEIZA Network Token",
    shortLabel: "TZ",
    description: "Native gas, rollup integrity, and ecosystem coordination token on NEXA.",
    decimals: 18,
    priceUsd: 0.42,
    standard: "ERC-20",
    shariahCertified: true,
    complianceTier: "Permissionless",
    issuer: "TEIZA Protocol",
    faucetAmount: 5_000,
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
    faucetAmount: 50,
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
    faucetAmount: 2,
  },
};

export const TOKEN_LIST: TeizaToken[] = Object.values(TEIZA_TOKENS);

export interface PoolChartPoint {
  timestamp: number;
  value: number;
  subValue?: number;
}

export interface LiquidityPool {
  id: string;
  pairLabel: string;
  tokenA: TokenSymbol;
  tokenB: TokenSymbol;
  category: PoolCategory;
  feeBps: number; // 5 = 0.05%, 30 = 0.30%
  tvlUsd: number;
  volume24hUsd: number;
  fees24hUsd: number;
  aprPct: number;
  pointsMultiplier: number;
  stableCurve: boolean;
  complianceMode: "Open" | "ERC-3643 / SSDID";
  shariahAligned: boolean;
  description: string;
  reserveRatioNote: string;
  tvlSeries: PoolChartPoint[];
  rateSeries: PoolChartPoint[];
}

function deterministicSeries(
  seed: number,
  base: number,
  drift: number,
  vol: number,
  points = 28,
  stepMs = 3600 * 1000 * 6
): PoolChartPoint[] {
  const start = Date.UTC(2026, 11, 17, 0, 0, 0);
  const out: PoolChartPoint[] = [];
  let val = base * (1 - drift * 0.45);
  for (let i = 0; i < points; i++) {
    const wave =
      Math.sin((i + seed) * 0.65) * 0.55 +
      Math.cos((i + seed * 1.7) * 0.33) * 0.35 +
      Math.sin((i + seed) * 1.31) * 0.1;
    val = Math.max(base * 0.72, val + base * (drift / points + wave * vol));
    out.push({
      timestamp: start + i * stepMs,
      value: Number(val.toFixed(6)),
      subValue: Number((wave * 100).toFixed(2)),
    });
  }
  return out;
}

const RAW_POOLS: Array<Omit<LiquidityPool, "tvlSeries" | "rateSeries" | "fees24hUsd" | "pairLabel">> = [
  {
    id: "myrc-usdc",
    tokenA: "MYRC",
    tokenB: "USDC",
    category: "Sovereign FX",
    feeBps: 5,
    tvlUsd: 18_420_000,
    volume24hUsd: 6_840_000,
    aprPct: 6.78,
    pointsMultiplier: 4.0,
    stableCurve: true,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Primary Ringgit and Dollar FX rail connecting TEIZA NEXA liquidity to Digital Trade Corridors.",
    reserveRatioNote: "50% MYRC / 50% USDC · Concentrated FX curve",
  },
  {
    id: "myrc-usdt",
    tokenA: "MYRC",
    tokenB: "USDT",
    category: "Sovereign FX",
    feeBps: 5,
    tvlUsd: 11_950_000,
    volume24hUsd: 4_120_000,
    aprPct: 6.29,
    pointsMultiplier: 3.5,
    stableCurve: true,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Low-slippage ASEAN & Central Asia corridor pool for regional stablecoin settlement.",
    reserveRatioNote: "50% MYRC / 50% USDT · Concentrated FX curve",
  },
  {
    id: "teiza-myrc",
    tokenA: "TEIZA",
    tokenB: "MYRC",
    category: "Core",
    feeBps: 30,
    tvlUsd: 8_240_000,
    volume24hUsd: 1_960_000,
    aprPct: 26.05,
    pointsMultiplier: 3.0,
    stableCurve: false,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Canonical TEIZA token liquidity anchored against BLOX's Shariah-certified Ringgit stablecoin.",
    reserveRatioNote: "50% TEIZA / 50% MYRC · Constant-product",
  },
  {
    id: "teiza-usdc",
    tokenA: "TEIZA",
    tokenB: "USDC",
    category: "Core",
    feeBps: 30,
    tvlUsd: 9_680_000,
    volume24hUsd: 2_380_000,
    aprPct: 26.92,
    pointsMultiplier: 3.0,
    stableCurve: false,
    complianceMode: "Open",
    shariahAligned: true,
    description:
      "Deepest global price discovery venue for the native TEIZA network asset.",
    reserveRatioNote: "50% TEIZA / 50% USDC · Constant-product",
  },
  {
    id: "sukuk-myrc",
    tokenA: "SUKUK",
    tokenB: "MYRC",
    category: "ERC-3643",
    feeBps: 10,
    tvlUsd: 14_300_000,
    volume24hUsd: 2_890_000,
    aprPct: 7.38,
    pointsMultiplier: 3.5,
    stableCurve: true,
    complianceMode: "ERC-3643 / SSDID",
    shariahAligned: true,
    description:
      "Permissioned secondary market for tokenized sovereign sukuk settled in MYRC. Transfer-gated via SSDID registry.",
    reserveRatioNote: "50% SUKUK / 50% MYRC · Identity-gated",
  },
  {
    id: "xaum-myrc",
    tokenA: "XAUm",
    tokenB: "MYRC",
    category: "RWA & Sukuk",
    feeBps: 15,
    tvlUsd: 5_480_000,
    volume24hUsd: 1_040_000,
    aprPct: 10.39,
    pointsMultiplier: 2.5,
    stableCurve: false,
    complianceMode: "ERC-3643 / SSDID",
    shariahAligned: true,
    description:
      "Physical gold liquidity paired against MYRC for real-time hedging and retail accumulation.",
    reserveRatioNote: "50% XAUm / 50% MYRC · Identity-gated",
  },
];

export const LIQUIDITY_POOLS: LiquidityPool[] = RAW_POOLS.map((p, idx) => {
  const rate = TEIZA_TOKENS[p.tokenA].priceUsd / TEIZA_TOKENS[p.tokenB].priceUsd;
  const fees24hUsd = Math.round((p.volume24hUsd * p.feeBps) / 10_000);
  return {
    ...p,
    pairLabel: `${p.tokenA} / ${p.tokenB}`,
    fees24hUsd,
    tvlSeries: deterministicSeries(idx * 3 + 1, p.tvlUsd, 0.14, 0.018),
    rateSeries: deterministicSeries(idx * 5 + 2, rate, p.stableCurve ? 0.008 : 0.055, p.stableCurve ? 0.0018 : 0.016),
  };
});

export interface YieldVault {
  id: string;
  name: string;
  symbol: string;
  asset: TokenSymbol;
  strategyType: "FX Fee Share" | "Wakalah Sukuk" | "Allocated Gold Liquidity";
  realAprPct: number;
  tvlUsd: number;
  weeklyPrizeContributionUsd: number;
  prizeMultiplier: number;
  liquidityLabel: "Instant";
  shariahStructure: string;
  complianceMode: "Open" | "ERC-3643 / SSDID";
  summary: string;
  allocationBreakdown: Array<{ label: string; pct: number }>;
  series: PoolChartPoint[];
}

export const YIELD_VAULTS: YieldVault[] = [
  {
    id: "myrc-sovereign-vault",
    name: "MYRC Sovereign Vault",
    symbol: "pxMYRC",
    asset: "MYRC",
    strategyType: "FX Fee Share",
    realAprPct: 6.85,
    tvlUsd: 12_640_000,
    weeklyPrizeContributionUsd: 11_400,
    prizeMultiplier: 2.0,
    liquidityLabel: "Instant",
    shariahStructure: "Mudarabah Fee-Share (Zero Riba)",
    complianceMode: "Open",
    summary:
      "Routes MYRC into deep MYRC/USDC and MYRC/USDT FX pools. Principal stays 100% redeemable; a slice of real swap fees funds the weekly No-Loss Prize Draw.",
    allocationBreakdown: [
      { label: "MYRC / USDC FX Rail", pct: 55 },
      { label: "MYRC / USDT Corridor", pct: 35 },
      { label: "Instant Liquidity Buffer", pct: 10 },
    ],
    series: deterministicSeries(11, 1.0, 0.068, 0.002),
  },
  {
    id: "tokenized-sukuk-vault",
    name: "Tokenized Sukuk Vault",
    symbol: "pxSUKUK",
    asset: "SUKUK",
    strategyType: "Wakalah Sukuk",
    realAprPct: 5.42,
    tvlUsd: 19_200_000,
    weeklyPrizeContributionUsd: 12_200,
    prizeMultiplier: 2.5,
    liquidityLabel: "Instant",
    shariahStructure: "Wakalah Bil Istithmar",
    complianceMode: "ERC-3643 / SSDID",
    summary:
      "Backed by fractionalized sovereign sukuk certificates settled on TEIZA NEXA with secondary pool fee-share. Engineered for capital preservation and predictable profit distribution.",
    allocationBreakdown: [
      { label: "Sovereign Sukuk Tranche A", pct: 70 },
      { label: "SUKUK / MYRC Pool Fees", pct: 20 },
      { label: "Redemption Reserve", pct: 10 },
    ],
    series: deterministicSeries(17, 1.0, 0.054, 0.0014),
  },
  {
    id: "xaum-gold-vault",
    name: "XAUm Gold Yield Vault",
    symbol: "pxXAUm",
    asset: "XAUm",
    strategyType: "Allocated Gold Liquidity",
    realAprPct: 4.18,
    tvlUsd: 6_850_000,
    weeklyPrizeContributionUsd: 4_900,
    prizeMultiplier: 1.5,
    liquidityLabel: "Instant",
    shariahStructure: "Murabahah / Fee-Share Liquidity",
    complianceMode: "ERC-3643 / SSDID",
    summary:
      "Keep 1:1 physical gold exposure while earning real trading fee distributions from sovereign bullion and FX liquidity pairs on TEIZA NEXA.",
    allocationBreakdown: [
      { label: "XAUm / MYRC Gold FX", pct: 85 },
      { label: "Allocated Bullion Buffer", pct: 15 },
    ],
    series: deterministicSeries(23, 1.0, 0.042, 0.004),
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

export function computeSwapQuote(
  tokenIn: TokenSymbol,
  tokenOut: TokenSymbol,
  amountIn: number,
  slippageBps = 50
): SwapQuote | null {
  if (!amountIn || amountIn <= 0 || tokenIn === tokenOut) return null;
  const inMeta = TEIZA_TOKENS[tokenIn];
  const outMeta = TEIZA_TOKENS[tokenOut];
  const direct = findDirectPool(tokenIn, tokenOut);

  const feeBps = direct ? direct.feeBps : 15; // multi-hop via MYRC/USDC
  const poolDepthUsd = direct ? direct.tvlUsd : 12_000_000;
  const usdValue = amountIn * inMeta.priceUsd;
  const feeUsd = (usdValue * feeBps) / 10_000;

  // Stableswap pools have much lower price impact than constant-product pools
  const rawImpact = (usdValue / Math.max(poolDepthUsd, 1)) * (direct?.stableCurve ? 1800 : 8500);
  const priceImpactBps = Math.min(280, Math.max(1, Number(rawImpact.toFixed(1))));

  const netUsd = usdValue * (1 - feeBps / 10_000) * (1 - priceImpactBps / 10_000);
  const amountOut = netUsd / outMeta.priceUsd;
  const rate = amountOut / amountIn;
  const inverseRate = amountIn / Math.max(amountOut, 1e-12);

  // Traditional bank/remittance FX spread benchmark: 2.60% (260 bps)
  const bankSpreadUsd = usdValue * 0.026;
  const bankFxSavingsUsd = Math.max(0, bankSpreadUsd - feeUsd - usdValue * (priceImpactBps / 10_000));

  const routeLabel = direct
    ? `${tokenIn} → ${tokenOut}`
    : tokenIn !== "MYRC" && tokenOut !== "MYRC"
      ? `${tokenIn} → MYRC → ${tokenOut}`
      : `${tokenIn} → USDC → ${tokenOut}`;

  const multiplier = direct?.pointsMultiplier ?? 2.0;
  const pointsEarned = Math.max(10, Math.round(usdValue * 0.15 * multiplier));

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
    gasLabel: "< $0.001",
    routeLabel,
    poolId: direct?.id ?? null,
    pointsEarned,
    complianceRequired: Boolean(
      inMeta.standard === "ERC-3643" || outMeta.standard === "ERC-3643"
    ),
  };
}

export function getPairChartSeries(
  tokenIn: TokenSymbol,
  tokenOut: TokenSymbol,
  timeframe: "24H" | "7D" | "30D"
): PoolChartPoint[] {
  const rate = TEIZA_TOKENS[tokenIn].priceUsd / TEIZA_TOKENS[tokenOut].priceUsd;
  const stablePair =
    (tokenIn === "MYRC" || tokenIn === "USDC" || tokenIn === "USDT") &&
    (tokenOut === "MYRC" || tokenOut === "USDC" || tokenOut === "USDT");
  const seed = tokenIn.charCodeAt(0) + tokenOut.charCodeAt(0) * 3 + timeframe.length * 7;
  const count = timeframe === "24H" ? 24 : timeframe === "7D" ? 28 : 30;
  const stepMs =
    timeframe === "24H"
      ? 3600 * 1000
      : timeframe === "7D"
        ? 3600 * 1000 * 6
        : 3600 * 1000 * 24;
  const vol = stablePair ? 0.0016 : 0.014;
  const drift = stablePair ? 0.003 : timeframe === "30D" ? 0.08 : 0.028;
  return deterministicSeries(seed, rate, drift, vol, count, stepMs);
}

export interface LeaderboardEntry {
  rank: number;
  address: string;
  tier: "Sovereign" | "Vanguard" | "Genesis";
  streakDays: number;
  volumeUsd: number;
  points: number;
}
