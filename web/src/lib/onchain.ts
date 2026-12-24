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
    TEIZA: envAddr(process.env.NEXT_PUBLIC_ADDR_TEIZA),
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
  pools: {
    "myrc-usdc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_MYRC_USDC),
    "myrc-usdt": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_MYRC_USDT),
    "teiza-myrc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TEIZA_MYRC),
    "teiza-usdc": envAddr(process.env.NEXT_PUBLIC_ADDR_POOL_TEIZA_USDC),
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

const FAUCET_ABI = [
  {
    type: "function",
    name: "claimAll",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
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
    name: "checkIn",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
] as const;

export interface OnChainSnapshot {
  balances: Partial<Record<TokenSymbol, number>>;
  lpShares: Record<string, bigint>;
  vaultBalances: Record<string, { shares: bigint; amountAsset: number; prizeTickets: number }>;
  pioneer: { streakDays: number; referralsCount: number; points: number } | null;
}

export interface OnChainQuoteResult {
  amountOut: number;
  totalFeeBps: number;
  path: TokenSymbol[];
}

export interface LivePoolMetric {
  tvlUsd: number;
  isStableFX: boolean;
  ampA: number;
  accruedFeesUsd: number;
}

export interface LiveProtocolMetrics {
  pools: Record<string, LivePoolMetric>;
  vaults: Record<string, { totalAssets: number; tvlUsd: number }>;
  totalLiveTvlUsd: number;
  totalAccruedFeesUsd: number;
  treasuryRevenueUsd: number;
  weeklyPrizeFundedUsd: number;
  prizeEpoch: number;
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

/**
 * Fetches live on-chain reserves, StableSwap curve flags, accrued protocol fees,
 * and treasury/prize balances directly from TEIZA NEXA Devnet RPC.
 */
export async function fetchLiveProtocolMetrics(): Promise<LiveProtocolMetrics | null> {
  if (!isOnChainConfigured()) return null;

  const pools: Record<string, LivePoolMetric> = {};
  const vaults: Record<string, { totalAssets: number; tvlUsd: number }> = {};
  let totalLiveTvlUsd = 0;
  let totalAccruedFeesUsd = 0;
  let treasuryRevenueUsd = 0;
  let weeklyPrizeFundedUsd = 0;
  let prizeEpoch = 1;

  await Promise.all([
    ...LIQUIDITY_POOLS.map(async (p) => {
      const addr = ONCHAIN_ADDRESSES.pools[p.id];
      if (!addr) return;
      try {
        const [reserves, feesA, feesB, stableFlag, amp] = await Promise.all([
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "getReserves" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "protocolFeesA" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "protocolFeesB" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "isStableFX" }),
          publicClient.readContract({ address: addr, abi: POOL_ABI, functionName: "ampA" }),
        ]);
        const decA = TEIZA_TOKENS[p.tokenA].decimals;
        const decB = TEIZA_TOKENS[p.tokenB].decimals;
        const priceA = TEIZA_TOKENS[p.tokenA].priceUsd;
        const priceB = TEIZA_TOKENS[p.tokenB].priceUsd;

        const tvlUsd =
          Number(formatUnits(reserves[0], decA)) * priceA +
          Number(formatUnits(reserves[1], decB)) * priceB;
        const accruedFeesUsd =
          Number(formatUnits(feesA, decA)) * priceA +
          Number(formatUnits(feesB, decB)) * priceB;

        pools[p.id] = {
          tvlUsd,
          isStableFX: stableFlag,
          ampA: Number(amp),
          accruedFeesUsd,
        };
        totalLiveTvlUsd += tvlUsd;
        totalAccruedFeesUsd += accruedFeesUsd;
      } catch {
        // ignore single pool read failure
      }
    }),
    ...VAULT_ASSETS.map(async ({ id, asset }) => {
      const addr = ONCHAIN_ADDRESSES.vaults[id];
      if (!addr) return;
      try {
        const rawAssets = await publicClient.readContract({
          address: addr,
          abi: VAULT_ABI,
          functionName: "totalAssets",
        });
        const totalAssets = Number(formatUnits(rawAssets, TEIZA_TOKENS[asset].decimals));
        const tvlUsd = totalAssets * TEIZA_TOKENS[asset].priceUsd;
        vaults[id] = { totalAssets, tvlUsd };
      } catch {
        // ignore single vault read failure
      }
    }),
    (async () => {
      const tp = ONCHAIN_ADDRESSES.treasuryPrize;
      if (!tp) return;
      try {
        const ep = await publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "epoch" });
        prizeEpoch = Number(ep);
        const tokenList = Object.entries(ONCHAIN_ADDRESSES.tokens) as Array<[TokenSymbol, Address | null]>;
        await Promise.all(
          tokenList.map(async ([sym, tAddr]) => {
            if (!tAddr) return;
            const [rev, prize] = await Promise.all([
              publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "totalTreasuryRevenue", args: [tAddr] }),
              publicClient.readContract({ address: tp, abi: TREASURY_ABI, functionName: "weeklyPrizeBalance", args: [tAddr] }),
            ]);
            const dec = TEIZA_TOKENS[sym].decimals;
            const px = TEIZA_TOKENS[sym].priceUsd;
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
  const vaultBalances: Record<string, { shares: bigint; amountAsset: number; prizeTickets: number }> = {};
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
        balances[symbol] = Number(formatUnits(raw, TEIZA_TOKENS[symbol].decimals));
      } catch {
        // ignore
      }
    }),
    ...Object.entries(ONCHAIN_ADDRESSES.pools).map(async ([poolId, addr]) => {
      if (!addr) return;
      try {
        const raw = await publicClient.readContract({
          address: addr,
          abi: POOL_ABI,
          functionName: "shares",
          args: [owner],
        });
        if (raw > 0n) lpShares[poolId] = raw;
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
        const [rawShares, rawTickets] = await Promise.all([
          publicClient.readContract({ address: addr, abi: VAULT_ABI, functionName: "balanceOf", args: [owner] }),
          publicClient.readContract({ address: addr, abi: VAULT_ABI, functionName: "prizeTicketsOf", args: [owner] }),
        ]);
        if (rawShares > 0n) {
          vaultBalances[vaultId] = {
            shares: rawShares,
            amountAsset: Number(formatUnits(rawShares, decimals)),
            prizeTickets: Number(formatUnits(rawTickets, decimals)),
          };
        }
      } catch {
        // ignore
      }
    }),
    (async () => {
      if (!ONCHAIN_ADDRESSES.pioneer) return;
      try {
        const profile = await publicClient.readContract({
          address: ONCHAIN_ADDRESSES.pioneer,
          abi: PIONEER_ABI,
          functionName: "profiles",
          args: [owner],
        });
        pioneer = {
          streakDays: Number(profile[0]),
          referralsCount: Number(profile[2]),
          points: Number(profile[3]),
        };
      } catch {
        // ignore
      }
    })(),
  ]);

  return { balances, lpShares, vaultBalances, pioneer };
}

