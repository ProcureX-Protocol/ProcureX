"use client";

import { Droplets, Moon, Search, Sparkles, Sun, Wallet } from "lucide-react";
import { fmtCompactUsd, fmtNum, shortAddr } from "@/lib/format";
import type { LiveLaunchItem, LiveProtocolMetrics } from "@/lib/onchain";
import { LIQUIDITY_POOLS, TEIZA_NEXA_DEVNET, type TokenSymbol } from "@/lib/teiza";
import type { AppTab } from "./CommandPalette";
import { ProcureXLogo } from "./ProcureXLogo";
import { useWallet } from "./WalletContext";

interface HeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onClaimFaucet: () => void;
  points: number;
  liveOnChain?: boolean;
  launches?: LiveLaunchItem[];
  liveMetrics?: LiveProtocolMetrics | null;
  onSelectLaunchToken?: (item: LiveLaunchItem) => void;
  onSelectSwapPair?: (tokenIn: TokenSymbol, tokenOut: TokenSymbol) => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: "explore", label: "Explore" },
  { id: "launch", label: "Launch" },
  { id: "trade", label: "Swap" },
  { id: "pools", label: "Pools" },
  { id: "vaults", label: "Vaults" },
  { id: "buyback", label: "Buyback" },
  { id: "points", label: "Points" },
];

