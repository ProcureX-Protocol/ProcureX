#!/usr/bin/env node
/**
 * Swiez Verifiable TWAB Weekly Prize Draw (V2.9 Commit-Reveal)
 * ---------------------------------------------------------------------------
 * Discovers vault depositors from on-chain Deposited events, snapshots each
 * eligible user's cumulative TWAB ticket-seconds, commits a random secret hash
 * via SwiezTreasuryAndPrize.commitDrawSeed, waits for the next block,
 * computes the exact on-chain drawRef, selects a TWAB-weighted winner, and
 * settles via drawWeeklyWinnerWithReveal.
 *
 * Uses Foundry's `cast` CLI and Node's built-in `crypto` (zero npm packages).
 *
 * Required environment variables:
 *   RPC_URL         TEIZA RPC endpoint (e.g. https://rpc.devnet.teiza.com)
 *   TREASURY_PRIZE  SwiezTreasuryAndPrize V2.9 address
 *   VAULT           SwiezVault V2 address (must match prizeVaultByToken[TOKEN])
 *   TOKEN           Prize token address (e.g. MYRC)
 *
 * Required for live broadcasts (optional when DRY_RUN=1):
 *   PRIVATE_KEY     SwiezTreasuryAndPrize owner wallet key
 *
 * Optional:
 *   LOOKBACK_BLOCKS Default "250000"
 *   CHUNK_SIZE      Default "25000"
 *   DRY_RUN         Set "1" to run read-only simulation without broadcasting
 */

import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const {
  RPC_URL,
  PRIVATE_KEY,
  TREASURY_PRIZE,
  VAULT,
  TOKEN,
  LOOKBACK_BLOCKS = "250000",
  CHUNK_SIZE = "25000",
  DRY_RUN = "0",
} = process.env;

const isDryRun = DRY_RUN === "1";

const requiredEnv = {
  RPC_URL,
  TREASURY_PRIZE,
  VAULT,
  TOKEN,
  ...(isDryRun ? {} : { PRIVATE_KEY }),
};

for (const [k, v] of Object.entries(requiredEnv)) {
  if (!v) {
    console.error(`Missing required env var: ${k}`);
    process.exit(1);
  }
}

for (const [k, v] of Object.entries({ TREASURY_PRIZE, VAULT, TOKEN })) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(v.trim())) {
    console.error(`Invalid address for ${k}: ${v}`);
    process.exit(1);
  }
}

const treasuryAddr = TREASURY_PRIZE.trim();
const vaultAddr = VAULT.trim();
const tokenAddr = TOKEN.trim();
const lookbackBlocks = BigInt(Math.max(1, Number(LOOKBACK_BLOCKS) || 250000));
const chunkSize = BigInt(Math.max(1, Number(CHUNK_SIZE) || 25000));

function castCall(to, sig, ...args) {
  return execFileSync("cast", ["call", to, sig, ...args, "--rpc-url", RPC_URL], {
    encoding: "utf8",
  }).trim();
}

function castSend(to, sig, ...args) {
  if (isDryRun) {
    console.log(`[DRY_RUN] cast send ${to} "${sig}" ${args.join(" ")}`);
    return "";
  }
  const out = execFileSync(
    "cast",
    ["send", to, sig, ...args, "--rpc-url", RPC_URL, "--private-key", PRIVATE_KEY],
    { encoding: "utf8" }
  ).trim();
  console.log(out);
  return out;
}

function castKeccak(hexBytes) {
  return execFileSync("cast", ["keccak", hexBytes], { encoding: "utf8" }).trim();
}

function getBlockNumber() {
  return BigInt(
    execFileSync("cast", ["block-number", "--rpc-url", RPC_URL], {
      encoding: "utf8",
    }).trim()
  );
}

function getBlockHash(blockNum) {
  const out = execFileSync(
    "cast",
    ["block", blockNum.toString(), "--field", "hash", "--rpc-url", RPC_URL],
    { encoding: "utf8" }
  ).trim();
  if (!/^0x[a-fA-F0-9]{64}$/.test(out)) {
    throw new Error(`Unexpected block hash for block ${blockNum}: ${out}`);
  }
  return out;
}

function parseUint(raw) {
  return BigInt(raw.split(/\s+/)[0]);
}

function parseBool(raw) {
  const lower = raw.trim().toLowerCase();
  return lower === "true" || lower === "1";
}

