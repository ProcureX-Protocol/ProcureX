import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  formatUnits,
  http,
  isAddress,
  parseUnits,
  type Address,
  type EIP1193Provider,
} from "viem";
import { findDirectPool, LIQUIDITY_POOLS, TEIZA_NEXA_DEVNET, TEIZA_TOKENS, type TokenSymbol } from "./teiza";

export const teizaDevnetChain = defineChain({
  id: TEIZA_NEXA_DEVNET.chainId,
  name: TEIZA_NEXA_DEVNET.name,
  nativeCurrency: TEIZA_NEXA_DEVNET.nativeCurrency,
  rpcUrls: {
    default: { http: [TEIZA_NEXA_DEVNET.rpcUrl] },
  },
  blockExplorers: {
    default: {
      name: "TEIZA Blockscout",
      url: TEIZA_NEXA_DEVNET.explorerUrl,
    },
  },
});

function envAddr(value: string | undefined): Address | null {
  if (!value) return null;
  const trimmed = value.trim();
  return isAddress(trimmed) ? (trimmed as Address) : null;
}

export const ONCHAIN_ADDRESSES = {
  tokens: {
    MYRC: envAddr(process.env.NEXT_PUBLIC_ADDR_MYRC),
    USDC: envAddr(process.env.NEXT_PUBLIC_ADDR_USDC),
    USDT: envAddr(process.env.NEXT_PUBLIC_ADDR_USDT),
    TTT: envAddr(process.env.NEXT_PUBLIC_ADDR_TTT) ?? envAddr(process.env.NEXT_PUBLIC_ADDR_WTTT),
    SUKUK: envAddr(process.env.NEXT_PUBLIC_ADDR_SUKUK),
    XAUm: envAddr(process.env.NEXT_PUBLIC_ADDR_XAUM),
  } as Record<TokenSymbol, Address | null>,
  wttt: envAddr(process.env.NEXT_PUBLIC_ADDR_WTTT),
  registry: envAddr(process.env.NEXT_PUBLIC_ADDR_REGISTRY),
  faucet: envAddr(process.env.NEXT_PUBLIC_ADDR_FAUCET),
  pioneer: envAddr(process.env.NEXT_PUBLIC_ADDR_PIONEER),
  router: envAddr(process.env.NEXT_PUBLIC_ADDR_ROUTER),
  treasuryPrize: envAddr(process.env.NEXT_PUBLIC_ADDR_TREASURY_PRIZE),
  launchpad: envAddr(process.env.NEXT_PUBLIC_ADDR_LAUNCHPAD),
  buyback: envAddr(process.env.NEXT_PUBLIC_ADDR_BUYBACK),
  poolFactory: envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_FACTORY),
  pools: {
    "myrc-usdc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_MYRC_USDC),
    "myrc-usdt": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_MYRC_USDT),
    "ttt-myrc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TTT_MYRC) ?? envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TEIZA_MYRC),
    "ttt-usdc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TTT_USDC) ?? envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TEIZA_USDC),
    "sukuk-myrc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_SUKUK_MYRC),
    "xaum-myrc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_XAUM_MYRC),
  } as Record<string, Address | null>,
  vaults: {
    "myrc-sovereign-vault": envAddr(process.env.NEXT_PUBLIC_ADDR_VAULT_MYRC),
    "tokenized-sukuk-vault": envAddr(process.env.NEXT_PUBLIC_ADDR_VAULT_SUKUK),
    "xaum-gold-vault": envAddr(process.env.NEXT_PUBLIC_ADDR_VAULT_XAUM),
  } as Record<string, Address | null>,
};

export function isOnChainConfigured(): boolean {
  return Boolean(
    ONCHAIN_ADDRESSES.faucet &&
      ONCHAIN_ADDRESSES.router &&
      ONCHAIN_ADDRESSES.tokens.MYRC &&
      ONCHAIN_ADDRESSES.tokens.USDC
  );
}

export function txExplorerUrl(hash: string): string {
  return `${TEIZA_NEXA_DEVNET.explorerUrl}/tx/${hash}`;
}

export function addrExplorerUrl(addr: string): string {
  return `${TEIZA_NEXA_DEVNET.explorerUrl}/address/${addr}`;
}

export function findSwapPath(tokenIn: TokenSymbol, tokenOut: TokenSymbol): TokenSymbol[] | null {
  if (tokenIn === tokenOut) return null;
  if (!ONCHAIN_ADDRESSES.tokens[tokenIn] || !ONCHAIN_ADDRESSES.tokens[tokenOut]) return null;

  const direct = findDirectPool(tokenIn, tokenOut);
  if (direct && ONCHAIN_ADDRESSES.pools[direct.id]) {
    return [tokenIn, tokenOut];
  }

  if (tokenIn !== "MYRC" && tokenOut !== "MYRC") {
    const leg1 = findDirectPool(tokenIn, "MYRC");
    const leg2 = findDirectPool("MYRC", tokenOut);
    if (leg1 && leg2 && ONCHAIN_ADDRESSES.pools[leg1.id] && ONCHAIN_ADDRESSES.pools[leg2.id]) {
      return [tokenIn, "MYRC", tokenOut];
    }
  }

  return null;
}

const publicClient = createPublicClient({
  chain: teizaDevnetChain,
  transport: http(TEIZA_NEXA_DEVNET.rpcUrl),
});

const ERC20_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

