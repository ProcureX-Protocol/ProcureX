#!/usr/bin/env node
/**
 * ProcureX Automated Revenue Split & TWAP Buyback Keeper (V2.9 Multi-Quote)
 * ---------------------------------------------------------------------------
 * Runs via cron or GitHub Actions (e.g., hourly: `0 * * * *`).
 * Uses Foundry's `cast` CLI so no extra npm packages are required.
 *
 * Required environment variables (NEVER hardcode secrets in this file):
 *   RPC_URL         TEIZA RPC endpoint (e.g. https://rpc.devnet.teiza.com)
 *   PRIVATE_KEY     Dedicated low-balance keeper wallet (pays gas only)
 *   TREASURY_PRIZE  ProcureXTreasuryAndPrize address
 *   BUYBACK         ProcureXBuyback address
 *   ROUTER          ProcureXRouter address
 *   MYRC            MYRC token address (canonical buybackAsset)
 *   TEIZA           TEIZA token address
 *
 * Optional:
 *   LAUNCHPAD           ProcureXLaunchpad V2.9 address (auto-discovers all quote tokens)
 *   EXTRA_QUOTE_TOKENS  Comma-separated additional quote token addresses to distribute
 *   SLIPPAGE_BPS        Default 300 (3.00%)
 *   DRY_RUN             Set "1" to log actions without broadcasting
 */

import { execFileSync } from "node:child_process";

const {
  RPC_URL,
  PRIVATE_KEY,
  TREASURY_PRIZE,
  BUYBACK,
  ROUTER,
  MYRC,
  TEIZA,
  LAUNCHPAD,
  EXTRA_QUOTE_TOKENS = "",
  SLIPPAGE_BPS = "300",
  DRY_RUN = "0",
} = process.env;

const requiredEnv = {
  RPC_URL,
  TREASURY_PRIZE,
  BUYBACK,
  ROUTER,
  MYRC,
  TEIZA,
  ...(DRY_RUN === "1" ? {} : { PRIVATE_KEY }),
};

for (const [k, v] of Object.entries(requiredEnv)) {
  if (!v) {
    console.error(`Missing required env var: ${k}`);
    process.exit(1);
  }
}

function castCall(to, sig, ...args) {
  const out = execFileSync("cast", ["call", to, sig, ...args, "--rpc-url", RPC_URL], {
    encoding: "utf8",
  }).trim();
  return out;
}

function castSend(to, sig, ...args) {
  if (DRY_RUN === "1") {
    console.log(`[DRY_RUN] cast send ${to} "${sig}" ${args.join(" ")}`);
    return;
  }
  const out = execFileSync(
    "cast",
    ["send", to, sig, ...args, "--rpc-url", RPC_URL, "--private-key", PRIVATE_KEY],
    { encoding: "utf8" }
  ).trim();
  console.log(out);
}

function parseUint(raw) {
  const firstToken = raw.split(/\s+/)[0];
  return BigInt(firstToken);
}

function collectQuoteTokens() {
  const seen = new Set();
  const list = [];
  const push = (addr) => {
    const trimmed = String(addr || "").trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(trimmed);
  };

  push(MYRC);

  if (LAUNCHPAD && /^0x[a-fA-F0-9]{40}$/.test(LAUNCHPAD.trim())) {
    const lpAddr = LAUNCHPAD.trim();
    for (let i = 0; i < 64; i++) {
      try {
        const quoteAddr = castCall(lpAddr, "supportedQuotes(uint256)(address)", String(i));
        if (!/^0x[a-fA-F0-9]{40}$/.test(quoteAddr)) break;
        push(quoteAddr);
      } catch {
        break;
      }
    }
  }

  for (const extra of EXTRA_QUOTE_TOKENS.split(",")) {
    push(extra);
  }

  return list;
}

async function main() {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const deadline = now + 15n * 60n;

  // Step 1: Distribute pending fees for MYRC (50/30/20) and every non-MYRC quote token (70/30/0)
  const quoteTokens = collectQuoteTokens();
  for (const tokenAddr of quoteTokens) {
    const isMyrc = tokenAddr.toLowerCase() === MYRC.toLowerCase();
    const tpBal = parseUint(castCall(tokenAddr, "balanceOf(address)(uint256)", TREASURY_PRIZE));
    const prizeReserved = parseUint(
      castCall(TREASURY_PRIZE, "weeklyPrizeBalance(address)(uint256)", tokenAddr)
    );
    const pendingDistribute = tpBal > prizeReserved ? tpBal - prizeReserved : 0n;

    if (pendingDistribute > 0n) {
      const splitLabel = isMyrc ? "50/30/20 MYRC" : "70/30/0 non-MYRC";
      console.log(`Distributing ${pendingDistribute.toString()} wei of ${tokenAddr} (${splitLabel})...`);
      castSend(TREASURY_PRIZE, "distribute(address)", tokenAddr);
    } else {
      console.log(`No pending fees to distribute for ${tokenAddr}.`);
    }
  }

  // Step 2: Execute TWAP Buyback & Burn if cooldown elapsed & MYRC vault funded
  const bbBal = parseUint(castCall(MYRC, "balanceOf(address)(uint256)", BUYBACK));
  const maxPer = parseUint(castCall(BUYBACK, "maxMyrcPerBuyback()(uint256)"));
  const lastAt = parseUint(castCall(BUYBACK, "lastBuybackAt()(uint256)"));
  const minInterval = parseUint(castCall(BUYBACK, "minInterval()(uint256)"));
  const readyAt = lastAt + minInterval;

  if (bbBal === 0n) {
    console.log("Buyback vault MYRC balance is 0.");
    return;
  }
  if (now < readyAt) {
    console.log(`Cooldown active until unix ${readyAt.toString()} (${(readyAt - now).toString()}s left).`);
    return;
  }

  const amount = bbBal > maxPer ? maxPer : bbBal;
  const quoteOut = castCall(
    ROUTER,
    "quoteExactIn(address[],uint256)(uint256,uint256)",
    `[${MYRC},${TEIZA}]`,
    amount.toString()
  );
  const quotedTeiza = parseUint(quoteOut);
  const keepBps = BigInt(Math.max(8000, Math.min(9990, 10000 - Number(SLIPPAGE_BPS))));
  const minTokensOut = (quotedTeiza * keepBps) / 10000n;

  if (minTokensOut === 0n) {
    console.log("Quoted buyback output is 0; skipping.");
    return;
  }

  console.log(
    `Executing buyback: ${amount.toString()} wei MYRC -> min ${minTokensOut.toString()} wei TEIZA burned to 0xdead...`
  );
  castSend(
    BUYBACK,
    "executeBuyback(uint256,uint256,uint256)",
    amount.toString(),
    minTokensOut.toString(),
    deadline.toString()
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
