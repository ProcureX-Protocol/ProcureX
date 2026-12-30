"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  Rocket,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { shortAddr } from "@/lib/format";
import { getDeployedContractsList } from "@/lib/protocolDocs";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";
import { SwiezLogo } from "./SwiezLogo";

type DocsTabId = "overview" | "launchpad" | "flywheel" | "contracts" | "security" | "api-mcp";

interface DocsTabMeta {
  id: DocsTabId;
  label: string;
  shortDesc: string;
  icon: typeof BookOpen;
}

const DOCS_TABS: DocsTabMeta[] = [
  { id: "overview", label: "Overview", shortDesc: "Network & architecture", icon: BookOpen },
  { id: "launchpad", label: "Launchpad V2.10", shortDesc: "Multi-quote & stocks", icon: Rocket },
  { id: "flywheel", label: "FX, Vaults & Flywheel", shortDesc: "A=50, 50/30/20 & prizes", icon: Flame },
  { id: "contracts", label: "Contracts", shortDesc: "Live Devnet addresses", icon: Code2 },
  { id: "security", label: "Security & Audit", shortDesc: "71/71 tests & EIP-170", icon: ShieldCheck },
  { id: "api-mcp", label: "API & MCP", shortDesc: "REST, llms.txt & agents", icon: Terminal },
];

const SUPPORTED_QUOTES = [
  { symbol: "MYRC", decimals: "18", mode: "Permissionless", split: "50 / 30 / 20", note: "Canonical buybackAsset (Ringgit FX)" },
  { symbol: "USDC", decimals: "6", mode: "Permissionless", split: "70 / 30 / 0", note: "USD native 6-decimal curve & V3 pools" },
  { symbol: "TTT", decimals: "18", mode: "Permissionless", split: "70 / 30 / 0", note: "Native gas token (auto-wrapped WTTT)" },
  { symbol: "SUKUK", decimals: "18", mode: "ERC-3643 / SSDID", split: "70 / 30 / 0", note: "Compliance-gated institutional RWA" },
  { symbol: "XAUm", decimals: "18", mode: "ERC-3643 / SSDID", split: "70 / 30 / 0", note: "Compliance-gated allocated gold" },
  { symbol: "Future Stocks", decimals: "6 to 18", mode: "ERC-3643 / SSDID", split: "70 / 30 / 0", note: "Onboarded via configureQuoteAsset" },
];

const MCP_TOOLS = [
  {
    name: "get_protocol_overview",
    kind: "Read",
    desc: "Network info, all live deployed contract addresses, TVL, prize pool, and buyback burn stats.",
  },
  {
    name: "list_pools",
    kind: "Read",
    desc: "Live reserves, StableSwap A=50 flags, fee bps, compliance mode, and pool addresses.",
  },
  {
    name: "quote_swap",
    kind: "Read",
    desc: "Live on-chain swap quote and path via SwiezRouter.quoteExactIn.",
  },
  {
    name: "list_launches",
    kind: "Read",
    desc: "Live V2.10 multi-quote bonding curve and V3 instant pool token launches.",
  },
  {
    name: "get_token_details",
    kind: "Read",
    desc: "Token metadata, quote decimals, spot price, reserves, and optional buy/sell quotes.",
  },
  {
    name: "build_unsigned_tx",
    kind: "Calldata",
    desc: "Encodes unsigned approve + action calldata for a wallet to sign. Zero private keys.",
  },
];

const REST_ENDPOINTS = [
  { method: "GET", path: "/api/network", desc: "Live block height, gas price, and optional wallet TTT balance." },
  { method: "GET", path: "/api/token/[address]", desc: "Live trades, holders, and quote-scaled fee activity for a launch token." },
  { method: "GET", path: "/api/leaderboard", desc: "Live on-chain Pioneer Season 1 leaderboard scores." },
  { method: "POST", path: "/api/ipfs", desc: "Multipart token metadata and image upload (Pinata IPFS or inline fallback)." },
  { method: "GET", path: "/llms.txt", desc: "Concise machine readable protocol index for LLMs." },
  { method: "GET", path: "/llms-full.txt", desc: "Complete spec with addresses, formulas, V2.10 signatures, and MCP config." },
  { method: "POST", path: "/api/mcp", desc: "Non-custodial Streamable HTTP JSON-RPC 2.0 MCP endpoint." },
];

