import { NextRequest, NextResponse } from "next/server";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export const dynamic = "force-dynamic";

async function rpcCall(method: string, params: unknown[] = []): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(TEIZA_NEXA_DEVNET.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string };
    return typeof json.result === "string" ? json.result : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address");
  const validAddr = address && /^0x[a-fA-F0-9]{40}$/.test(address) ? address : null;

  const [blockHex, gasPriceHex, balanceHex, txCountHex] = await Promise.all([
    rpcCall("eth_blockNumber"),
    rpcCall("eth_gasPrice"),
    validAddr ? rpcCall("eth_getBalance", [validAddr, "latest"]) : Promise.resolve(null),
    validAddr ? rpcCall("eth_getTransactionCount", [validAddr, "latest"]) : Promise.resolve(null),
  ]);

  const ok = Boolean(blockHex);
  const blockNumber = blockHex ? Number.parseInt(blockHex, 16) : null;
  const gasPriceGwei = gasPriceHex ? Number(BigInt(gasPriceHex)) / 1e9 : null;
  const balanceTtt = balanceHex ? Number(BigInt(balanceHex)) / 1e18 : null;
  const txCount = txCountHex ? Number.parseInt(txCountHex, 16) : null;

  return NextResponse.json({
    ok,
    chainId: TEIZA_NEXA_DEVNET.chainId,
    network: TEIZA_NEXA_DEVNET.name,
    rpcUrl: TEIZA_NEXA_DEVNET.rpcUrl,
    explorerUrl: TEIZA_NEXA_DEVNET.explorerUrl,
    blockNumber,
    gasPriceGwei: gasPriceGwei !== null ? Number(gasPriceGwei.toFixed(4)) : null,
    finality: TEIZA_NEXA_DEVNET.finalityLabel,
    account: validAddr
      ? {
          address: validAddr,
          balanceTtt: balanceTtt !== null ? Number(balanceTtt.toFixed(4)) : null,
          txCount,
        }
      : null,
    fetchedAt: new Date().toISOString(),
  });
}
