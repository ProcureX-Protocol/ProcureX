import { ONCHAIN_ADDRESSES } from "./onchain";
import { LIQUIDITY_POOLS, TEIZA_NEXA_DEVNET, TOKEN_LIST, YIELD_VAULTS } from "./teiza";

export interface DeployedContractEntry {
  group: "Core" | "Tokens" | "Pools" | "Vaults";
  label: string;
  note: string;
  address: string;
}

export function getDeployedContractsList(): DeployedContractEntry[] {
  const list: DeployedContractEntry[] = [];
  const push = (
    group: DeployedContractEntry["group"],
    label: string,
    note: string,
    addr: string | null | undefined
  ) => {
    if (addr) list.push({ group, label, note, address: addr });
  };

  push("Core", "SwiezLaunchpad V2.10", "Multi-quote bonding curve, V3 instant pool, stock/RWA SSDID pairing, 2-hop/3-hop Zap with path compliance", ONCHAIN_ADDRESSES.launchpad);
  push("Core", "SwiezRouter V2.10", "Multi-hop FX and RWA swap router with resolveZapPath & strict volume gating", ONCHAIN_ADDRESSES.router);
  push("Core", "SwiezTreasuryAndPrize V2.10", "50/30/20 MYRC splitter with buybackAsset gate, strict commit-reveal draws & auto epoch advance", ONCHAIN_ADDRESSES.treasuryPrize);
  push("Core", "SwiezBuyback", "TWAP buyback and burn to 0xdead", ONCHAIN_ADDRESSES.buyback);
  push("Core", "SwiezPoolFactory", "Deploys LaunchToken ERC-20s and graduated constant product pools", ONCHAIN_ADDRESSES.poolFactory);
  push("Core", "ComplianceRegistry", "ERC-3643 / SSDID identity registry", ONCHAIN_ADDRESSES.registry);
  push("Core", "SwiezFaucet", "Devnet test token pack faucet", ONCHAIN_ADDRESSES.faucet);
  push("Core", "SwiezPioneer V2.10", "Volume-gated swap points, daily streaks & anti-Sybil real-activity referrals", ONCHAIN_ADDRESSES.pioneer);
  push("Core", "WTTT", "Wrapped native TTT", ONCHAIN_ADDRESSES.wttt);

  for (const t of TOKEN_LIST) {
    push(
      "Tokens",
      t.symbol,
      `${t.standard} · ${t.decimals} decimals · ${t.complianceTier}`,
      ONCHAIN_ADDRESSES.tokens[t.symbol]
    );
  }

  for (const p of LIQUIDITY_POOLS) {
    push(
      "Pools",
      p.pairLabel,
      `${(p.feeBps / 100).toFixed(2)}% fee · ${p.stableCurve ? "StableSwap A=50" : "Constant product"} · ${p.complianceMode}`,
      ONCHAIN_ADDRESSES.pools[p.id]
    );
  }

  for (const v of YIELD_VAULTS) {
    push("Vaults", v.name, `${v.symbol} · ${v.shariahStructure}`, ONCHAIN_ADDRESSES.vaults[v.id]);
  }

  return list;
}

