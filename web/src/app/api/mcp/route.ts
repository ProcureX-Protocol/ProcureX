import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, encodeFunctionData, http, isAddress, parseUnits, type Address } from "viem";
import {
  ensureLivePricesLoaded,
  fetchBuybackMetrics,
  fetchGraduatedPoolLpState,
  fetchLiveLaunches,
  fetchLiveProtocolMetrics,
  fetchOnChainQuote,
  fetchSingleLaunch,
  findSwapPath,
  getLiveTokenPriceUsd,
  ONCHAIN_ADDRESSES,
  quoteLaunchBuy,
  quoteLaunchSell,
  teizaDevnetChain,
} from "@/lib/onchain";
import { buildLlmsTxt, getDeployedContractsList } from "@/lib/protocolDocs";
import { LIQUIDITY_POOLS, TEIZA_NEXA_DEVNET, TEIZA_TOKENS, YIELD_VAULTS, type TokenSymbol } from "@/lib/teiza";

export const dynamic = "force-dynamic";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2024-11-05"] as const;
const PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];
const MAX_BATCH_SIZE = 10;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

const mcpClient = createPublicClient({
  chain: teizaDevnetChain,
  transport: http(TEIZA_NEXA_DEVNET.rpcUrl),
});

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id",
};

const ERC20_APPROVE_ABI = [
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

const ROUTER_ENCODE_ABI = [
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

const POOL_MCP_ABI = [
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

const LAUNCHPAD_ENCODE_ABI = [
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
    name: "claimCreatorFeesFor",
    stateMutability: "nonpayable",
    inputs: [{ name: "quoteToken", type: "address" }],
    outputs: [{ name: "amt", type: "uint256" }],
  },
] as const;

const GRAD_POOL_ENCODE_ABI = [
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
    name: "claimCreatorFees",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ name: "amt", type: "uint256" }],
  },
] as const;

const VAULT_ENCODE_ABI = [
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

const TOOLS = [
  {
    name: "get_protocol_overview",
    description:
      "Returns TEIZA NEXA network info, all live deployed contract addresses, live TVL, prize pool, and buyback burn telemetry.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "list_pools",
    description:
      "Lists all 6 Swiez liquidity pools with live reserves, StableSwap A=50 flags, fee bps, compliance mode, and contract addresses.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "quote_swap",
    description:
      "Calls live SwiezRouter.quoteExactIn on TEIZA NEXA Devnet to quote a swap between two supported tokens.",
    inputSchema: {
      type: "object",
      properties: {
        tokenIn: {
          type: "string",
          enum: ["MYRC", "USDC", "USDT", "TEIZA", "SUKUK", "XAUm"],
        },
        tokenOut: {
          type: "string",
          enum: ["MYRC", "USDC", "USDT", "TEIZA", "SUKUK", "XAUm"],
        },
        amountIn: { type: "number", description: "Positive token input amount" },
      },
      required: ["tokenIn", "tokenOut", "amountIn"],
      additionalProperties: false,
    },
  },
  {
    name: "list_launches",
    description:
      "Returns live V2.10 multi-quote bonding curve and V3 instant pool token launches from SwiezLaunchpad.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_token_details",
    description:
      "Returns live launchpad token metadata, curve progress or graduated pool reserves, and optional buy/sell quotes.",
    inputSchema: {
      type: "object",
      properties: {
        tokenAddress: { type: "string", description: "0x launch token contract address" },
        quoteBuyAmount: { type: "number", description: "Optional quote-token amount to quote buying" },
        quoteBuyMyrc: { type: "number", description: "Deprecated alias for quoteBuyAmount" },
        quoteSellTokens: { type: "number", description: "Optional token amount to quote selling" },
      },
      required: ["tokenAddress"],
      additionalProperties: false,
    },
  },
  {
    name: "build_unsigned_tx",
    description:
      "Non-custodially encodes unsigned EVM calldata (approve + execute steps) for a user wallet to sign. Never handles private keys.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "swap",
            "add_liquidity",
            "remove_liquidity",
            "buy_launch",
            "sell_launch",
            "deposit_vault",
            "withdraw_vault",
            "claim_creator_fees",
          ],
        },
        recipient: { type: "string", description: "Signer / recipient 0x address" },
        tokenIn: { type: "string" },
        tokenOut: { type: "string" },
        poolId: {
          type: "string",
          enum: ["myrc-usdc", "myrc-usdt", "teiza-myrc", "teiza-usdc", "sukuk-myrc", "xaum-myrc"],
        },
        amountA: { type: "number", description: "Desired tokenA amount for add_liquidity" },
        amountB: { type: "number", description: "Desired tokenB amount for add_liquidity" },
        percent: { type: "number", description: "Percentage (1-100) of LP shares for remove_liquidity" },
        shareAmount: { type: "string", description: "Exact LP share wei string for remove_liquidity" },
        quoteSymbol: { type: "string", description: "Quote token symbol for curve claim_creator_fees (default MYRC)" },
        tokenAddress: { type: "string", description: "Launch token 0x address for buy_launch/sell_launch/claim_creator_fees" },
        vaultId: {
          type: "string",
          enum: ["myrc-sovereign-vault", "tokenized-sukuk-vault", "xaum-gold-vault"],
        },
        amount: { type: "number", description: "Input amount in human token units" },
        slippageBps: { type: "number", description: "Slippage tolerance in bps (default 100 = 1%)" },
      },
      required: ["action", "recipient"],
      additionalProperties: false,
    },
  },
] as const;