const WTTT_ABI = [
  {
    type: "function",
    name: "deposit",
    stateMutability: "payable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "withdraw",
    stateMutability: "nonpayable",
    inputs: [{ name: "wad", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export const FAUCET_COOLDOWN_SECONDS = 3600;

const FAUCET_ABI = [
  {
    type: "function",
    name: "claimAll",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "lastClaimAt",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "COOLDOWN",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const REGISTRY_ABI = [
  {
    type: "function",
    name: "isVerified",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

const ROUTER_ABI = [
  {
    type: "function",
    name: "quoteExactIn",
    stateMutability: "view",
    inputs: [
      { name: "path", type: "address[]" },
      { name: "amountIn", type: "uint256" },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "totalFeeBps", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "swapExactIn",
    stateMutability: "nonpayable",
    inputs: [
      { name: "path", type: "address[]" },
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "addLiquidity",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tokenA", type: "address" },
      { name: "tokenB", type: "address" },
      { name: "amountADesired", type: "uint256" },
      { name: "amountBDesired", type: "uint256" },
      { name: "amountAMin", type: "uint256" },
      { name: "amountBMin", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amountA", type: "uint256" },
      { name: "amountB", type: "uint256" },
      { name: "mintedShares", type: "uint256" },
    ],
  },
] as const;

const POOL_ABI = [
  {
    type: "function",
    name: "shares",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalShares",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getReserves",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "", type: "uint256" },
      { name: "", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "protocolFeesA",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "protocolFeesB",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "isStableFX",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "ampA",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "protocolFeeShareBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "computeOptimalAmounts",
    stateMutability: "view",
    inputs: [
      { name: "amountADesired", type: "uint256" },
      { name: "amountBDesired", type: "uint256" },
    ],
    outputs: [
      { name: "amountA", type: "uint256" },
      { name: "amountB", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "removeLiquidity",
    stateMutability: "nonpayable",
    inputs: [
      { name: "shareAmount", type: "uint256" },
      { name: "minAmountA", type: "uint256" },
      { name: "minAmountB", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amountA", type: "uint256" },
      { name: "amountB", type: "uint256" },
    ],
  },
] as const;

const TREASURY_ABI = [
  {
    type: "function",
    name: "totalTreasuryRevenue",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "weeklyPrizeBalance",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "epoch",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "nextDrawAt",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "nextDrawAtByToken",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "treasurySplitBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "buybackSplitBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint16" }],
  },
  {
    type: "function",
    name: "buybackVault",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "totalBuybackFunded",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "distribute",
    stateMutability: "nonpayable",
    inputs: [{ name: "token", type: "address" }],
    outputs: [
      { name: "treasuryAmt", type: "uint256" },
      { name: "prizeAmt", type: "uint256" },
    ],
  },
] as const;

const BUYBACK_ABI = [
  {
    type: "function",
    name: "totalTokensBurned",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalMyrcSpent",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "lastBuybackAt",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "minInterval",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "maxMyrcPerBuyback",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "buybackToken",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "executeBuyback",
    stateMutability: "nonpayable",
    inputs: [
      { name: "myrcAmount", type: "uint256" },
      { name: "minTokensOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "burned", type: "uint256" }],
  },
] as const;

const VAULT_ABI = [
  {
    type: "function",
    name: "totalAssets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "totalPrizeTickets",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "minHoldSeconds",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "depositedAt",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "isDrawEligible",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "currentTicketSeconds",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "prizeTicketsOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "deposit",
    stateMutability: "nonpayable",
    inputs: [
      { name: "amount", type: "uint256" },
      { name: "minShares", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "sharesMinted", type: "uint256" }],
  },
  {
    type: "function",
    name: "withdraw",
    stateMutability: "nonpayable",
    inputs: [
      { name: "shares", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amountReturned", type: "uint256" }],
  },
] as const;

const PIONEER_ABI = [
  {
    type: "function",
    name: "profiles",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "streakDays", type: "uint64" },
      { name: "lastCheckInDay", type: "uint64" },
      { name: "referralsCount", type: "uint64" },
      { name: "points", type: "uint256" },
      { name: "referrer", type: "address" },
      { name: "referralActivated", type: "bool" },
    ],
  },
  {
    type: "function",
    name: "dailySwapPoints",
    stateMutability: "view",
    inputs: [
      { name: "account", type: "address" },
      { name: "day", type: "uint64" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "requireRealActivityForReferral",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "checkIn",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "bindReferral",
    stateMutability: "nonpayable",
    inputs: [{ name: "referrer", type: "address" }],
    outputs: [],
  },
] as const;

export interface OnChainSnapshot {
  balances: Partial<Record<TokenSymbol, number>>;
  nativeBalanceTtt: number;
  faucetLastClaimAt: number;
  ssdidVerified: boolean;
  lpShares: Record<string, bigint>;
  lpPositionsUsd: Record<string, number>;
  vaultBalances: Record<
    string,
    {
      shares: bigint;
      amountAsset: number;
      prizeTickets: number;
      isDrawEligible?: boolean;
      depositedAt?: number;
      ticketSeconds?: number;
    }
  >;
  pioneer: {
    streakDays: number;
    lastCheckInDay: number;
    referralsCount: number;
    points: number;
    referrer: string | null;
    referralActivated: boolean;
    dailySwapPointsToday: number;
    requireRealActivityForReferral: boolean;
  } | null;
}

export interface OnChainQuoteResult {
  amountOut: number;
  totalFeeBps: number;
  path: TokenSymbol[];
}

export interface LivePoolMetric {
  reserveA: number;
  reserveB: number;
  totalShares: bigint;
  spotRate: number;
  tvlUsd: number;
  isStableFX: boolean;
  ampA: number;
  protocolFeeShareBps: number;
  accruedFeesUsd: number;
}

export interface LiveProtocolMetrics {
  pools: Record<string, LivePoolMetric>;
  vaults: Record<
    string,
    { totalAssets: number; tvlUsd: number; totalPrizeTickets: number; minHoldSeconds?: number }
  >;
  totalLiveTvlUsd: number;
  totalAccruedFeesUsd: number;
  treasuryRevenueUsd: number;
  weeklyPrizeFundedUsd: number;
  prizeEpoch: number;
  nextDrawAtSec: number;
}

function defaultDeadline(): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + 15 * 60);
}

/**
 * Floors a JS number to at most `min(decimals, 6)` fractional digits before `parseUnits`
 * so MAX / balance-derived amounts never round UP and revert on-chain.
 */
function parseAmountFloor(amount: number, decimals: number): bigint {
  if (!Number.isFinite(amount) || amount <= 0) return 0n;
  const safeDec = Math.min(decimals, 6);
  const factor = 10 ** safeDec;
  const floored = Math.floor(amount * factor) / factor;
  if (floored <= 0) return 0n;
  return parseUnits(floored.toFixed(safeDec), decimals);
}

const VAULT_ASSETS: Array<{ id: string; asset: TokenSymbol }> = [
  { id: "myrc-sovereign-vault", asset: "MYRC" },
  { id: "tokenized-sukuk-vault", asset: "SUKUK" },
  { id: "xaum-gold-vault", asset: "XAUm" },
];

const ZERO_ADDR: Address = "0x0000000000000000000000000000000000000000";

const liveTokenPricesUsd: Partial<Record<TokenSymbol, number>> = {
  USDC: 1.0,
  USDT: 1.0,
  TTT: 22.52,
};
let lastPricesLoadedAtMs = 0;

export function getLiveTokenPriceUsd(sym: TokenSymbol): number {
  const live = liveTokenPricesUsd[sym];
  if (typeof live === "number" && Number.isFinite(live) && live > 0) return live;
  return TEIZA_TOKENS[sym].priceUsd;
}

export async function ensureLivePricesLoaded(maxAgeMs = 30_000): Promise<void> {
  if (lastPricesLoadedAtMs > 0 && Date.now() - lastPricesLoadedAtMs < maxAgeMs && liveTokenPricesUsd.MYRC) {
    return;
  }
  await fetchLiveProtocolMetrics();
}

/**
 * Fetches live on-chain reserves, StableSwap curve flags, accrued protocol fees,
 * treasury/prize balances, and derives live USD reference prices from pool reserves.
 */
export async function fetchLiveProtocolMetrics(): Promise<LiveProtocolMetrics | null> {
  if (!isOnChainConfigured()) return null;

  const pools: Record<string, LivePoolMetric> = {};
  const rawPools: Record<
    string,
    {
      reserveA: number;
      reserveB: number;
      feesA: number;
      feesB: number;
      totalShares: bigint;
      isStableFX: boolean;
      ampA: number;
      protocolFeeShareBps: number;
    }
  > = {};
  const vaults: Record<
    string,
    { totalAssets: number; tvlUsd: number; totalPrizeTickets: number; minHoldSeconds?: number }
  > = {};
  let totalLiveTvlUsd = 0;
  let totalAccruedFeesUsd = 0;
  let treasuryRevenueUsd = 0;
  let weeklyPrizeFundedUsd = 0;
  let prizeEpoch = 1;
  let nextDrawAtSec = 0;

  // Phase 1: read raw reserves across all pools so we can derive USD reference prices
  await Promise.all(
    LIQUIDITY_POOLS.map(async (p) => {
      const addr = ONCHAIN_ADDRESSES.pools[p.id];
      if (!addr) return;
      try {
        const [reserves, totalShares, feesA, feesB, stableFlag, amp, feeShare] = await Promise.all([
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "getReserves" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "totalShares" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "protocolFeesA" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "protocolFeesB" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "isStableFX" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "ampA" }),
          publicClient
            .readContract({ address: addr, abi: POOL_ABI, functionName: "protocolFeeShareBps" })
            .catch(() => 2000),
        ]);
        const decA = TEIZA_TOKENS[p.tokenA].decimals;
        const decB = TEIZA_TOKENS[p.tokenB].decimals;
        rawPools[p.id] = {
          reserveA: Number(formatUnits(reserves[0], decA)),
          reserveB: Number(formatUnits(reserves[1], decB)),
          feesA: Number(formatUnits(feesA, decA)),
          feesB: Number(formatUnits(feesB, decB)),
          totalShares,
          isStableFX: stableFlag,
          ampA: Number(amp),
          protocolFeeShareBps: Number(feeShare),
        };
      } catch {
        // ignore single pool read failure
      }
    })
  );

  // Derive live USD reference prices from pool reserves (no oracle needed)
  const myrcUsdc = rawPools["myrc-usdc"];
  const myrcUsdt = rawPools["myrc-usdt"];
  if (myrcUsdc && myrcUsdc.reserveA > 0 && myrcUsdc.reserveB > 0) {
    liveTokenPricesUsd.MYRC = myrcUsdc.reserveB / myrcUsdc.reserveA;
  } else if (myrcUsdt && myrcUsdt.reserveA > 0 && myrcUsdt.reserveB > 0) {
    liveTokenPricesUsd.MYRC = myrcUsdt.reserveB / myrcUsdt.reserveA;
  }
  const myrcUsd = getLiveTokenPriceUsd("MYRC");

  const tttUsdc = rawPools["ttt-usdc"];
  const tttMyrc = rawPools["ttt-myrc"];
  if (tttUsdc && tttUsdc.reserveA > 0 && tttUsdc.reserveB > 0) {
    liveTokenPricesUsd.TTT = tttUsdc.reserveB / tttUsdc.reserveA;
  } else if (tttMyrc && tttMyrc.reserveA > 0 && tttMyrc.reserveB > 0) {
    liveTokenPricesUsd.TTT = (tttMyrc.reserveB / tttMyrc.reserveA) * myrcUsd;
  }

  const sukukMyrc = rawPools["sukuk-myrc"];
  if (sukukMyrc && sukukMyrc.reserveA > 0 && sukukMyrc.reserveB > 0) {
    liveTokenPricesUsd.SUKUK = (sukukMyrc.reserveB / sukukMyrc.reserveA) * myrcUsd;
  }

  const xaumMyrc = rawPools["xaum-myrc"];
  if (xaumMyrc && xaumMyrc.reserveA > 0 && xaumMyrc.reserveB > 0) {
    liveTokenPricesUsd.XAUm = (xaumMyrc.reserveB / xaumMyrc.reserveA) * myrcUsd;
  }

  // Compute pool TVL & accrued fees using live derived prices
  for (const p of LIQUIDITY_POOLS) {
    const raw = rawPools[p.id];
    if (!raw) continue;
    const priceA = getLiveTokenPriceUsd(p.tokenA);
    const priceB = getLiveTokenPriceUsd(p.tokenB);
    const tvlUsd = raw.reserveA * priceA + raw.reserveB * priceB;
    const accruedFeesUsd = raw.feesA * priceA + raw.feesB * priceB;
    const spotRate = raw.reserveA > 0 ? raw.reserveB / raw.reserveA : 0;

    pools[p.id] = {
      reserveA: raw.reserveA,
      reserveB: raw.reserveB,
      totalShares: raw.totalShares,
      spotRate,
      tvlUsd,
      isStableFX: raw.isStableFX,
      ampA: raw.ampA,
      protocolFeeShareBps: raw.protocolFeeShareBps,
      accruedFeesUsd,
    };
    totalLiveTvlUsd += tvlUsd;
    totalAccruedFeesUsd += accruedFeesUsd;
  }
  lastPricesLoadedAtMs = Date.now();

  // Phase 2: read vaults and treasury/prize using live derived USD prices
  await Promise.all([
    ...VAULT_ASSETS.map(async ({ id, asset }) => {
      const addr = ONCHAIN_ADDRESSES.vaults[id];
      if (!addr) return;
      try {
        const [rawAssets, rawTickets, rawHold] = await Promise.all([
          publicClient.readContract({
            address: addr,
            abi: VAULT_ABI,
            functionName: "totalAssets",
          }),
          publicClient.readContract({
            address: addr,
            abi: VAULT_ABI,
            functionName: "totalPrizeTickets",
          }),
          publicClient
            .readContract({
              address: addr,
              abi: VAULT_ABI,
              functionName: "minHoldSeconds",
            })
            .catch(() => 86_400n),
        ]);
        const dec = TEIZA_TOKENS[asset].decimals;
        const totalAssets = Number(formatUnits(rawAssets, dec));
        const totalPrizeTickets = Number(formatUnits(rawTickets, dec));
        const tvlUsd = totalAssets * getLiveTokenPriceUsd(asset);
        vaults[id] = { totalAssets, tvlUsd, totalPrizeTickets, minHoldSeconds: Number(rawHold) };
      } catch {
        // ignore single vault read failure
      }
    }),
    (async () => {
      const tp = ONCHAIN_ADDRESSES.treasuryPrize;
      if (!tp) return;
      try {
        const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
        const [ep, globalNextDraw, myrcNextDraw] = await Promise.all([
          publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "epoch" }),
          publicClient
            .readContract({ address: tp, abi: TREASURY_ABI, functionName: "nextDrawAt" })
            .catch(() => 0n),
          myrcAddr
            ? publicClient
                .readContract({
                  address: tp,
                  abi: TREASURY_ABI,
                  functionName: "nextDrawAtByToken",
                  args: [myrcAddr],
                })
                .catch(() => 0n)
            : Promise.resolve(0n),
        ]);
        prizeEpoch = Number(ep);
        nextDrawAtSec = myrcNextDraw > 0n ? Number(myrcNextDraw) : Number(globalNextDraw);
        const tokenList = Object.entries(ONCHAIN_ADDRESSES.tokens) as Array<[TokenSymbol, Address | null]>;
        await Promise.all(
          tokenList.map(async ([sym, tAddr]) => {
            if (!tAddr) return;
            const [rev, prize] = await Promise.all([
              publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "totalTreasuryRevenue", args: [tAddr] }),
              publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "weeklyPrizeBalance", args: [tAddr] }),
            ]);
            const dec = TEIZA_TOKENS[sym].decimals;
            const px = getLiveTokenPriceUsd(sym);
            treasuryRevenueUsd += Number(formatUnits(rev, dec)) * px;
            weeklyPrizeFundedUsd += Number(formatUnits(prize, dec)) * px;
          })
        );
      } catch {
        // ignore
      }
    })(),
  ]);

  return {
    pools,
    vaults,
    totalLiveTvlUsd,
    totalAccruedFeesUsd,
    treasuryRevenueUsd,
    weeklyPrizeFundedUsd,
    prizeEpoch,
    nextDrawAtSec,
  };
}

export async function fetchOnChainQuote(
  tokenIn: TokenSymbol,
  tokenOut: TokenSymbol,
  amountIn: number
): Promise<OnChainQuoteResult | null> {
  const router = ONCHAIN_ADDRESSES.router;
  if (!router || amountIn <= 0) return null;
  const path = findSwapPath(tokenIn, tokenOut);
  if (!path) return null;

  const addrPath = path.map((sym) => ONCHAIN_ADDRESSES.tokens[sym]!) as Address[];
  const decIn = TEIZA_TOKENS[tokenIn].decimals;
  const decOut = TEIZA_TOKENS[tokenOut].decimals;

  try {
    const amountInWei = parseAmountFloor(amountIn, decIn);
    if (amountInWei === 0n) return null;
    const [outWei, feeBps] = await publicClient.readContract({
      address: router,
      abi: ROUTER_ABI,
      functionName: "quoteExactIn",
      args: [addrPath, amountInWei],
    });
    return {
      amountOut: Number(formatUnits(outWei, decOut)),
      totalFeeBps: Number(feeBps),
      path,
    };
  } catch {
    return null;
  }
}

export async function fetchOnChainState(userAddress: string): Promise<OnChainSnapshot | null> {
  if (!isOnChainConfigured() || !isAddress(userAddress)) return null;
  const owner = userAddress as Address;

  const balances: Partial<Record<TokenSymbol, number>> = {};
  const lpShares: Record<string, bigint> = {};
  const lpPositionsUsd: Record<string, number> = {};
  const vaultBalances: Record<
    string,
    {
      shares: bigint;
      amountAsset: number;
      prizeTickets: number;
      isDrawEligible?: boolean;
      depositedAt?: number;
      ticketSeconds?: number;
    }
  > = {};
  let nativeBalanceTtt = 0;
  let faucetLastClaimAt = 0;
  let ssdidVerified = false;
  let wtttBalanceRaw = 0n;
  let pioneer: OnChainSnapshot["pioneer"] = null;

  const tokenEntries = (Object.entries(ONCHAIN_ADDRESSES.tokens) as Array<[TokenSymbol, Address | null]>).filter(
    (entry): entry is [TokenSymbol, Address] => entry[1] !== null
  );

  await Promise.all([
    ...tokenEntries.map(async ([symbol, addr]) => {
      try {
        const raw = await publicClient.readContract({
          address: addr,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [owner],
        });
        if (symbol === "TTT") {
          wtttBalanceRaw = raw;
        } else {
          balances[symbol] = Number(formatUnits(raw, TEIZA_TOKENS[symbol].decimals));
        }
      } catch {
        // ignore
      }
    }),
    ...LIQUIDITY_POOLS.map(async (p) => {
      const addr = ONCHAIN_ADDRESSES.pools[p.id];
      if (!addr) return;
      try {
        const [rawShares, totalShares, reserves] = await Promise.all([
          publicClient.readContract({
            address: addr,
            abi: POOL_ABI,
            functionName: "shares",
            args: [owner],
          }),
          publicClient.readContract({
            address: addr,
            abi: POOL_ABI,
            functionName: "totalShares",
          }),
          publicClient.readContract({
            address: addr,
            abi: POOL_ABI,
            functionName: "getReserves",
          }),
        ]);
        if (rawShares > 0n) {
          lpShares[p.id] = rawShares;
          if (totalShares > 0n) {
            const tvlUsd =
              Number(formatUnits(reserves[0], TEIZA_TOKENS[p.tokenA].decimals)) *
                getLiveTokenPriceUsd(p.tokenA) +
              Number(formatUnits(reserves[1], TEIZA_TOKENS[p.tokenB].decimals)) *
                getLiveTokenPriceUsd(p.tokenB);
            lpPositionsUsd[p.id] = (Number(rawShares) / Number(totalShares)) * tvlUsd;
          }
        }
      } catch {
        // ignore
      }
    }),
    ...Object.entries(ONCHAIN_ADDRESSES.vaults).map(async ([vaultId, addr]) => {
      if (!addr) return;
      try {
        const assetSymbol: TokenSymbol =
          vaultId === "tokenized-sukuk-vault"
            ? "SUKUK"
            : vaultId === "xaum-gold-vault"
              ? "XAUm"
              : "MYRC";
        const decimals = TEIZA_TOKENS[assetSymbol].decimals;
        const [rawShares, rawTickets, rawEligible, rawDepAt, rawTicketSec] = await Promise.all([
          publicClient.readContract({ address: addr, abi: VAULT_ABI, functionName: "balanceOf", args: [owner] }),
          publicClient.readContract({ address: addr, abi: VAULT_ABI, functionName: "prizeTicketsOf", args: [owner] }),
          publicClient
            .readContract({ address: addr, abi: VAULT_ABI, functionName: "isDrawEligible", args: [owner] })
            .catch(() => false),
          publicClient
            .readContract({ address: addr, abi: VAULT_ABI, functionName: "depositedAt", args: [owner] })
            .catch(() => 0n),
          publicClient
            .readContract({ address: addr, abi: VAULT_ABI, functionName: "currentTicketSeconds", args: [owner] })
            .catch(() => 0n),
        ]);
        if (rawShares > 0n) {
          vaultBalances[vaultId] = {
            shares: rawShares,
            amountAsset: Number(formatUnits(rawShares, decimals)),
            prizeTickets: Number(formatUnits(rawTickets, decimals)),
            isDrawEligible: Boolean(rawEligible),
            depositedAt: Number(rawDepAt),
            ticketSeconds: Number(formatUnits(rawTicketSec, decimals)),
          };
        }
      } catch {
        // ignore
      }
    }),
    (async () => {
      try {
        const rawNative = await publicClient.getBalance({ address: owner });
        nativeBalanceTtt = Number(formatUnits(rawNative, 18));
      } catch {
        // ignore
      }
    })(),
    (async () => {
      if (!ONCHAIN_ADDRESSES.faucet) return;
      try {
        const last = await publicClient.readContract({
          address: ONCHAIN_ADDRESSES.faucet,
          abi: FAUCET_ABI,
          functionName: "lastClaimAt",
          args: [owner],
        });
        faucetLastClaimAt = Number(last);
      } catch {
        faucetLastClaimAt = 0;
      }
    })(),
    (async () => {
      if (!ONCHAIN_ADDRESSES.registry) return;
      try {
        const verified = await publicClient.readContract({
          address: ONCHAIN_ADDRESSES.registry,
          abi: REGISTRY_ABI,
          functionName: "isVerified",
          args: [owner],
        });
        ssdidVerified = Boolean(verified);
      } catch {
        ssdidVerified = false;
      }
    })(),
    (async () => {
      if (!ONCHAIN_ADDRESSES.pioneer) return;
      try {
        const todayDay = BigInt(Math.floor(Date.now() / 86_400_000));
        const [profile, dailySwapPts, reqRealRef] = await Promise.all([
          publicClient.readContract({
            address: ONCHAIN_ADDRESSES.pioneer,
            abi: PIONEER_ABI,
            functionName: "profiles",
            args: [owner],
          }),
          publicClient
            .readContract({
              address: ONCHAIN_ADDRESSES.pioneer,
              abi: PIONEER_ABI,
              functionName: "dailySwapPoints",
              args: [owner, todayDay],
            })
            .catch(() => 0n),
          publicClient
            .readContract({
              address: ONCHAIN_ADDRESSES.pioneer,
              abi: PIONEER_ABI,
              functionName: "requireRealActivityForReferral",
            })
            .catch(() => true),
        ]);
        const refAddr = profile[4];
        pioneer = {
          streakDays: Number(profile[0]),
          lastCheckInDay: Number(profile[1]),
          referralsCount: Number(profile[2]),
          points: Number(profile[3]),
          referrer: refAddr && refAddr.toLowerCase() !== ZERO_ADDR ? refAddr : null,
          referralActivated: Boolean(profile[5]),
          dailySwapPointsToday: Number(dailySwapPts),
          requireRealActivityForReferral: Boolean(reqRealRef),
        };
      } catch {
        // ignore
      }
    })(),
  ]);

  // Combine native TTT + WTTT so native TTT is immediately spendable across Swiez without manual wrapping
  balances.TTT = nativeBalanceTtt + Number(formatUnits(wtttBalanceRaw, 18));

  return {
    balances,
    nativeBalanceTtt,
    faucetLastClaimAt,
    ssdidVerified,
    lpShares,
    lpPositionsUsd,
    vaultBalances,
    pioneer,
  };
}

function getWalletClient(provider: unknown) {
  return createWalletClient({
    chain: teizaDevnetChain,
    transport: custom(provider as EIP1193Provider),
  });
}

async function readWtttBalance(account: Address): Promise<bigint> {
  const wttt = ONCHAIN_ADDRESSES.wttt;
  if (!wttt) return 0n;
  try {
    return await publicClient.readContract({
      address: wttt,
      abi: WTTT_ABI,
      functionName: "balanceOf",
      args: [account],
    });
  } catch {
    return 0n;
  }
}

async function ensureWtttBalance(
  provider: unknown,
  account: Address,
  requiredAmount: bigint
): Promise<void> {
  const wttt = ONCHAIN_ADDRESSES.wttt;
  if (!wttt || requiredAmount <= 0n) return;
  const current = await readWtttBalance(account);
  if (current >= requiredAmount) return;

  const shortfall = requiredAmount - current;
  const gasReserve = parseUnits("0.005", 18);
  const nativeBal = await publicClient.getBalance({ address: account });
  if (nativeBal < shortfall + gasReserve) {
    throw new Error("Insufficient native TTT (keep at least 0.005 TTT for gas).");
  }

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account,
    address: wttt,
    abi: WTTT_ABI,
    functionName: "deposit",
    value: shortfall,
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

async function unwrapWtttDelta(
  provider: unknown,
  account: Address,
  wtttBefore: bigint
): Promise<void> {
  const wttt = ONCHAIN_ADDRESSES.wttt;
  if (!wttt) return;
  try {
    const wtttAfter = await readWtttBalance(account);
    if (wtttAfter <= wtttBefore) return;
    const delta = wtttAfter - wtttBefore;
    const walletClient = getWalletClient(provider);
    const hash = await walletClient.writeContract({
      account,
      address: wttt,
      abi: WTTT_ABI,
      functionName: "withdraw",
      args: [delta],
    });
    await publicClient.waitForTransactionReceipt({ hash });
  } catch {
    // Non-fatal if user declines unwrap; WTTT stays spendable in balances.TTT
  }
}

async function ensureAllowance(
  provider: unknown,
  account: Address,
  token: Address,
  spender: Address,
  requiredAmount: bigint
): Promise<void> {
  if (ONCHAIN_ADDRESSES.wttt && token.toLowerCase() === ONCHAIN_ADDRESSES.wttt.toLowerCase()) {
    await ensureWtttBalance(provider, account, requiredAmount);
  }
  const current = await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [account, spender],
  });
  if (current >= requiredAmount) return;

  const walletClient = getWalletClient(provider);
  // Reset non-zero allowance to 0 first for USDT-style ERC-20 compatibility
  if (current > 0n) {
    const resetHash = await walletClient.writeContract({
      account,
      address: token,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [spender, 0n],
    });
    await publicClient.waitForTransactionReceipt({ hash: resetHash });
  }
  const hash = await walletClient.writeContract({
    account,
    address: token,
    abi: ERC20_ABI,
    functionName: "approve",
    args: [spender, requiredAmount],
  });
  await publicClient.waitForTransactionReceipt({ hash });
}

export async function claimOnChainFaucet(provider: unknown, account: string): Promise<string> {
  const faucet = ONCHAIN_ADDRESSES.faucet;
  if (!faucet) throw new Error("SwiezFaucet not configured.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: faucet,
    abi: FAUCET_ABI,
    functionName: "claimAll",
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainSwap(
  provider: unknown,
  account: string,
  tokenIn: TokenSymbol,
  tokenOut: TokenSymbol,
  amountIn: number,
  slippageBps = 50
): Promise<{ hash: string; path: TokenSymbol[] }> {
  const router = ONCHAIN_ADDRESSES.router;
  if (!router) throw new Error("SwiezRouter not configured.");
  const path = findSwapPath(tokenIn, tokenOut);
  if (!path) throw new Error(`No live route for ${tokenIn} → ${tokenOut}.`);

  const addrPath = path.map((sym) => ONCHAIN_ADDRESSES.tokens[sym]!) as Address[];
  const decIn = TEIZA_TOKENS[tokenIn].decimals;
  const amountInWei = parseAmountFloor(amountIn, decIn);
  if (amountInWei === 0n) throw new Error("Swap amount too small.");

  const [quotedOut] = await publicClient.readContract({
    address: router,
    abi: ROUTER_ABI,
    functionName: "quoteExactIn",
    args: [addrPath, amountInWei],
  });

  const minOutWei = (quotedOut * BigInt(Math.max(1, 10_000 - slippageBps))) / 10_000n;
  await ensureAllowance(provider, account as Address, addrPath[0], router, amountInWei);
  const wtttBefore = tokenOut === "TTT" ? await readWtttBalance(account as Address) : 0n;

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: router,
    abi: ROUTER_ABI,
    functionName: "swapExactIn",
    args: [addrPath, amountInWei, minOutWei, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  if (tokenOut === "TTT") {
    await unwrapWtttDelta(provider, account as Address, wtttBefore);
  }
  return { hash, path };
}

export async function executeOnChainAddLiquidity(
  provider: unknown,
  account: string,
  poolId: string,
  tokenA: TokenSymbol,
  amountA: number,
  tokenB: TokenSymbol,
  amountB: number,
  slippageBps = 100
): Promise<string> {
  const router = ONCHAIN_ADDRESSES.router;
  const poolAddr = ONCHAIN_ADDRESSES.pools[poolId];
  const addrA = ONCHAIN_ADDRESSES.tokens[tokenA];
  const addrB = ONCHAIN_ADDRESSES.tokens[tokenB];
  if (!router || !addrA || !addrB || !poolAddr) {
    throw new Error(`No live on-chain pool for ${poolId}.`);
  }

  const decA = TEIZA_TOKENS[tokenA].decimals;
  const decB = TEIZA_TOKENS[tokenB].decimals;
  const amtAWei = parseAmountFloor(amountA, decA);
  const amtBWei = parseAmountFloor(amountB, decB);
  if (amtAWei === 0n || amtBWei === 0n) {
    throw new Error("Liquidity amount too small.");
  }

  // Slippage-protected minimums computed against live reserves (never 0n!)
  const [optA, optB] = await publicClient.readContract({
    address: poolAddr,
    abi: POOL_ABI,
    functionName: "computeOptimalAmounts",
    args: [amtAWei, amtBWei],
  });
  const keepBps = BigInt(Math.max(1, 10_000 - slippageBps));
  const minAWei = (optA * keepBps) / 10_000n;
  const minBWei = (optB * keepBps) / 10_000n;

  await ensureAllowance(provider, account as Address, addrA, router, optA);
  await ensureAllowance(provider, account as Address, addrB, router, optB);

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: router,
    abi: ROUTER_ABI,
    functionName: "addLiquidity",
    args: [addrA, addrB, optA, optB, minAWei, minBWei, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainRemoveLiquidity(
  provider: unknown,
  account: string,
  poolId: string,
  shareAmount: bigint,
  slippageBps = 100
): Promise<string> {
  const poolAddr = ONCHAIN_ADDRESSES.pools[poolId];
  if (!poolAddr) throw new Error(`No live on-chain pool for ${poolId}.`);

  const [reserves, totShares] = await Promise.all([
    publicClient.readContract({ address: poolAddr, abi: POOL_ABI, functionName: "getReserves" }),
    publicClient.readContract({ address: poolAddr, abi: POOL_ABI, functionName: "totalShares" }),
  ]);

  const keepBps = BigInt(Math.max(1, 10_000 - slippageBps));
  const minA = totShares > 0n ? (((shareAmount * reserves[0]) / totShares) * keepBps) / 10_000n : 0n;
  const minB = totShares > 0n ? (((shareAmount * reserves[1]) / totShares) * keepBps) / 10_000n : 0n;

  const isTttPool = poolId === "ttt-myrc" || poolId === "ttt-usdc";
  const wtttBefore = isTttPool ? await readWtttBalance(account as Address) : 0n;
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: poolAddr,
    abi: POOL_ABI,
    functionName: "removeLiquidity",
    args: [shareAmount, minA, minB, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  if (isTttPool) {
    await unwrapWtttDelta(provider, account as Address, wtttBefore);
  }
  return hash;
}

export async function executeOnChainVaultDeposit(
  provider: unknown,
  account: string,
  vaultId: string,
  assetSymbol: TokenSymbol,
  amountAsset: number
): Promise<string> {
  const vaultAddr = ONCHAIN_ADDRESSES.vaults[vaultId];
  const assetAddr = ONCHAIN_ADDRESSES.tokens[assetSymbol];
  if (!vaultAddr || !assetAddr) throw new Error(`No live vault deployed for ${vaultId}.`);

  const decimals = TEIZA_TOKENS[assetSymbol].decimals;
  const amountWei = parseAmountFloor(amountAsset, decimals);
  if (amountWei === 0n) throw new Error("Deposit amount too small.");
  await ensureAllowance(provider, account as Address, assetAddr, vaultAddr, amountWei);

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: vaultAddr,
    abi: VAULT_ABI,
    functionName: "deposit",
    args: [amountWei, amountWei, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainVaultWithdraw(
  provider: unknown,
  account: string,
  vaultId: string,
  assetSymbol: TokenSymbol,
  amountAsset: number
): Promise<string> {
  const vaultAddr = ONCHAIN_ADDRESSES.vaults[vaultId];
  if (!vaultAddr) throw new Error(`No live vault deployed for ${vaultId}.`);

  const decimals = TEIZA_TOKENS[assetSymbol].decimals;
  const sharesWei = parseAmountFloor(amountAsset, decimals);
  if (sharesWei === 0n) throw new Error("Withdraw amount too small.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: vaultAddr,
    abi: VAULT_ABI,
    functionName: "withdraw",
    args: [sharesWei, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainCheckIn(provider: unknown, account: string): Promise<string> {
  const pioneerAddr = ONCHAIN_ADDRESSES.pioneer;
  if (!pioneerAddr) throw new Error("SwiezPioneer contract not configured.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: pioneerAddr,
    abi: PIONEER_ABI,
    functionName: "checkIn",
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainBindReferral(
  provider: unknown,
  account: string,
  referrer: string
): Promise<string> {
  const pioneerAddr = ONCHAIN_ADDRESSES.pioneer;
  if (!pioneerAddr) throw new Error("SwiezPioneer contract not configured.");
  if (!isAddress(referrer)) throw new Error("Invalid referrer address.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: pioneerAddr,
    abi: PIONEER_ABI,
    functionName: "bindReferral",
    args: [referrer as Address],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

const LAUNCHPAD_ABI = [
  {
    type: "function",
    name: "launchFeeMyrc",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getSupportedQuotes",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "quotes", type: "address[]" },
      {
        name: "configs",
        type: "tuple[]",
        components: [
          { name: "enabled", type: "bool" },
          { name: "complianceGated", type: "bool" },
          { name: "decimals", type: "uint8" },
          { name: "symbol", type: "string" },
          { name: "virtualQuote", type: "uint256" },
          { name: "graduationTarget", type: "uint256" },
          { name: "maxCreatorBuy", type: "uint256" },
          { name: "minInstantLiquidity", type: "uint256" },
          { name: "launchFee", type: "uint256" },
          { name: "maxLaunchFee", type: "uint256" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getLaunch",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "quoteToken", type: "address" },
          { name: "creator", type: "address" },
          { name: "creatorFeeRecipient", type: "address" },
          { name: "name", type: "string" },
          { name: "symbol", type: "string" },
          { name: "metadataURI", type: "string" },
          { name: "realQuote", type: "uint256" },
          { name: "virtualQuote", type: "uint256" },
          { name: "graduationTarget", type: "uint256" },
          { name: "tokensRemaining", type: "uint256" },
          { name: "volumeQuote", type: "uint256" },
          { name: "graduated", type: "bool" },
          { name: "v3Instant", type: "bool" },
          { name: "complianceGated", type: "bool" },
          { name: "graduatedPool", type: "address" },
          { name: "createdAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "launchCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getLaunches",
    stateMutability: "view",
    inputs: [
      { name: "offset", type: "uint256" },
      { name: "limit", type: "uint256" },
    ],
    outputs: [
      {
        type: "tuple[]",
        components: [
          { name: "token", type: "address" },
          { name: "quoteToken", type: "address" },
          { name: "creator", type: "address" },
          { name: "creatorFeeRecipient", type: "address" },
          { name: "name", type: "string" },
          { name: "symbol", type: "string" },
          { name: "metadataURI", type: "string" },
          { name: "realQuote", type: "uint256" },
          { name: "virtualQuote", type: "uint256" },
          { name: "graduationTarget", type: "uint256" },
          { name: "tokensRemaining", type: "uint256" },
          { name: "volumeQuote", type: "uint256" },
          { name: "graduated", type: "bool" },
          { name: "v3Instant", type: "bool" },
          { name: "complianceGated", type: "bool" },
          { name: "graduatedPool", type: "address" },
          { name: "createdAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "updateCreatorFeeRecipient",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "newRecipient", type: "address" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "currentBuyFeeBps",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimableCreatorFees",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimableCreatorFeesByToken",
    stateMutability: "view",
    inputs: [
      { name: "account", type: "address" },
      { name: "quoteToken", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimCreatorFees",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "amt", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimCreatorFeesFor",
    stateMutability: "nonpayable",
    inputs: [{ name: "quoteToken", type: "address" }],
    outputs: [{ name: "amt", type: "uint256" }],
  },
  {
    type: "function",
    name: "quoteBuy",
    stateMutability: "view",
    inputs: [
      { name: "token", type: "address" },
      { name: "myrcIn", type: "uint256" },
    ],
    outputs: [
      { name: "tokensOut", type: "uint256" },
      { name: "feeMyrc", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "quoteSell",
    stateMutability: "view",
    inputs: [
      { name: "token", type: "address" },
      { name: "tokensIn", type: "uint256" },
    ],
    outputs: [
      { name: "myrcOut", type: "uint256" },
      { name: "feeMyrc", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "launchAndBuyWithQuote",
    stateMutability: "nonpayable",
    inputs: [
      { name: "quoteToken", type: "address" },
      { name: "name_", type: "string" },
      { name: "symbol_", type: "string" },
      { name: "metadataURI_", type: "string" },
      { name: "feeRecipient_", type: "address" },
      { name: "initialBuyQuote", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "token", type: "address" },
      { name: "tokensBought", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "launchInstantPoolWithQuote",
    stateMutability: "nonpayable",
    inputs: [
      { name: "quoteToken", type: "address" },
      { name: "name_", type: "string" },
      { name: "symbol_", type: "string" },
      { name: "metadataURI_", type: "string" },
      { name: "feeRecipient_", type: "address" },
      { name: "initialQuoteLiquidity", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "token", type: "address" },
      { name: "poolAddr", type: "address" },
    ],
  },
  {
    type: "function",
    name: "launchAndBuy",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name_", type: "string" },
      { name: "symbol_", type: "string" },
      { name: "metadataURI_", type: "string" },
      { name: "feeRecipient_", type: "address" },
      { name: "initialBuyMyrc", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "token", type: "address" },
      { name: "tokensBought", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "launchInstantPool",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name_", type: "string" },
      { name: "symbol_", type: "string" },
      { name: "metadataURI_", type: "string" },
      { name: "feeRecipient_", type: "address" },
      { name: "initialMyrcLiquidity", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "token", type: "address" },
      { name: "poolAddr", type: "address" },
    ],
  },
  {
    type: "function",
    name: "buy",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "myrcIn", type: "uint256" },
      { name: "minTokensOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "tokensOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "buyWithToken",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tokenIn", type: "address" },
      { name: "launchTokenAddr", type: "address" },
      { name: "amountIn", type: "uint256" },
      { name: "minMyrcFromZap", type: "uint256" },
      { name: "minTokensOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "tokensOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "sell",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "tokensIn", type: "uint256" },
      { name: "minMyrcOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "myrcOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "sellToToken",
    stateMutability: "nonpayable",
    inputs: [
      { name: "launchTokenAddr", type: "address" },
      { name: "tokenOut", type: "address" },
      { name: "tokensIn", type: "uint256" },
      { name: "minTokenOut", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
] as const;

const GRADUATED_POOL_ABI = [
  {
    type: "function",
    name: "quoteOut",
    stateMutability: "view",
    inputs: [
      { name: "tokenIn", type: "address" },
      { name: "amountIn", type: "uint256" },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "feeMyrc", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "swap",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tokenIn", type: "address" },
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
  {
    type: "function",
    name: "creatorFeeRecipient",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "getReserves",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "", type: "uint256" },
      { name: "", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "totalShares",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "shares",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "updateCreatorFeeRecipient",
    stateMutability: "nonpayable",
    inputs: [{ name: "newRecipient", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "addLiquidity",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tokenDesired", type: "uint256" },
      { name: "myrcDesired", type: "uint256" },
      { name: "minToken", type: "uint256" },
      { name: "minMyrc", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amtT", type: "uint256" },
      { name: "amtM", type: "uint256" },
      { name: "minted", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "removeLiquidity",
    stateMutability: "nonpayable",
    inputs: [
      { name: "shareAmount", type: "uint256" },
      { name: "minToken", type: "uint256" },
      { name: "minMyrc", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      { name: "amtT", type: "uint256" },
      { name: "amtM", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "creatorFeesMyrc",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimCreatorFees",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "amt", type: "uint256" }],
  },
] as const;

export interface ParsedLaunchMeta {
  description: string;
  website?: string;
  twitter?: string;
  image?: string;
}

export function ipfsToHttp(uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (uri.startsWith("ipfs://")) {
    const gw = (process.env.NEXT_PUBLIC_IPFS_GATEWAY || "https://gateway.pinata.cloud/ipfs/").replace(/\/+$/, "");
    return `${gw}/${uri.slice(7)}`;
  }
  return uri;
}

export function parseLaunchMetadata(raw: string): ParsedLaunchMeta {
  if (!raw) return { description: "" };
  if (raw.startsWith("{")) {
    try {
      const obj = JSON.parse(raw) as {
        d?: string;
        w?: string;
        x?: string;
        i?: string;
        description?: string;
        website?: string;
        external_url?: string;
        twitter?: string;
        image?: string;
      };
      return {
        description: obj.d || obj.description || "",
        website: obj.w || obj.website || obj.external_url,
        twitter: obj.x || obj.twitter,
        image: ipfsToHttp(obj.i || obj.image) || undefined,
      };
    } catch {
      return { description: raw };
    }
  }
  if (raw.startsWith("ipfs://")) {
    return { description: `IPFS Metadata · ${raw.slice(7, 15)}…` };
  }
  return { description: raw };
}

export async function resolveLaunchMetadata(raw: string): Promise<ParsedLaunchMeta> {
  if (!raw || !raw.startsWith("ipfs://")) {
    return parseLaunchMetadata(raw);
  }
  const url = ipfsToHttp(raw);
  if (!url) return parseLaunchMetadata(raw);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return parseLaunchMetadata(raw);
    const obj = (await res.json()) as {
      d?: string;
      w?: string;
      x?: string;
      i?: string;
      description?: string;
      website?: string;
      external_url?: string;
      twitter?: string;
      image?: string;
    };
    return {
      description: obj.d || obj.description || "",
      website: obj.w || obj.website || obj.external_url,
      twitter: obj.x || obj.twitter,
      image: ipfsToHttp(obj.i || obj.image) || undefined,
    };
  } catch {
    return parseLaunchMetadata(raw);
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLaunchFeeMyrc(): Promise<number> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) return 25;
  try {
    const raw = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "launchFeeMyrc",
    });
    return Number(formatUnits(raw, 18));
  } catch {
    return 25;
  }
}

export interface QuoteAssetConfig {
  address: Address;
  symbol: string;
  decimals: number;
  enabled: boolean;
  complianceGated: boolean;
  virtualQuote: number;
  graduationTarget: number;
  maxCreatorBuy: number;
  minInstantLiquidity: number;
  launchFee: number;
  priceUsd: number;
}

export function resolveQuoteMeta(quoteAddr: Address | string): {
  symbol: TokenSymbol;
  decimals: number;
  priceUsd: number;
} {
  const lower = quoteAddr.toLowerCase();
  for (const sym of Object.keys(ONCHAIN_ADDRESSES.tokens) as TokenSymbol[]) {
    const addr = ONCHAIN_ADDRESSES.tokens[sym];
    if (addr && addr.toLowerCase() === lower) {
      return {
        symbol: sym,
        decimals: TEIZA_TOKENS[sym].decimals,
        priceUsd: getLiveTokenPriceUsd(sym),
      };
    }
  }
  return { symbol: "MYRC", decimals: 18, priceUsd: getLiveTokenPriceUsd("MYRC") };
}

export async function fetchSupportedQuoteAssets(): Promise<QuoteAssetConfig[]> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const fallback: QuoteAssetConfig[] = ONCHAIN_ADDRESSES.tokens.MYRC
    ? [
        {
          address: ONCHAIN_ADDRESSES.tokens.MYRC,
          symbol: "MYRC",
          decimals: 18,
          enabled: true,
          complianceGated: false,
          virtualQuote: 15_000,
          graduationTarget: 50_000,
          maxCreatorBuy: 5_000,
          minInstantLiquidity: 5_000,
          launchFee: 25,
          priceUsd: TEIZA_TOKENS.MYRC.priceUsd,
        },
      ]
    : [];
  if (!lp) return fallback;
  try {
    const [addrs, configs] = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "getSupportedQuotes",
    });
    const out: QuoteAssetConfig[] = [];
    for (let i = 0; i < addrs.length; i++) {
      const c = configs[i];
      const meta = resolveQuoteMeta(addrs[i]);
      const d = Number(c.decimals || meta.decimals);
      out.push({
        address: addrs[i],
        symbol: c.symbol || meta.symbol,
        decimals: d,
        enabled: c.enabled,
        complianceGated: c.complianceGated,
        virtualQuote: Number(formatUnits(c.virtualQuote, d)),
        graduationTarget: Number(formatUnits(c.graduationTarget, d)),
        maxCreatorBuy: Number(formatUnits(c.maxCreatorBuy, d)),
        minInstantLiquidity: Number(formatUnits(c.minInstantLiquidity, d)),
        launchFee: Number(formatUnits(c.launchFee, d)),
        priceUsd: meta.priceUsd,
      });
    }
    return out.length > 0 ? out : fallback;
  } catch {
    return fallback;
  }
}

export interface LiveLaunchItem {
  token: Address;
  quoteToken: Address;
  quoteSymbol: string;
  quoteDecimals: number;
  quotePriceUsd: number;
  creator: Address;
  creatorFeeRecipient: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  meta: ParsedLaunchMeta;
  realQuote: number;
  virtualQuote: number;
  graduationTarget: number;
  volumeQuote: number;
  realMyrc: number;
  tokensRemaining: number;
  volumeMyrc: number;
  graduated: boolean;
  v3Instant: boolean;
  complianceGated: boolean;
  graduatedPool: Address;
  createdAt: number;
  progressPct: number;
  activeBuyFeeBps: number;
  poolCreatorFeesMyrc: number;
  poolCreatorFeesQuote: number;
}

interface RawLaunchStruct {
  token: Address;
  quoteToken: Address;
  creator: Address;
  creatorFeeRecipient: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  realQuote: bigint;
  virtualQuote: bigint;
  graduationTarget: bigint;
  tokensRemaining: bigint;
  volumeQuote: bigint;
  graduated: boolean;
  v3Instant: boolean;
  complianceGated: boolean;
  graduatedPool: Address;
  createdAt: bigint;
}

async function hydrateLaunchStruct(lp: Address, r: RawLaunchStruct): Promise<LiveLaunchItem> {
  const qMeta = resolveQuoteMeta(r.quoteToken);
  const qDec = qMeta.decimals;
  const qPrice = qMeta.priceUsd;
  const myrcUsd = TEIZA_TOKENS.MYRC.priceUsd || 0.2252;
  const realQuote = Number(formatUnits(r.realQuote, qDec));
  const virtualQuote = Number(formatUnits(r.virtualQuote, qDec));
  const graduationTarget = Number(formatUnits(r.graduationTarget, qDec));
  const volumeQuote = Number(formatUnits(r.volumeQuote, qDec));
  const realMyrcEq = (realQuote * qPrice) / myrcUsd;
  const volumeMyrcEq = (volumeQuote * qPrice) / myrcUsd;

  let activeBuyFeeBps = 100;
  let poolCreatorFeesQuote = 0;
  let creatorFeeRecipient = r.creatorFeeRecipient;
  const metaPromise = resolveLaunchMetadata(r.metadataURI);

  if (!r.graduated) {
    try {
      const fee = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "currentBuyFeeBps",
        args: [r.token],
      });
      activeBuyFeeBps = Number(fee);
    } catch {}
  } else if (r.graduatedPool && r.graduatedPool !== ZERO_ADDR) {
    const [cfRes, recRes] = await Promise.allSettled([
      publicClient.readContract({
        address: r.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "creatorFeesMyrc",
      }),
      publicClient.readContract({
        address: r.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "creatorFeeRecipient",
      }),
    ]);
    if (cfRes.status === "fulfilled") {
      poolCreatorFeesQuote = Number(formatUnits(cfRes.value, qDec));
    }
    if (recRes.status === "fulfilled" && recRes.value !== ZERO_ADDR) {
      creatorFeeRecipient = recRes.value;
    }
  }
  const meta = await metaPromise;

  return {
    token: r.token,
    quoteToken: r.quoteToken,
    quoteSymbol: qMeta.symbol,
    quoteDecimals: qDec,
    quotePriceUsd: qPrice,
    creator: r.creator,
    creatorFeeRecipient,
    name: r.name,
    symbol: r.symbol,
    metadataURI: r.metadataURI,
    meta,
    realQuote,
    virtualQuote: virtualQuote > 0 ? virtualQuote : 15_000,
    graduationTarget: graduationTarget > 0 ? graduationTarget : 50_000,
    volumeQuote,
    realMyrc: realMyrcEq,
    tokensRemaining: Number(formatUnits(r.tokensRemaining, 18)),
    volumeMyrc: volumeMyrcEq,
    graduated: r.graduated,
    v3Instant: r.v3Instant,
    complianceGated: r.complianceGated,
    graduatedPool: r.graduatedPool,
    createdAt: Number(r.createdAt),
    progressPct: r.graduated
      ? 100
      : graduationTarget > 0
        ? Math.min(100, (realQuote / graduationTarget) * 100)
        : 0,
    activeBuyFeeBps,
    poolCreatorFeesMyrc: (poolCreatorFeesQuote * qPrice) / myrcUsd,
    poolCreatorFeesQuote,
  };
}

export async function fetchSingleLaunch(tokenAddr: string): Promise<LiveLaunchItem | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || !isAddress(tokenAddr)) return null;
  try {
    const r = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "getLaunch",
      args: [tokenAddr as Address],
    });
    if (!r || r.token === ZERO_ADDR) return null;
    return hydrateLaunchStruct(lp, r);
  } catch {
    return null;
  }
}

export async function fetchLiveLaunches(): Promise<LiveLaunchItem[]> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) return [];
  const PAGE_SIZE = 50n;
  const MAX_PAGES = 10;
  try {
    let total = 0n;
    try {
      total = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "launchCount",
      });
    } catch {
      total = PAGE_SIZE;
    }
    if (total === 0n) return [];

    const allRaw: Parameters<typeof hydrateLaunchStruct>[1][] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const offset = BigInt(page) * PAGE_SIZE;
      if (offset >= total) break;
      const chunk = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "getLaunches",
        args: [offset, PAGE_SIZE],
      });
      if (!chunk || chunk.length === 0) break;
      allRaw.push(...chunk);
      if (BigInt(chunk.length) < PAGE_SIZE) break;
    }
    return Promise.all(allRaw.map((r) => hydrateLaunchStruct(lp, r)));
  } catch {
    return [];
  }
}

export async function fetchCreatorClaimable(account: string): Promise<number> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || !isAddress(account)) return 0;
  try {
    const raw = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "claimableCreatorFees",
      args: [account as Address],
    });
    return Number(formatUnits(raw, 18));
  } catch {
    return 0;
  }
}

export async function fetchCreatorClaimableForToken(
  account: string,
  quoteToken: Address,
  quoteDecimals: number
): Promise<number> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || !isAddress(account) || !isAddress(quoteToken)) return 0;
  try {
    const raw = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "claimableCreatorFeesByToken",
      args: [account as Address, quoteToken],
    });
    return Number(formatUnits(raw, quoteDecimals));
  } catch {
    return 0;
  }
}

export async function fetchLaunchBalance(tokenAddr: Address, account: string): Promise<number> {
  if (!isAddress(account)) return 0;
  try {
    const bal = await publicClient.readContract({
      address: tokenAddr,
      abi: ERC20_ABI,
      functionName: "balanceOf",
      args: [account as Address],
    });
    return Number(formatUnits(bal, 18));
  } catch {
    return 0;
  }
}

export async function quoteLaunchBuy(item: LiveLaunchItem, quoteIn: number): Promise<number | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || !item.quoteToken || quoteIn <= 0) return null;
  try {
    const inWei = parseAmountFloor(quoteIn, item.quoteDecimals);
    if (inWei === 0n) return null;
    if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
      const [out] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [item.quoteToken, inWei],
      });
      return Number(formatUnits(out, 18));
    }
    const [out] = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "quoteBuy",
      args: [item.token, inWei],
    });
    return Number(formatUnits(out, 18));
  } catch {
    return null;
  }
}

export async function quoteLaunchSell(item: LiveLaunchItem, tokensIn: number): Promise<number | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || tokensIn <= 0) return null;
  try {
    const inWei = parseAmountFloor(tokensIn, 18);
    if (inWei === 0n) return null;
    if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
      const [out] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [item.token, inWei],
      });
      return Number(formatUnits(out, item.quoteDecimals));
    }
    const [out] = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "quoteSell",
      args: [item.token, inWei],
    });
    return Number(formatUnits(out, item.quoteDecimals));
  } catch {
    return null;
  }
}

export async function executeLaunchCreateV2(
  provider: unknown,
  account: string,
  name: string,
  symbol: string,
  metadataURI: string,
  feeRecipient: string,
  initialBuyQuote: number,
  quoteConfig?: QuoteAssetConfig
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const qAddr = quoteConfig?.address ?? ONCHAIN_ADDRESSES.tokens.MYRC;
  const qDec = quoteConfig?.decimals ?? 18;
  const feeNum = quoteConfig?.launchFee ?? 25;
  if (!lp || !qAddr) throw new Error("SwiezLaunchpad not configured.");
  const rec = isAddress(feeRecipient) ? (feeRecipient as Address) : (account as Address);
  const initWei = initialBuyQuote > 0 ? parseAmountFloor(initialBuyQuote, qDec) : 0n;
  const feeWei = parseUnits(feeNum.toFixed(Math.min(qDec, 6)), qDec);
  const totalApprove = initWei + feeWei;
  if (totalApprove > 0n) {
    await ensureAllowance(provider, account as Address, qAddr, lp, totalApprove);
  }
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "launchAndBuyWithQuote",
    args: [qAddr, name, symbol, metadataURI, rec, initWei, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeLaunchInstantV3(
  provider: unknown,
  account: string,
  name: string,
  symbol: string,
  metadataURI: string,
  feeRecipient: string,
  initialQuoteLiquidity: number,
  quoteConfig?: QuoteAssetConfig
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const qAddr = quoteConfig?.address ?? ONCHAIN_ADDRESSES.tokens.MYRC;
  const qDec = quoteConfig?.decimals ?? 18;
  const feeNum = quoteConfig?.launchFee ?? 25;
  if (!lp || !qAddr) throw new Error("SwiezLaunchpad not configured.");
  const rec = isAddress(feeRecipient) ? (feeRecipient as Address) : (account as Address);
  const liqWei = parseAmountFloor(initialQuoteLiquidity, qDec);
  const feeWei = parseUnits(feeNum.toFixed(Math.min(qDec, 6)), qDec);
  await ensureAllowance(provider, account as Address, qAddr, lp, liqWei + feeWei);
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "launchInstantPoolWithQuote",
    args: [qAddr, name, symbol, metadataURI, rec, liqWei, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeLaunchBuy(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  quoteIn: number,
  slippageBps = 100
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp || !item.quoteToken) throw new Error("SwiezLaunchpad not configured.");
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const inWei = parseAmountFloor(quoteIn, item.quoteDecimals);
  if (inWei === 0n) throw new Error("Amount too small.");
  const walletClient = getWalletClient(provider);

  if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
    const [quoted] = await publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "quoteOut",
      args: [item.quoteToken, inWei],
    });
    const minOut = (quoted * keepBps) / 10_000n;
    await ensureAllowance(provider, account as Address, item.quoteToken, item.graduatedPool, inWei);
    const hash = await walletClient.writeContract({
      account: account as Address,
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "swap",
      args: [item.quoteToken, inWei, minOut, account as Address, defaultDeadline()],
    });
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  }

  const [quoted] = await publicClient.readContract({
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "quoteBuy",
    args: [item.token, inWei],
  });
  const minOut = (quoted * keepBps) / 10_000n;
  await ensureAllowance(provider, account as Address, item.quoteToken, lp, inWei);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "buy",
    args: [item.token, inWei, minOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

function buildZapPathAddrs(fromAddr: Address, toAddr: Address): Address[] {
  const myrc = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!myrc) return [fromAddr, toAddr];
  if (fromAddr.toLowerCase() === myrc.toLowerCase() || toAddr.toLowerCase() === myrc.toLowerCase()) {
    return [fromAddr, toAddr];
  }
  return [fromAddr, myrc, toAddr];
}

export async function quoteLaunchBuyWithZap(
  item: LiveLaunchItem,
  zapSymbol: TokenSymbol,
  zapIn: number
): Promise<{ tokensOut: number; tokensOutWei: bigint; quoteOutWei: bigint } | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const router = ONCHAIN_ADDRESSES.router;
  const zapAddr = ONCHAIN_ADDRESSES.tokens[zapSymbol];
  if (!lp || !router || !zapAddr || zapIn <= 0) return null;
  if (zapAddr.toLowerCase() === item.quoteToken.toLowerCase()) return null;
  try {
    const zapDec = TEIZA_TOKENS[zapSymbol].decimals;
    const inWei = parseAmountFloor(zapIn, zapDec);
    if (inWei === 0n) return null;
    const path = buildZapPathAddrs(zapAddr, item.quoteToken);
    const [quoteOutWei] = await publicClient.readContract({
      address: router,
      abi: ROUTER_ABI,
      functionName: "quoteExactIn",
      args: [path, inWei],
    });
    if (quoteOutWei === 0n) return null;
    let tokensOutWei: bigint;
    if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
      [tokensOutWei] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [item.quoteToken, quoteOutWei],
      });
    } else {
      [tokensOutWei] = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "quoteBuy",
        args: [item.token, quoteOutWei],
      });
    }
    return { tokensOut: Number(formatUnits(tokensOutWei, 18)), tokensOutWei, quoteOutWei };
  } catch {
    return null;
  }
}

export async function executeLaunchBuyWithZap(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  zapSymbol: TokenSymbol,
  zapIn: number,
  slippageBps = 300
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const zapAddr = ONCHAIN_ADDRESSES.tokens[zapSymbol];
  if (!lp || !zapAddr) throw new Error("Launchpad or zap token not configured.");
  const q = await quoteLaunchBuyWithZap(item, zapSymbol, zapIn);
  if (!q || q.tokensOutWei === 0n) {
    throw new Error(`Unable to quote ${zapSymbol} → ${item.quoteSymbol} → ${item.symbol}.`);
  }
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minQuoteFromZap = (q.quoteOutWei * keepBps) / 10_000n;
  const minTokensOut = (q.tokensOutWei * keepBps) / 10_000n;
  const inWei = parseAmountFloor(zapIn, TEIZA_TOKENS[zapSymbol].decimals);
  if (inWei === 0n || minQuoteFromZap === 0n || minTokensOut === 0n) {
    throw new Error("Trade size too small after fees.");
  }
  await ensureAllowance(provider, account as Address, zapAddr, lp, inWei);
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "buyWithToken",
    args: [zapAddr, item.token, inWei, minQuoteFromZap, minTokensOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function quoteLaunchSellToZap(
  item: LiveLaunchItem,
  outSymbol: TokenSymbol,
  tokensIn: number
): Promise<{ outAmount: number; outWei: bigint } | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const router = ONCHAIN_ADDRESSES.router;
  const outAddr = ONCHAIN_ADDRESSES.tokens[outSymbol];
  if (!lp || !router || !outAddr || tokensIn <= 0) return null;
  if (outAddr.toLowerCase() === item.quoteToken.toLowerCase()) return null;
  try {
    const inWei = parseAmountFloor(tokensIn, 18);
    if (inWei === 0n) return null;
    let quoteOutWei: bigint;
    if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
      [quoteOutWei] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [item.token, inWei],
      });
    } else {
      [quoteOutWei] = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "quoteSell",
        args: [item.token, inWei],
      });
    }
    if (quoteOutWei === 0n) return null;
    const path = buildZapPathAddrs(item.quoteToken, outAddr);
    const [outWei] = await publicClient.readContract({
      address: router,
      abi: ROUTER_ABI,
      functionName: "quoteExactIn",
      args: [path, quoteOutWei],
    });
    return { outAmount: Number(formatUnits(outWei, TEIZA_TOKENS[outSymbol].decimals)), outWei };
  } catch {
    return null;
  }
}