export function Header({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  onOpenSearch,
  onClaimFaucet,
  points,
  liveOnChain = false,
  launches = [],
  liveMetrics = null,
  onSelectLaunchToken,
  onSelectSwapPair,
}: HeaderProps) {
  const { address, onTeizaChain, network, openModal } = useWallet();

  // Build seamless ticker entries combining live Launchpad tokens + flagship core markets
  const tickerItems: Array<
    | {
        kind: "launch";
        key: string;
        symbol: string;
        metric: string;
        subLabel?: string;
        changePct: number | null;
        item: LiveLaunchItem;
      }
    | {
        kind: "pool";
        key: string;
        symbol: string;
        metric: string;
        subLabel?: string;
        changePct: number | null;
        tokenIn: TokenSymbol;
        tokenOut: TokenSymbol;
      }
  > = [
    ...launches.map((item) => {
      const launchPx = item.virtualQuote / 1_000_000;
      const curPx = item.graduated
        ? (item.virtualQuote + item.graduationTarget) / 430_769
        : (item.virtualQuote + item.realQuote) / Math.max(1, item.tokensRemaining + 200_000);
      const changePct = launchPx > 0 ? ((curPx - launchPx) / launchPx) * 100 : 0;
      return {
        kind: "launch" as const,
        key: `launch-${item.token}`,
        symbol: `${item.symbol}/${item.quoteSymbol}`,
        metric: item.graduated
          ? `${fmtNum(item.volumeQuote, item.volumeQuote < 10 ? 3 : 0)} ${item.quoteSymbol}`
          : `${fmtNum(item.realQuote, item.realQuote < 10 ? 3 : 0)} ${item.quoteSymbol}`,
        changePct,
        item,
      };
    }),
    ...LIQUIDITY_POOLS.slice(0, 4).map((p) => {
      const livePool = liveMetrics?.pools[p.id];
      const tvl = livePool ? fmtCompactUsd(livePool.tvlUsd) : "—";
      const feeLabel = `${(p.feeBps / 100).toFixed(2)}%`;
      return {
        kind: "pool" as const,
        key: `pool-${p.id}`,
        symbol: p.pairLabel,
        metric: tvl,
        subLabel: feeLabel,
        changePct: null as number | null,
        tokenIn: p.tokenA,
        tokenOut: p.tokenB,
      };
    }),
  ];

  const loopItems = tickerItems.length > 0 ? [...tickerItems, ...tickerItems] : [];

  return (
    <>
      {/* Tier 1: Sticky Primary Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md">
        <div className="flex h-14 w-full items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4 md:gap-6">
            <button
              type="button"
              onClick={() => onSelectTab("explore")}
              className="flex shrink-0 items-center gap-2 text-left"
            >
              <ProcureXLogo className="h-5 w-5 text-fg" />
              <span className="text-[15px] font-semibold tracking-tight text-fg">ProcureX</span>
            </button>

            <nav
              className="no-scrollbar hidden items-center gap-0.5 overflow-x-auto md:flex"
              aria-label="Primary navigation"
            >
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className={`relative inline-flex h-14 shrink-0 items-center px-3 text-[13px] font-medium transition ${
                      active ? "text-fg" : "text-fgSecondary hover:text-fg"
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && (
                      <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-fg" />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClaimFaucet}
              title="Claim Devnet test tokens"
              className="hidden h-8 items-center gap-1.5 rounded-lg bg-surface px-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg sm:inline-flex"
            >
              <Droplets className="h-3.5 w-3.5 text-accentText" />
              <span>Faucet</span>
            </button>

            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search markets and tokens"
              title="Quick search (⌘K)"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg sm:h-8 sm:w-8 sm:rounded-lg"
            >
              <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg sm:h-8 sm:w-8 sm:rounded-lg"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              ) : (
                <Moon className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={openModal}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition sm:h-8 sm:rounded-lg ${
                address
                  ? "bg-surface text-fg hover:bg-elevated"
                  : "bg-cta text-ctaFg hover:bg-ctaHover"
              }`}
            >
              {address ? (
                <>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      onTeizaChain ? "bg-success" : "bg-danger"
                    }`}
                  />
                  <span className="tabular-nums">{shortAddr(address)}</span>
                </>
              ) : (
                <>
                  <Wallet className="h-3.5 w-3.5 sm:hidden" />
                  <span className="sm:hidden">Connect</span>
                  <span className="hidden sm:inline">Connect wallet</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Tier 2: Live Market Ticker Strip (scrolls with page) */}
      {loopItems.length > 0 && (
        <div className="overflow-hidden border-y border-[var(--track)] bg-surface/95 backdrop-blur-sm">
          <div className="animate-marquee flex h-8 items-center">
            {loopItems.map((entry, idx) => (
              <button
                key={`${entry.key}-${idx}`}
                type="button"
                onClick={() => {
                  if (entry.kind === "launch") {
                    onSelectLaunchToken?.(entry.item);
                  } else {
                    onSelectSwapPair?.(entry.tokenIn, entry.tokenOut);
                  }
                }}
                className="inline-flex h-8 shrink-0 items-center gap-2 px-4 text-[11px] transition hover:bg-rowHover"
              >
                <span className="font-semibold text-fg">{entry.symbol}</span>
                <span className="text-fgSecondary tabular-nums">{entry.metric}</span>
                {entry.changePct !== null ? (
                  <span
                    className={`font-medium tabular-nums ${
                      entry.changePct >= 0 ? "text-successText" : "text-dangerText"
                    }`}
                  >
                    {entry.changePct >= 0 ? "+" : ""}
                    {entry.changePct.toFixed(1)}%
                  </span>
                ) : (
                  <span className="font-medium text-fgMuted tabular-nums">
                    {entry.subLabel}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tier 3: Live Pioneer & Network Status Strip (desktop only to keep mobile spacious) */}
      <div className="hidden bg-inset/95 backdrop-blur-sm md:block">
        <div className="flex h-7 w-full items-center justify-between gap-4 px-4 text-[11px] sm:px-6">
          <button
            type="button"
            onClick={() => onSelectTab("points")}
            className="flex min-w-0 items-center gap-2 truncate text-fgSecondary transition hover:text-fg"
          >
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-accentText">
              <Sparkles className="h-3 w-3" />
              Pioneer
            </span>
            <span className="truncate">
              Season 1 live ·{" "}
              <span className="font-semibold text-fg tabular-nums">{points.toLocaleString()} pts</span>
              <span className="hidden sm:inline"> · 50% Treasury / 30% Prize / 20% Buyback</span>
            </span>
          </button>

          <a
            href={TEIZA_NEXA_DEVNET.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="flex shrink-0 items-center gap-2 text-fgMuted transition hover:text-fg"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${network?.ok ? "bg-success" : "bg-fgMuted"}`}
            />
            <span className="tabular-nums">
              {liveOnChain ? "NEXA" : "Preview"}
              {network?.ok && network.blockNumber ? ` #${network.blockNumber.toLocaleString()}` : ""}
              <span className="hidden sm:inline"> · Explorer →</span>
            </span>
          </a>
        </div>
      </div>
    </>
  );
}