const SOLIDITY_SIGNATURES = [
  "Router.quoteExactIn(address[] path, uint256 amountIn) -> (uint256 amountOut, uint256 totalFeeBps)",
  "Router.swapExactIn(address[] path, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline)",
  "Launchpad.getSupportedQuotes() -> address[]",
  "Launchpad.getLaunches(uint256 offset, uint256 limit) -> LaunchInfo[]",
  "Launchpad.getLaunch(address token) -> LaunchInfo",
  "Launchpad.launchAndBuyWithQuote(address quoteToken, string name, string symbol, string metadataURI, address creatorFeeRecipient, uint256 initialQuoteIn, uint256 minTokensOut, uint256 deadline)",
  "Launchpad.launchInstantPoolWithQuote(address quoteToken, string name, string symbol, string metadataURI, address creatorFeeRecipient, uint256 initialQuoteLiquidity, uint256 deadline)",
  "Launchpad.quoteBuy(address token, uint256 quoteIn) -> (uint256 tokensOut, uint256 feeQuote)",
  "Launchpad.quoteSell(address token, uint256 tokensIn) -> (uint256 quoteOut, uint256 feeQuote)",
  "Launchpad.buy(address token, uint256 quoteIn, uint256 minTokensOut, uint256 deadline)",
  "Launchpad.sell(address token, uint256 tokensIn, uint256 minQuoteOut, uint256 deadline)",
  "Launchpad.buyWithToken(address tokenIn, address launchToken, uint256 amountIn, uint256 minQuoteFromZap, uint256 minTokensOut, uint256 deadline)",
  "Launchpad.sellToToken(address launchToken, address tokenOut, uint256 tokensIn, uint256 minQuoteFromZap, uint256 minTokenOut, uint256 deadline)",
  "Launchpad.claimCreatorFeesFor(address quoteToken) -> uint256 amount",
  "GraduatedPool.swap(address tokenIn, uint256 amountIn, uint256 minAmountOut, address recipient, uint256 deadline)",
  "GraduatedPool.addLiquidity(uint256 tokenDesired, uint256 quoteDesired, uint256 minToken, uint256 minQuote, address recipient, uint256 deadline)",
  "GraduatedPool.removeLiquidity(uint256 shareAmount, uint256 minToken, uint256 minQuote, address recipient, uint256 deadline)",
  "Vault.deposit(uint256 amount, uint256 minShares, uint256 deadline)",
  "Vault.withdraw(uint256 shares, uint256 deadline)",
  "Vault.isDrawEligible(address user) -> bool",
  "Vault.currentTicketSeconds(address user) -> uint256",
  "TreasuryAndPrize.distribute(address token)",
  "TreasuryAndPrize.commitDrawSeed(address token, bytes32 secretHash)",
  "TreasuryAndPrize.drawWeeklyWinnerWithReveal(address token, address winner, bytes32 secret)",
  "Buyback.executeBuyback(uint256 myrcAmount, uint256 minTokensOut, uint256 deadline)",
  "Pioneer.bindReferral(address referrer)",
  "Pioneer.checkIn()",
  "Pioneer.recordActivity(address user, uint256 amount, address token)",
];

const EIP170_SIZES = [
  { contract: "SwiezLaunchpad V2.10", bytes: "23,617 B", margin: "+959 B", limit: "24,576 B" },
  { contract: "SwiezPoolFactory V2.10", bytes: "13,500 B", margin: "+11,076 B", limit: "24,576 B" },
  { contract: "SwiezPool V2.10", bytes: "12,142 B", margin: "+12,434 B", limit: "24,576 B" },
  { contract: "SwiezGraduatedPool", bytes: "8,306 B", margin: "+16,270 B", limit: "24,576 B" },
  { contract: "SwiezVault V2.10 (TWAB)", bytes: "6,943 B", margin: "+17,633 B", limit: "24,576 B" },
  { contract: "SwiezRouter V2.10", bytes: "6,774 B", margin: "+17,802 B", limit: "24,576 B" },
  { contract: "SwiezTreasuryAndPrize V2.10", bytes: "5,568 B", margin: "+19,008 B", limit: "24,576 B" },
  { contract: "SwiezBuyback V2.10", bytes: "3,803 B", margin: "+20,773 B", limit: "24,576 B" },
  { contract: "SwiezPioneer V2.10", bytes: "3,501 B", margin: "+21,075 B", limit: "24,576 B" },
  { contract: "ComplianceRegistry", bytes: "3,235 B", margin: "+21,341 B", limit: "24,576 B" },
];