function getWalletClient(provider: unknown) {
  return createWalletClient({
    chain: teizaDevnetChain,
    transport: custom(provider as EIP1193Provider),
  });
}

async function ensureAllowance(
  provider: unknown,
  account: Address,
  token: Address,
  spender: Address,
  requiredAmount: bigint
): Promise<void> {
  const current = await publicClient.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [account, spender],
  });
  if (current >= requiredAmount) return;

  const walletClient = getWalletClient(provider);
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
  if (!faucet) throw new Error("ProcureXFaucet not configured.");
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
  if (!router) throw new Error("ProcureXRouter not configured.");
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

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: router,
    abi: ROUTER_ABI,
    functionName: "swapExactIn",
    args: [addrPath, amountInWei, minOutWei, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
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
  const amtAWei = parseUnits(amountA.toFixed(Math.min(decA, 6)), decA);
  const amtBWei = parseUnits(amountB.toFixed(Math.min(decB, 6)), decB);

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

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: poolAddr,
    abi: POOL_ABI,
    functionName: "removeLiquidity",
    args: [shareAmount, minA, minB, account as Address, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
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
  const amountWei = parseUnits(amountAsset.toFixed(Math.min(decimals, 6)), decimals);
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
  const sharesWei = parseUnits(amountAsset.toFixed(Math.min(decimals, 6)), decimals);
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
  if (!pioneerAddr) throw new Error("ProcureXPioneer contract not configured.");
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
    name: "getLaunch",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "token", type: "address" },
          { name: "creator", type: "address" },
          { name: "creatorFeeRecipient", type: "address" },
          { name: "name", type: "string" },
          { name: "symbol", type: "string" },
          { name: "metadataURI", type: "string" },
          { name: "realMyrc", type: "uint256" },
          { name: "tokensRemaining", type: "uint256" },
          { name: "volumeMyrc", type: "uint256" },
          { name: "graduated", type: "bool" },
          { name: "v3Instant", type: "bool" },
          { name: "graduatedPool", type: "address" },
          { name: "createdAt", type: "uint64" },
        ],
      },
    ],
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
          { name: "creator", type: "address" },
          { name: "creatorFeeRecipient", type: "address" },
          { name: "name", type: "string" },
          { name: "symbol", type: "string" },
          { name: "metadataURI", type: "string" },
          { name: "realMyrc", type: "uint256" },
          { name: "tokensRemaining", type: "uint256" },
          { name: "volumeMyrc", type: "uint256" },
          { name: "graduated", type: "bool" },
          { name: "v3Instant", type: "bool" },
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
    name: "claimCreatorFees",
    stateMutability: "nonpayable",
    inputs: [],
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

