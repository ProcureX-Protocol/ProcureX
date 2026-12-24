"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Flame,
  LayoutGrid,
  List,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { fmtCompactUsd, fmtNum, shortAddr } from "@/lib/format";
import { txExplorerUrl, type LiveLaunchItem, type LiveProtocolMetrics } from "@/lib/onchain";
import type { ActivityRecord } from "@/lib/store";
import { LIQUIDITY_POOLS, type TokenSymbol } from "@/lib/teiza";
import type { AppTab } from "./CommandPalette";
import { LaunchTokenLogo } from "./LaunchTokenLogo";
import { ProcureXDitherCanvas } from "./ProcureXDitherCanvas";
import { PairAvatar } from "./TokenAvatar";

interface ExploreTabProps {
  launches: LiveLaunchItem[];
  liveMetrics: LiveProtocolMetrics | null;
  recentActivities: ActivityRecord[];
  onSelectTab: (tab: AppTab) => void;
  onSelectLaunchToken: (item: LiveLaunchItem) => void;
  onSelectSwapPair: (tokenIn: TokenSymbol, tokenOut: TokenSymbol) => void;
  onClaimFaucet: () => void;
}

type CategoryFilter = "ALL" | "LAUNCHES" | "GRADUATED" | "FX" | "RWA";
type QuoteFilter = "ALL" | "MYRC" | "USDC" | "SUKUK" | "XAUm";
type SortKey = "VALUE" | "VOLUME" | "PROGRESS" | "NEWEST";

interface MarketRow {
  kind: "launch" | "pool";
  id: string;
  name: string;
  symbol: string;
  pairLabel: string;
  quoteBadge: string;
  subline: string;
  category: Exclude<CategoryFilter, "ALL">;
  quotes: QuoteFilter[];
  primaryValue: number;
  primaryLabel: string;
  volumeValue: number;
  volumeLabel: string;
  progressPct: number;
  statusLabel: string;
  changePct: number;
  spark: number[];
  launchItem?: LiveLaunchItem;
  poolTokenIn?: TokenSymbol;
  poolTokenOut?: TokenSymbol;
  poolId?: string;
}

function makeSpark(seed: string, slope: number): number[] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 1000;
  const pts: number[] = [];
  let v = 35 + (h % 25);
  for (let i = 0; i < 16; i++) {
    const wave = Math.sin((i + h) * 0.7) * 8 + Math.cos(i * 1.1 + h * 0.2) * 5;
    v = Math.max(8, Math.min(92, v + wave * 0.35 + slope));
    pts.push(v);
  }
  return pts;
}