export async function executeLaunchSellToZap(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  outSymbol: TokenSymbol,
  tokensIn: number,
  slippageBps = 300
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const outAddr = ONCHAIN_ADDRESSES.tokens[outSymbol];
  if (!lp || !outAddr) throw new Error("Launchpad or target token not configured.");
  const q = await quoteLaunchSellToZap(item, outSymbol, tokensIn);
  if (!q || q.outWei === 0n) {
    throw new Error(`Unable to quote ${item.symbol} → ${item.quoteSymbol} → ${outSymbol}.`);
  }
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minOut = (q.outWei * keepBps) / 10_000n;
  const inWei = parseAmountFloor(tokensIn, 18);
  if (inWei === 0n || minOut === 0n) throw new Error("Trade size too small after fees.");
  await ensureAllowance(provider, account as Address, item.token, lp, inWei);
  const wtttBefore = outSymbol === "TTT" ? await readWtttBalance(account as Address) : 0n;
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "sellToToken",
    args: [item.token, outAddr, inWei, minOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  if (outSymbol === "TTT") {
    await unwrapWtttDelta(provider, account as Address, wtttBefore);
  }
  return hash;
}

export async function quoteLaunchBuyWithUsdc(
  item: LiveLaunchItem,
  usdcIn: number
): Promise<{ tokensOut: number; tokensOutWei: bigint; myrcOutWei: bigint; estimatedMyrc: number } | null> {
  const q = await quoteLaunchBuyWithZap(item, "USDC", usdcIn);
  if (!q) return null;
  return {
    tokensOut: q.tokensOut,
    tokensOutWei: q.tokensOutWei,
    myrcOutWei: q.quoteOutWei,
    estimatedMyrc: Number(formatUnits(q.quoteOutWei, item.quoteDecimals)),
  };
}

export async function executeLaunchBuyWithUsdc(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  usdcIn: number,
  slippageBps = 300
): Promise<string> {
  return executeLaunchBuyWithZap(provider, account, item, "USDC", usdcIn, slippageBps);
}

export async function quoteLaunchSellToUsdc(
  item: LiveLaunchItem,
  tokensIn: number
): Promise<{ usdcOut: number; usdcOutWei: bigint } | null> {
  const q = await quoteLaunchSellToZap(item, "USDC", tokensIn);
  if (!q) return null;
  return { usdcOut: q.outAmount, usdcOutWei: q.outWei };
}

export async function executeLaunchSellToUsdc(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  tokensIn: number,
  slippageBps = 300
): Promise<string> {
  return executeLaunchSellToZap(provider, account, item, "USDC", tokensIn, slippageBps);
}

export async function executeLaunchSell(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  tokensIn: number,
  slippageBps = 100
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("SwiezLaunchpad not configured.");
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const inWei = parseAmountFloor(tokensIn, 18);
  if (inWei === 0n) throw new Error("Trade size too small.");
  const walletClient = getWalletClient(provider);

  const isWtttQuote = Boolean(
    ONCHAIN_ADDRESSES.wttt && item.quoteToken.toLowerCase() === ONCHAIN_ADDRESSES.wttt.toLowerCase()
  );
  const wtttBefore = isWtttQuote ? await readWtttBalance(account as Address) : 0n;

  if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
    const [quoted] = await publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "quoteOut",
      args: [item.token, inWei],
    });
    const minOut = (quoted * keepBps) / 10_000n;
    await ensureAllowance(provider, account as Address, item.token, item.graduatedPool, inWei);
    const hash = await walletClient.writeContract({
      account: account as Address,
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "swap",
      args: [item.token, inWei, minOut, account as Address, defaultDeadline()],
    });
    await publicClient.waitForTransactionReceipt({ hash });
    if (isWtttQuote) {
      await unwrapWtttDelta(provider, account as Address, wtttBefore);
    }
    return hash;
  }

  const [quoted] = await publicClient.readContract({
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "quoteSell",
    args: [item.token, inWei],
  });
  const minOut = (quoted * keepBps) / 10_000n;
  await ensureAllowance(provider, account as Address, item.token, lp, inWei);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "sell",
    args: [item.token, inWei, minOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  if (isWtttQuote) {
    await unwrapWtttDelta(provider, account as Address, wtttBefore);
  }
  return hash;
}

