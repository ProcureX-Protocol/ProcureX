import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, formatUnits, http, isAddress, parseAbiItem, type Address } from "viem";
import { resolveQuoteMeta, teizaDevnetChain } from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export const dynamic = "force-dynamic";

const DEAD_ADDR = "0x000000000000000000000000000000000000dead" as Address;
const ZERO_ADDR = "0x0000000000000000000000000000000000000000" as Address;

const client = createPublicClient({
  chain: teizaDevnetChain,
  transport: http(TEIZA_NEXA_DEVNET.rpcUrl),
});

const LAUNCHPAD_VIEW_ABI = [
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
] as const;

const ERC20_BAL_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

const CURVE_BOUGHT_EVENT = parseAbiItem(
  "event CurveBought(address indexed token, address indexed buyer, uint256 myrcIn, uint256 tokensOut, uint256 feeMyrc, uint256 creatorFeeMyrc)"
);
const CURVE_SOLD_EVENT = parseAbiItem(
  "event CurveSold(address indexed token, address indexed seller, uint256 tokensIn, uint256 myrcOut, uint256 feeMyrc, uint256 creatorFeeMyrc)"
);
const CREATOR_CLAIMED_EVENT = parseAbiItem(
  "event CreatorFeesClaimed(address indexed recipient, uint256 amountMyrc)"
);
const CREATOR_CLAIMED_BY_TOKEN_EVENT = parseAbiItem(
  "event CreatorFeesClaimedByToken(address indexed recipient, address indexed quoteToken, uint256 amount)"
);
const TOKEN_GRADUATED_EVENT = parseAbiItem(
  "event TokenGraduated(address indexed token, address indexed pool, uint256 myrcLiquidity, uint256 tokenLiquidity, uint256 lockedLpShares)"
);
const POOL_SWAPPED_EVENT = parseAbiItem(
  "event Swapped(address indexed trader, address indexed recipient, address indexed tokenIn, uint256 amountIn, uint256 amountOut, uint256 feeMyrc, uint256 creatorFeeMyrc, uint256 protocolFeeMyrc)"
);
const TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);

export interface TokenTradeItem {
  side: "Buy" | "Sell";
  myrcAmount: number;
  usdAmount: number;
  tokenAmount: number;
  priceMyrc: number;
  trader: string;
  txHash: string;
  blockNumber: number;
  timestamp: number;
}

export interface TokenHolderItem {
  address: string;
  balance: number;
  sharePct: number;
  tag?: "pool" | "curve" | "creator" | "burned";
}