function parseFloorWei(amount: number, decimals: number): bigint {
  if (!Number.isFinite(amount) || amount <= 0) return 0n;
  const safeDec = Math.min(decimals, 12);
  // Format with extra precision and string-truncate (never rounds UP, avoids 6-dec loss on XAUm)
  const raw = amount.toFixed(Math.min(decimals, 18));
  const [intPart, fracPart = ""] = raw.split(".");
  const truncatedFrac = fracPart.slice(0, safeDec).padEnd(safeDec, "0");
  const normalized = safeDec > 0 ? `${intPart}.${truncatedFrac}` : intPart;
  try {
    return parseUnits(normalized, decimals);
  } catch {
    return 0n;
  }
}

function isTokenSymbol(s: unknown): s is TokenSymbol {
  return typeof s === "string" && s in TEIZA_TOKENS;
}

function textResult(data: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          data,
          (_key, value) => (typeof value === "bigint" ? value.toString() : value),
          2
        ),
      },
    ],
    isError,
  };
}

async function handleToolCall(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "get_protocol_overview": {
      const [metrics, buyback] = await Promise.all([
        fetchLiveProtocolMetrics(),
        fetchBuybackMetrics(),
      ]);
      return textResult({
        network: {
          name: TEIZA_NEXA_DEVNET.name,
          chainId: TEIZA_NEXA_DEVNET.chainId,
          rpcUrl: TEIZA_NEXA_DEVNET.rpcUrl,
          explorerUrl: TEIZA_NEXA_DEVNET.explorerUrl,
        },
        contracts: getDeployedContractsList(),
        liveMetrics: metrics,
        buyback,
      });
    }

    case "list_pools": {
      const metrics = await fetchLiveProtocolMetrics();
      const pools = LIQUIDITY_POOLS.map((p) => {
        const live = metrics?.pools[p.id];
        return {
          id: p.id,
          pairLabel: p.pairLabel,
          tokenA: p.tokenA,
          tokenB: p.tokenB,
          feeBps: p.feeBps,
          curve: live?.isStableFX || p.stableCurve ? "StableSwap A=50" : "Constant product",
          complianceMode: p.complianceMode,
          address: ONCHAIN_ADDRESSES.pools[p.id],
          reserveA: live?.reserveA ?? null,
          reserveB: live?.reserveB ?? null,
          spotRate: live?.spotRate ?? null,
          totalShares: live ? live.totalShares.toString() : null,
          protocolFeeShareBps: live?.protocolFeeShareBps ?? null,
          liveTvlUsd: live?.tvlUsd ?? null,
          accruedFeesUsd: live?.accruedFeesUsd ?? null,
        };
      });
      return textResult({ chainId: TEIZA_NEXA_DEVNET.chainId, pools });
    }

    case "quote_swap": {
      const { tokenIn, tokenOut, amountIn } = args;
      if (!isTokenSymbol(tokenIn) || !isTokenSymbol(tokenOut)) {
        return textResult({ error: "Unsupported tokenIn or tokenOut symbol" }, true);
      }
      const amt = Number(amountIn);
      if (!Number.isFinite(amt) || amt <= 0) {
        return textResult({ error: "amountIn must be a positive number" }, true);
      }
      const [, quote] = await Promise.all([
        ensureLivePricesLoaded(),
        fetchOnChainQuote(tokenIn, tokenOut, amt),
      ]);
      if (!quote) {
        return textResult({ error: `No live on-chain quote available for ${tokenIn} -> ${tokenOut}` }, true);
      }
      return textResult({
        tokenIn,
        tokenOut,
        amountIn: amt,
        amountOut: quote.amountOut,
        totalFeeBps: quote.totalFeeBps,
        path: quote.path,
        estimatedUsdIn: amt * getLiveTokenPriceUsd(tokenIn),
        estimatedUsdOut: quote.amountOut * getLiveTokenPriceUsd(tokenOut),
      });
    }

    case "list_launches": {
      const launches = await fetchLiveLaunches();
      return textResult({
        launchpad: ONCHAIN_ADDRESSES.launchpad,
        count: launches.length,
        launches,
      });
    }

    case "get_token_details": {
      const addr = String(args.tokenAddress || "").trim();
      if (!isAddress(addr)) {
        return textResult({ error: "Invalid tokenAddress" }, true);
      }
      const item = await fetchSingleLaunch(addr);
      if (!item) {
        return textResult({ error: "Token not found on SwiezLaunchpad" }, true);
      }
      const rawBuyAmt =
        typeof args.quoteBuyAmount === "number" && args.quoteBuyAmount > 0
          ? args.quoteBuyAmount
          : typeof args.quoteBuyMyrc === "number" && args.quoteBuyMyrc > 0
            ? args.quoteBuyMyrc
            : 0;
      const [gradLp, buyQuote, sellQuote] = await Promise.all([
        item.graduated && item.graduatedPool !== ZERO_ADDR
          ? fetchGraduatedPoolLpState(item.graduatedPool, undefined, item.quoteDecimals)
          : Promise.resolve(null),
        rawBuyAmt > 0 ? quoteLaunchBuy(item, rawBuyAmt) : Promise.resolve(null),
        typeof args.quoteSellTokens === "number" && args.quoteSellTokens > 0
          ? quoteLaunchSell(item, args.quoteSellTokens)
          : Promise.resolve(null),
      ]);
      const spotPriceQuote = item.graduated
        ? gradLp && gradLp.reserveToken > 0
          ? gradLp.reserveMyrc / gradLp.reserveToken
          : 0
        : (item.virtualQuote + item.realQuote) / Math.max(1, item.tokensRemaining + 200_000);

      return textResult({
        token: item,
        quoteSymbol: item.quoteSymbol,
        quoteDecimals: item.quoteDecimals,
        complianceGated: item.complianceGated,
        spotPriceQuote,
        spotPriceMyrc: item.quoteSymbol === "MYRC" ? spotPriceQuote : null,
        marketCapQuote: spotPriceQuote * 1_000_000,
        marketCapUsd: spotPriceQuote * 1_000_000 * item.quotePriceUsd,
        graduatedPoolReserves: gradLp
          ? { reserveToken: gradLp.reserveToken, reserveQuote: gradLp.reserveMyrc }
          : null,
        quotes: {
          tokensOutForQuote: buyQuote,
          quoteOutForTokens: sellQuote,
        },
      });
    }

    case "build_unsigned_tx": {
      const action = String(args.action || "");
      const recipient = String(args.recipient || "").trim();
      const amount = Number(args.amount);
      const slippageBps = Math.max(10, Math.min(2000, Number(args.slippageBps ?? 100)));
      const keepBps = BigInt(10_000 - Math.round(slippageBps));
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60);

      if (!isAddress(recipient)) {
        return textResult({ error: "recipient must be a valid 0x address" }, true);
      }

      if (action === "claim_creator_fees") {
        const lp = ONCHAIN_ADDRESSES.launchpad;
        if (!lp) return textResult({ error: "Launchpad not deployed" }, true);
        const tokenAddr = typeof args.tokenAddress === "string" ? args.tokenAddress.trim() : "";
        if (tokenAddr && isAddress(tokenAddr)) {
          const item = await fetchSingleLaunch(tokenAddr);
          if (!item) return textResult({ error: "Launch token not found" }, true);
          const isGrad = item.graduated && item.graduatedPool !== ZERO_ADDR;
          const target = isGrad ? item.graduatedPool : lp;
          const data = isGrad
            ? encodeFunctionData({ abi: GRAD_POOL_ENCODE_ABI, functionName: "claimCreatorFees" })
            : encodeFunctionData({
                abi: LAUNCHPAD_ENCODE_ABI,
                functionName: "claimCreatorFeesFor",
                args: [item.quoteToken],
              });
          return textResult({
            chainId: TEIZA_NEXA_DEVNET.chainId,
            nonCustodial: true,
            summary: `Claim ${item.quoteSymbol} creator fees for ${item.symbol}`,
            transactions: [{ step: 1, label: `Claim ${item.quoteSymbol} creator fees`, to: target, value: "0x0", data }],
          });
        }
        const qSym = typeof args.quoteSymbol === "string" && isTokenSymbol(args.quoteSymbol) ? args.quoteSymbol : "MYRC";
        const qAddr = ONCHAIN_ADDRESSES.tokens[qSym];
        if (!qAddr) return textResult({ error: "Quote token not configured" }, true);
        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `Claim curve creator fees in ${qSym}`,
          transactions: [
            {
              step: 1,
              label: `Claim ${qSym} curve creator fees`,
              to: lp,
              value: "0x0",
              data: encodeFunctionData({
                abi: LAUNCHPAD_ENCODE_ABI,
                functionName: "claimCreatorFeesFor",
                args: [qAddr],
              }),
            },
          ],
        });
      }

      if (action === "add_liquidity") {
        const poolId = String(args.poolId || "");
        const poolMeta = LIQUIDITY_POOLS.find((p) => p.id === poolId);
        const poolAddr = ONCHAIN_ADDRESSES.pools[poolId];
        const router = ONCHAIN_ADDRESSES.router;
        if (!poolMeta || !poolAddr || !router) {
          return textResult({ error: "Invalid poolId or router not deployed" }, true);
        }
        const amtA = Number(args.amountA);
        const amtB = Number(args.amountB);
        if (!Number.isFinite(amtA) || amtA <= 0 || !Number.isFinite(amtB) || amtB <= 0) {
          return textResult({ error: "amountA and amountB must be positive numbers" }, true);
        }
        const addrA = ONCHAIN_ADDRESSES.tokens[poolMeta.tokenA]!;
        const addrB = ONCHAIN_ADDRESSES.tokens[poolMeta.tokenB]!;
        const amtAWei = parseFloorWei(amtA, TEIZA_TOKENS[poolMeta.tokenA].decimals);
        const amtBWei = parseFloorWei(amtB, TEIZA_TOKENS[poolMeta.tokenB].decimals);
        if (amtAWei === 0n || amtBWei === 0n) {
          return textResult({ error: "Liquidity amount too small after decimal conversion" }, true);
        }
        const [optA, optB] = await mcpClient.readContract({
          address: poolAddr,
          abi: POOL_MCP_ABI,
          functionName: "computeOptimalAmounts",
          args: [amtAWei, amtBWei],
        });
        const minAWei = (optA * keepBps) / 10_000n;
        const minBWei = (optB * keepBps) / 10_000n;
        if (minAWei === 0n || minBWei === 0n) {
          return textResult({ error: "Optimal liquidity amount too small for slippage guard" }, true);
        }
        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `Add liquidity to ${poolMeta.pairLabel}`,
          transactions: [
            {
              step: 1,
              label: `Approve ${poolMeta.tokenA}`,
              to: addrA,
              value: "0x0",
              data: encodeFunctionData({ abi: ERC20_APPROVE_ABI, functionName: "approve", args: [router, optA] }),
            },
            {
              step: 2,
              label: `Approve ${poolMeta.tokenB}`,
              to: addrB,
              value: "0x0",
              data: encodeFunctionData({ abi: ERC20_APPROVE_ABI, functionName: "approve", args: [router, optB] }),
            },
            {
              step: 3,
              label: `Add liquidity (${poolMeta.pairLabel})`,
              to: router,
              value: "0x0",
              data: encodeFunctionData({
                abi: ROUTER_ENCODE_ABI,
                functionName: "addLiquidity",
                args: [addrA, addrB, optA, optB, minAWei, minBWei, recipient as Address, deadline],
              }),
            },
          ],
        });
      }

      if (action === "remove_liquidity") {
        const poolId = String(args.poolId || "");
        const poolMeta = LIQUIDITY_POOLS.find((p) => p.id === poolId);
        const poolAddr = ONCHAIN_ADDRESSES.pools[poolId];
        if (!poolMeta || !poolAddr) {
          return textResult({ error: "Invalid poolId" }, true);
        }
        const [userShares, totShares, reserves] = await Promise.all([
          mcpClient.readContract({
            address: poolAddr,
            abi: POOL_MCP_ABI,
            functionName: "shares",
            args: [recipient as Address],
          }),
          mcpClient.readContract({ address: poolAddr, abi: POOL_MCP_ABI, functionName: "totalShares" }),
          mcpClient.readContract({ address: poolAddr, abi: POOL_MCP_ABI, functionName: "getReserves" }),
        ]);
        let burnShares = 0n;
        if (typeof args.shareAmount === "string" && /^\d+$/.test(args.shareAmount.trim())) {
          burnShares = BigInt(args.shareAmount.trim());
        } else {
          const pct = Math.max(1, Math.min(100, Number(args.percent ?? 100)));
          burnShares = (userShares * BigInt(Math.round(pct * 100))) / 10_000n;
        }
        if (burnShares <= 0n || burnShares > userShares || totShares === 0n) {
          return textResult({ error: "Insufficient or invalid LP share amount for recipient" }, true);
        }
        const minA = (((burnShares * reserves[0]) / totShares) * keepBps) / 10_000n;
        const minB = (((burnShares * reserves[1]) / totShares) * keepBps) / 10_000n;
        if (minA === 0n && minB === 0n) {
          return textResult({ error: "Removal output too small for slippage guard" }, true);
        }
        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `Remove ${burnShares.toString()} LP shares from ${poolMeta.pairLabel}`,
          transactions: [
            {
              step: 1,
              label: `Remove liquidity (${poolMeta.pairLabel})`,
              to: poolAddr,
              value: "0x0",
              data: encodeFunctionData({
                abi: POOL_MCP_ABI,
                functionName: "removeLiquidity",
                args: [burnShares, minA, minB, recipient as Address, deadline],
              }),
            },
          ],
        });
      }

      if (!Number.isFinite(amount) || amount <= 0) {
        return textResult({ error: "amount must be a positive number" }, true);
      }

      if (action === "swap") {
        const { tokenIn, tokenOut } = args;
        if (!isTokenSymbol(tokenIn) || !isTokenSymbol(tokenOut)) {
          return textResult({ error: "Valid tokenIn and tokenOut are required for swap" }, true);
        }
        const router = ONCHAIN_ADDRESSES.router;
        const path = findSwapPath(tokenIn, tokenOut);
        if (!router || !path) {
          return textResult({ error: "Route not available on-chain" }, true);
        }
        const quote = await fetchOnChainQuote(tokenIn, tokenOut, amount);
        if (!quote) {
          return textResult({ error: "Could not compute live quote" }, true);
        }
        const decIn = TEIZA_TOKENS[tokenIn].decimals;
        const decOut = TEIZA_TOKENS[tokenOut].decimals;
        const amountInWei = parseFloorWei(amount, decIn);
        const quotedOutWei = parseFloorWei(quote.amountOut, decOut);
        const minOutWei = (quotedOutWei * keepBps) / 10_000n;
        if (amountInWei === 0n || minOutWei === 0n) {
          return textResult({ error: "Swap amount or quoted output too small for slippage guard" }, true);
        }
        const addrPath = path.map((sym) => ONCHAIN_ADDRESSES.tokens[sym]!);
        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `Swap ${amount} ${tokenIn} -> min ~${quote.amountOut.toFixed(4)} ${tokenOut}`,
          transactions: [
            {
              step: 1,
              label: `Approve ${tokenIn} for SwiezRouter`,
              to: addrPath[0],
              value: "0x0",
              data: encodeFunctionData({
                abi: ERC20_APPROVE_ABI,
                functionName: "approve",
                args: [router, amountInWei],
              }),
            },
            {
              step: 2,
              label: `Execute swapExactIn (${path.join(" -> ")})`,
              to: router,
              value: "0x0",
              data: encodeFunctionData({
                abi: ROUTER_ENCODE_ABI,
                functionName: "swapExactIn",
                args: [addrPath, amountInWei, minOutWei, recipient as Address, deadline],
              }),
            },
          ],
        });
      }

      if (action === "buy_launch" || action === "sell_launch") {
        const tokenAddr = String(args.tokenAddress || "").trim();
        const lp = ONCHAIN_ADDRESSES.launchpad;
        const myrcAddr = ONCHAIN_ADDRESSES.tokens.MYRC;
        if (!isAddress(tokenAddr) || !lp || !myrcAddr) {
          return textResult({ error: "Valid tokenAddress and deployed launchpad required" }, true);
        }
        const item = await fetchSingleLaunch(tokenAddr);
        if (!item) {
          return textResult({ error: "Launch token not found" }, true);
        }
        const isBuy = action === "buy_launch";
        const quotedOut = isBuy
          ? await quoteLaunchBuy(item, amount)
          : await quoteLaunchSell(item, amount);
        if (!quotedOut || quotedOut <= 0) {
          return textResult({ error: "Unable to compute live launch quote" }, true);
        }
        const amountWei = parseFloorWei(amount, isBuy ? item.quoteDecimals : 18);
        const minOutWei = (parseFloorWei(quotedOut, isBuy ? 18 : item.quoteDecimals) * keepBps) / 10_000n;
        if (amountWei === 0n || minOutWei === 0n) {
          return textResult({ error: "Trade amount or quoted output too small for slippage guard" }, true);
        }
        const approveToken = isBuy ? item.quoteToken : item.token;
        const target =
          item.graduated && item.graduatedPool !== ZERO_ADDR ? item.graduatedPool : lp;
        const txData =
          item.graduated && item.graduatedPool !== ZERO_ADDR
            ? encodeFunctionData({
                abi: GRAD_POOL_ENCODE_ABI,
                functionName: "swap",
                args: [approveToken, amountWei, minOutWei, recipient as Address, deadline],
              })
            : isBuy
              ? encodeFunctionData({
                  abi: LAUNCHPAD_ENCODE_ABI,
                  functionName: "buy",
                  args: [item.token, amountWei, minOutWei, deadline],
                })
              : encodeFunctionData({
                  abi: LAUNCHPAD_ENCODE_ABI,
                  functionName: "sell",
                  args: [item.token, amountWei, minOutWei, deadline],
                });

        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `${isBuy ? "Buy" : "Sell"} ${item.symbol} / ${item.quoteSymbol} (${item.graduated ? "Graduated Pool" : "Bonding Curve"})`,
          transactions: [
            {
              step: 1,
              label: `Approve ${isBuy ? item.quoteSymbol : item.symbol}`,
              to: approveToken,
              value: "0x0",
              data: encodeFunctionData({
                abi: ERC20_APPROVE_ABI,
                functionName: "approve",
                args: [target, amountWei],
              }),
            },
            {
              step: 2,
              label: isBuy ? `Buy ${item.symbol}` : `Sell ${item.symbol}`,
              to: target,
              value: "0x0",
              data: txData,
            },
          ],
        });
      }

      if (action === "deposit_vault" || action === "withdraw_vault") {
        const vaultId = String(args.vaultId || "");
        const vaultMeta = YIELD_VAULTS.find((v) => v.id === vaultId);
        const vaultAddr = ONCHAIN_ADDRESSES.vaults[vaultId];
        if (!vaultMeta || !vaultAddr) {
          return textResult({ error: "Invalid vaultId" }, true);
        }
        const assetAddr = ONCHAIN_ADDRESSES.tokens[vaultMeta.asset];
        if (!assetAddr) {
          return textResult({ error: "Vault asset not configured" }, true);
        }
        const amtWei = parseFloorWei(amount, TEIZA_TOKENS[vaultMeta.asset].decimals);
        if (amtWei === 0n) {
          return textResult({ error: "Vault amount too small" }, true);
        }
        if (action === "withdraw_vault") {
          return textResult({
            chainId: TEIZA_NEXA_DEVNET.chainId,
            nonCustodial: true,
            summary: `Withdraw ${amount} ${vaultMeta.asset} from ${vaultMeta.name}`,
            transactions: [
              {
                step: 1,
                label: `Withdraw from ${vaultMeta.name}`,
                to: vaultAddr,
                value: "0x0",
                data: encodeFunctionData({
                  abi: VAULT_ENCODE_ABI,
                  functionName: "withdraw",
                  args: [amtWei, deadline],
                }),
              },
            ],
          });
        }
        return textResult({
          chainId: TEIZA_NEXA_DEVNET.chainId,
          nonCustodial: true,
          summary: `Deposit ${amount} ${vaultMeta.asset} into ${vaultMeta.name}`,
          transactions: [
            {
              step: 1,
              label: `Approve ${vaultMeta.asset} for ${vaultMeta.name}`,
              to: assetAddr,
              value: "0x0",
              data: encodeFunctionData({
                abi: ERC20_APPROVE_ABI,
                functionName: "approve",
                args: [vaultAddr, amtWei],
              }),
            },
            {
              step: 2,
              label: `Deposit into ${vaultMeta.name}`,
              to: vaultAddr,
              value: "0x0",
              data: encodeFunctionData({
                abi: VAULT_ENCODE_ABI,
                functionName: "deposit",
                args: [amtWei, amtWei, deadline],
              }),
            },
          ],
        });
      }

      return textResult({ error: `Unsupported action: ${action}` }, true);
    }

    default:
      return null;
  }
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