function isValidTab(value: string): value is DocsTabId {
  return DOCS_TABS.some((t) => t.id === value);
}

export function DocsView() {
  const [activeTab, setActiveTab] = useState<DocsTabId>("overview");
  const [origin, setOrigin] = useState("https://swiez.teiza");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const contracts = getDeployedContractsList();

  useEffect(() => {
    if (typeof window === "undefined") return;
    setOrigin(window.location.origin);
    const readHash = () => {
      const h = window.location.hash.replace(/^#/, "").trim();
      if (isValidTab(h)) setActiveTab(h);
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  function selectTab(next: DocsTabId) {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${next}`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function copyText(key: string, val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        swiez: {
          url: `${origin}/api/mcp`,
        },
      },
    },
    null,
    2
  );

  const activeIdx = DOCS_TABS.findIndex((t) => t.id === activeTab);
  const prevTab = activeIdx > 0 ? DOCS_TABS[activeIdx - 1] : null;
  const nextTab = activeIdx < DOCS_TABS.length - 1 ? DOCS_TABS[activeIdx + 1] : null;
  const groups: Array<"Core" | "Tokens" | "Pools" | "Vaults"> = ["Core", "Tokens", "Pools", "Vaults"];

  return (
    <div className="min-h-screen bg-canvas text-fg">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-surface px-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>App</span>
            </Link>
            <div className="flex items-center gap-1">
              <SwiezLogo className="h-6 w-auto text-fg" />
              <span className="text-sm font-semibold tracking-tight text-fg">Swiez Docs</span>
              <span className="hidden rounded bg-surface px-2 py-0.5 text-[10px] font-medium text-fgMuted sm:inline-block">
                V2.10
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-surface px-3 font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">llms.txt</span>
            </a>
            <a
              href="/api/mcp"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cta px-3 font-semibold text-ctaFg transition hover:bg-ctaHover"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>MCP</span>
            </a>
          </div>
        </div>
      </header>

      {/* Mobile Horizontal Pill Tabs */}
      <div className="sticky top-14 z-20 bg-canvas/95 backdrop-blur-md lg:hidden">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 py-2.5">
          {DOCS_TABS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-cta text-ctaFg"
                    : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Sidebar + Content Layout */}
      <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:py-10">
        {/* Desktop Sticky Left Navigation Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-6">
            <nav aria-label="Documentation sections" className="space-y-1">
              <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-fgMuted">
                Documentation
              </div>
              {DOCS_TABS.map(({ id, label, shortDesc, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => selectTab(id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? "bg-surface text-fg"
                        : "text-fgSecondary hover:bg-surface/60 hover:text-fg"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        active ? "bg-cta text-ctaFg" : "bg-inset text-fgMuted"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold">{label}</span>
                      <span className="block truncate text-[11px] text-fgMuted">{shortDesc}</span>
                    </span>
                  </button>
                );
              })}
            </nav>

            <div className="space-y-2 rounded-2xl bg-surface p-4 text-xs">
              <div className="flex items-center gap-2 font-medium text-fg">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                <span>{TEIZA_NEXA_DEVNET.name}</span>
              </div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                Chain ID {TEIZA_NEXA_DEVNET.chainId}
              </div>
              <div className="flex flex-col gap-1.5 pt-1 text-[11px]">
                <a
                  href="/llms-full.txt"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-between rounded-lg bg-inset px-2.5 py-1.5 text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <span>llms-full.txt</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={TEIZA_NEXA_DEVNET.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-between rounded-lg bg-inset px-2.5 py-1.5 text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <span>Blockscout</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href={TEIZA_NEXA_DEVNET.faucetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-between rounded-lg bg-inset px-2.5 py-1.5 text-fgSecondary transition hover:bg-elevated hover:text-fg"
                >
                  <span>TTT Faucet</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        </aside>

        {/* Active Section Content */}
        <main className="min-w-0 space-y-8">
          {activeTab === "overview" && (
            <div className="space-y-8">
              <section className="space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1 text-[11px] font-medium text-fgSecondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                  <span>
                    {TEIZA_NEXA_DEVNET.name} · Chain ID {TEIZA_NEXA_DEVNET.chainId}
                  </span>
                </div>
                <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
                  Swiez Protocol Documentation
                </h1>
                <p className="max-w-2xl text-[14px] leading-relaxed text-fgSecondary sm:text-[15px]">
                  Verified smart contract addresses, V2.10 multi-quote and stock/RWA launchpad math,
                  StableSwap FX rails, Shariah aligned No Loss Prize Vaults, and non-custodial AI
                  agent tooling on TEIZA NEXA.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href="/llms-full.txt"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface px-4 text-xs font-medium text-fg transition hover:bg-elevated"
                  >
                    <FileText className="h-3.5 w-3.5 text-fgMuted" />
                    <span>Open llms-full.txt</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => selectTab("contracts")}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface px-4 text-xs font-medium text-fg transition hover:bg-elevated"
                  >
                    <Code2 className="h-3.5 w-3.5 text-fgMuted" />
                    <span>Browse Addresses</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab("api-mcp")}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-cta px-4 text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>Connect MCP Agent</span>
                  </button>
                </div>
              </section>

              <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Launchpad Version", value: "V2.10", note: "Multi-quote & SSDID" },
                  { label: "Foundry Suite", value: "71 / 71", note: "0 failures, 0 reverts" },
                  { label: "Creator Fee Share", value: "70%", note: "Paid in paired quote asset" },
                  { label: "FX Amplification", value: "A = 50", note: "MYRC/USDC & MYRC/USDT" },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-2xl bg-surface p-5">
                    <div className="text-[11px] font-medium text-fgMuted">{stat.label}</div>
                    <div className="mt-1.5 text-2xl font-semibold tracking-tight text-fg tabular-nums">
                      {stat.value}
                    </div>
                    <div className="mt-0.5 text-[11px] text-fgMuted">{stat.note}</div>
                  </div>
                ))}
              </section>

              <section className="rounded-2xl bg-surface p-6">
                <h2 className="text-base font-semibold text-fg">Network Parameters</h2>
                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {[
                    { k: "Network Name", v: TEIZA_NEXA_DEVNET.name },
                    { k: "Chain ID", v: `${TEIZA_NEXA_DEVNET.chainId} (${TEIZA_NEXA_DEVNET.chainIdHex})` },
                    { k: "Native Gas Token", v: `${TEIZA_NEXA_DEVNET.nativeCurrency.symbol} (${TEIZA_NEXA_DEVNET.nativeCurrency.decimals} decimals)` },
                    { k: "RPC Endpoint", v: TEIZA_NEXA_DEVNET.rpcUrl },
                    { k: "Block Explorer", v: TEIZA_NEXA_DEVNET.explorerUrl },
                    { k: "Official TTT Faucet", v: TEIZA_NEXA_DEVNET.faucetUrl },
                  ].map((row) => (
                    <div
                      key={row.k}
                      className="flex items-center justify-between gap-3 rounded-xl bg-inset px-4 py-3 text-xs"
                    >
                      <span className="shrink-0 text-fgMuted">{row.k}</span>
                      <span className="truncate font-mono text-fg">{row.v}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    tab: "launchpad" as DocsTabId,
                    title: "Launchpad V2.10 Multi-Quote",
                    body: "Pair new tokens against MYRC, USDC (6 dec), TEIZA, SUKUK, XAUm, or future tokenized equities with 0.00% graduation drop and locked LP.",
                  },
                  {
                    tab: "flywheel" as DocsTabId,
                    title: "FX, Prize Vaults & 50/30/20",
                    body: "StableSwap A=50 FX routing, 1:1 principal protected vaults, and buybackAsset gating so non-MYRC fees never get stranded.",
                  },
                  {
                    tab: "security" as DocsTabId,
                    title: "Hardened Security & Audit",
                    body: "Ownable2Step, ReentrancyGuard, immutable curve snapshots, SSDID compliance gating, and verified EIP-170 contract sizes.",
                  },
                  {
                    tab: "api-mcp" as DocsTabId,
                    title: "AI Agents, llms.txt & MCP",
                    body: "Streamable HTTP MCP endpoint with 6 non-custodial tools for live quotes, protocol reads, and unsigned calldata encoding.",
                  },
                ].map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => selectTab(card.tab)}
                    className="rounded-2xl bg-surface p-5 text-left transition hover:bg-rowHover"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[15px] font-semibold text-fg">{card.title}</h3>
                      <ArrowRight className="h-4 w-4 shrink-0 text-fgMuted" />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{card.body}</p>
                  </button>
                ))}
              </section>
            </div>
          )}

          {activeTab === "launchpad" && (
            <div className="space-y-8">
              <section className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-fg">Launchpad V2.10</h1>
                <p className="max-w-2xl text-[14px] leading-relaxed text-fgSecondary">
                  Self-contained multi-quote bonding curve and V3 instant locked pool architecture
                  built natively for TEIZA NEXA. Creators earn 70% of swap fees strictly in the
                  paired quote asset, never dumping their own token supply.
                </p>
              </section>

              <section className="rounded-2xl bg-surface p-6">
                <h2 className="text-base font-semibold text-fg">Supported Quote Assets</h2>
                <p className="mt-1 text-xs text-fgMuted">
                  Whitelisted on-chain via configureQuoteAsset. Future tokenized stocks require no
                  contract redeployment.
                </p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs">
                    <thead>
                      <tr className="text-[11px] font-medium text-fgMuted">
                        <th className="px-3 py-2">Asset</th>
                        <th className="px-3 py-2">Decimals</th>
                        <th className="px-3 py-2">Compliance</th>
                        <th className="px-3 py-2">Protocol Split</th>
                        <th className="px-3 py-2">Role</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SUPPORTED_QUOTES.map((q) => (
                        <tr key={q.symbol} className="bg-inset">
                          <td className="rounded-l-xl px-3 py-3 font-semibold text-fg">{q.symbol}</td>
                          <td className="px-3 py-3 font-mono text-fgSecondary">{q.decimals}</td>
                          <td className="px-3 py-3 text-fgSecondary">{q.mode}</td>
                          <td className="px-3 py-3 font-mono text-fg">{q.split}</td>
                          <td className="rounded-r-xl px-3 py-3 text-fgMuted">{q.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    title: "Immutable Curve Snapshots",
                    body: "Each launch locks virtualQuote and graduationTarget at creation time. Owner config changes or disabling a quote asset never break active curves, graduations, or fee claims.",
                  },
                  {
                    title: "0.00% Graduation Drop",
                    body: "Every launch deploys a fixed 1,000,000 supply ERC-20 via SwiezPoolFactory. Upon reaching graduationTarget, excess uncirculated tokens burn to 0xdead so spot price stays continuous and LP locks permanently.",
                  },
                  {
                    title: "Anti-Snipe Decay & Max Wallet",
                    body: "Opening buys apply a linear fee decay from 5.00% down to 1.00% over the first 60 seconds, with a 50,000 token (5%) cumulative opening wallet cap. Snipe penalties route 100% to Treasury & Prize Pool.",
                  },
                  {
                    title: "V3 Instant Locked Pools",
                    body: "Creators can bypass the bonding curve using launchInstantPoolWithQuote to seed a permanent constant product pool directly from block 1 with 100% initial LP locked at 0xdead.",
                  },
                  {
                    title: "2-Hop & 3-Hop Atomic Auto Zap",
                    body: "Traders enter or exit any launch from USDC or MYRC using buyWithToken and sellToToken via SwiezRouter, guarded by minQuoteFromZap and minTokensOut slippage bounds.",
                  },
                  {
                    title: "End-to-End SSDID Compliance",
                    body: "When complianceGated is true on a quote asset (SUKUK, XAUm, or regulated stock tokens), ComplianceRegistry verification is enforced on curve trades, fee recipients, graduated swaps, and LP actions.",
                  },
                ].map((item) => (
                  <div key={item.title} className="rounded-2xl bg-surface p-5">
                    <h3 className="text-[15px] font-semibold text-fg">{item.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{item.body}</p>
                  </div>
                ))}
              </section>
            </div>
          )}

          {activeTab === "flywheel" && (
            <div className="space-y-8">
              <section className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-fg">
                  FX, Prize Vaults &amp; Flywheel
                </h1>
                <p className="max-w-2xl text-[14px] leading-relaxed text-fgSecondary">
                  Real swap fees across Ringgit FX pairs, ERC-3643 RWAs, and Launchpad V2.10 routes
                  flow through a single transparent on-chain splitter with zero Riba.
                </p>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-surface p-6">
                  <h2 className="text-base font-semibold text-fg">Sovereign FX StableSwap (A=50)</h2>
                  <p className="mt-2 text-xs leading-relaxed text-fgSecondary">
                    MYRC/USDC and MYRC/USDT run an amplified StableSwap invariant (A=50) normalized
                    across 6-decimal and 18-decimal assets for low-slippage Ringgit settlement.
                    Multi-hop swaps execute atomically through SwiezRouter with deadline and
                    minAmountOut protection.
                  </p>
                </div>
                <div className="rounded-2xl bg-surface p-6">
                  <h2 className="text-base font-semibold text-fg">1:1 TWAB Prize Vaults (V2)</h2>
                  <p className="mt-2 text-xs leading-relaxed text-fgSecondary">
                    SwiezVault holds 100% of deposited MYRC, SUKUK, or XAUm strictly 1:1 on-chain
                    with a cumulative TWAB ticket-seconds accumulator and 24h minimum hold window
                    enforced by isDrawEligible(). Weekly draws support commit-reveal verifiable
                    seeds (commitDrawSeed + drawWeeklyWinnerWithReveal). Principal stays
                    withdrawable anytime, even if deposits pause.
                  </p>
                </div>
              </section>

              <section className="rounded-2xl bg-surface p-6">
                <h2 className="text-base font-semibold text-fg">
                  Revenue Split &amp; buybackAsset Gate
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
                  SwiezTreasuryAndPrize checks whether the fee token matches buybackAsset
                  (official MYRC at {shortAddr("0x3eD03E95DD894235090B3d4A49E0C3239EDcE59e")}).
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-inset p-4">
                    <div className="text-xs font-semibold text-fg">MYRC Protocol Fees (50 / 30 / 20)</div>
                    <div className="mt-2 space-y-1.5 text-xs text-fgSecondary">
                      <div className="flex justify-between">
                        <span>Protocol Treasury</span>
                        <span className="font-mono font-semibold text-fg">50%</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Weekly No Loss Prize Pool</span>
                        <span className="font-mono font-semibold text-fg">30%</span>
                      </div>
                      <div className="flex justify-between">
                        <span>SwiezBuyback (TEIZA burn)</span>
                        <span className="font-mono font-semibold text-fg">20%</span>
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-inset p-4">
                    <div className="text-xs font-semibold text-fg">Non-MYRC Quote Fees (70 / 30 / 0)</div>
                    <div className="mt-2 space-y-1.5 text-xs text-fgSecondary">
                      <div className="flex justify-between">
                        <span>Protocol Treasury</span>
                        <span className="font-mono font-semibold text-fg">70%</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Per-Token Weekly Prize Pool</span>
                        <span className="font-mono font-semibold text-fg">30%</span>
                      </div>
                      <div className="flex justify-between">
                        <span>SwiezBuyback (bypassed)</span>
                        <span className="font-mono font-semibold text-fg">0%</span>
                      </div>
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-fgMuted">
                  Bypassing SwiezBuyback for foreign quote assets guarantees USDC, TEIZA, SUKUK,
                  XAUm, or stock tokens can never be stranded inside the MYRC buyback contract.
                </p>
              </section>

              <section className="rounded-2xl bg-surface p-6">
                <h2 className="text-base font-semibold text-fg">TWAP Buyback &amp; Pioneer Points</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-xl bg-inset p-4">
                    <div className="font-semibold text-fg">SwiezBuyback</div>
                    <p className="mt-1.5 leading-relaxed text-fgSecondary">
                      Enforces a 60 minute cooldown and 10,000 MYRC per-execution MEV cap. Bought
                      TEIZA burns permanently to 0x0000...dead with zero admin withdrawal path.
                    </p>
                  </div>
                  <div className="rounded-xl bg-inset p-4">
                    <div className="font-semibold text-fg">SwiezPioneer V2 (Anti-Sybil)</div>
                    <p className="mt-1.5 leading-relaxed text-fgSecondary">
                      Daily streak check-ins (+150 PTS), volume-gated swap and vault deposit
                      rewards (capped at 500 PTS/day), and anti-Sybil referrals (+200 PTS) unlocked
                      only after real on-chain swap or vault activity rather than free check-ins.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {activeTab === "contracts" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight text-fg">
                    Live Deployed Contracts
                  </h1>
                  <p className="mt-1 text-xs text-fgMuted">
                    {TEIZA_NEXA_DEVNET.name} · Chain ID {TEIZA_NEXA_DEVNET.chainId} · RPC{" "}
                    {TEIZA_NEXA_DEVNET.rpcUrl}
                  </p>
                </div>
              </div>

              <div className="space-y-6">
                {groups.map((group) => {
                  const items = contracts.filter((c) => c.group === group);
                  if (items.length === 0) return null;
                  return (
                    <div key={group} className="space-y-2.5">
                      <div className="text-xs font-medium uppercase tracking-wider text-fgMuted">
                        {group}
                      </div>
                      <div className="grid gap-2 md:grid-cols-2">
                        {items.map((item) => (
                          <div
                            key={`${group}-${item.label}`}
                            className="flex items-center justify-between gap-3 rounded-xl bg-surface p-4"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold text-fg">
                                {item.label}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-fgMuted">
                                {item.note}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => copyText(item.address, item.address)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-inset px-2.5 font-mono text-[11px] text-fgSecondary transition hover:bg-elevated hover:text-fg"
                              >
                                <span>{shortAddr(item.address)}</span>
                                {copiedKey === item.address ? (
                                  <Check className="h-3 w-3 text-successText" />
                                ) : (
                                  <Copy className="h-3 w-3 text-fgMuted" />
                                )}
                              </button>
                              <a
                                href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${item.address}`}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`View ${item.label} on Blockscout`}
                                className="flex h-8 w-8 items-center justify-center rounded-lg bg-inset text-fgMuted transition hover:bg-elevated hover:text-fg"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "security" && (
            <div className="space-y-8">
              <section className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-fg">Security &amp; Audit</h1>
                <p className="max-w-2xl text-[14px] leading-relaxed text-fgSecondary">
                  Every contract uses OpenZeppelin-style defensive patterns built cleanly into
                  SecurityBase.sol, verified with fuzzing, stateful invariants, and stress tests on
                  Foundry.
                </p>
              </section>

              <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Foundry Test Suite", value: "71 / 71", note: "0 failed, 0 skipped" },
                  { label: "Invariant Calls", value: "4,096", note: "128 runs, 0 reverts" },
                  { label: "Fuzz Iterations", value: "2,500", note: "Includes 6-dec curve math" },
                  { label: "Stress Test Ops", value: "300", note: "Multi-actor lifecycle" },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-2xl bg-surface p-5">
                    <div className="text-[11px] font-medium text-fgMuted">{stat.label}</div>
                    <div className="mt-1.5 text-2xl font-semibold tracking-tight text-fg tabular-nums">
                      {stat.value}
                    </div>
                    <div className="mt-0.5 text-[11px] text-fgMuted">{stat.note}</div>
                  </div>
                ))}
              </section>

              <section className="rounded-2xl bg-surface p-6">
                <h2 className="text-base font-semibold text-fg">EIP-170 Bytecode Size Verification</h2>
                <p className="mt-1 text-xs text-fgMuted">
                  All deployable V2.10 contracts fit comfortably under the 24,576 byte mainnet limit
                  (optimizer_runs = 1, via_ir = true).
                </p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-xs">
                    <thead>
                      <tr className="text-[11px] font-medium text-fgMuted">
                        <th className="px-3 py-2">Contract</th>
                        <th className="px-3 py-2 text-right">Deployed Size</th>
                        <th className="px-3 py-2 text-right">Margin</th>
                        <th className="px-3 py-2 text-right">EIP-170 Limit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {EIP170_SIZES.map((row) => (
                        <tr key={row.contract} className="bg-inset">
                          <td className="rounded-l-xl px-3 py-3 font-medium text-fg">
                            {row.contract}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-fg">{row.bytes}</td>
                          <td className="px-3 py-3 text-right font-mono text-successText">
                            {row.margin}
                          </td>
                          <td className="rounded-r-xl px-3 py-3 text-right font-mono text-fgMuted">
                            {row.limit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    title: "Ownership & Access Control",
                    body: "Ownable2Step prevents accidental ownership loss. LaunchToken creation is restricted to onlyLaunchpad via SwiezPoolFactory. Fee claims use pull accounting with per-quote balances.",
                  },
                  {
                    title: "Reentrancy & Safe Transfers",
                    body: "All state changing swap, curve, vault, LP, and faucet entrypoints use ReentrancyGuard and SafeTransferLib with balance-delta accounting.",
                  },
                  {
                    title: "MEV & Slippage Protection",
                    body: "Every trade, zap, deposit, and buyback requires explicit deadline and minimum output guards (minAmountOut, minTokensOut, minQuoteFromZap). Buybacks enforce cooldown and per-tx caps.",
                  },
                  {
                    title: "No Stranded Tokens or Rugs",
                    body: "LP shares lock permanently at 0x0000...dead. Non-MYRC quote tokens bypass SwiezBuyback via buybackAsset gating. Vault principal remains 100% redeemable even when paused.",
                  },
                ].map((card) => (
                  <div key={card.title} className="rounded-2xl bg-surface p-5">
                    <h3 className="text-[15px] font-semibold text-fg">{card.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-fgSecondary">{card.body}</p>
                  </div>
                ))}
              </section>
            </div>
          )}

          {activeTab === "api-mcp" && (
            <div className="space-y-8">
              <section className="space-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-fg">
                  API, llms.txt &amp; MCP Server
                </h1>
                <p className="max-w-2xl text-[14px] leading-relaxed text-fgSecondary">
                  Connect Claude, Cursor, or any MCP compatible agent directly to Swiez. All
                  tools are strictly non-custodial: zero private keys ever touch the server.
                </p>
              </section>

              <section className="rounded-2xl bg-surface p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-medium text-fgMuted">MCP Client Configuration</div>
                  <button
                    type="button"
                    onClick={() => copyText("mcp-json", mcpConfigJson)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-inset px-3 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
                  >
                    {copiedKey === "mcp-json" ? (
                      <>
                        <Check className="h-3 w-3 text-successText" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy JSON</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="mt-3 overflow-x-auto rounded-xl bg-code p-4 font-mono text-xs leading-relaxed text-fg">
                  {mcpConfigJson}
                </pre>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-fg">MCP Tools (6)</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {MCP_TOOLS.map((tool) => (
                    <div key={tool.name} className="rounded-xl bg-surface p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-fg">
                          {tool.name}
                        </span>
                        <span className="shrink-0 rounded bg-inset px-2 py-0.5 text-[10px] font-medium text-fgSecondary">
                          {tool.kind}
                        </span>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-fgMuted">{tool.desc}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-fg">HTTP &amp; Machine Endpoints</h2>
                <div className="space-y-2 rounded-2xl bg-surface p-4 sm:p-5">
                  {REST_ENDPOINTS.map((ep) => (
                    <div
                      key={`${ep.method}-${ep.path}`}
                      className="flex flex-col gap-1 rounded-xl bg-inset px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] font-semibold text-fg">
                          {ep.method}
                        </span>
                        <span className="font-mono text-xs text-fg">{ep.path}</span>
                      </div>
                      <span className="text-xs text-fgMuted sm:text-right">{ep.desc}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-lg font-semibold text-fg">Key Solidity Signatures (V2.10)</h2>
                <pre className="overflow-x-auto rounded-2xl bg-surface p-5 font-mono text-[11px] leading-relaxed text-fgSecondary">
                  {SOLIDITY_SIGNATURES.join("\n")}
                </pre>
              </section>
            </div>
          )}

          {/* Previous / Next Section Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
            {prevTab ? (
              <button
                type="button"
                onClick={() => selectTab(prevTab.id)}
                className="inline-flex items-center gap-2 rounded-xl bg-surface px-4 py-3 text-left text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{prevTab.label}</span>
              </button>
            ) : (
              <span />
            )}
            {nextTab && (
              <button
                type="button"
                onClick={() => selectTab(nextTab.id)}
                className="inline-flex items-center gap-2 rounded-xl bg-surface px-4 py-3 text-right text-xs font-medium text-fg transition hover:bg-elevated"
              >
                <span>{nextTab.label}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