export async function executeClaimCurveCreatorFees(
  provider: unknown,
  account: string
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("SwiezLaunchpad not configured.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "claimCreatorFees",
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeClaimCreatorFeesFor(
  provider: unknown,
  account: string,
  quoteToken: Address
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("SwiezLaunchpad not configured.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "claimCreatorFeesFor",
    args: [quoteToken],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeClaimPoolCreatorFees(
  provider: unknown,
  account: string,
  poolAddr: Address
): Promise<string> {
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: poolAddr,
    abi: GRADUATED_POOL_ABI,
    functionName: "claimCreatorFees",
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeUpdateCreatorFeeRecipient(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  newRecipient: Address
): Promise<string> {
  const walletClient = getWalletClient(provider);
  if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
    const hash = await walletClient.writeContract({
      account: account as Address,
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "updateCreatorFeeRecipient",
      args: [newRecipient],
    });
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  }
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("SwiezLaunchpad not configured.");
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "updateCreatorFeeRecipient",
    args: [item.token, newRecipient],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export interface GraduatedPoolLpState {
  reserveToken: number;
  reserveMyrc: number;
  totalShares: bigint;
  userShares: bigint;
  userSharePct: number;
  userTokenAmount: number;
  userMyrcAmount: number;
}

export async function fetchGraduatedPoolLpState(
  poolAddr: Address,
  account?: string,
  quoteDecimals = 18
): Promise<GraduatedPoolLpState | null> {
  if (!poolAddr || poolAddr === ZERO_ADDR) return null;
  try {
    const [reserves, totalShares] = await Promise.all([
      publicClient.readContract({ address: poolAddr, abi: GRADUATED_POOL_ABI, functionName: "getReserves" }),
      publicClient.readContract({ address: poolAddr, abi: GRADUATED_POOL_ABI, functionName: "totalShares" }),
    ]);
    let userShares = 0n;
    if (account && isAddress(account)) {
      userShares = await publicClient.readContract({
        address: poolAddr,
        abi: GRADUATED_POOL_ABI,
        functionName: "shares",
        args: [account as Address],
      });
    }
    const resToken = Number(formatUnits(reserves[0], 18));
    const resMyrc = Number(formatUnits(reserves[1], quoteDecimals));
    const userSharePct = totalShares > 0n ? (Number(userShares) / Number(totalShares)) * 100 : 0;
    const userTokenAmount = totalShares > 0n ? Number(formatUnits((userShares * reserves[0]) / totalShares, 18)) : 0;
    const userMyrcAmount = totalShares > 0n ? Number(formatUnits((userShares * reserves[1]) / totalShares, quoteDecimals)) : 0;
    return {
      reserveToken: resToken,
      reserveMyrc: resMyrc,
      totalShares,
      userShares,
      userSharePct,
      userTokenAmount,
      userMyrcAmount,
    };
  } catch {
    return null;
  }
}

export async function executeGradPoolAddLiquidity(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  quoteAmount: number,
  slippageBps = 200
): Promise<string> {
  const qAddr = item.quoteToken;
  const qDec = item.quoteDecimals;
  if (!qAddr || !item.graduated || item.graduatedPool === ZERO_ADDR) {
    throw new Error("Graduated pool not available.");
  }
  const [resToken, resQuote] = await publicClient.readContract({
    address: item.graduatedPool,
    abi: GRADUATED_POOL_ABI,
    functionName: "getReserves",
  });
  if (resToken === 0n || resQuote === 0n) throw new Error("Pool reserves are empty.");

  const quoteWei = parseAmountFloor(quoteAmount, qDec);
  if (quoteWei === 0n) throw new Error(`${item.quoteSymbol} amount too small.`);

  const tokenDesiredWei = (quoteWei * resToken) / resQuote + 1n;
  const tokenApproveWei = (tokenDesiredWei * 1005n) / 1000n;
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minToken = (tokenDesiredWei * keepBps) / 10_000n;
  const minQuote = (quoteWei * keepBps) / 10_000n;

  await ensureAllowance(provider, account as Address, qAddr, item.graduatedPool, quoteWei);
  await ensureAllowance(provider, account as Address, item.token, item.graduatedPool, tokenApproveWei);

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: item.graduatedPool,
    abi: GRADUATED_POOL_ABI,
    functionName: "addLiquidity",
    args: [tokenApproveWei, quoteWei, minToken, minQuote, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeGradPoolRemoveLiquidity(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  sharePct: number,
  slippageBps = 200
): Promise<string> {
  if (!item.graduated || item.graduatedPool === ZERO_ADDR) {
    throw new Error("Graduated pool not available.");
  }
  const [userShares, totalShares, reserves] = await Promise.all([
    publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "shares",
      args: [account as Address],
    }),
    publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "totalShares",
    }),
    publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "getReserves",
    }),
  ]);
  if (userShares === 0n || totalShares === 0n) throw new Error("No community LP shares to remove.");

  const clampedPct = Math.max(1, Math.min(100, sharePct));
  const shareAmount =
    clampedPct >= 100
      ? userShares
      : (userShares * BigInt(Math.round(clampedPct * 100))) / 10_000n;
  if (shareAmount === 0n) throw new Error("Share amount too small.");

  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minToken = (((shareAmount * reserves[0]) / totalShares) * keepBps) / 10_000n;
  const minMyrc = (((shareAmount * reserves[1]) / totalShares) * keepBps) / 10_000n;

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: item.graduatedPool,
    abi: GRADUATED_POOL_ABI,
    functionName: "removeLiquidity",
    args: [shareAmount, minToken, minMyrc, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export interface BuybackSnapshot {
  totalTokensBurned: number;
  totalMyrcSpent: number;
  lastBuybackAt: number;
  minInterval: number;
  maxMyrcPerBuyback: number;
  myrcBalanceInBuyback: number;
  pendingDistributeMyrc: number;
  treasurySplitBps: number;
  buybackSplitBps: number;
  prizeSplitBps: number;
  totalBuybackFundedMyrc: number;
  weeklyPrizeMyrc: number;
  totalTreasuryMyrc: number;
}

export async function fetchBuybackMetrics(): Promise<BuybackSnapshot | null> {
  const bb = ONCHAIN_ADDRESSES.buyback;
  const tp = ONCHAIN_ADDRESSES.treasuryPrize;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!bb || !tp || !myrcAddr) return null;

  try {
    const [
      burnedRaw,
      spentRaw,
      lastRaw,
      intervalRaw,
      maxRaw,
      bbMyrcBalRaw,
      tpMyrcBalRaw,
      tSplitRaw,
      bSplitRaw,
      bbFundedRaw,
      prizeRaw,
      treasuryRevRaw,
    ] = await Promise.all([
      publicClient.readContract({ address: bb, abi: BUYBACK_ABI, functionName: "totalTokensBurned" }),
      publicClient.readContract({ address: bb, abi: BUYBACK_ABI, functionName: "totalMyrcSpent" }),
      publicClient.readContract({ address: bb, abi: BUYBACK_ABI, functionName: "lastBuybackAt" }),
      publicClient.readContract({ address: bb, abi: BUYBACK_ABI, functionName: "minInterval" }),
      publicClient.readContract({ address: bb, abi: BUYBACK_ABI, functionName: "maxMyrcPerBuyback" }),
      publicClient.readContract({ address: myrcAddr, abi: ERC20_ABI, functionName: "balanceOf", args: [bb] }),
      publicClient.readContract({ address: myrcAddr, abi: ERC20_ABI, functionName: "balanceOf", args: [tp] }),
      publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "treasurySplitBps" }),
      publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "buybackSplitBps" }),
      publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "totalBuybackFunded", args: [myrcAddr] }),
      publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "weeklyPrizeBalance", args: [myrcAddr] }),
      publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "totalTreasuryRevenue", args: [myrcAddr] }),
    ]);

    const tSplit = Number(tSplitRaw);
    const bSplit = Number(bSplitRaw);
    const pendingRaw = tpMyrcBalRaw > prizeRaw ? tpMyrcBalRaw - prizeRaw : 0n;

    return {
      totalTokensBurned: Number(formatUnits(burnedRaw, 18)),
      totalMyrcSpent: Number(formatUnits(spentRaw, 18)),
      lastBuybackAt: Number(lastRaw),
      minInterval: Number(intervalRaw),
      maxMyrcPerBuyback: Number(formatUnits(maxRaw, 18)),
      myrcBalanceInBuyback: Number(formatUnits(bbMyrcBalRaw, 18)),
      pendingDistributeMyrc: Number(formatUnits(pendingRaw, 18)),
      treasurySplitBps: tSplit,
      buybackSplitBps: bSplit,
      prizeSplitBps: Math.max(0, 10_000 - tSplit - bSplit),
      totalBuybackFundedMyrc: Number(formatUnits(bbFundedRaw, 18)),
      weeklyPrizeMyrc: Number(formatUnits(prizeRaw, 18)),
      totalTreasuryMyrc: Number(formatUnits(treasuryRevRaw, 18)),
    };
  } catch {
    return null;
  }
}