async function processRpcMessage(msg: JsonRpcRequest, origin: string) {
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid Request" },
    };
  }

  const id = msg.id ?? null;
  const params = msg.params ?? {};

  if (msg.method === "notifications/initialized") {
    return null;
  }
  if (msg.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }
  if (msg.method === "initialize") {
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(
      requested as (typeof SUPPORTED_PROTOCOL_VERSIONS)[number]
    )
      ? requested
      : PROTOCOL_VERSION;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: negotiatedVersion,
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: "swiez-mcp",
          version: "1.1.0",
        },
      },
    };
  }
  if (msg.method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        resources: [
          {
            uri: "swiez://llms.txt",
            name: "Swiez LLM Index",
            description: "Concise protocol overview, deployed addresses, and API links.",
            mimeType: "text/plain",
          },
          {
            uri: "swiez://deployments.json",
            name: "Swiez Live Deployments",
            description: "Verified TEIZA NEXA Devnet contract addresses.",
            mimeType: "application/json",
          },
        ],
      },
    };
  }
  if (msg.method === "resources/read") {
    const uri = String(params.uri || "");
    if (uri === "swiez://llms.txt") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [{ uri, mimeType: "text/plain", text: buildLlmsTxt(origin) }],
        },
      };
    }
    if (uri === "swiez://deployments.json") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(
                { chainId: TEIZA_NEXA_DEVNET.chainId, contracts: getDeployedContractsList() },
                null,
                2
              ),
            },
          ],
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32602, message: `Unknown resource URI: ${uri}` },
    };
  }
  if (msg.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: TOOLS },
    };
  }
  if (msg.method === "tools/call") {
    const toolName = String(params.name || "");
    const toolArgs = (params.arguments && typeof params.arguments === "object"
      ? params.arguments
      : {}) as Record<string, unknown>;
    try {
      const result = await handleToolCall(toolName, toolArgs);
      if (!result) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        };
      }
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: textResult(
          { error: err instanceof Error ? err.message : "Tool execution failed" },
          true
        ),
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${msg.method}` },
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  return NextResponse.json(
    {
      name: "swiez-mcp",
      version: "1.0.0",
      protocolVersion: PROTOCOL_VERSION,
      transport: "streamable-http",
      nonCustodial: true,
      chainId: TEIZA_NEXA_DEVNET.chainId,
      network: TEIZA_NEXA_DEVNET.name,
      endpoint: `${origin}/api/mcp`,
      docs: `${origin}/docs`,
      llmsTxt: `${origin}/llms.txt`,
      llmsFullTxt: `${origin}/llms-full.txt`,
      tools: TOOLS.map((t) => ({ name: t.name, description: t.description })),
      configExample: {
        mcpServers: {
          swiez: {
            url: `${origin}/api/mcp`,
          },
        },
      },
    },
    { status: 200, headers: CORS_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const origin = req.nextUrl.origin;
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return NextResponse.json(
        { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Empty batch request" } },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (payload.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: `Batch size exceeds limit of ${MAX_BATCH_SIZE}` },
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const responses = (
      await Promise.all(payload.map((m) => processRpcMessage(m as JsonRpcRequest, origin)))
    ).filter(Boolean);
    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return NextResponse.json(responses, { status: 200, headers: CORS_HEADERS });
  }

  const res = await processRpcMessage(payload as JsonRpcRequest, origin);
  if (res === null) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }
  return NextResponse.json(res, { status: 200, headers: CORS_HEADERS });
}