export function buildLlmsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  const lines = [
    "# Swiez",
    "",
    "> Sovereign FX DEX, dual mode (Permissionless + ERC-3643/SSDID) liquidity hub, 1:1 principal protected No Loss Prize Vaults, and V2.10 multi-quote (MYRC, USDC, TTT, SUKUK, XAUm, future tokenized stocks) launchpad on TEIZA NEXA Devnet.",
    "",
    "## Network",
    `- Name: ${TEIZA_NEXA_DEVNET.name}`,
    `- Chain ID: ${TEIZA_NEXA_DEVNET.chainId} (${TEIZA_NEXA_DEVNET.chainIdHex})`,
    `- RPC URL: ${TEIZA_NEXA_DEVNET.rpcUrl}`,
    `- Explorer: ${TEIZA_NEXA_DEVNET.explorerUrl}`,
    `- Official TTT Faucet: ${TEIZA_NEXA_DEVNET.faucetUrl}`,
    "",
    "## Docs & Machine Readable Endpoints",
    `- [In-app Docs](${base}/docs): Live contracts, mechanics, REST API, and MCP guide`,
    `- [Full Protocol Spec](${base}/llms-full.txt): Complete addresses, pool configs, launchpad math, and MCP tool schemas`,
    `- [MCP Server (Streamable HTTP)](${base}/api/mcp): Non-custodial JSON-RPC 2.0 MCP endpoint (GET for discovery, POST for tools)`,
    `- [Network Telemetry API](${base}/api/network): Live block number and gas price`,
    `- [Token Analytics API](${base}/api/token/{address}): Live trades, holders, and fee activity`,
    `- [Leaderboard API](${base}/api/leaderboard): Live on-chain Pioneer Season 1 scores`,
    "",
    "## Core Contracts (TEIZA NEXA Devnet)",
    `- SwiezLaunchpad V2.10: ${ONCHAIN_ADDRESSES.launchpad ?? "not configured"}`,
    `- SwiezRouter: ${ONCHAIN_ADDRESSES.router ?? "not configured"}`,
    `- SwiezTreasuryAndPrize: ${ONCHAIN_ADDRESSES.treasuryPrize ?? "not configured"}`,
    `- SwiezBuyback: ${ONCHAIN_ADDRESSES.buyback ?? "not configured"}`,
    `- ComplianceRegistry: ${ONCHAIN_ADDRESSES.registry ?? "not configured"}`,
    `- SwiezFaucet: ${ONCHAIN_ADDRESSES.faucet ?? "not configured"}`,
    `- SwiezPioneer: ${ONCHAIN_ADDRESSES.pioneer ?? "not configured"}`,
    "",
    "## MCP Tools (Non-Custodial)",
    "- get_protocol_overview: Network info, live TVL, prize pool, buyback burn stats, and deployed addresses",
    "- list_pools: Live pool reserves, StableFX A=50 flags, fee bps, and ERC-3643 tiers",
    "- quote_swap: Live on-chain quote from SwiezRouter.quoteExactIn",
    "- list_launches: Live V2.10 multi-quote bonding curve and V3 instant pool token launches",
    "- get_token_details: Live token spot state, graduation progress, LP reserves, and optional buy/sell quotes",
    "- build_unsigned_tx: Encodes unsigned calldata (to, data, value) for swaps, LP add/remove, launches, creator fee claims, or vault deposit/withdraw",
  ];
  return lines.join("\n");
}

