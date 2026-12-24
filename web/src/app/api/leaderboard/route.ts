import { NextResponse } from "next/server";
import { createPublicClient, http, isAddress, type Address } from "viem";
import { teizaDevnetChain } from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export const dynamic = "force-dynamic";

const client = createPublicClient({
  chain: teizaDevnetChain,
  transport: http(TEIZA_NEXA_DEVNET.rpcUrl),
});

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
    const lookback = 25_000n;
    const fromBlock = head > lookback ? head - lookback : 0n;

    const discovered = new Set<Address>();
    let swaps = 0;
    let checkIns = 0;
    let faucetClaims = 0;

    async function scanLogs(target: string | undefined, bucket: "swap" | "checkin" | "faucet") {
      if (!target || !isAddress(target)) return;
      try {
        const logs = await client.getLogs({
          address: target as Address,
          fromBlock,
          toBlock: head,
        });
        for (const log of logs) {
          if (bucket === "swap") swaps++;
          if (bucket === "checkin") checkIns++;
          if (bucket === "faucet") faucetClaims++;
          if (log.topics[1] && log.topics[1].length === 66) {
            const candidate = `0x${log.topics[1].slice(26)}`;
            if (isAddress(candidate) && candidate !== "0x0000000000000000000000000000000000000000") {
              discovered.add(candidate as Address);
            }
          }
        }
      } catch {
        // RPC may cap eth_getLogs range on some nodes; fail gracefully
      }
    }

    await Promise.all([
      scanLogs(pioneerEnv, "checkin"),
      scanLogs(routerEnv, "swap"),
      scanLogs(faucetEnv, "faucet"),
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