export interface LiveLaunchItem {
  token: Address;
  creator: Address;
  creatorFeeRecipient: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  meta: ParsedLaunchMeta;
  realMyrc: number;
  tokensRemaining: number;
  volumeMyrc: number;
  graduated: boolean;
  v3Instant: boolean;
  graduatedPool: Address;
  createdAt: number;
  progressPct: number;
  activeBuyFeeBps: number;
  poolCreatorFeesMyrc: number;
}

interface RawLaunchStruct {
  token: Address;
  creator: Address;
  creatorFeeRecipient: Address;
  name: string;
  symbol: string;
  metadataURI: string;
  realMyrc: bigint;
  tokensRemaining: bigint;
  volumeMyrc: bigint;
  graduated: boolean;
  v3Instant: boolean;
  graduatedPool: Address;
  createdAt: bigint;
}

async function hydrateLaunchStruct(lp: Address, r: RawLaunchStruct): Promise<LiveLaunchItem> {
  const realMyrc = Number(formatUnits(r.realMyrc, 18));
  let activeBuyFeeBps = 100;
  let poolCreatorFeesMyrc = 0;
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
      poolCreatorFeesMyrc = Number(formatUnits(cfRes.value, 18));
    }
    if (recRes.status === "fulfilled" && recRes.value !== ZERO_ADDR) {
      creatorFeeRecipient = recRes.value;
    }
  }
  const meta = await metaPromise;

  return {
    token: r.token,
    creator: r.creator,
    creatorFeeRecipient,
    name: r.name,
    symbol: r.symbol,
    metadataURI: r.metadataURI,
    meta,
    realMyrc,
    tokensRemaining: Number(formatUnits(r.tokensRemaining, 18)),
    volumeMyrc: Number(formatUnits(r.volumeMyrc, 18)),
    graduated: r.graduated,
    v3Instant: r.v3Instant,
    graduatedPool: r.graduatedPool,
    createdAt: Number(r.createdAt),
    progressPct: r.graduated ? 100 : Math.min(100, (realMyrc / 50_000) * 100),
    activeBuyFeeBps,
    poolCreatorFeesMyrc,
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
  try {
    const raw = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "getLaunches",
      args: [0n, 50n],
    });
    return Promise.all(raw.map((r) => hydrateLaunchStruct(lp, r)));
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

