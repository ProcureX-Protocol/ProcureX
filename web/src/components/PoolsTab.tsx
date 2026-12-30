"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Search, ShieldCheck } from "lucide-react";
import { floorAmountString, fmtCompactUsd, fmtNum, fmtUsd } from "@/lib/format";
import { getLiveTokenPriceUsd, type LiveProtocolMetrics } from "@/lib/onchain";
import type { LpPosition } from "@/lib/store";
import {
  LIQUIDITY_POOLS,
  TEIZA_TOKENS,
  type LiquidityPool,
  type PoolCategory,
  type TokenSymbol,
} from "@/lib/teiza";
import { PairAvatar } from "./TokenAvatar";

interface PoolsTabProps {
  lpPositions: Record<string, LpPosition>;
  balances?: Partial<Record<TokenSymbol, number>>;
  selectedPoolId: string | null;
  onSelectPool: (id: string | null) => void;
  onAddLiquidity: (pool: LiquidityPool, usdAmount: number) => void;
  onRemoveLiquidity: (pool: LiquidityPool, usdAmount: number) => void;
  liveMetrics?: LiveProtocolMetrics | null;
}

type FilterId = "All" | PoolCategory;
type SortKey = "tvl" | "fees" | "feeBps" | "multiplier";

const FILTERS: FilterId[] = ["All", "Sovereign FX", "Core", "RWA & Sukuk", "ERC-3643"];