export interface TokenFeeEvent {
  kind: "Buy Fee" | "Sell Fee" | "Claim" | "Graduated";
  myrcAmount: number;
  creatorFeeMyrc: number;
  actor: string;
  txHash: string;
  timestamp: number;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!address || !isAddress(address)) {
    return NextResponse.json({ ok: false, error: "Invalid token address" }, { status: 400 });
  }
  const tokenAddr = address as Address;
  const lpAddr = process.env.NEXT_PUBLIC_ADDR_LAUNCHPAD as Address | undefined;
  if (!lpAddr || !isAddress(lpAddr)) {
    return NextResponse.json({ ok: false, error: "Launchpad not configured" }, { status: 500 });
  }

  try {
    const [head, info] = await Promise.all([
      client.getBlockNumber(),
      client.readContract({
        address: lpAddr,
        abi: LAUNCHPAD_VIEW_ABI,
        functionName: "getLaunch",
        args: [tokenAddr],
      }),
    ]);

    if (!info.token || info.token.toLowerCase() === ZERO_ADDR) {
      return NextResponse.json({ ok: false, error: "Token not found on launchpad" }, { status: 404 });
    }

    const qMeta = resolveQuoteMeta(info.quoteToken);
    const qDec = qMeta.decimals;
    const myrcUsd = qMeta.priceUsd;

    const totalLookback = 100_000n;
    const chunkSize = 25_000n;
    const startBlock = head > totalLookback ? head - totalLookback : 0n;
    const ranges: Array<{ fromBlock: bigint; toBlock: bigint }> = [];
    for (let from = startBlock; from <= head; from += chunkSize) {
      const to = from + chunkSize - 1n < head ? from + chunkSize - 1n : head;
      ranges.push({ fromBlock: from, toBlock: to });
    }

    async function getLogsChunked<T>(
      fetcher: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>
    ): Promise<T[]> {
      const settled = await Promise.all(
        ranges.map((r) => fetcher(r.fromBlock, r.toBlock).catch(() => [] as T[]))
      );
      return settled.flat();
    }
    const poolAddr =
      info.graduated && info.graduatedPool && info.graduatedPool.toLowerCase() !== ZERO_ADDR
        ? info.graduatedPool
        : null;

    const trades: TokenTradeItem[] = [];
    const feeEvents: TokenFeeEvent[] = [];
    const discoveredWallets = new Set<Address>([
      lpAddr,
      info.creator,
      info.creatorFeeRecipient,
      DEAD_ADDR,
    ]);
    if (poolAddr) discoveredWallets.add(poolAddr);

    let totalFeesMyrc = 0;
    let totalCreatorFeesMyrc = 0;
    let totalProtocolFeesMyrc = 0;
    const blockTsCache = new Map<bigint, number>();

    async function blockTs(bn: bigint): Promise<number> {
      const cached = blockTsCache.get(bn);
      if (cached !== undefined) return cached;
      try {
        const blk = await client.getBlock({ blockNumber: bn });
        const ts = Number(blk.timestamp);
        blockTsCache.set(bn, ts);
        return ts;
      } catch {
        return Math.floor(Date.now() / 1000);
      }
    }

    // Scan launchpad events gracefully
    await Promise.all([
      (async () => {
        try {
          const logs = await getLogsChunked((fromBlock, toBlock) =>
            client.getLogs({
              address: lpAddr,
              event: CURVE_BOUGHT_EVENT,
              args: { token: tokenAddr },
              fromBlock,
              toBlock,
            })
          );
          for (const l of logs) {
            const myrcAmt = Number(formatUnits(l.args.myrcIn ?? 0n, qDec));
            const tokAmt = Number(formatUnits(l.args.tokensOut ?? 0n, 18));
            const feeAmt = Number(formatUnits(l.args.feeMyrc ?? 0n, qDec));
            const cFee = Number(formatUnits(l.args.creatorFeeMyrc ?? 0n, qDec));
            const buyer = l.args.buyer ?? ZERO_ADDR;
            if (buyer !== ZERO_ADDR) discoveredWallets.add(buyer);
            const ts = await blockTs(l.blockNumber);
            trades.push({
              side: "Buy",
              myrcAmount: myrcAmt,
              usdAmount: myrcAmt * myrcUsd,
              tokenAmount: tokAmt,
              priceMyrc: tokAmt > 0 ? myrcAmt / tokAmt : 0,
              trader: buyer,
              txHash: l.transactionHash,
              blockNumber: Number(l.blockNumber),
              timestamp: ts,
            });
            feeEvents.push({
              kind: "Buy Fee",
              myrcAmount: feeAmt,
              creatorFeeMyrc: cFee,
              actor: buyer,
              txHash: l.transactionHash,
              timestamp: ts,
            });
            totalFeesMyrc += feeAmt;
            totalCreatorFeesMyrc += cFee;
            totalProtocolFeesMyrc += Math.max(0, feeAmt - cFee);
          }
        } catch {}
      })(),
      (async () => {
        try {
          const logs = await getLogsChunked((fromBlock, toBlock) =>
            client.getLogs({
              address: lpAddr,
              event: CURVE_SOLD_EVENT,
              args: { token: tokenAddr },
              fromBlock,
              toBlock,
            })
          );
          for (const l of logs) {
            const tokAmt = Number(formatUnits(l.args.tokensIn ?? 0n, 18));
            const myrcAmt = Number(formatUnits(l.args.myrcOut ?? 0n, qDec));
            const feeAmt = Number(formatUnits(l.args.feeMyrc ?? 0n, qDec));
            const cFee = Number(formatUnits(l.args.creatorFeeMyrc ?? 0n, qDec));
            const seller = l.args.seller ?? ZERO_ADDR;
            if (seller !== ZERO_ADDR) discoveredWallets.add(seller);
            const ts = await blockTs(l.blockNumber);
            trades.push({
              side: "Sell",
              myrcAmount: myrcAmt,
              usdAmount: myrcAmt * myrcUsd,
              tokenAmount: tokAmt,
              priceMyrc: tokAmt > 0 ? myrcAmt / tokAmt : 0,
              trader: seller,
              txHash: l.transactionHash,
              blockNumber: Number(l.blockNumber),
              timestamp: ts,
            });
            feeEvents.push({
              kind: "Sell Fee",
              myrcAmount: feeAmt,
              creatorFeeMyrc: cFee,
              actor: seller,
              txHash: l.transactionHash,
              timestamp: ts,
            });
            totalFeesMyrc += feeAmt;
            totalCreatorFeesMyrc += cFee;
            totalProtocolFeesMyrc += Math.max(0, feeAmt - cFee);
          }
        } catch {}
      })(),
      (async () => {
        try {
          const logs = await getLogsChunked((fromBlock, toBlock) =>
            client.getLogs({
              address: lpAddr,
              event: TOKEN_GRADUATED_EVENT,
              args: { token: tokenAddr },
              fromBlock,
              toBlock,
            })
          );
          for (const l of logs) {
            const ts = await blockTs(l.blockNumber);
            feeEvents.push({
              kind: "Graduated",
              myrcAmount: Number(formatUnits(l.args.myrcLiquidity ?? 0n, qDec)),
              creatorFeeMyrc: 0,
              actor: l.args.pool ?? ZERO_ADDR,
              txHash: l.transactionHash,
              timestamp: ts,
            });
          }
        } catch {}
      })(),
      (async () => {
        try {
          const logs = await getLogsChunked((fromBlock, toBlock) =>
            client.getLogs({
              address: tokenAddr,
              event: TRANSFER_EVENT,
              fromBlock,
              toBlock,
            })
          );
          for (const l of logs) {
            if (l.args.from && l.args.from !== ZERO_ADDR) discoveredWallets.add(l.args.from);
            if (l.args.to && l.args.to !== ZERO_ADDR) discoveredWallets.add(l.args.to);
          }
        } catch {}
      })(),
      (async () => {
        try {
          const logs = await getLogsChunked((fromBlock, toBlock) =>
            client.getLogs({
              address: lpAddr,
              event: CREATOR_CLAIMED_BY_TOKEN_EVENT,
              args: { recipient: info.creatorFeeRecipient, quoteToken: info.quoteToken },
              fromBlock,
              toBlock,
            })
          );
          for (const l of logs) {
            const amt = Number(formatUnits(l.args.amount ?? 0n, qDec));
            const ts = await blockTs(l.blockNumber);
            feeEvents.push({
              kind: "Claim",
              myrcAmount: amt,
              creatorFeeMyrc: amt,
              actor: l.args.recipient ?? ZERO_ADDR,
              txHash: l.transactionHash,
              timestamp: ts,
            });
          }
        } catch {}
      })(),
      ...(poolAddr
        ? [
            (async () => {
              try {
                const logs = await getLogsChunked((fromBlock, toBlock) =>
                  client.getLogs({
                    address: poolAddr,
                    event: POOL_SWAPPED_EVENT,
                    fromBlock,
                    toBlock,
                  })
                );
                for (const l of logs) {
                  const isBuy = (l.args.tokenIn ?? ZERO_ADDR).toLowerCase() !== tokenAddr.toLowerCase();
                  const amtIn = Number(formatUnits(l.args.amountIn ?? 0n, isBuy ? qDec : 18));
                  const amtOut = Number(formatUnits(l.args.amountOut ?? 0n, isBuy ? 18 : qDec));
                  const myrcAmt = isBuy ? amtIn : amtOut;
                  const tokAmt = isBuy ? amtOut : amtIn;
                  const feeAmt = Number(formatUnits(l.args.feeMyrc ?? 0n, qDec));
                  const cFee = Number(formatUnits(l.args.creatorFeeMyrc ?? 0n, qDec));
                  const pFee = Number(formatUnits(l.args.protocolFeeMyrc ?? 0n, qDec));
                  const trader = l.args.trader ?? ZERO_ADDR;
                  if (trader !== ZERO_ADDR) discoveredWallets.add(trader);
                  const ts = await blockTs(l.blockNumber);
                  trades.push({
                    side: isBuy ? "Buy" : "Sell",
                    myrcAmount: myrcAmt,
                    usdAmount: myrcAmt * myrcUsd,
                    tokenAmount: tokAmt,
                    priceMyrc: tokAmt > 0 ? myrcAmt / tokAmt : 0,
                    trader,
                    txHash: l.transactionHash,
                    blockNumber: Number(l.blockNumber),
                    timestamp: ts,
                  });
                  feeEvents.push({
                    kind: isBuy ? "Buy Fee" : "Sell Fee",
                    myrcAmount: feeAmt,
                    creatorFeeMyrc: cFee,
                    actor: trader,
                    txHash: l.transactionHash,
                    timestamp: ts,
                  });
                  totalFeesMyrc += feeAmt;
                  totalCreatorFeesMyrc += cFee;
                  totalProtocolFeesMyrc += pFee;
                }
              } catch {}
            })(),
            (async () => {
              try {
                const logs = await getLogsChunked((fromBlock, toBlock) =>
                  client.getLogs({
                    address: poolAddr,
                    event: CREATOR_CLAIMED_EVENT,
                    fromBlock,
                    toBlock,
                  })
                );
                for (const l of logs) {
                  const ts = await blockTs(l.blockNumber);
                  const claimedAmt = Number(formatUnits(l.args.amountMyrc ?? 0n, qDec));
                  feeEvents.push({
                    kind: "Claim",
                    myrcAmount: claimedAmt,
                    creatorFeeMyrc: claimedAmt,
                    actor: l.args.recipient ?? ZERO_ADDR,
                    txHash: l.transactionHash,
                    timestamp: ts,
                  });
                }
              } catch {}
            })(),
          ]
        : []),
    ]);

    // Read live balances for discovered wallets
    const walletList = Array.from(discoveredWallets).slice(0, 60);
    const rawHolders = await Promise.all(
      walletList.map(async (w) => {
        try {
          const balRaw = await client.readContract({
            address: tokenAddr,
            abi: ERC20_BAL_ABI,
            functionName: "balanceOf",
            args: [w],
          });
          const balance = Number(formatUnits(balRaw, 18));
          if (balance <= 0) return null;
          let tag: TokenHolderItem["tag"];
          if (w.toLowerCase() === DEAD_ADDR.toLowerCase()) tag = "burned";
          else if (poolAddr && w.toLowerCase() === poolAddr.toLowerCase()) tag = "pool";
          else if (w.toLowerCase() === lpAddr.toLowerCase()) tag = "curve";
          else if (w.toLowerCase() === info.creator.toLowerCase()) tag = "creator";
          return {
            address: w,
            balance,
            sharePct: (balance / 1_000_000) * 100,
            tag,
          } as TokenHolderItem;
        } catch {
          return null;
        }
      })
    );

    const holders = rawHolders
      .filter((h): h is TokenHolderItem => h !== null)
      .sort((a, b) => b.balance - a.balance);

    const burnedHolder = holders.find((h) => h.tag === "burned");
    const poolHolder = holders.find((h) => h.tag === "pool" || h.tag === "curve");
    const creatorHolder = holders.find((h) => h.tag === "creator");
    const userHolders = holders.filter((h) => h.tag !== "burned" && h.tag !== "pool" && h.tag !== "curve");
    const top10Pct = userHolders.slice(0, 10).reduce((s, h) => s + h.sharePct, 0);

    trades.sort((a, b) => b.blockNumber - a.blockNumber || b.timestamp - a.timestamp);
    feeEvents.sort((a, b) => b.timestamp - a.timestamp);

    return NextResponse.json({
      ok: true,
      quoteToken: info.quoteToken,
      quoteSymbol: qMeta.symbol,
      quoteDecimals: qDec,
      complianceGated: info.complianceGated,
      trades: trades.slice(0, 60),
      holders: holders.slice(0, 30),
      holderSummary: {
        totalHolders: userHolders.length,
        top10Pct,
        poolPct: poolHolder?.sharePct ?? 0,
        creatorPct: creatorHolder?.sharePct ?? 0,
        burnedTokens: burnedHolder?.balance ?? 0,
      },
      feeEvents: feeEvents.slice(0, 40),
      feesSummary: {
        totalTrades: trades.length,
        totalFeesMyrc,
        creatorFeesMyrc: totalCreatorFeesMyrc,
        protocolFeesMyrc: totalProtocolFeesMyrc,
        burnedTokens: burnedHolder?.balance ?? 0,
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Token RPC query failed" },
      { status: 500 }
    );
  }
}