export async function executeDistributeMyrc(
  provider: unknown,
  account: string
): Promise<string> {
  const tp = ONCHAIN_ADDRESSES.treasuryPrize;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!tp || !myrcAddr) throw new Error("SwiezTreasuryAndPrize not configured.");
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: tp,
    abi: TREASURY_ABI,
    functionName: "distribute",
    args: [myrcAddr],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeOnChainBuyback(
  provider: unknown,
  account: string,
  myrcAmount: number
): Promise<string> {
  const bb = ONCHAIN_ADDRESSES.buyback;
  const router = ONCHAIN_ADDRESSES.router;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  const tttAddr = ONCHAIN_ADDRESSES.tokens.TTT;
  if (!bb || !router || !myrcAddr || !tttAddr) {
    throw new Error("SwiezBuyback not configured.");
  }
  const myrcWei = parseAmountFloor(myrcAmount, 18);
  if (myrcWei === 0n) throw new Error("Buyback amount too small.");
  const [quoted] = await publicClient.readContract({
    address: router,
    abi: ROUTER_ABI,
    functionName: "quoteExactIn",
    args: [[myrcAddr, tttAddr], myrcWei],
  });
  const minTokensOut = (quoted * 97n) / 100n;
  if (minTokensOut === 0n) throw new Error("Buyback quote too small.");

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: bb,
    abi: BUYBACK_ABI,
    functionName: "executeBuyback",
    args: [myrcWei, minTokensOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