export function buildLlmsFullTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  const contracts = getDeployedContractsList();

  const sections = [
    "# Swiez Full Protocol Specification",
    "",
    "## Overview",
    "Swiez combines a Ringgit StableSwap FX engine (MYRC/USDC and MYRC/USDT with amplification A=50), dual mode Permissionless and ERC-3643/SSDID pools, Shariah aligned 1:1 principal protected per-epoch TWAB No Loss Prize Vaults, a 50/30/20 Treasury/Prize/Buyback revenue flywheel with buybackAsset gating (non-MYRC routes 70% Treasury / 30% Prize / 0% Buyback), and a V2.10 multi-quote (MYRC, USDC, TTT, SUKUK, XAUm, future tokenized stocks) bonding curve + V3 instant locked pool launchpad on TEIZA NEXA.",
    "",
    "## Network",
    `- Name: ${TEIZA_NEXA_DEVNET.name}`,
    `- Chain ID: ${TEIZA_NEXA_DEVNET.chainId} (${TEIZA_NEXA_DEVNET.chainIdHex})`,
    `- Native Gas: ${TEIZA_NEXA_DEVNET.nativeCurrency.symbol} (${TEIZA_NEXA_DEVNET.nativeCurrency.decimals} decimals)`,
    `- RPC URL: ${TEIZA_NEXA_DEVNET.rpcUrl}`,
    `- Explorer: ${TEIZA_NEXA_DEVNET.explorerUrl}`,
    `- Faucet: ${TEIZA_NEXA_DEVNET.faucetUrl}`,
    "",
    "## Deployed Contract Addresses",
    ...contracts.map((c) => `- [${c.group}] ${c.label}: ${c.address} (${c.note})`),
    "",
    "## Token Metadata",
    ...TOKEN_LIST.map(
      (t) =>
        `- ${t.symbol} (${t.name}): ${t.decimals} decimals, standard=${t.standard}, compliance=${t.complianceTier}, address=${ONCHAIN_ADDRESSES.tokens[t.symbol] ?? "n/a"}`
    ),
    "",
    "## Liquidity Pools",
    ...LIQUIDITY_POOLS.map(
      (p) =>
        `- ${p.id} (${p.pairLabel}): feeBps=${p.feeBps}, curve=${p.stableCurve ? "StableSwap A=50" : "Constant product"}, compliance=${p.complianceMode}, address=${ONCHAIN_ADDRESSES.pools[p.id] ?? "n/a"}`
    ),
    "",
    "## Prize Vaults",
    ...YIELD_VAULTS.map(
      (v) =>
        `- ${v.id} (${v.name}, ${v.symbol}): asset=${v.asset}, prizeMultiplier=${v.prizeMultiplier}x, compliance=${v.complianceMode}, address=${ONCHAIN_ADDRESSES.vaults[v.id] ?? "n/a"}`
    ),
    "",
    "## Launchpad V2.10 Multi-Quote & Stock/RWA Pairing Mechanics",
    "- Supported quote assets (whitelisted via configureQuoteAsset): MYRC (18 dec), USDC (6 dec), TTT (WTTT, 18 dec), SUKUK (18 dec, SSDID), XAUm (18 dec, SSDID), plus future tokenized stocks",
    "- Total supply: 1,000,000 fixed immutable ERC-20 tokens (18 decimals) deployed via SwiezPoolFactory",
    "- Immutable per-launch curve snapshots: virtualQuote and graduationTarget locked at creation",
    "- Graduation continuity: excess uncirculated tokens burned to 0xdead for 0.00% price drop",
    "- Base swap fee: 1.00% charged strictly in the paired quote asset (70% creator / 30% protocol)",
    "- Creator fee claims: claimCreatorFeesFor(quoteToken) pays creators directly in the paired quote asset",
    "- Anti-snipe window: linear decay from 5.00% to 1.00% over 60 seconds; cumulative opening max wallet 50,000 tokens (5%)",
    "- Two-way 2-hop and 3-hop Auto Zap: buyWithToken and sellToToken route via SwiezRouter (with minQuoteFromZap MEV guard)",
    "- V3 Instant Pool: launchInstantPoolWithQuote skips curve, locks 100% initial LP at 0xdead",
    "- Compliance gating: regulated RWA and stock quote pairs enforce SSDID verification end-to-end across curve, fee recipients, and graduated pools",
    "",
    "## Protocol Flywheel (50 / 30 / 20 & buybackAsset Gate)",
    "- SwiezTreasuryAndPrize checks buybackAsset (official MYRC): MYRC protocol fees split 50% Treasury, 30% Weekly No Loss Prize Pool, 20% Buyback Vault",
    "- Non-MYRC quote tokens bypass SwiezBuyback and split 70% Treasury / 30% per-token Weekly Prize Pool so foreign quote tokens never get stranded",
    "- SwiezBuyback enforces cooldown (default 60 min) and per-execution MEV cap (default 10,000 MYRC), burning bought WTTT (TTT) to 0xdead",
    "- Automated off-chain keeper script: contracts/script/keeper-buyback.mjs",
    "",
    "## REST API Endpoints",
    `- GET ${base}/api/network?address=0x... : Chain block, gas price, optional TTT balance and tx count`,
    `- GET ${base}/api/token/{address} : Live trades, holders, and fee events for a launchpad token`,
    `- GET ${base}/api/leaderboard : Live on-chain Pioneer Season 1 leaderboard`,
    `- POST ${base}/api/ipfs : Multipart metadata/logo upload (Pinata IPFS when PINATA_JWT is set, inline JSON fallback otherwise)`,
    `- GET ${base}/api/mcp : MCP server discovery JSON`,
    `- POST ${base}/api/mcp : MCP JSON-RPC 2.0 Streamable HTTP endpoint`,
    "",
    "## Key Solidity Signatures",
    "- Router: quoteExactIn(address[] path, uint256 amountIn) returns (uint256 amountOut, uint256 totalFeeBps)",
    "- Router: swapExactIn(address[] path, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline) returns (uint256 amountOut)",
    "- Launchpad: getSupportedQuotes() returns (address[] quotes, QuoteConfig[] configs)",
    "- Launchpad: getLaunches(uint256 offset, uint256 limit) returns (LaunchInfo[])",
    "- Launchpad: getLaunch(address token) returns (LaunchInfo)",
    "- Launchpad: launchAndBuyWithQuote(address quoteToken, string name, string symbol, string metadataURI, address feeRecipient, uint256 initialBuyQuote, uint256 deadline) returns (address token, uint256 tokensBought)",
    "- Launchpad: launchInstantPoolWithQuote(address quoteToken, string name, string symbol, string metadataURI, address feeRecipient, uint256 initialQuoteLiquidity, uint256 deadline) returns (address token, address poolAddr)",
    "- Launchpad: quoteBuy(address token, uint256 quoteIn) returns (uint256 tokensOut, uint256 feeQuote)",
    "- Launchpad: quoteSell(address token, uint256 tokensIn) returns (uint256 quoteOut, uint256 feeQuote)",
    "- Launchpad: buy(address token, uint256 quoteIn, uint256 minTokensOut, uint256 deadline)",
    "- Launchpad: sell(address token, uint256 tokensIn, uint256 minQuoteOut, uint256 deadline)",
    "- Launchpad: buyWithToken(address tokenIn, address launchTokenAddr, uint256 amountIn, uint256 minQuoteFromZap, uint256 minTokensOut, uint256 deadline)",
    "- Launchpad: sellToToken(address launchTokenAddr, address tokenOut, uint256 tokensIn, uint256 minTokenOut, uint256 deadline)",
    "- Launchpad: claimCreatorFeesFor(address quoteToken) returns (uint256 amount)",
    "- GraduatedPool: swap(address tokenIn, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline)",
    "- GraduatedPool: addLiquidity(uint256 tokenDesired, uint256 myrcDesired, uint256 minToken, uint256 minMyrc, address recipient, uint256 deadline)",
    "- GraduatedPool: removeLiquidity(uint256 shareAmount, uint256 minToken, uint256 minMyrc, address recipient, uint256 deadline)",
    "- GraduatedPool: claimCreatorFees() returns (uint256 amt)",
    "- Vault: deposit(uint256 amount, uint256 minShares, uint256 deadline)",
    "- Vault: withdraw(uint256 shares, uint256 deadline)",
    "- Vault: isDrawEligible(address user) returns (bool)",
    "- Vault: currentEpochTicketSeconds(address user) returns (uint256)",
    "- Vault: currentTicketSeconds(address user) returns (uint256)",
    "- Pool: setFxScale(uint256 newScaleA, uint256 newScaleB)",
    "- TreasuryAndPrize: distribute(address token)",
    "- TreasuryAndPrize: commitDrawSeed(address token, bytes32 secretHash)",
    "- TreasuryAndPrize: drawWeeklyWinnerWithReveal(address token, address winner, bytes32 secret)",
    "- Pioneer: recordActivity(address user, uint256 amount, address token)",
    "- Buyback: executeBuyback(uint256 myrcAmount, uint256 minTokensOut, uint256 deadline)",
    "",
    "## MCP Client Configuration",
    "```json",
    JSON.stringify(
      {
        mcpServers: {
          swiez: {
            url: `${base}/api/mcp`,
          },
        },
      },
      null,
      2
    ),
    "```",
  ];

  return sections.join("\n");
}