function discoverDepositors(headBlock) {
  const startBlock = headBlock > lookbackBlocks ? headBlock - lookbackBlocks : 0n;
  const seen = new Set();

  for (let from = startBlock; from <= headBlock; from += chunkSize) {
    const to = from + chunkSize - 1n < headBlock ? from + chunkSize - 1n : headBlock;
    let rawLogs = "[]";
    try {
      rawLogs = execFileSync(
        "cast",
        [
          "logs",
          "--from-block",
          from.toString(),
          "--to-block",
          to.toString(),
          "--address",
          vaultAddr,
          "Deposited(address,uint256,uint256,uint256)",
          "--rpc-url",
          RPC_URL,
          "--json",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      ).trim();
    } catch (err) {
      console.warn(`Warning: cast logs failed for blocks ${from}-${to}: ${err.message}`);
      continue;
    }

    if (!rawLogs) continue;
    let logs = [];
    try {
      logs = JSON.parse(rawLogs);
    } catch {
      continue;
    }

    for (const log of logs) {
      const topic1 = log?.topics?.[1];
      if (typeof topic1 === "string" && /^0x[a-fA-F0-9]{64}$/.test(topic1)) {
        const addr = `0x${topic1.slice(26)}`.toLowerCase();
        if (addr !== "0x0000000000000000000000000000000000000000") {
          seen.add(addr);
        }
      }
    }
  }

  return Array.from(seen).sort();
}

function pickWeightedWinner(eligible, totalWeight, seedHex) {
  const ticket = BigInt(seedHex) % totalWeight;
  let running = 0n;
  for (const entry of eligible) {
    running += entry.weight;
    if (ticket < running) {
      return entry;
    }
  }
  return eligible[eligible.length - 1];
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const headBlock = getBlockNumber();

  const [prizeRaw, nextByTokenRaw, nextGlobalRaw, epochByTokenRaw, configuredVaultRaw] = [
    castCall(treasuryAddr, "weeklyPrizeBalance(address)(uint256)", tokenAddr),
    castCall(treasuryAddr, "nextDrawAtByToken(address)(uint256)", tokenAddr),
    castCall(treasuryAddr, "nextDrawAt()(uint256)"),
    castCall(treasuryAddr, "epochByToken(address)(uint256)", tokenAddr),
    castCall(treasuryAddr, "prizeVaultByToken(address)(address)", tokenAddr),
  ];

  const prizeBalance = parseUint(prizeRaw);
  const nextByToken = parseUint(nextByTokenRaw);
  const nextGlobal = parseUint(nextGlobalRaw);
  const readyAt = nextByToken > 0n ? nextByToken : nextGlobal;
  const nextEpoch = parseUint(epochByTokenRaw) + 1n;
  const configuredVault = configuredVaultRaw.trim().toLowerCase();

  if (
    configuredVault !== "0x0000000000000000000000000000000000000000" &&
    configuredVault !== vaultAddr.toLowerCase()
  ) {
    console.warn(
      `Warning: prizeVaultByToken[${tokenAddr}] is ${configuredVault}, but VAULT env is ${vaultAddr}.`
    );
  }

  const depositors = discoverDepositors(headBlock);
  const eligible = [];
  let totalWeight = 0n;

  for (const user of depositors) {
    const isElig = parseBool(castCall(vaultAddr, "isDrawEligible(address)(bool)", user));
    let weight = 0n;
    try {
      weight = parseUint(castCall(vaultAddr, "currentEpochTicketSeconds(address)(uint256)", user));
    } catch {
      // Fallback for V2.9 Devnet vault deployments without epoch accumulator
      weight = parseUint(castCall(vaultAddr, "currentTicketSeconds(address)(uint256)", user));
    }
    if (isElig && weight > 0n) {
      eligible.push({ address: user, weight });
      totalWeight += weight;
    }
  }

  const readyIso = new Date(Number(readyAt) * 1000).toISOString();
  const drawReady = nowSec >= readyAt;

  console.log("=== Swiez TWAB Weekly Prize Draw Summary ===");
  console.log(`Mode:                ${isDryRun ? "DRY_RUN (read-only)" : "LIVE"}`);
  console.log(`Head block:          ${headBlock.toString()}`);
  console.log(`Token:               ${tokenAddr}`);
  console.log(`Vault:               ${vaultAddr}`);
  console.log(`Next Epoch:          #${nextEpoch.toString()}`);
  console.log(`Prize Balance (wei): ${prizeBalance.toString()}`);
  console.log(`Draw Ready At:       ${readyAt.toString()} (${readyIso}) [${drawReady ? "READY" : "WAITING"}]`);
  console.log(`Depositors Scanned:  ${depositors.length}`);
  console.log(`Eligible Depositors: ${eligible.length}`);
  console.log(`Total TWAB Weight:   ${totalWeight.toString()} ticket-seconds`);

  const secret = `0x${crypto.randomBytes(32).toString("hex")}`;
  const secretHash = castKeccak(secret);

  if (isDryRun) {
    if (eligible.length > 0 && totalWeight > 0n) {
      const simWinner = pickWeightedWinner(eligible, totalWeight, secretHash);
      const pct = Number((simWinner.weight * 10000n) / totalWeight) / 100;
      console.log(`Simulated Winner:    ${simWinner.address} (TWAB share ${pct.toFixed(2)}%)`);
      console.log(`[DRY_RUN] commitHash=${secretHash}`);
      castSend(treasuryAddr, "commitDrawSeed(address,bytes32)", tokenAddr, secretHash);
      castSend(
        treasuryAddr,
        "drawWeeklyWinnerWithReveal(address,address,bytes32)",
        tokenAddr,
        simWinner.address,
        secret
      );
    } else {
      console.log("No eligible depositors with positive TWAB weight yet; simulation complete.");
    }
    return;
  }

  if (prizeBalance === 0n) {
    console.log("Prize pool balance is 0; skipping live draw.");
    return;
  }
  if (!drawReady) {
    console.log(`Draw cooldown active (${(readyAt - nowSec).toString()}s remaining); skipping.`);
    return;
  }
  if (eligible.length === 0 || totalWeight === 0n) {
    console.log("No eligible TWAB depositors found; skipping live draw.");
    return;
  }

  console.log(`Committing draw seed hash ${secretHash} for epoch #${nextEpoch.toString()}...`);
  castSend(treasuryAddr, "commitDrawSeed(address,bytes32)", tokenAddr, secretHash);

  const commitBlock = parseUint(
    castCall(treasuryAddr, "drawCommitBlockByToken(address)(uint64)", tokenAddr)
  );
  if (commitBlock === 0n) {
    throw new Error("drawCommitBlockByToken returned 0 after commitDrawSeed.");
  }

  console.log(`Committed at block ${commitBlock.toString()}. Waiting for a subsequent block...`);
  const deadlineMs = Date.now() + 60_000;
  let currentBlock = getBlockNumber();
  while (currentBlock <= commitBlock && Date.now() < deadlineMs) {
    await sleepMs(2_000);
    currentBlock = getBlockNumber();
  }
  if (currentBlock <= commitBlock) {
    throw new Error(`Timed out waiting for block > ${commitBlock.toString()} (head=${currentBlock.toString()}).`);
  }

  const commitBlockHash = getBlockHash(commitBlock);
  // Matches SwiezTreasuryAndPrize: keccak256(abi.encodePacked(secret, blockhash(commitBlock), token, nextEp))
  const packedHex =
    "0x" +
    secret.slice(2).toLowerCase() +
    commitBlockHash.slice(2).toLowerCase() +
    tokenAddr.slice(2).toLowerCase() +
    nextEpoch.toString(16).padStart(64, "0");

  const drawRef = castKeccak(packedHex);
  const winner = pickWeightedWinner(eligible, totalWeight, drawRef);
  const sharePct = Number((winner.weight * 10000n) / totalWeight) / 100;

  console.log(`Commit Block Hash:   ${commitBlockHash}`);
  console.log(`Derived drawRef:     ${drawRef}`);
  console.log(`Selected Winner:     ${winner.address} (TWAB share ${sharePct.toFixed(2)}%)`);
  console.log("Revealing seed and settling drawWeeklyWinnerWithReveal...");

  castSend(
    treasuryAddr,
    "drawWeeklyWinnerWithReveal(address,address,bytes32)",
    tokenAddr,
    winner.address,
    secret
  );

  console.log("=== Weekly Draw Settled ===");
  console.log(`Epoch:       #${nextEpoch.toString()}`);
  console.log(`Winner:      ${winner.address}`);
  console.log(`TWAB Share:  ${sharePct.toFixed(2)}%`);
  console.log(`CommitBlock: ${commitBlock.toString()}`);
  console.log(`DrawRef:     ${drawRef}`);
  console.log(`Secret:      ${secret}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
