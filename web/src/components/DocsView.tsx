"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, Check, Copy, ExternalLink, FileText, Layers, ShieldCheck, Terminal } from "lucide-react";
import { shortAddr } from "@/lib/format";
import { getDeployedContractsList } from "@/lib/protocolDocs";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";
import { ProcureXLogo } from "./ProcureXLogo";

const MCP_TOOLS = [
  {
    name: "get_protocol_overview",
    kind: "Read",
    desc: "Network info, all live contract addresses, TVL, prize pool, and buyback burn stats.",
  },
  {
    name: "list_pools",
    kind: "Read",
    desc: "Live reserves, StableSwap A=50 flags, fee bps, compliance mode, and pool addresses.",
  },
  {
    name: "quote_swap",
    kind: "Read",
    desc: "Live on-chain swap quote and path via ProcureXRouter.quoteExactIn.",
  },
  {
    name: "list_launches",
    kind: "Read",
    desc: "Live V2.6 bonding curve and V3 instant pool token launches.",
  },
  {
    name: "get_token_details",
    kind: "Read",
    desc: "Token metadata, spot price, reserves, and optional buy/sell quotes.",
  },
  {
    name: "build_unsigned_tx",
    kind: "Calldata",
    desc: "Encodes unsigned approve + action calldata for a wallet to sign. Zero private keys.",
  },
];

const REST_ENDPOINTS = [
  { method: "GET", path: "/api/network", desc: "Live block height, gas price, and optional wallet TTT balance." },
  { method: "GET", path: "/api/token/[address]", desc: "Live trades, holders, and fee activity for a launch token." },
  { method: "GET", path: "/api/leaderboard", desc: "Live on-chain Pioneer Season 1 leaderboard scores." },
  { method: "POST", path: "/api/ipfs", desc: "Multipart token metadata and image upload (Pinata IPFS or inline fallback)." },
  { method: "GET", path: "/llms.txt", desc: "Concise machine readable protocol index for LLMs." },
  { method: "GET", path: "/llms-full.txt", desc: "Complete spec with addresses, formulas, signatures, and MCP config." },
  { method: "POST", path: "/api/mcp", desc: "Non-custodial Streamable HTTP JSON-RPC 2.0 MCP endpoint." },
];

export function DocsView() {
  const [origin, setOrigin] = useState("https://procurex.teiza");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const contracts = getDeployedContractsList();

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        procurex: {
          url: `${origin}/api/mcp`,
        },
      },
    },
    null,
    2
  );

  function copyText(key: string, val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  const groups: Array<"Core" | "Tokens" | "Pools" | "Vaults"> = ["Core", "Tokens", "Pools", "Vaults"];

  return (
    <div className="min-h-screen bg-canvas text-fg">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-surface px-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>App</span>
            </Link>
            <div className="hidden items-center gap-2 sm:flex">
              <div className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accentFg">
                <ProcureXLogo className="h-3.5 w-3.5" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-fg">ProcureX Docs</span>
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
              <span>llms.txt</span>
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

      <main className="mx-auto max-w-[1160px] space-y-12 px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero */}
        <section className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1 text-[11px] font-medium text-fgSecondary">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            <span>
              {TEIZA_NEXA_DEVNET.name} · Chain ID {TEIZA_NEXA_DEVNET.chainId}
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-5xl">
            Protocol docs, <span className="font-normal italic text-accentText">llms.txt &amp; MCP.</span>
          </h1>
          <p className="text-[14px] leading-relaxed text-fgSecondary sm:text-[15px]">
            Verified smart contract addresses, bonding curve graduation math, revenue split rules,
            and machine readable endpoints for developers and AI agents on TEIZA NEXA.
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
            <a
              href={TEIZA_NEXA_DEVNET.explorerUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface px-4 text-xs font-medium text-fg transition hover:bg-elevated"
            >
              <span>Blockscout Explorer</span>
              <ExternalLink className="h-3.5 w-3.5 text-fgMuted" />
            </a>
          </div>
        </section>

        {/* Core Mechanics */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-fg">Protocol Mechanics</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              {
                icon: Layers,
                title: "Sovereign FX StableSwap (A=50)",
                body: "MYRC/USDC and MYRC/USDT run an amplified StableSwap invariant for tight Ringgit FX pricing. Multi-hop swaps route atomically via ProcureXRouter with deadline and slippage protection.",
              },
              {
                icon: Terminal,
                title: "V2.6 Fair Launch & 0.00% Graduation Drop",
                body: "Every launch deploys an immutable 1,000,000 supply ERC-20. Curves graduate at 50,000 real MYRC with excess uncirculated tokens burned to 0xdead for continuous spot price and permanently locked LP.",
              },
              {
                icon: ShieldCheck,
                title: "50 / 30 / 20 Flywheel & Auto Buyback",
                body: "Creators receive 70% of launch swap fees strictly in MYRC. Protocol fees split 50% Treasury, 30% Weekly No Loss Prize Pool, and 20% cooldown capped TEIZA buyback and burn to 0xdead.",
              },
              {
                icon: Bot,
                title: "ERC-3643 Rails & 1:1 Prize Vaults",
                body: "SUKUK and XAUm pools gate transfers via ComplianceRegistry (SSDID). Prize vaults keep principal 100% redeemable anytime, even when new deposits are paused.",
              },
            ].map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-2xl bg-surface p-6">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-inset text-fg">
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-fg">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">{body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Live Deployed Contracts */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Live Deployed Contracts</h2>
            <span className="text-xs text-fgMuted tabular-nums">
              RPC: {TEIZA_NEXA_DEVNET.rpcUrl}
            </span>
          </div>

          <div className="space-y-5">
            {groups.map((group) => {
              const items = contracts.filter((c) => c.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-2">
                  <div className="text-xs font-medium text-fgMuted">{group}</div>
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
        </section>

        {/* AI Agents, llms.txt & MCP */}
        <section className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-fg">
              AI Agents, llms.txt &amp; MCP Server
            </h2>
            <p className="mt-1.5 text-[13px] text-fgSecondary">
              Connect Claude, Cursor, or any MCP compatible agent directly to ProcureX. All tools
              are strictly non-custodial: zero private keys ever touch the server.
            </p>
          </div>

          <div className="rounded-2xl bg-surface p-5 sm:p-6">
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
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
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

        {/* REST Endpoints */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-fg">HTTP &amp; Machine Endpoints</h2>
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
      </main>
    </div>
  );
}