export async function quoteLaunchBuy(item: LiveLaunchItem, myrcIn: number): Promise<number | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !myrcAddr || myrcIn <= 0) return null;
  try {
    const inWei = parseAmountFloor(myrcIn, 18);
    if (inWei === 0n) return null;
    if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
      const [out] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [myrcAddr, inWei],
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
      return Number(formatUnits(out, 18));
    }
    const [out] = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "quoteSell",
      args: [item.token, inWei],
    });
    return Number(formatUnits(out, 18));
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
  initialBuyMyrc: number
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !myrcAddr) throw new Error("ProcureXLaunchpad not configured.");
  const rec = isAddress(feeRecipient) ? (feeRecipient as Address) : (account as Address);
  const initWei = initialBuyMyrc > 0 ? parseUnits(initialBuyMyrc.toFixed(4), 18) : 0n;
  let feeWei = 0n;
  try {
    feeWei = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "launchFeeMyrc",
    });
  } catch {
    feeWei = parseUnits("25", 18);
  }
  const totalApprove = initWei + feeWei;
  if (totalApprove > 0n) {
    await ensureAllowance(provider, account as Address, myrcAddr, lp, totalApprove);
  }
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "launchAndBuy",
    args: [name, symbol, metadataURI, rec, initWei, defaultDeadline()],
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
  initialMyrcLiquidity: number
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !myrcAddr) throw new Error("ProcureXLaunchpad not configured.");
  const rec = isAddress(feeRecipient) ? (feeRecipient as Address) : (account as Address);
  const liqWei = parseUnits(initialMyrcLiquidity.toFixed(4), 18);
  let feeWei = 0n;
  try {
    feeWei = await publicClient.readContract({
      address: lp,
      abi: LAUNCHPAD_ABI,
      functionName: "launchFeeMyrc",
    });
  } catch {
    feeWei = parseUnits("25", 18);
  }
  await ensureAllowance(provider, account as Address, myrcAddr, lp, liqWei + feeWei);
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "launchInstantPool",
    args: [name, symbol, metadataURI, rec, liqWei, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeLaunchBuy(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  myrcIn: number,
  slippageBps = 100
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !myrcAddr) throw new Error("ProcureXLaunchpad not configured.");
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const inWei = parseAmountFloor(myrcIn, 18);
  if (inWei === 0n) throw new Error("Amount too small.");
  const walletClient = getWalletClient(provider);

  if (item.graduated && item.graduatedPool !== ZERO_ADDR) {
    const [quoted] = await publicClient.readContract({
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "quoteOut",
      args: [myrcAddr, inWei],
    });
    const minOut = (quoted * keepBps) / 10_000n;
    await ensureAllowance(provider, account as Address, myrcAddr, item.graduatedPool, inWei);
    const hash = await walletClient.writeContract({
      account: account as Address,
      address: item.graduatedPool,
      abi: GRADUATED_POOL_ABI,
      functionName: "swap",
      args: [myrcAddr, inWei, minOut, account as Address, defaultDeadline()],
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
  await ensureAllowance(provider, account as Address, myrcAddr, lp, inWei);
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

export async function quoteLaunchBuyWithUsdc(
  item: LiveLaunchItem,
  usdcIn: number
): Promise<{ tokensOut: number; tokensOutWei: bigint; myrcOutWei: bigint; estimatedMyrc: number } | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const router = ONCHAIN_ADDRESSES.router;
  const usdcAddr = ONCHAIN_ADDRESSES.tokens.USDC;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !router || !usdcAddr || !myrcAddr || usdcIn <= 0) return null;
  try {
    const usdcWei = parseAmountFloor(usdcIn, 6);
    if (usdcWei === 0n) return null;
    const [myrcOutWei] = await publicClient.readContract({
      address: router,
      abi: ROUTER_ABI,
      functionName: "quoteExactIn",
      args: [[usdcAddr, myrcAddr], usdcWei],
    });
    if (myrcOutWei === 0n) return null;

    let tokensOutWei: bigint;
    if (item.graduated && item.graduatedPool !== "0x0000000000000000000000000000000000000000") {
      [tokensOutWei] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [myrcAddr, myrcOutWei],
      });
    } else {
      [tokensOutWei] = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "quoteBuy",
        args: [item.token, myrcOutWei],
      });
    }
    return {
      tokensOut: Number(formatUnits(tokensOutWei, 18)),
      tokensOutWei,
      myrcOutWei,
      estimatedMyrc: Number(formatUnits(myrcOutWei, 18)),
    };
  } catch {
    return null;
  }
}