function MiniSparkline({
  points,
  positive = true,
  className = "h-7 w-20",
}: {
  points: number[];
  positive?: boolean;
  className?: string;
}) {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(max - min, 1);
  const d = points
    .map((p, i) => {
      const x = (i / Math.max(points.length - 1, 1)) * 100;
      const y = 29 - ((p - min) / span) * 23 - 2;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const area = `${d} L100,32 L0,32 Z`;
  const strokeCol = positive ? "var(--success-text)" : "var(--danger-text)";
  const fillCol = positive ? "rgba(34, 197, 94, 0.16)" : "rgba(239, 68, 68, 0.16)";
  return (
    <svg viewBox="0 0 100 32" className={className} preserveAspectRatio="none" aria-hidden="true">
      <path d={area} fill={fillCol} />
      <path
        d={d}
        fill="none"
        stroke={strokeCol}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ExploreTab({
  launches,
  liveMetrics,
  recentActivities,
  onSelectTab,
  onSelectLaunchToken,
  onSelectSwapPair,
  onClaimFaucet,
}: ExploreTabProps) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("ALL");
  const [quoteFilter, setQuoteFilter] = useState<QuoteFilter>("ALL");
  const [sortBy, setSortBy] = useState<SortKey>("VALUE");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  const allRows = useMemo<MarketRow[]>(() => {
    const launchRows: MarketRow[] = launches.map((item) => {
      const launchPx = item.virtualQuote / 1_000_000;
      const curPx = item.graduated
        ? (item.virtualQuote + item.graduationTarget) / 430_769
        : (item.virtualQuote + item.realQuote) / Math.max(1, item.tokensRemaining + 200_000);
      const changePct = launchPx > 0 ? ((curPx - launchPx) / launchPx) * 100 : 0;
      const qSym = item.quoteSymbol;
      const qDecFmt = item.realQuote < 10 ? 3 : 0;
      const volDecFmt = item.volumeQuote < 10 ? 3 : 0;
      const qFilterTag = (["MYRC", "USDC", "SUKUK", "XAUm"].includes(qSym) ? qSym : "MYRC") as QuoteFilter;
      return {
        kind: "launch",
        id: `launch-${item.token}`,
        name: item.name,
        symbol: item.symbol,
        pairLabel: `${item.symbol} / ${qSym}`,
        quoteBadge: item.complianceGated
          ? "SSDID RWA"
          : item.graduated
            ? item.v3Instant
              ? "V3 Instant"
              : "Locked Pool"
            : `${qSym} Curve`,
        subline: `70% ${qSym} → ${shortAddr(item.creatorFeeRecipient)}`,
        category: item.complianceGated ? "RWA" : item.graduated ? "GRADUATED" : "LAUNCHES",
        quotes: qFilterTag === "USDC" ? ["USDC", "MYRC"] : [qFilterTag, "USDC"],
        primaryValue: (item.graduated ? Math.max(item.volumeQuote, item.graduationTarget) : item.realQuote) * item.quotePriceUsd,
        primaryLabel: item.graduated
          ? `${fmtNum(item.volumeQuote, volDecFmt)} ${qSym}`
          : `${fmtNum(item.realQuote, qDecFmt)} ${qSym}`,
        volumeValue: item.volumeQuote * item.quotePriceUsd,
        volumeLabel: `${fmtNum(item.volumeQuote, volDecFmt)} ${qSym}`,
        progressPct: item.progressPct,
        statusLabel: item.graduated ? "Graduated" : `${item.progressPct.toFixed(1)}% curve`,
        changePct,
        spark: makeSpark(item.symbol, changePct >= 0 ? 1.4 : -1.2),
        launchItem: item,
      };
    });

    const poolRows: MarketRow[] = LIQUIDITY_POOLS.map((p) => {
      const livePool = liveMetrics?.pools[p.id];
      const tvl = livePool && livePool.tvlUsd > 0 ? livePool.tvlUsd : p.tvlUsd;
      const isRwa = p.complianceMode === "ERC-3643 / SSDID";
      const qs: QuoteFilter[] = [];
      if (p.tokenA === "MYRC" || p.tokenB === "MYRC") qs.push("MYRC");
      if (p.tokenA === "USDC" || p.tokenB === "USDC") qs.push("USDC");
      if (p.tokenA === "SUKUK" || p.tokenB === "SUKUK") qs.push("SUKUK");
      if (p.tokenA === "XAUm" || p.tokenB === "XAUm") qs.push("XAUm");
      const first = p.rateSeries[0]?.value ?? 1;
      const last = p.rateSeries[p.rateSeries.length - 1]?.value ?? first;
      const changePct = first > 0 ? ((last - first) / first) * 100 : 0;
      return {
        kind: "pool",
        id: `pool-${p.id}`,
        name: p.pairLabel,
        symbol: `${p.tokenA}/${p.tokenB}`,
        pairLabel: p.pairLabel,
        quoteBadge: isRwa ? "ERC-3643" : livePool?.isStableFX ? "StableFX A=50" : "Official",
        subline: `${(p.feeBps / 100).toFixed(2)}% fee · ${p.category}`,
        category: isRwa ? "RWA" : "FX",
        quotes: qs,
        primaryValue: tvl,
        primaryLabel: fmtCompactUsd(tvl),
        volumeValue: p.volume24hUsd,
        volumeLabel: fmtCompactUsd(p.volume24hUsd),
        progressPct: 100,
        statusLabel: isRwa ? "SSDID Gated" : livePool?.isStableFX ? "StableFX" : "Active Pool",
        changePct,
        spark: p.rateSeries.slice(-16).map((pt) => pt.value),
        poolTokenIn: p.tokenA,
        poolTokenOut: p.tokenB,
        poolId: p.id,
      };
    });

    return [...launchRows, ...poolRows];
  }, [launches, liveMetrics]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows
      .filter((row) => {
        if (category !== "ALL" && row.category !== category) {
          if (category === "LAUNCHES" && row.kind === "launch") {
            // show all launches under Launches tab
          } else {
            return false;
          }
        }
        if (quoteFilter !== "ALL" && !row.quotes.includes(quoteFilter)) return false;
        if (
          q &&
          !row.name.toLowerCase().includes(q) &&
          !row.symbol.toLowerCase().includes(q) &&
          !row.quoteBadge.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "VOLUME") return b.volumeValue - a.volumeValue;
        if (sortBy === "PROGRESS") return b.progressPct - a.progressPct;
        if (sortBy === "NEWEST") {
          const at = a.launchItem?.createdAt ?? 0;
          const bt = b.launchItem?.createdAt ?? 0;
          return bt - at || b.primaryValue - a.primaryValue;
        }
        return b.primaryValue - a.primaryValue;
      });
  }, [allRows, category, quoteFilter, search, sortBy]);

  const trendingItems = useMemo(() => {
    const sortedLaunches = [...launches].sort(
      (a, b) =>
        b.volumeMyrc * 0.2252 +
        b.realMyrc * 0.2252 -
        (a.volumeMyrc * 0.2252 + a.realMyrc * 0.2252)
    );
    const launchSlice = sortedLaunches.slice(0, 10).map((item) => {
      const launchPx = item.virtualQuote / 1_000_000;
      const curPx = item.graduated
        ? (item.virtualQuote + item.graduationTarget) / 430_769
        : (item.virtualQuote + item.realQuote) / Math.max(1, item.tokensRemaining + 200_000);
      const changePct = launchPx > 0 ? ((curPx - launchPx) / launchPx) * 100 : 0;
      const qSym = item.quoteSymbol;
      return {
        kind: "launch" as const,
        key: `tr-l-${item.token}`,
        name: item.name,
        symbol: item.symbol,
        badge: item.complianceGated ? "SSDID" : item.graduated ? "Locked" : `${qSym}`,
        metric: item.graduated
          ? `${fmtNum(item.volumeQuote, item.volumeQuote < 10 ? 3 : 0)} ${qSym}`
          : `${fmtNum(item.realQuote, item.realQuote < 10 ? 3 : 0)} ${qSym}`,
        changePct,
        image: item.meta.image,
        spark: makeSpark(item.symbol, changePct >= 0 ? 1.5 : -1.2),
        launchItem: item,
      };
    });
    const remaining = Math.max(0, 10 - launchSlice.length);
    const sortedPools = [...LIQUIDITY_POOLS].sort((a, b) => {
      const aTvl = liveMetrics?.pools[a.id]?.tvlUsd || a.tvlUsd;
      const bTvl = liveMetrics?.pools[b.id]?.tvlUsd || b.tvlUsd;
      return bTvl - aTvl;
    });
    const poolSlice = sortedPools.slice(0, remaining).map((p) => {
      const livePool = liveMetrics?.pools[p.id];
      const tvl = livePool && livePool.tvlUsd > 0 ? livePool.tvlUsd : p.tvlUsd;
      const first = p.rateSeries[0]?.value ?? 1;
      const last = p.rateSeries[p.rateSeries.length - 1]?.value ?? first;
      const changePct = first > 0 ? ((last - first) / first) * 100 : 0;
      return {
        kind: "pool" as const,
        key: `tr-p-${p.id}`,
        name: p.pairLabel,
        symbol: p.tokenA,
        badge: p.complianceMode === "ERC-3643 / SSDID" ? "ERC-3643" : "Official",
        metric: fmtCompactUsd(tvl),
        changePct,
        tokenA: p.tokenA,
        tokenB: p.tokenB,
        spark: p.rateSeries.slice(-16).map((pt) => pt.value),
      };
    });
    return [...launchSlice, ...poolSlice].slice(0, 10);
  }, [launches, liveMetrics]);

  const trendingRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateTrendingScroll = useCallback(() => {
    const el = trendingRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateTrendingScroll();
    const onResize = () => updateTrendingScroll();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [updateTrendingScroll, trendingItems.length]);

  const scrollTrending = useCallback((dir: -1 | 1) => {
    const el = trendingRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  }, []);

  const movingNow = useMemo(
    () => [...allRows].sort((a, b) => b.volumeValue - a.volumeValue).slice(0, 6),
    [allRows]
  );

  const totalTvlUsd =
    liveMetrics && liveMetrics.totalLiveTvlUsd > 0
      ? liveMetrics.totalLiveTvlUsd
      : LIQUIDITY_POOLS.reduce((sum, p) => sum + p.tvlUsd, 0);

  function openRow(row: MarketRow) {
    if (row.kind === "launch" && row.launchItem) {
      onSelectLaunchToken(row.launchItem);
    } else if (row.poolTokenIn && row.poolTokenOut) {
      onSelectSwapPair(row.poolTokenIn, row.poolTokenOut);
    }
  }

  return (
    <div className="space-y-10">
      {/* Editorial Hero Floating Over Full-Bleed Dither KLCC Skyline */}
      <section className="relative px-1 py-6 sm:py-10">
        <div className="relative max-w-4xl">
          <h1 className="text-4xl font-semibold leading-[1.06] tracking-tight text-fg sm:text-6xl">
            Where sovereign liquidity{" "}
            <span className="font-normal italic text-accentText">meets fair launch.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-fgSecondary">
            Deploy immutable tokens with 70% MYRC creator fees and 0.00% graduation drop, trade
            Ringgit StableFX (<span className="text-fg">A=50</span>), and earn principal protected
            prizes, settled on TEIZA NEXA.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onSelectTab("launch")}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-cta px-5 text-[13px] font-semibold text-ctaFg transition hover:bg-ctaHover"
            >
              Launch a token
            </button>
            <button
              type="button"
              onClick={() => onSelectTab("trade")}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-elevated px-5 text-[13px] font-medium text-fg transition hover:bg-rowHover"
            >
              Swap FX &amp; RWA
            </button>
          </div>

          <div className="mt-10 grid grid-cols-2 gap-6 sm:grid-cols-4">
            <div>
              <div className="text-[11px] font-medium text-fgMuted">Live TVL</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-fg tabular-nums sm:text-3xl">
                {fmtCompactUsd(totalTvlUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-fgMuted">6 core + graduated pools</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-fgMuted">Tokens launched</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-fg tabular-nums sm:text-3xl">
                {launches.length}
              </div>
              <div className="mt-0.5 text-[11px] text-fgMuted">V2 Curve &amp; V3 Instant</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-fgMuted">Creator fee share</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-fg tabular-nums sm:text-3xl">
                70%
              </div>
              <div className="mt-0.5 text-[11px] text-fgMuted">Paid strictly in MYRC</div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-fgMuted">Protocol flywheel</div>
              <div className="mt-1 text-2xl font-semibold tracking-tight text-accentText tabular-nums sm:text-3xl">
                50 / 30 / 20
              </div>
              <div className="mt-0.5 text-[11px] text-fgMuted">Treasury · Prize · Buyback</div>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Vault Banner with Blended Gold Dither Backdrop */}
      <section className="relative flex min-h-[108px] flex-col justify-between gap-4 overflow-hidden rounded-2xl bg-surface px-6 py-5 sm:min-h-[120px] sm:flex-row sm:items-center sm:px-7 sm:py-6">
        <ProcureXDitherCanvas variant="band" tone="gold" interactive={false} className="opacity-85" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-surface/95 via-surface/72 to-transparent" />

        <div className="relative z-10 max-w-2xl">
          <h2 className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">
            Deposit MYRC, earn{" "}
            <span className="font-normal italic text-accentText">Weekly No Loss Prizes</span>
          </h2>
          <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-fgSecondary">
            Your principal stays 100% redeemable anytime, even if deposits pause. Real FX fees
            and sukuk profit fund weekly prize draws with zero Riba.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSelectTab("vaults")}
          className="relative z-10 inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-cta px-5 text-xs font-semibold text-ctaFg transition hover:bg-ctaHover"
        >
          Explore vaults <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </section>

      {/* Trending Top-10 Square-Art Carousel */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-2xl font-semibold tracking-tight text-fg">Trending</h2>
            <span className="text-xs font-medium text-fgMuted tabular-nums">
              Top {trendingItems.length}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Scroll trending left"
                disabled={!canScrollLeft}
                onClick={() => scrollTrending(-1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:pointer-events-none disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll trending right"
                disabled={!canScrollRight}
                onClick={() => scrollTrending(1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface text-fgSecondary transition hover:bg-elevated hover:text-fg disabled:pointer-events-none disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab("launch")}
              className="text-xs font-medium text-fgSecondary transition hover:text-fg"
            >
              Launch yours →
            </button>
          </div>
        </div>

        <div
          ref={trendingRef}
          onScroll={updateTrendingScroll}
          className="flex gap-4 overflow-x-auto scroll-smooth snap-x snap-mandatory pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {trendingItems.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                if (item.kind === "launch") onSelectLaunchToken(item.launchItem);
                else onSelectSwapPair(item.tokenA, item.tokenB);
              }}
              className="group w-[210px] shrink-0 snap-start rounded-2xl bg-surface p-3 text-left transition hover:bg-rowHover sm:w-[232px] lg:w-[244px]"
            >
              <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-inset">
                {item.kind === "launch" ? (
                  <LaunchTokenLogo
                    symbol={item.symbol}
                    address={item.launchItem.token}
                    image={item.image}
                    size={160}
                    className="!h-full !w-full transition duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="scale-125 transition duration-300 group-hover:scale-[1.35]">
                    <PairAvatar tokenA={item.tokenA} tokenB={item.tokenB} size={44} />
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center gap-1.5">
                <span className="text-xs italic text-fgMuted tabular-nums">{idx + 1}</span>
                <span className="truncate text-[13px] font-semibold text-fg">{item.name}</span>
                <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[9px] font-medium text-fgSecondary">
                  {item.badge}
                </span>
              </div>

              <div className="mt-1 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-fg tabular-nums">
                    {item.metric}
                  </div>
                  <div
                    className={`text-[11px] font-medium tabular-nums ${
                      item.changePct >= 0 ? "text-successText" : "text-dangerText"
                    }`}
                  >
                    {item.changePct >= 0 ? "+" : ""}
                    {item.changePct.toFixed(1)}%
                  </div>
                </div>
                <MiniSparkline
                  points={item.spark}
                  positive={item.changePct >= 0}
                  className="h-6 w-14 shrink-0"
                />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Montra 2-Column Asymmetric Markets Workspace */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold tracking-tight text-fg">Markets</h2>
          <div className="flex items-center gap-2">
            <div className="flex h-9 items-center gap-2 rounded-xl bg-surface px-3">
              <Search className="h-3.5 w-3.5 text-fgMuted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search markets…"
                className="w-40 bg-transparent text-xs text-fg placeholder:text-fgMuted focus:outline-none sm:w-56"
              />
            </div>
            <div className="flex items-center gap-0.5 rounded-xl bg-surface p-1">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                aria-label="Table view"
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  viewMode === "table" ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  viewMode === "grid" ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Category Underline Tabs */}
        <div className="no-scrollbar flex items-center gap-5 overflow-x-auto pb-1">
          {(
            [
              { id: "ALL", label: "All Markets" },
              { id: "LAUNCHES", label: "Launches" },
              { id: "GRADUATED", label: "Graduated" },
              { id: "FX", label: "FX StableSwap" },
              { id: "RWA", label: "ERC-3643 RWA" },
            ] as Array<{ id: CategoryFilter; label: string }>
          ).map((t) => {
            const active = category === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCategory(t.id)}
                className={`relative shrink-0 pb-2 text-[13px] font-medium transition ${
                  active ? "text-fg" : "text-fgMuted hover:text-fgSecondary"
                }`}
              >
                {t.label}
                {active && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-fg" />}
              </button>
            );
          })}
        </div>

        {/* Quote-pair filter tiles & sort controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "MYRC", "USDC", "SUKUK", "XAUm"] as QuoteFilter[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuoteFilter(q)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition ${
                  quoteFilter === q
                    ? "bg-accentSoft text-accentText"
                    : "bg-surface text-fgSecondary hover:bg-rowHover hover:text-fg"
                }`}
              >
                {q === "ALL" ? "All pairs" : q}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-surface p-1 text-xs">
            {(
              [
                { id: "VALUE", label: "TVL / Raised" },
                { id: "VOLUME", label: "Volume" },
                { id: "PROGRESS", label: "Progress" },
                { id: "NEWEST", label: "Newest" },
              ] as Array<{ id: SortKey; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                  sortBy === s.id ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
          {/* Left Main Table / Grid */}
          {filteredRows.length === 0 ? (
            <div className="rounded-2xl bg-surface px-6 py-14 text-center text-xs text-fgMuted">
              No markets match this filter yet.
            </div>
          ) : viewMode === "table" ? (
            <>
              {/* Native mobile market rows (zero horizontal scroll) */}
              <div className="space-y-2 md:hidden">
                {filteredRows.map((row, idx) => (
                  <button
                    key={`m-${row.id}`}
                    type="button"
                    onClick={() => openRow(row)}
                    className="flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl bg-surface p-3.5 text-left transition hover:bg-rowHover"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-4 shrink-0 text-[11px] text-fgMuted tabular-nums">
                        {idx + 1}
                      </span>
                      {row.kind === "launch" && row.launchItem ? (
                        <LaunchTokenLogo
                          symbol={row.symbol}
                          address={row.launchItem.token}
                          image={row.launchItem.meta.image}
                          size={36}
                          className="rounded-lg"
                        />
                      ) : (
                        <PairAvatar
                          tokenA={row.poolTokenIn!}
                          tokenB={row.poolTokenOut!}
                          size={22}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-fg">
                            {row.name}
                          </span>
                          <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[9px] font-medium text-fgSecondary">
                            {row.quoteBadge}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-fgMuted">
                          {row.pairLabel} · {row.statusLabel}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <MiniSparkline
                        points={row.spark}
                        positive={row.changePct >= 0}
                        className="hidden h-6 w-12 sm:block"
                      />
                      <div className="text-right tabular-nums">
                        <div className="text-[13px] font-semibold text-fg">{row.primaryLabel}</div>
                        <div
                          className={`text-[11px] font-medium ${
                            row.changePct >= 0 ? "text-successText" : "text-dangerText"
                          }`}
                        >
                          {row.changePct >= 0 ? "+" : ""}
                          {row.changePct.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Full 7-column desktop table */}
              <div className="hidden overflow-x-auto rounded-2xl bg-surface p-2 md:block">
                <table className="w-full min-w-[660px] text-left">
                <thead>
                  <tr className="text-[11px] font-medium text-fgMuted">
                    <th className="w-10 px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">Token / Market</th>
                    <th className="px-3 py-2.5">Pair</th>
                    <th className="px-3 py-2.5">Trend</th>
                    <th className="px-3 py-2.5 text-right">Raised / TVL</th>
                    <th className="px-3 py-2.5 text-right">Volume</th>
                    <th className="px-3 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row, idx) => (
                    <tr
                      key={row.id}
                      onClick={() => openRow(row)}
                      className="cursor-pointer transition hover:bg-rowHover"
                    >
                      <td className="rounded-l-xl px-3 py-3 text-xs text-fgMuted tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          {row.kind === "launch" && row.launchItem ? (
                            <LaunchTokenLogo
                              symbol={row.symbol}
                              address={row.launchItem.token}
                              image={row.launchItem.meta.image}
                              size={36}
                              className="rounded-lg"
                            />
                          ) : (
                            <PairAvatar
                              tokenA={row.poolTokenIn!}
                              tokenB={row.poolTokenOut!}
                              size={24}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-[13px] font-semibold text-fg">
                                {row.name}
                              </span>
                              <span className="shrink-0 rounded bg-elevated px-1.5 py-0.5 text-[9px] font-medium text-fgSecondary">
                                {row.quoteBadge}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-fgMuted">{row.subline}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs font-medium text-fgSecondary">
                        {row.pairLabel}
                      </td>
                      <td className="px-3 py-3">
                        <MiniSparkline
                          points={row.spark}
                          positive={row.changePct >= 0}
                          className="h-6 w-16"
                        />
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="text-[13px] font-semibold text-fg">{row.primaryLabel}</div>
                        <div
                          className={`text-[11px] font-medium ${
                            row.changePct >= 0 ? "text-successText" : "text-dangerText"
                          }`}
                        >
                          {row.changePct >= 0 ? "+" : ""}
                          {row.changePct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right text-xs text-fgSecondary tabular-nums">
                        {row.volumeLabel}
                      </td>
                      <td className="rounded-r-xl px-3 py-3 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="text-[11px] font-medium text-accentText tabular-nums">
                            {row.statusLabel}
                          </span>
                          {row.kind === "launch" && !row.launchItem?.graduated && (
                            <div className="h-1 w-16 overflow-hidden rounded-full bg-inset">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${Math.max(4, row.progressPct)}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filteredRows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => openRow(row)}
                  className="rounded-2xl bg-surface p-4 text-left transition hover:bg-rowHover"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {row.kind === "launch" && row.launchItem ? (
                        <LaunchTokenLogo
                          symbol={row.symbol}
                          address={row.launchItem.token}
                          image={row.launchItem.meta.image}
                          size={40}
                        />
                      ) : (
                        <PairAvatar tokenA={row.poolTokenIn!} tokenB={row.poolTokenOut!} size={26} />
                      )}
                      <div>
                        <div className="text-[13px] font-semibold text-fg">{row.name}</div>
                        <div className="text-[11px] text-fgMuted">{row.quoteBadge}</div>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-accentText tabular-nums">
                      {row.statusLabel}
                    </span>
                  </div>
                  <div className="mt-4 flex items-end justify-between">
                    <div>
                      <div className="text-[10px] text-fgMuted">Raised / TVL</div>
                      <div className="text-sm font-semibold text-fg tabular-nums">{row.primaryLabel}</div>
                      <div
                        className={`text-[11px] font-medium tabular-nums ${
                          row.changePct >= 0 ? "text-successText" : "text-dangerText"
                        }`}
                      >
                        {row.changePct >= 0 ? "+" : ""}
                        {row.changePct.toFixed(1)}%
                      </div>
                    </div>
                    <MiniSparkline
                      points={row.spark}
                      positive={row.changePct >= 0}
                      className="h-7 w-16"
                    />
                  </div>
                  {row.kind === "launch" && (
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-inset">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${Math.max(3, row.progressPct)}%` }}
                      />
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Right Sticky Rail: Moving now + Live activity */}
          <aside className="space-y-4 lg:sticky lg:top-32">
            <div className="rounded-2xl bg-surface p-4">
              <div className="flex items-center justify-between pb-3">
                <h3 className="text-[13px] font-semibold text-fg">Moving now</h3>
                <span className="text-[11px] text-fgMuted">By volume</span>
              </div>
              <div className="space-y-1">
                {movingNow.map((row, idx) => (
                  <button
                    key={`mv-${row.id}`}
                    type="button"
                    onClick={() => openRow(row)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2 py-2 text-left transition hover:bg-rowHover"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-4 text-[11px] text-fgMuted tabular-nums">{idx + 1}</span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-fg">{row.name}</div>
                        <div className="truncate text-[10px] text-fgMuted">{row.quoteBadge}</div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-xs font-semibold text-fg tabular-nums">
                        {row.volumeLabel}
                      </div>
                      <div
                        className={`text-[10px] font-medium tabular-nums ${
                          row.changePct >= 0 ? "text-successText" : "text-dangerText"
                        }`}
                      >
                        {row.changePct >= 0 ? "+" : ""}
                        {row.changePct.toFixed(1)}%
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-surface p-4">
              <div className="flex items-center justify-between pb-3">
                <h3 className="text-[13px] font-semibold text-fg">Live activity</h3>
                <span className="text-[11px] text-fgMuted">Wallet tape</span>
              </div>
              {recentActivities.length === 0 ? (
                <div className="space-y-3 rounded-xl bg-inset px-4 py-5 text-center">
                  <div className="text-xs text-fgMuted">
                    No trades in this session yet. Grab Devnet tokens and swap or launch.
                  </div>
                  <div className="flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={onClaimFaucet}
                      className="rounded-lg bg-elevated px-3 py-1.5 text-[11px] font-medium text-fg transition hover:bg-rowHover"
                    >
                      Claim Faucet
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectTab("launch")}
                      className="rounded-lg bg-accentSoft px-3 py-1.5 text-[11px] font-medium text-accentText transition hover:bg-elevated"
                    >
                      Launch Token
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {recentActivities.slice(0, 5).map((act) => (
                    <div key={act.id} className="rounded-xl bg-inset px-3 py-2.5 text-[11px]">
                      <div className="font-medium text-fg">{act.title}</div>
                      <div className="mt-0.5 flex items-center justify-between text-fgMuted">
                        <span className="truncate">{act.detail}</span>
                        {act.txHash && (
                          <a
                            href={txExplorerUrl(act.txHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 font-medium text-accentText hover:underline"
                          >
                            tx →
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </section>

      {/* One ProcureX, Four Pillars */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight text-fg">
          One ProcureX, <span className="font-normal italic text-accentText">four pillars</span>
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onSelectTab("launch")}
            className="rounded-2xl bg-surface p-5 text-left transition hover:bg-rowHover"
          >
            <Rocket className="h-5 w-5 text-accentText" />
            <div className="mt-4 text-[15px] font-semibold text-fg">Launchpad V2/V3</div>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              70% MYRC creator fees, 60s anti-snipe + 5% cap, 2-way USDC Zap, and 0.00% graduation drop.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("trade")}
            className="rounded-2xl bg-surface p-5 text-left transition hover:bg-rowHover"
          >
            <Sparkles className="h-5 w-5 text-accentText" />
            <div className="mt-4 text-[15px] font-semibold text-fg">Sovereign FX Swap</div>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              Normalized StableSwap A=50 for MYRC/USDC/USDT alongside ERC-3643 Sukuk &amp; Gold corridors.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("vaults")}
            className="rounded-2xl bg-surface p-5 text-left transition hover:bg-rowHover"
          >
            <ShieldCheck className="h-5 w-5 text-accentText" />
            <div className="mt-4 text-[15px] font-semibold text-fg">No-Loss Prize Vaults</div>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              1:1 principal-protected vaults funded by 30% of protocol swap fees. Withdraw anytime.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("buyback")}
            className="rounded-2xl bg-surface p-5 text-left transition hover:bg-rowHover"
          >
            <Flame className="h-5 w-5 text-accentText" />
            <div className="mt-4 text-[15px] font-semibold text-fg">Auto-Buyback &amp; Burn</div>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">
              20% of protocol fees automatically route to MEV-protected TWAP buybacks burned to 0xdead.
            </p>
          </button>
        </div>
      </section>
    </div>
  );
}
