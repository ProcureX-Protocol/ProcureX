import { NextResponse } from "next/server";
import { createPublicClient, http, isAddress, parseAbiItem, type Address } from "viem";
import { teizaDevnetChain } from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export const dynamic = "force-dynamic";

const client = createPublicClient({
  chain: teizaDevnetChain,
  transport: http(TEIZA_NEXA_DEVNET.rpcUrl),
});

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

const CHECKED_IN_EVENT = parseAbiItem(
  "event CheckedIn(address indexed user, uint64 streakDays, uint256 pointsAwarded)"
);
const SWAP_POINTS_EVENT = parseAbiItem(
  "event SwapPointsAwarded(address indexed user, uint256 pointsAwarded)"
);
const REFERRAL_ACTIVATED_EVENT = parseAbiItem(
  "event ReferralActivated(address indexed user, address indexed referrer, uint256 bonus)"
);
const MULTI_HOP_SWAPPED_EVENT = parseAbiItem(
  "event MultiHopSwapped(address indexed trader, address indexed recipient, address indexed tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut, uint256 hops)"
);
const TEST_PACK_CLAIMED_EVENT = parseAbiItem(
  "event TestPackClaimed(address indexed user, uint256 timestamp)"
);
const TOKEN_LAUNCHED_EVENT = parseAbiItem(
  "event TokenLaunched(address indexed token, address indexed quoteToken, address indexed creator, address creatorFeeRecipient, string name, string symbol, string metadataURI, bool v3Instant)"
);
const CURVE_BOUGHT_EVENT = parseAbiItem(
  "event CurveBought(address indexed token, address indexed buyer, uint256 quoteIn, uint256 tokensOut, uint256 feeQuote, uint256 creatorFeeQuote)"
);
const CURVE_SOLD_EVENT = parseAbiItem(
  "event CurveSold(address indexed token, address indexed seller, uint256 tokensIn, uint256 quoteOut, uint256 feeQuote, uint256 creatorFeeQuote)"
);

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
] as const;