export async function executeLaunchBuyWithUsdc(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  usdcIn: number,
  slippageBps = 300
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const usdcAddr = ONCHAIN_ADDRESSES.tokens.USDC;
  if (!lp || !usdcAddr) throw new Error("ProcureXLaunchpad or USDC not configured.");
  const q = await quoteLaunchBuyWithUsdc(item, usdcIn);
  if (!q || q.tokensOutWei === 0n) {
    throw new Error("Unable to quote USDC → MYRC → Token output. Please retry.");
  }
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minMyrcFromZap = (q.myrcOutWei * keepBps) / 10_000n;
  const minTokensOut = (q.tokensOutWei * keepBps) / 10_000n;
  if (minMyrcFromZap === 0n || minTokensOut === 0n) {
    throw new Error("Trade size too small after fees.");
  }
  const inWei = parseAmountFloor(usdcIn, 6);
  if (inWei === 0n) throw new Error("Trade size too small.");
  await ensureAllowance(provider, account as Address, usdcAddr, lp, inWei);
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "buyWithToken",
    args: [usdcAddr, item.token, inWei, minMyrcFromZap, minTokensOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function quoteLaunchSellToUsdc(
  item: LiveLaunchItem,
  tokensIn: number
): Promise<{ usdcOut: number; usdcOutWei: bigint } | null> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const router = ONCHAIN_ADDRESSES.router;
  const usdcAddr = ONCHAIN_ADDRESSES.tokens.USDC;
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!lp || !router || !usdcAddr || !myrcAddr || tokensIn <= 0) return null;
  try {
    const inWei = parseAmountFloor(tokensIn, 18);
    if (inWei === 0n) return null;
    let myrcOutWei: bigint;
    if (item.graduated && item.graduatedPool !== "0x0000000000000000000000000000000000000000") {
      [myrcOutWei] = await publicClient.readContract({
        address: item.graduatedPool,
        abi: GRADUATED_POOL_ABI,
        functionName: "quoteOut",
        args: [item.token, inWei],
      });
    } else {
      [myrcOutWei] = await publicClient.readContract({
        address: lp,
        abi: LAUNCHPAD_ABI,
        functionName: "quoteSell",
        args: [item.token, inWei],
      });
    }
    if (myrcOutWei === 0n) return null;
    const [usdcOutWei] = await publicClient.readContract({
      address: router,
      abi: ROUTER_ABI,
      functionName: "quoteExactIn",
      args: [[myrcAddr, usdcAddr], myrcOutWei],
    });
    return {
      usdcOut: Number(formatUnits(usdcOutWei, 6)),
      usdcOutWei,
    };
  } catch {
    return null;
  }
}