export function PoolsTab({
  lpPositions,
  balances,
  selectedPoolId,
  onSelectPool,
  onAddLiquidity,
  onRemoveLiquidity,
  liveMetrics = null,
}: PoolsTabProps) {
  const [filter, setFilter] = useState<FilterId>("All");
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("tvl");
  const [mode, setMode] = useState<"ADD" | "REMOVE">("ADD");
  const [amountStr, setAmountStr] = useState("2500");

  const selectedPool = useMemo(
    () => LIQUIDITY_POOLS.find((p) => p.id === selectedPoolId) ?? null,
    [selectedPoolId]
  );

  const totalTvl = liveMetrics?.totalLiveTvlUsd ?? 0;
  const totalAccruedFees = liveMetrics?.totalAccruedFeesUsd ?? 0;
  const totalTreasuryRevenue = liveMetrics?.treasuryRevenueUsd ?? 0;
  const userLpTotal = useMemo(
    () => Object.values(lpPositions).reduce((acc, p) => acc + p.usdValue, 0),
    [lpPositions]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = LIQUIDITY_POOLS.filter((p) => {
      if (filter !== "All" && p.category !== filter) return false;
      if (q) {
        return (
          p.pairLabel.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.complianceMode.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === "fees") {
        return (liveMetrics?.pools[b.id]?.accruedFeesUsd ?? 0) - (liveMetrics?.pools[a.id]?.accruedFeesUsd ?? 0);
      }
      if (sortBy === "feeBps") return a.feeBps - b.feeBps;
      if (sortBy === "multiplier") return b.pointsMultiplier - a.pointsMultiplier;
      return (liveMetrics?.pools[b.id]?.tvlUsd ?? 0) - (liveMetrics?.pools[a.id]?.tvlUsd ?? 0);
    });
  }, [filter, query, sortBy, liveMetrics]);

  // Pool Detail View
  if (selectedPool) {
    const livePool = liveMetrics?.pools[selectedPool.id] ?? null;
    const userPos = lpPositions[selectedPool.id];
    const amt = Number.parseFloat(amountStr) || 0;
    const liveSelectedTvl = livePool?.tvlUsd ?? 0;
    const poolAfterUsd = liveSelectedTvl + (mode === "ADD" ? amt : 0);
    const sharePct =
      poolAfterUsd > 0
        ? ((mode === "ADD"
            ? (userPos?.usdValue ?? 0) + amt
            : Math.max(0, (userPos?.usdValue ?? 0) - amt)) /
            poolAfterUsd) *
          100
        : 0;
    const priceA = getLiveTokenPriceUsd(selectedPool.tokenA);
    const priceB = getLiveTokenPriceUsd(selectedPool.tokenB);
    const reserveAUsd = livePool ? livePool.reserveA * priceA : 0;
    const reserveBUsd = livePool ? livePool.reserveB * priceB : 0;
    const totalResUsd = reserveAUsd + reserveBUsd;
    const resAPct = totalResUsd > 0 ? (reserveAUsd / totalResUsd) * 100 : 50;
    const weightA = totalResUsd > 0 ? reserveAUsd / totalResUsd : 0.5;
    const needA = (amt * weightA) / priceA;
    const needB = (amt * (1 - weightA)) / priceB;
    const protocolShareBps = livePool?.protocolFeeShareBps ?? 2000;
    const lpSharePct = 100 - protocolShareBps / 100;
    const protocolSharePct = protocolShareBps / 100;
    const insufficientAdd = Boolean(
      mode === "ADD" &&
        balances &&
        amt > 0 &&
        (needA > (balances[selectedPool.tokenA] ?? 0) + 1e-6 ||
          needB > (balances[selectedPool.tokenB] ?? 0) + 1e-6)
    );
    const canSubmit =
      mode === "ADD"
        ? amt > 0 && !insufficientAdd
        : amt > 0 && Boolean(userPos) && amt <= (userPos?.usdValue ?? 0) + 1e-6;

    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => onSelectPool(null)}
          className="inline-flex items-center gap-2 rounded-lg bg-surface px-3.5 py-2 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Pools
        </button>

        <div className="grid items-start gap-6 lg:grid-cols-[1.45fr_0.95fr]">
          {/* Left Analytics Column */}
          <div className="order-2 space-y-4 lg:order-1">
            <div className="rounded-2xl bg-surface p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <PairAvatar tokenA={selectedPool.tokenA} tokenB={selectedPool.tokenB} size={36} />
                  <div>
                    <h1 className="text-xl font-semibold tracking-tight text-fg">
                      {selectedPool.pairLabel}
                    </h1>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-fgMuted">
                      <span>{selectedPool.category}</span>
                      <span>·</span>
                      <span>{(selectedPool.feeBps / 100).toFixed(2)}% fee</span>
                      <span>·</span>
                      <span>{selectedPool.complianceMode}</span>
                    </div>
                  </div>
                </div>

                <span className="rounded-full bg-accentSoft px-3 py-1 text-xs font-semibold text-accentText tabular-nums">
                  {lpSharePct}% to LPs
                </span>
              </div>

              <p className="mt-4 text-[13px] leading-relaxed text-fgSecondary">
                {selectedPool.description}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Live TVL</div>
                  <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                    {livePool ? fmtCompactUsd(liveSelectedTvl) : "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Fee Tier</div>
                  <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                    {(selectedPool.feeBps / 100).toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Accrued Protocol Fees</div>
                  <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                    {livePool ? fmtUsd(livePool.accruedFeesUsd) : "—"}
                  </div>
                </div>
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Spot Rate</div>
                  <div className="mt-1 text-base font-semibold text-fg tabular-nums">
                    {livePool && livePool.spotRate > 0 ? fmtNum(livePool.spotRate, 4) : "—"}
                  </div>
                </div>
              </div>

              {/* Live Reserve Ratio Bar */}
              <div className="mt-6 rounded-xl bg-inset p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-fgSecondary">On-Chain Reserves</span>
                  <span className="text-fgMuted tabular-nums">
                    {livePool ? fmtCompactUsd(totalResUsd) : "Loading…"}
                  </span>
                </div>
                <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full bg-fg transition-all duration-300"
                    style={{ width: `${Math.max(5, Math.min(95, resAPct))}%` }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-surface p-3">
                    <div className="text-[11px] text-fgMuted">{selectedPool.tokenA} Reserve</div>
                    <div className="mt-0.5 text-sm font-semibold text-fg tabular-nums">
                      {livePool ? fmtNum(livePool.reserveA, 2) : "—"}
                    </div>
                    <div className="text-[10px] text-fgMuted tabular-nums">
                      {livePool ? `${fmtCompactUsd(reserveAUsd)} (${resAPct.toFixed(1)}%)` : "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface p-3">
                    <div className="text-[11px] text-fgMuted">{selectedPool.tokenB} Reserve</div>
                    <div className="mt-0.5 text-sm font-semibold text-fg tabular-nums">
                      {livePool ? fmtNum(livePool.reserveB, 2) : "—"}
                    </div>
                    <div className="text-[10px] text-fgMuted tabular-nums">
                      {livePool ? `${fmtCompactUsd(reserveBUsd)} (${(100 - resAPct).toFixed(1)}%)` : "—"}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-surface p-5">
              <h2 className="text-[13px] font-semibold text-fg">Structure &amp; Compliance</h2>
              <div className="mt-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
                  <span className="text-fgMuted">Curve Design</span>
                  <span className="font-medium text-fg">{selectedPool.reserveRatioNote}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
                  <span className="text-fgMuted">Access Policy</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                    {selectedPool.complianceMode !== "Open" && (
                      <ShieldCheck className="h-3.5 w-3.5 text-accentText" />
                    )}
                    {selectedPool.complianceMode}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-inset px-4 py-3">
                  <span className="text-fgMuted">Fee Split</span>
                  <span className="font-medium text-accentText">
                    {protocolShareBps === 0
                      ? "100% LPs · Genesis Promo"
                      : `${lpSharePct}% LPs · ${protocolSharePct}% Protocol Flywheel`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sticky Liquidity Card */}
          <div className="order-1 rounded-2xl bg-surface p-5 lg:sticky lg:top-20 lg:order-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
              {(["ADD", "REMOVE"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setAmountStr(
                      m === "ADD" ? "2500" : floorAmountString(userPos?.usdValue ?? 0, 2)
                    );
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition ${
                    mode === m ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                  }`}
                >
                  {m === "ADD" ? "Add Liquidity" : "Remove Liquidity"}
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs text-fgMuted">
                <span>{mode === "ADD" ? "Deposit value (USD)" : "Withdraw value (USD)"}</span>
                <span className="tabular-nums">
                  Position: {fmtUsd(userPos?.usdValue ?? 0)}
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <span className="text-2xl font-medium text-fgMuted">$</span>
                <input
                  type="number"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
                />
              </div>
              <div className="mt-3 flex gap-1.5">
                {mode === "ADD"
                  ? [500, 2500, 10000, 25000].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setAmountStr(String(v))}
                        className="rounded-lg bg-elevated px-2.5 py-1 text-[11px] font-medium text-fgSecondary transition hover:text-fg tabular-nums"
                      >
                        ${v.toLocaleString()}
                      </button>
                    ))
                  : [0.25, 0.5, 1].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          setAmountStr(floorAmountString((userPos?.usdValue ?? 0) * pct, 2))
                        }
                        className="rounded-lg bg-elevated px-2.5 py-1 text-[11px] font-medium text-fgSecondary transition hover:text-fg"
                      >
                        {pct === 1 ? "MAX" : `${pct * 100}%`}
                      </button>
                    ))}
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-xl bg-inset p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Estimated LP share</span>
                <span className="font-medium text-fg tabular-nums">{sharePct.toFixed(4)}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Required {selectedPool.tokenA}</span>
                <span className="font-medium text-fg tabular-nums">
                  {mode === "ADD" ? fmtNum(needA, 2) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Required {selectedPool.tokenB}</span>
                <span className="font-medium text-fg tabular-nums">
                  {mode === "ADD" ? fmtNum(needB, 2) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Pool ratio</span>
                <span className="font-medium text-fg tabular-nums">
                  {resAPct.toFixed(1)}% / {(100 - resAPct).toFixed(1)}%
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Fee split</span>
                <span className="font-semibold text-accentText tabular-nums">
                  {protocolShareBps === 0 ? "100% LPs" : `${lpSharePct}% / ${protocolSharePct}%`}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => {
                if (!canSubmit) return;
                if (mode === "ADD") {
                  onAddLiquidity(selectedPool, amt);
                } else {
                  onRemoveLiquidity(selectedPool, amt);
                }
              }}
              className={`mt-4 flex h-12 w-full items-center justify-center rounded-xl text-[13px] font-semibold transition ${
                insufficientAdd
                  ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                  : canSubmit
                    ? "bg-accent text-accentFg hover:bg-accentHover"
                    : "cursor-not-allowed bg-elevated text-fgMuted"
              }`}
            >
              {insufficientAdd
                ? `Insufficient ${selectedPool.tokenA} / ${selectedPool.tokenB} balance`
                : mode === "ADD"
                  ? `Provide Liquidity to ${selectedPool.pairLabel}`
                  : "Remove Liquidity"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Liquidity Pools</h1>
        <p className="text-[13px] text-fgSecondary">
          Live dual-mode pools on TEIZA NEXA. All reserves, TVL, and accrued protocol fees are read directly on-chain.
        </p>
      </div>

      {/* Live On-Chain KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-xs text-fgMuted">Live Total Value Locked</div>
          <div className="mt-1.5 text-xl font-semibold tracking-tight text-fg tabular-nums sm:text-2xl">
            {liveMetrics ? fmtCompactUsd(totalTvl) : "—"}
          </div>
        </div>
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-xs text-fgMuted">Accrued Protocol Fees</div>
          <div className="mt-1.5 text-xl font-semibold tracking-tight text-fg tabular-nums sm:text-2xl">
            {liveMetrics ? fmtUsd(totalAccruedFees) : "—"}
          </div>
        </div>
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-xs text-fgMuted">Treasury Revenue</div>
          <div className="mt-1.5 text-xl font-semibold tracking-tight text-accentText tabular-nums sm:text-2xl">
            {liveMetrics ? fmtUsd(totalTreasuryRevenue) : "—"}
          </div>
        </div>
        <div className="rounded-2xl bg-surface p-5">
          <div className="text-xs text-fgMuted">Your On-Chain LP</div>
          <div className="mt-1.5 text-xl font-semibold tracking-tight text-fg tabular-nums sm:text-2xl">
            {fmtCompactUsd(userLpTotal)}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                filter === f
                  ? "bg-cta text-ctaFg"
                  : "bg-surface text-fgSecondary hover:bg-elevated hover:text-fg"
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-surface px-3.5 py-2 sm:w-64">
          <Search className="h-3.5 w-3.5 text-fgMuted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter pools…"
            className="w-full bg-transparent text-xs text-fg placeholder:text-fgMuted focus:outline-none"
          />
        </div>
      </div>

      {/* Borderless Pool Table */}
      <div className="space-y-2">
        <div className="hidden grid-cols-[1.6fr_0.9fr_0.9fr_0.8fr_0.75fr_0.75fr] gap-4 px-5 py-2 text-[12px] font-medium text-fgMuted md:grid">
          <span>Pool</span>
          <button
            type="button"
            onClick={() => setSortBy("tvl")}
            className={`text-right transition hover:text-fg ${sortBy === "tvl" ? "text-fg" : ""}`}
          >
            Live TVL
          </button>
          <button
            type="button"
            onClick={() => setSortBy("fees")}
            className={`text-right transition hover:text-fg ${sortBy === "fees" ? "text-fg" : ""}`}
          >
            Accrued Fees
          </button>
          <button
            type="button"
            onClick={() => setSortBy("feeBps")}
            className={`text-right transition hover:text-fg ${sortBy === "feeBps" ? "text-fg" : ""}`}
          >
            Fee Tier
          </button>
          <button
            type="button"
            onClick={() => setSortBy("tvl")}
            className={`text-right transition hover:text-fg ${sortBy === "tvl" ? "text-fg" : ""}`}
          >
            Curve
          </button>
          <span className="text-right">Your LP</span>
        </div>

        {filtered.map((pool) => {
          const livePool = liveMetrics?.pools[pool.id];
          const userUsd = lpPositions[pool.id]?.usdValue ?? 0;
          return (
            <button
              key={pool.id}
              type="button"
              onClick={() => {
                setMode("ADD");
                setAmountStr("2500");
                onSelectPool(pool.id);
              }}
              className="grid w-full grid-cols-[1fr_auto] items-center gap-4 rounded-2xl bg-surface px-5 py-4 text-left transition hover:bg-rowHover md:grid-cols-[1.6fr_0.9fr_0.9fr_0.8fr_0.75fr_0.75fr]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <PairAvatar tokenA={pool.tokenA} tokenB={pool.tokenB} size={30} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-fg">{pool.pairLabel}</span>
                    {(livePool ? livePool.isStableFX : pool.stableCurve) && (
                      <span className="rounded-md bg-inset px-2 py-0.5 text-[10px] font-medium text-fgSecondary">
                        Stable FX · A={livePool?.ampA || 50}
                      </span>
                    )}
                    {pool.complianceMode !== "Open" && (
                      <span className="rounded-md bg-accentSoft px-2 py-0.5 text-[10px] font-medium text-accentText">
                        ERC-3643
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-fgMuted">{pool.category}</div>
                </div>
              </div>

              <div className="hidden text-right text-[13px] font-medium text-fg tabular-nums md:block">
                {livePool ? fmtCompactUsd(livePool.tvlUsd) : "—"}
              </div>

              <div className="hidden text-right text-[13px] text-fgSecondary tabular-nums md:block">
                {livePool ? fmtUsd(livePool.accruedFeesUsd) : "—"}
              </div>

              <div className="text-right tabular-nums">
                <div className="text-[13px] font-semibold text-fg">
                  {(pool.feeBps / 100).toFixed(2)}%
                </div>
                <div className="text-[11px] text-fgMuted md:hidden">
                  {livePool ? `${fmtCompactUsd(livePool.tvlUsd)} TVL` : "—"}
                </div>
              </div>

              <div className="hidden text-right md:block">
                <span className="rounded-full bg-inset px-2.5 py-1 text-[11px] font-medium text-fgSecondary">
                  {livePool
                    ? livePool.isStableFX
                      ? `A=${livePool.ampA}`
                      : "V2"
                    : pool.stableCurve
                      ? "Stable"
                      : "V2"}
                </span>
              </div>

              <div className="hidden text-right text-[13px] font-medium text-fgSecondary tabular-nums md:block">
                {userUsd > 0 ? fmtCompactUsd(userUsd) : "—"}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
