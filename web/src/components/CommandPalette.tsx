"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { fmtCompactUsd, fmtNum } from "@/lib/format";
import type { LiveLaunchItem, LiveProtocolMetrics } from "@/lib/onchain";
import { LIQUIDITY_POOLS, TOKEN_LIST, YIELD_VAULTS, type TokenSymbol } from "@/lib/teiza";
import { LaunchTokenLogo } from "./LaunchTokenLogo";
import { PairAvatar, TokenAvatar } from "./TokenAvatar";

export type AppTab = "explore" | "launch" | "trade" | "pools" | "vaults" | "buyback" | "points";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  launches?: LiveLaunchItem[];
  liveMetrics?: LiveProtocolMetrics | null;
  onSelectLaunchToken?: (item: LiveLaunchItem) => void;
  onSelectToken: (symbol: TokenSymbol) => void;
  onSelectPool: (poolId: string) => void;
  onSelectVault: (vaultId: string) => void;
  onSelectTab: (tab: AppTab) => void;
}

export function CommandPalette({
  open,
  onClose,
  launches = [],
  liveMetrics = null,
  onSelectLaunchToken,
  onSelectToken,
  onSelectPool,
  onSelectVault,
  onSelectTab,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const matchedLaunches = useMemo(
    () =>
      launches.filter(
        (l) =>
          !q ||
          l.name.toLowerCase().includes(q) ||
          l.symbol.toLowerCase().includes(q) ||
          l.token.toLowerCase().includes(q)
      ),
    [launches, q]
  );

  const pools = useMemo(
    () =>
      LIQUIDITY_POOLS.filter(
        (p) =>
          !q ||
          p.pairLabel.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.complianceMode.toLowerCase().includes(q)
      ),
    [q]
  );

  const tokens = useMemo(
    () =>
      TOKEN_LIST.filter(
        (t) =>
          !q ||
          t.symbol.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.standard.toLowerCase().includes(q)
      ),
    [q]
  );

  const vaults = useMemo(
    () =>
      YIELD_VAULTS.filter(
        (v) =>
          !q ||
          v.name.toLowerCase().includes(q) ||
          v.asset.toLowerCase().includes(q) ||
          v.strategyType.toLowerCase().includes(q)
      ),
    [q]
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-3 pt-3 backdrop-blur-sm sm:px-4 sm:pt-20"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full max-w-lg overflow-hidden rounded-2xl bg-surface shadow-2xl shadow-black/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 bg-inset px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-fgMuted" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search launches, tokens, pools, or ERC-3643…"
            className="w-full bg-transparent text-sm text-fg placeholder:text-fgMuted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-fgMuted transition hover:bg-elevated hover:text-fg sm:h-7 sm:w-7"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72dvh] space-y-4 overflow-y-auto overscroll-contain p-4 sm:max-h-[420px]">
          {matchedLaunches.length > 0 && onSelectLaunchToken && (
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[11px] font-medium text-fgMuted">
                Launched Tokens
              </div>
              {matchedLaunches.slice(0, 5).map((item) => (
                <button
                  key={item.token}
                  type="button"
                  onClick={() => {
                    onSelectLaunchToken(item);
                    onClose();
                  }}
                  className="flex min-h-[52px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-rowHover"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <LaunchTokenLogo
                      symbol={item.symbol}
                      address={item.token}
                      image={item.meta.image}
                      size={30}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium text-fg">
                        {item.name}
                      </span>
                      <span className="block text-[11px] text-fgMuted">
                        {item.symbol} / {item.quoteSymbol}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-xs font-medium text-fg">
                      {item.graduated
                        ? `${fmtNum(item.volumeQuote, item.volumeQuote < 10 ? 3 : 0)} ${item.quoteSymbol}`
                        : `${fmtNum(item.realQuote, item.realQuote < 10 ? 3 : 0)} ${item.quoteSymbol}`}
                    </span>
                    <span className="block text-[10px] text-accentText">
                      {item.graduated ? "Graduated" : `${item.progressPct.toFixed(0)}% curve`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {pools.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[11px] font-medium text-fgMuted">Liquidity Pools</div>
              {pools.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onSelectPool(p.id);
                    onClose();
                  }}
                  className="flex min-h-[52px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-rowHover"
                >
                  <span className="flex items-center gap-2.5">
                    <PairAvatar tokenA={p.tokenA} tokenB={p.tokenB} size={24} />
                    <span>
                      <span className="block text-[13px] font-medium text-fg">{p.pairLabel}</span>
                      <span className="block text-[11px] text-fgMuted">
                        {p.category} · {p.complianceMode}
                      </span>
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block text-xs font-medium text-fg">
                      {liveMetrics?.pools[p.id]
                        ? fmtCompactUsd(liveMetrics.pools[p.id].tvlUsd)
                        : "—"}
                    </span>
                    <span className="block text-[11px] text-fgMuted">
                      {(p.feeBps / 100).toFixed(2)}% fee
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {vaults.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[11px] font-medium text-fgMuted">Real Yield Vaults</div>
              {vaults.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    onSelectVault(v.id);
                    onClose();
                  }}
                  className="flex min-h-[52px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-rowHover"
                >
                  <span className="flex items-center gap-2.5">
                    <TokenAvatar symbol={v.asset} size={24} />
                    <span>
                      <span className="block text-[13px] font-medium text-fg">{v.name}</span>
                      <span className="block text-[11px] text-fgMuted">{v.strategyType}</span>
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block text-xs font-medium text-fg">
                      {liveMetrics?.vaults[v.id]
                        ? fmtCompactUsd(liveMetrics.vaults[v.id].tvlUsd)
                        : "—"}
                    </span>
                    <span className="block text-[10px] text-fgMuted">
                      {v.prizeMultiplier.toFixed(1)}× tickets
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {tokens.length > 0 && (
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[11px] font-medium text-fgMuted">Swap Assets</div>
              <div className="grid grid-cols-2 gap-1.5">
                {tokens.map((t) => (
                  <button
                    key={t.symbol}
                    type="button"
                    onClick={() => {
                      onSelectToken(t.symbol);
                      onClose();
                    }}
                    className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-inset px-3 py-2 text-left transition hover:bg-elevated"
                  >
                    <TokenAvatar symbol={t.symbol} size={22} />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-fg">{t.symbol}</span>
                      <span className="block truncate text-[10px] text-fgMuted">{t.standard}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1 pt-1">
            <div className="px-2 pb-1 text-[11px] font-medium text-fgMuted">Quick Navigation</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "explore", label: "Explore" },
                  { id: "launch", label: "Launch" },
                  { id: "trade", label: "Swap" },
                  { id: "pools", label: "Pools" },
                  { id: "vaults", label: "Vaults" },
                  { id: "buyback", label: "Buyback" },
                  { id: "points", label: "Points" },
                ] as Array<{ id: AppTab; label: string }>
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSelectTab(id);
                    onClose();
                  }}
                  className="flex min-h-[40px] items-center justify-between rounded-xl px-3 py-2 text-xs font-medium text-fgSecondary transition hover:bg-rowHover hover:text-fg"
                >
                  <span>{label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-fgMuted" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