export async function executeLaunchSellToUsdc(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  tokensIn: number,
  slippageBps = 300
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  const usdcAddr = ONCHAIN_ADDRESSES.tokens.USDC;
  if (!lp || !usdcAddr) throw new Error("ProcureXLaunchpad or USDC not configured.");
  const q = await quoteLaunchSellToUsdc(item, tokensIn);
  if (!q || q.usdcOutWei === 0n) {
    throw new Error("Unable to quote Token → MYRC → USDC output. Please retry.");
  }
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minUsdcOut = (q.usdcOutWei * keepBps) / 10_000n;
  if (minUsdcOut === 0n) {
    throw new Error("Trade size too small after fees.");
  }
  const inWei = parseAmountFloor(tokensIn, 18);
  if (inWei === 0n) throw new Error("Trade size too small.");
  await ensureAllowance(provider, account as Address, item.token, lp, inWei);
  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: lp,
    abi: LAUNCHPAD_ABI,
    functionName: "sellToToken",
    args: [item.token, usdcAddr, inWei, minUsdcOut, defaultDeadline()],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function executeLaunchSell(
  provider: unknown,
  account: string,
  item: LiveLaunchItem,
  tokensIn: number,
  slippageBps = 100
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("ProcureXLaunchpad not configured.");
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const inWei = parseAmountFloor(tokensIn, 18);
  if (inWei === 0n) throw new Error("Trade size too small.");
  const walletClient = getWalletClient(provider);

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
  return hash;
}

export async function executeClaimCurveCreatorFees(
  provider: unknown,
  account: string
): Promise<string> {
  const lp = ONCHAIN_ADDRESSES.launchpad;
  if (!lp) throw new Error("ProcureXLaunchpad not configured.");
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
  if (!lp) throw new Error("ProcureXLaunchpad not configured.");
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
  account?: string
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
    const resMyrc = Number(formatUnits(reserves[1], 18));
    const userSharePct = totalShares > 0n ? (Number(userShares) / Number(totalShares)) * 100 : 0;
    const userTokenAmount = totalShares > 0n ? Number(formatUnits((userShares * reserves[0]) / totalShares, 18)) : 0;
    const userMyrcAmount = totalShares > 0n ? Number(formatUnits((userShares * reserves[1]) / totalShares, 18)) : 0;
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
  myrcAmount: number,
  slippageBps = 200
): Promise<string> {
  const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
  if (!myrcAddr || !item.graduated || item.graduatedPool === ZERO_ADDR) {
    throw new Error("Graduated pool not available.");
  }
  const [resToken, resMyrc] = await publicClient.readContract({
    address: item.graduatedPool,
    abi: GRADUATED_POOL_ABI,
    functionName: "getReserves",
  });
  if (resToken === 0n || resMyrc === 0n) throw new Error("Pool reserves are empty.");

  const myrcWei = parseAmountFloor(myrcAmount, 18);
  if (myrcWei === 0n) throw new Error("MYRC amount too small.");

  const tokenDesiredWei = (myrcWei * resToken) / resMyrc + 1n;
  const tokenApproveWei = (tokenDesiredWei * 1005n) / 1000n;
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10_000 - Math.round(slippageBps))));
  const minToken = (tokenDesiredWei * keepBps) / 10_000n;
  const minMyrc = (myrcWei * keepBps) / 10_000n;

  await ensureAllowance(provider, account as Address, myrcAddr, item.graduatedPool, myrcWei);
  await ensureAllowance(provider, account as Address, item.token, item.graduatedPool, tokenApproveWei);

  const walletClient = getWalletClient(provider);
  const hash = await walletClient.writeContract({
    account: account as Address,
    address: item.graduatedPool,
    abi: GRADUATED_POOL_ABI,
    functionName: "addLiquidity",
    args: [tokenApproveWei, myrcWei, minToken, minMyrc, account as Address, defaultDeadline()],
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
  if (!tp || !myrcAddr) throw new Error("ProcureXTreasuryAndPrize not configured.");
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
  const teizaAddr = ONCHAIN_ADDRESSES.tokens.TEIZA;
  if (!bb || !router || !myrcAddr || !teizaAddr) {
    throw new Error("ProcureXBuyback not configured.");
  }
  const myrcWei = parseAmountFloor(myrcAmount, 18);
  if (myrcWei === 0n) throw new Error("Buyback amount too small.");
  const [quoted] = await publicClient.readContract({
    address: router,
    abi: ROUTER_ABI,
    functionName: "quoteExactIn",
    args: [[myrcAddr, teizaAddr], myrcWei],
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
