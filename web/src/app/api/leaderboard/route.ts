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
const MULTI_HOP_SWAPPED_EVENT = parseAbiItem(
  "event MultiHopSwapped(address indexed trader, address indexed recipient, address indexed tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut, uint256 hops)"
);
const TEST_PACK_CLAIMED_EVENT = parseAbiItem(
  "event TestPackClaimed(address indexed user, uint256 timestamp)"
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

export async function GET() {
  const pioneerEnv = process.env.NEXT_PUBLIC_ADDR_PIONEER;
  const routerEnv = process.env.NEXT_PUBLIC_ADDR_ROUTER;
  const faucetEnv = process.env.NEXT_PUBLIC_ADDR_FAUCET;

  if (!pioneerEnv || !isAddress(pioneerEnv)) {
    return NextResponse.json({
      ok: true,
      liveIndexed: false,
      blockNumber: null,
      onChainWallets: 0,
      eventsScanned: { swaps: 0, checkIns: 0, faucetClaims: 0 },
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

    const discovered = new Set<Address>();
    let swaps = 0;
    let checkIns = 0;
    let faucetClaims = 0;

    async function scanEventChunks(
      target: string | undefined,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      event: any,
      bucket: "swap" | "checkin" | "faucet"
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
              if (bucket === "swap") swaps++;
              if (bucket === "checkin") checkIns++;
              if (bucket === "faucet") faucetClaims++;
              if (log.topics[1] && log.topics[1].length === 66) {
                const candidate = `0x${log.topics[1].slice(26)}`;
                if (isAddress(candidate) && candidate.toLowerCase() !== ZERO_ADDR) {
                  discovered.add(candidate as Address);
                }
              }
            }
          } catch {
            // RPC may cap eth_getLogs range on some nodes; fail gracefully
          }
        })
      );
    }

    await Promise.all([
      scanEventChunks(pioneerEnv, CHECKED_IN_EVENT, "checkin"),
      scanEventChunks(pioneerEnv, SWAP_POINTS_EVENT, "checkin"),
      scanEventChunks(routerEnv, MULTI_HOP_SWAPPED_EVENT, "swap"),
      scanEventChunks(faucetEnv, TEST_PACK_CLAIMED_EVENT, "faucet"),
    ]);

    const liveEntries = await Promise.all(
      Array.from(discovered).slice(0, 40).map(async (addr) => {
        try {
          const p = await client.readContract({
            address: pioneerEnv as Address,
            abi: PIONEER_ABI,
            functionName: "profiles",
            args: [addr],
          });
          const pts = Number(p[3]);
          const streak = Number(p[0]);
          return {
            rank: 0,
            address: `${addr.slice(0, 6)}…${addr.slice(-4)}`,
            tier: (pts >= 250_000 ? "Sovereign" : pts >= 80_000 ? "Vanguard" : "Genesis") as
              | "Sovereign"
              | "Vanguard"
              | "Genesis",
            streakDays: streak,
            volumeUsd: 0,
            points: pts,
            liveOnChain: true,
          };
        } catch {
          return null;
        }
      })
    );

    const validLive = liveEntries.filter((e): e is NonNullable<typeof e> => e !== null && e.points > 0);
    const merged = validLive
      .sort((a, b) => b.points - a.points)
      .slice(0, 15)
      .map((r, i) => ({ ...r, rank: i + 1 }));

    return NextResponse.json({
      ok: true,
      liveIndexed: true,
      blockNumber: Number(head),
      onChainWallets: validLive.length,
      eventsScanned: { swaps, checkIns, faucetClaims },
      entries: merged,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({
      ok: true,
      liveIndexed: false,
      blockNumber: null,
      onChainWallets: 0,
      eventsScanned: { swaps: 0, checkIns: 0, faucetClaims: 0 },
      entries: [],
      error: err instanceof Error ? err.message : undefined,
      fetchedAt: new Date().toISOString(),
    });
  }
}