export async function GET(request: Request) {
  const pioneerEnv = process.env.NEXT_PUBLIC_ADDR_PIONEER;
  const routerEnv = process.env.NEXT_PUBLIC_ADDR_ROUTER;
  const faucetEnv = process.env.NEXT_PUBLIC_ADDR_FAUCET;
  const launchpadEnv = process.env.NEXT_PUBLIC_ADDR_LAUNCHPAD;

  const { searchParams } = new URL(request.url);
  const rawQueryAddr = searchParams.get("address")?.trim() ?? "";
  const queryAddress: Address | null =
    rawQueryAddr && isAddress(rawQueryAddr) && rawQueryAddr.toLowerCase() !== ZERO_ADDR
      ? (rawQueryAddr as Address)
      : null;
  const queryLower = queryAddress ? queryAddress.toLowerCase() : null;

  if (!pioneerEnv || !isAddress(pioneerEnv)) {
    return NextResponse.json({
      ok: true,
      liveIndexed: false,
      blockNumber: null,
      onChainWallets: 0,
      eventsScanned: {
        swaps: 0,
        checkIns: 0,
        swapPointEvents: 0,
        referralActivations: 0,
        faucetClaims: 0,
      },
      userActivity: null,
      entries: [],
      fetchedAt: new Date().toISOString(),
    });
  }

  try {
    const head = await client.getBlockNumber();
    const totalLookback = 100_000n;
    const chunkSize = 25_000n;
    const startBlock = head > totalLookback ? head - totalLookback : 0n;

    const ranges: Array<{ fromBlock: bigint; toBlock: bigint }> = [];
    for (let from = startBlock; from <= head; from += chunkSize) {
      const to = from + chunkSize - 1n < head ? from + chunkSize - 1n : head;
      ranges.push({ fromBlock: from, toBlock: to });
    }

    const discovered = new Map<string, Address>();
    const swapPointsByWallet = new Map<string, number>();
    const swapsByWallet = new Map<string, number>();

    let swaps = 0;
    let checkIns = 0;
    let swapPointEvents = 0;
    let referralActivations = 0;
    let faucetClaims = 0;

    let userCheckInsCount = 0;
    let userFaucetClaims = 0;
    let userLaunchpadTrades = 0;
    let userTokensLaunched = 0;

    function addDiscovered(raw: string | undefined) {
      if (!raw || !isAddress(raw)) return;
      const lower = raw.toLowerCase();
      if (lower === ZERO_ADDR) return;
      if (!discovered.has(lower)) {
        discovered.set(lower, raw as Address);
      }
    }

    function addrFromTopic(topic: string | undefined): string | undefined {
      if (!topic || topic.length !== 66) return undefined;
      return `0x${topic.slice(26)}`;
    }

    async function scanEventChunks(
      target: string | undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      event: any,
      bucket: "checkin" | "swapPoints" | "referral" | "swap" | "faucet"
    ) {
      if (!target || !isAddress(target)) return;
      await Promise.all(
        ranges.map(async ({ fromBlock, toBlock }) => {
          try {
            const logs = await client.getLogs({
              address: target as Address,
              event,
              fromBlock,
              toBlock,
            });
            for (const log of logs) {
              const topic1Addr = addrFromTopic(log.topics[1]);
              const topic2Addr = addrFromTopic(log.topics[2]);

              if (bucket === "checkin") {
                checkIns++;
                addDiscovered(topic1Addr);
                if (queryLower && topic1Addr?.toLowerCase() === queryLower) {
                  userCheckInsCount++;
                }
              } else if (bucket === "swapPoints") {
                swapPointEvents++;
                addDiscovered(topic1Addr);
                if (topic1Addr && isAddress(topic1Addr)) {
                  const lower = topic1Addr.toLowerCase();
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const pts = Number((log as any).args?.pointsAwarded ?? 0n);
                  swapPointsByWallet.set(lower, (swapPointsByWallet.get(lower) ?? 0) + pts);
                }
              } else if (bucket === "referral") {
                referralActivations++;
                addDiscovered(topic1Addr);
                addDiscovered(topic2Addr);
              } else if (bucket === "swap") {
                swaps++;
                addDiscovered(topic1Addr);
                if (topic1Addr && isAddress(topic1Addr)) {
                  const lower = topic1Addr.toLowerCase();
                  swapsByWallet.set(lower, (swapsByWallet.get(lower) ?? 0) + 1);
                }
              } else if (bucket === "faucet") {
                // Count telemetry only; never add faucet-only Sybil wallets into discovered leaderboard set
                faucetClaims++;
                if (queryLower && topic1Addr?.toLowerCase() === queryLower) {
                  userFaucetClaims++;
                }
              }
            }
          } catch {
            // RPC may cap eth_getLogs range on some nodes; fail gracefully
          }
        })
      );
    }

    async function scanLaunchpadForUser() {
      if (!queryAddress || !launchpadEnv || !isAddress(launchpadEnv)) return;
      await Promise.all(
        ranges.map(async ({ fromBlock, toBlock }) => {
          const [launchedRes, boughtRes, soldRes] = await Promise.allSettled([
            client.getLogs({
              address: launchpadEnv as Address,
              event: TOKEN_LAUNCHED_EVENT,
              args: { creator: queryAddress },
              fromBlock,
              toBlock,
            }),
            client.getLogs({
              address: launchpadEnv as Address,
              event: CURVE_BOUGHT_EVENT,
              args: { buyer: queryAddress },
              fromBlock,
              toBlock,
            }),
            client.getLogs({
              address: launchpadEnv as Address,
              event: CURVE_SOLD_EVENT,
              args: { seller: queryAddress },
              fromBlock,
              toBlock,
            }),
          ]);
          if (launchedRes.status === "fulfilled") userTokensLaunched += launchedRes.value.length;
          if (boughtRes.status === "fulfilled") userLaunchpadTrades += boughtRes.value.length;
          if (soldRes.status === "fulfilled") userLaunchpadTrades += soldRes.value.length;
        })
      );
    }

    await Promise.all([
      scanEventChunks(pioneerEnv, CHECKED_IN_EVENT, "checkin"),
      scanEventChunks(pioneerEnv, SWAP_POINTS_EVENT, "swapPoints"),
      scanEventChunks(pioneerEnv, REFERRAL_ACTIVATED_EVENT, "referral"),
      scanEventChunks(routerEnv, MULTI_HOP_SWAPPED_EVENT, "swap"),
      scanEventChunks(faucetEnv, TEST_PACK_CLAIMED_EVENT, "faucet"),
      scanLaunchpadForUser(),
    ]);

    const walletList = Array.from(discovered.values()).slice(0, 100);
    const liveEntries: Array<{
      rank: number;
      address: string;
      fullAddress: string;
      tier: "Sovereign" | "Vanguard" | "Genesis";
      streakDays: number;
      referralsCount: number;
      swapPoints: number;
      verifiedTrader: boolean;
      volumeUsd: number;
      points: number;
      liveOnChain: true;
    }> = [];

    const batchSize = 25;
    for (let i = 0; i < walletList.length; i += batchSize) {
      const batch = walletList.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (addr) => {
          try {
            const p = await client.readContract({
              address: pioneerEnv as Address,
              abi: PIONEER_ABI,
              functionName: "profiles",
              args: [addr],
            });
            const lower = addr.toLowerCase();
            const pts = Number(p[3]);
            const streak = Number(p[0]);
            const referralsCount = Number(p[2]);
            const swapPoints = swapPointsByWallet.get(lower) ?? 0;
            const swapsCount = swapsByWallet.get(lower) ?? 0;
            return {
              rank: 0,
              address: `${addr.slice(0, 6)}…${addr.slice(-4)}`,
              fullAddress: addr,
              tier: (pts >= 250_000 ? "Sovereign" : pts >= 80_000 ? "Vanguard" : "Genesis") as
                | "Sovereign"
                | "Vanguard"
                | "Genesis",
              streakDays: streak,
              referralsCount,
              swapPoints,
              verifiedTrader: swapPoints > 0 || swapsCount > 0,
              volumeUsd: 0,
              points: pts,
              liveOnChain: true as const,
            };
          } catch {
            return null;
          }
        })
      );
      for (const item of results) {
        if (item && item.points > 0) liveEntries.push(item);
      }
    }

    const merged = liveEntries
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.swapPoints - a.swapPoints ||
          b.streakDays - a.streakDays
      )
      .slice(0, 25)
      .map((r, i) => ({ ...r, rank: i + 1 }));

    const userActivity = queryAddress && queryLower
      ? {
          address: queryAddress,
          swapsCount: swapsByWallet.get(queryLower) ?? 0,
          swapPointsEarned: swapPointsByWallet.get(queryLower) ?? 0,
          checkInsCount: userCheckInsCount,
          faucetClaims: userFaucetClaims,
          launchpadTrades: userLaunchpadTrades,
          tokensLaunched: userTokensLaunched,
        }
      : null;

    return NextResponse.json({
      ok: true,
      liveIndexed: true,
      blockNumber: Number(head),
      onChainWallets: liveEntries.length,
      eventsScanned: {
        swaps,
        checkIns,
        swapPointEvents,
        referralActivations,
        faucetClaims,
      },
      userActivity,
      entries: merged,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({
      ok: true,
      liveIndexed: false,
      blockNumber: null,
      onChainWallets: 0,
      eventsScanned: {
        swaps: 0,
        checkIns: 0,
        swapPointEvents: 0,
        referralActivations: 0,
        faucetClaims: 0,
      },
      userActivity: null,
      entries: [],
      error: err instanceof Error ? err.message : undefined,
      fetchedAt: new Date().toISOString(),
    });
  }
}
