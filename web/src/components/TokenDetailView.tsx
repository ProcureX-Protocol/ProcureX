"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, ExternalLink, Globe } from "lucide-react";
import { isAddress, type Address } from "viem";
import { floorAmountString, fmtCompactUsd, fmtNum, safeExternalUrl, shortAddr } from "@/lib/format";
import {
  executeClaimCreatorFeesFor,
  executeClaimPoolCreatorFees,
  executeGradPoolAddLiquidity,
  executeGradPoolRemoveLiquidity,
  executeLaunchBuy,
  executeLaunchBuyWithZap,
  executeLaunchSell,
  executeLaunchSellToZap,
  executeUpdateCreatorFeeRecipient,
  fetchCreatorClaimableForToken,
  fetchGraduatedPoolLpState,
  fetchLaunchBalance,
  quoteLaunchBuy,
  quoteLaunchBuyWithZap,
  quoteLaunchSell,
  quoteLaunchSellToZap,
  txExplorerUrl,
  type GraduatedPoolLpState,
  type LiveLaunchItem,
} from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET, type TokenSymbol } from "@/lib/teiza";
import { LaunchTokenLogo } from "./LaunchTokenLogo";
import { TokenTradingChart, type ChartCandle } from "./TokenTradingChart";
import { useWallet } from "./WalletContext";

interface TokenDetailViewProps {
  item: LiveLaunchItem;
  myrcBalance: number;
  usdcBalance: number;
  balances?: Partial<Record<TokenSymbol, number>>;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: "accent" | "mono" | "success" | "danger") => void;
}

interface TokenTradeRow {
  side: "Buy" | "Sell";
  myrcAmount: number;
  usdAmount: number;
  tokenAmount: number;
  priceMyrc: number;
  trader: string;
  txHash: string;
  blockNumber: number;
  timestamp: number;
}

interface TokenHolderRow {
  address: string;
  balance: number;
  sharePct: number;
  tag?: "pool" | "curve" | "creator" | "burned";
}

interface TokenFeeEventRow {
  kind: "Buy Fee" | "Sell Fee" | "Claim" | "Graduated";
  myrcAmount: number;
  creatorFeeMyrc: number;
  actor: string;
  txHash: string;
  timestamp: number;
}

interface TokenAnalyticsPayload {
  trades: TokenTradeRow[];
  holders: TokenHolderRow[];
  holderSummary: {
    totalHolders: number;
    top10Pct: number;
    poolPct: number;
    creatorPct: number;
    burnedTokens: number;
  };
  feeEvents: TokenFeeEventRow[];
  feesSummary: {
    totalTrades: number;
    totalFeesMyrc: number;
    creatorFeesMyrc: number;
    protocolFeesMyrc: number;
    burnedTokens: number;
  };
}

const VIRTUAL_MYRC = 15_000;
const GRADUATION_TARGET = 50_000;
const LP_RESERVE = 200_000;
const CURVE_SUPPLY = 800_000;
const TOTAL_SUPPLY = 1_000_000;
const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
const TIMEFRAME_SEC: Record<(typeof TIMEFRAMES)[number], number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
};

function fmtAge(unixSec: number): string {
  if (!unixSec) return "recently";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function TokenDetailView({
  item,
  myrcBalance,
  usdcBalance,
  balances,
  onBack,
  onRefresh,
  onToast,
}: TokenDetailViewProps) {
  const { address, isWatchOnly, onTeizaChain, getProvider, switchToTeiza, openModal } = useWallet();
  const quoteSym = (item.quoteSymbol || "MYRC") as TokenSymbol;
  const zapSym: TokenSymbol = quoteSym === "USDC" ? "MYRC" : "USDC";
  const myrcUsd = item.quotePriceUsd || 0.2252;
  const quoteBalance =
    quoteSym === "MYRC"
      ? (balances?.MYRC ?? myrcBalance)
      : quoteSym === "USDC"
        ? (balances?.USDC ?? usdcBalance)
        : (balances?.[quoteSym] ?? 0);
  const zapBalance =
    zapSym === "MYRC" ? (balances?.MYRC ?? myrcBalance) : (balances?.USDC ?? usdcBalance);

  const [mode, setMode] = useState<"BUY" | "SELL">("BUY");
  const [payAsset, setPayAsset] = useState<"QUOTE" | "ZAP">("QUOTE");
  const [receiveAsset, setReceiveAsset] = useState<"QUOTE" | "ZAP">("QUOTE");
  const activePaySym = payAsset === "ZAP" ? zapSym : quoteSym;
  const activeReceiveSym = receiveAsset === "ZAP" ? zapSym : quoteSym;
  const [amountStr, setAmountStr] = useState("");
  const [slippagePct, setSlippagePct] = useState<number>(1);
  const [customSlipStr, setCustomSlipStr] = useState("");
  const [quoteOut, setQuoteOut] = useState<number | null>(null);
  const [tokenBal, setTokenBal] = useState(0);
  const [curveClaimable, setCurveClaimable] = useState(0);
  const [pending, setPending] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<"trades" | "holders" | "fees">("trades");
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("5m");
  const [chartType, setChartType] = useState<"candles" | "line">("candles");
  const [chartMetric, setChartMetric] = useState<"mcap" | "price">("mcap");
  const [analytics, setAnalytics] = useState<TokenAnalyticsPayload | null>(null);
  const [showRotate, setShowRotate] = useState(false);
  const [newRecipient, setNewRecipient] = useState("");
  const [gradLp, setGradLp] = useState<GraduatedPoolLpState | null>(null);
  const [lpTab, setLpTab] = useState<"add" | "remove">("add");
  const [lpMyrcStr, setLpMyrcStr] = useState("");

  const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

  const loadAnalytics = useCallback(async () => {
    try {
      const res = await fetch(`/api/token/${item.token}`, { cache: "no-store" });
      const json = (await res.json()) as TokenAnalyticsPayload & { ok: boolean };
      if (json.ok) {
        setAnalytics({
          trades: json.trades,
          holders: json.holders,
          holderSummary: json.holderSummary,
          feeEvents: json.feeEvents,
          feesSummary: json.feesSummary,
        });
      }
    } catch {
      // keep existing UI graceful if RPC rate-limits
    }
  }, [item.token]);

  const loadGradLp = useCallback(async () => {
    if (!item.graduated || !item.graduatedPool || item.graduatedPool === ZERO_ADDR) {
      setGradLp(null);
      return;
    }
    const state = await fetchGraduatedPoolLpState(
      item.graduatedPool,
      address ?? undefined,
      item.quoteDecimals
    );
    if (state) setGradLp(state);
  }, [item.graduated, item.graduatedPool, item.quoteDecimals, address]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    loadGradLp();
  }, [loadGradLp]);

  useEffect(() => {
    if (!address) {
      setTokenBal(0);
      setCurveClaimable(0);
      return;
    }
    fetchLaunchBalance(item.token, address).then(setTokenBal);
    fetchCreatorClaimableForToken(address, item.quoteToken, item.quoteDecimals).then(setCurveClaimable);
  }, [item.token, item.quoteToken, item.quoteDecimals, address]);

  // Background polling every 20s (pauses when tab is hidden)
  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      loadAnalytics();
      loadGradLp();
      if (address) {
        fetchLaunchBalance(item.token, address).then(setTokenBal);
        fetchCreatorClaimableForToken(address, item.quoteToken, item.quoteDecimals).then(setCurveClaimable);
      }
    }, 20_000);
    return () => clearInterval(id);
  }, [loadAnalytics, loadGradLp, address, item.token, item.quoteToken, item.quoteDecimals]);

  const activeSlippagePct =
    customSlipStr.trim() !== ""
      ? Math.max(0.1, Math.min(20, Number.parseFloat(customSlipStr) || 1))
      : slippagePct;
  const slippageBps = Math.round(activeSlippagePct * 100);

  const parsedAmt = Number.parseFloat(amountStr) || 0;
  const availableBalance =
    mode === "BUY" ? (payAsset === "ZAP" ? zapBalance : quoteBalance) : tokenBal;
  const insufficientBalance = Boolean(
    address && !isWatchOnly && parsedAmt > 0 && parsedAmt > availableBalance + 1e-9
  );
  const isFeeRecipient = Boolean(
    address &&
      !isWatchOnly &&
      address.toLowerCase() === item.creatorFeeRecipient.toLowerCase()
  );
  const parsedLpMyrc = Number.parseFloat(lpMyrcStr) || 0;
  const requiredLpTokens =
    gradLp && gradLp.reserveMyrc > 0 && parsedLpMyrc > 0
      ? parsedLpMyrc * (gradLp.reserveToken / gradLp.reserveMyrc)
      : 0;
  const insufficientLp = Boolean(
    address &&
      !isWatchOnly &&
      parsedLpMyrc > 0 &&
      (parsedLpMyrc > quoteBalance + 1e-9 || requiredLpTokens > tokenBal + 1e-9)
  );
  useEffect(() => {
    if (parsedAmt <= 0) {
      setQuoteOut(null);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      const p =
        mode === "BUY"
          ? payAsset === "ZAP"
            ? quoteLaunchBuyWithZap(item, zapSym, parsedAmt).then((q) => (q ? q.tokensOut : null))
            : quoteLaunchBuy(item, parsedAmt)
          : receiveAsset === "ZAP"
            ? quoteLaunchSellToZap(item, zapSym, parsedAmt).then((q) => (q ? q.outAmount : null))
            : quoteLaunchSell(item, parsedAmt);
      p.then((q) => {
        if (!cancelled) setQuoteOut(q);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [item, mode, payAsset, receiveAsset, zapSym, parsedAmt]);

  const spotPriceMyrc = useMemo(() => {
    if (analytics?.trades.length && analytics.trades[0].priceMyrc > 0) {
      return analytics.trades[0].priceMyrc;
    }
    const vQ = item.virtualQuote || VIRTUAL_MYRC;
    const gT = item.graduationTarget || GRADUATION_TARGET;
    if (item.graduated) return (vQ + gT) / (LP_RESERVE + 230_769);
    const vMyrc = vQ + item.realQuote;
    const vTokens = item.tokensRemaining + LP_RESERVE;
    return vTokens > 0 ? vMyrc / vTokens : 0;
  }, [analytics, item]);

  const spotPriceUsd = spotPriceMyrc * myrcUsd;
  const mcapMyrc = spotPriceMyrc * TOTAL_SUPPLY;
  const mcapUsd = mcapMyrc * myrcUsd;
  const minAfterSlippage =
    quoteOut !== null ? quoteOut * (1 - activeSlippagePct / 100) : null;

  // Build continuous OHLCV candles from live trades (or clean bonding curve history if newly launched)
  const chartData = useMemo(() => {
    const bucketSec = TIMEFRAME_SEC[timeframe];
    const scale = chartMetric === "mcap" ? TOTAL_SUPPLY * myrcUsd : myrcUsd;
    const trades = analytics?.trades ?? [];
    const candles: ChartCandle[] = [];

    if (trades.length >= 2) {
      const chronological = [...trades].sort((a, b) => a.timestamp - b.timestamp);
      const buckets = new Map<number, TokenTradeRow[]>();
      for (const t of chronological) {
        const key = Math.floor(t.timestamp / bucketSec);
        const arr = buckets.get(key) ?? [];
        arr.push(t);
        buckets.set(key, arr);
      }
      const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
      let prevClose = buckets.get(keys[0])![0].priceMyrc * scale;
      for (const k of keys.slice(-80)) {
        const list = buckets.get(k)!;
        const open = prevClose;
        const close = list[list.length - 1].priceMyrc * scale;
        const prices = list.map((x) => x.priceMyrc * scale);
        const high = Math.max(open, close, ...prices);
        const low = Math.min(open, close, ...prices);
        const vol = list.reduce((s, x) => s + x.usdAmount, 0);
        candles.push({ time: k * bucketSec, open, high, low, close, volume: vol });
        prevClose = close;
      }
      if (candles.length >= 12) {
        return { candles, isLiveTrades: true };
      }
    }

    // Only render real on-chain trade candles. If no trades exist yet, show a clean flat baseline.
    if (trades.length >= 1) {
      const oldest = trades[trades.length - 1];
      const baseTime = item.createdAt && item.createdAt < oldest.timestamp ? item.createdAt : oldest.timestamp - bucketSec;
      const launchPriceQuote = (item.virtualQuote || VIRTUAL_MYRC) / (CURVE_SUPPLY + LP_RESERVE);
      const startPrice = launchPriceQuote * scale;
      const candles: ChartCandle[] = [
        {
          time: baseTime,
          open: startPrice,
          high: startPrice,
          low: startPrice,
          close: startPrice,
          volume: 0,
        },
      ];
      let prevClose = startPrice;
      const chronological = [...trades].reverse();
      for (const tr of chronological) {
        const close = tr.priceMyrc * scale;
        candles.push({
          time: tr.timestamp,
          open: prevClose,
          high: Math.max(prevClose, close),
          low: Math.min(prevClose, close),
          close,
          volume: tr.usdAmount,
        });
        prevClose = close;
      }
      return { candles, isLiveTrades: true };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const baseline = spotPriceMyrc * scale;
    const startSec = item.createdAt && item.createdAt < nowSec ? item.createdAt : nowSec - bucketSec;
    return {
      candles: [
        { time: startSec, open: baseline, high: baseline, low: baseline, close: baseline, volume: 0 },
        { time: nowSec, open: baseline, high: baseline, low: baseline, close: baseline, volume: 0 },
      ],
      isLiveTrades: false,
    };
  }, [analytics, item, myrcUsd, timeframe, chartMetric, spotPriceMyrc]);

  function copyValue(key: string, val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  }

  async function ensureWallet() {
    if (!address || isWatchOnly) {
      openModal();
      return null;
    }
    const provider = getProvider();
    if (!provider) {
      openModal();
      return null;
    }
    if (!onTeizaChain) await switchToTeiza();
    return provider;
  }

  async function handleTrade() {
    if (parsedAmt <= 0 || insufficientBalance) return;
    const provider = await ensureWallet();
    if (!provider || !address) return;
    try {
      setPending(true);
      if (mode === "BUY" && payAsset === "ZAP") {
        onToast(`Zapping ${zapSym} → ${quoteSym} → ${item.symbol}…`, "mono");
        await executeLaunchBuyWithZap(provider, address, item, zapSym, parsedAmt, slippageBps);
      } else if (mode === "BUY") {
        onToast(`Buying ${item.symbol} with ${quoteSym}…`, "mono");
        await executeLaunchBuy(provider, address, item, parsedAmt, slippageBps);
      } else if (receiveAsset === "ZAP") {
        onToast(`Zapping ${item.symbol} → ${quoteSym} → ${zapSym}…`, "mono");
        await executeLaunchSellToZap(provider, address, item, zapSym, parsedAmt, slippageBps);
      } else {
        onToast(`Selling ${item.symbol} for ${quoteSym}…`, "mono");
        await executeLaunchSell(provider, address, item, parsedAmt, slippageBps);
      }
      await Promise.all([onRefresh(), loadAnalytics(), loadGradLp()]);
      const bal = await fetchLaunchBalance(item.token, address);
      setTokenBal(bal);
      setAmountStr("");
      onToast(`${mode === "BUY" ? "Bought" : "Sold"} ${item.symbol} on TEIZA NEXA`, "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Trade failed", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleRotateRecipient() {
    const trimmed = newRecipient.trim();
    if (!isAddress(trimmed)) {
      onToast("Enter a valid 0x recipient address", "danger");
      return;
    }
    const provider = await ensureWallet();
    if (!provider || !address) return;
    try {
      setPending(true);
      onToast("Updating creator fee recipient…", "mono");
      await executeUpdateCreatorFeeRecipient(provider, address, item, trimmed as Address);
      await Promise.all([onRefresh(), loadAnalytics()]);
      setNewRecipient("");
      setShowRotate(false);
      onToast("Creator fee recipient rotated!", "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Recipient update failed", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleAddGradLp() {
    if (parsedLpMyrc <= 0 || insufficientLp) return;
    const provider = await ensureWallet();
    if (!provider || !address) return;
    try {
      setPending(true);
      onToast(`Adding community LP to ${item.symbol} / ${quoteSym}…`, "mono");
      await executeGradPoolAddLiquidity(provider, address, item, parsedLpMyrc, Math.max(slippageBps, 150));
      await Promise.all([onRefresh(), loadAnalytics(), loadGradLp()]);
      const bal = await fetchLaunchBalance(item.token, address);
      setTokenBal(bal);
      setLpMyrcStr("");
      onToast("Community LP added to graduated pool!", "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Add LP failed", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleRemoveGradLp(pct: number) {
    if (!gradLp || gradLp.userShares === 0n) return;
    const provider = await ensureWallet();
    if (!provider || !address) return;
    try {
      setPending(true);
      onToast(`Removing ${pct}% of your community LP…`, "mono");
      await executeGradPoolRemoveLiquidity(provider, address, item, pct, Math.max(slippageBps, 150));
      await Promise.all([onRefresh(), loadAnalytics(), loadGradLp()]);
      const bal = await fetchLaunchBalance(item.token, address);
      setTokenBal(bal);
      onToast(`Removed ${pct}% community LP!`, "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Remove LP failed", "danger");
    } finally {
      setPending(false);
    }
  }

  async function handleClaim(poolAddr?: `0x${string}`) {
    const provider = await ensureWallet();
    if (!provider || !address) return;
    try {
      setPending(true);
      if (poolAddr) await executeClaimPoolCreatorFees(provider, address, poolAddr);
      else await executeClaimCreatorFeesFor(provider, address, item.quoteToken);
      await Promise.all([onRefresh(), loadAnalytics()]);
      fetchCreatorClaimableForToken(address, item.quoteToken, item.quoteDecimals).then(setCurveClaimable);
      onToast(`Creator ${quoteSym} fees claimed!`, "success");
    } catch (err) {
      onToast(err instanceof Error ? err.message.slice(0, 80) : "Claim failed", "danger");
    } finally {
      setPending(false);
    }
  }

  const totalTrades = analytics?.feesSummary.totalTrades ?? 0;
  const totalFeesMyrc = analytics?.feesSummary.totalFeesMyrc ?? 0;
  const creatorEarnedMyrc = analytics?.feesSummary.creatorFeesMyrc ?? 0;
  const protocolFeesMyrc = analytics?.feesSummary.protocolFeesMyrc ?? 0;
  const burnedTokens = analytics?.feesSummary.burnedTokens ?? 0;
  const firstOpen = chartData.candles[0]?.open ?? 0;
  const lastClose = chartData.candles[chartData.candles.length - 1]?.close ?? 0;
  const changePct = firstOpen > 0 ? ((lastClose - firstOpen) / firstOpen) * 100 : 0;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-fgSecondary transition hover:text-fg"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Explore
      </button>

      {/* Montra $UNSEEN Asymmetric 2-Column Workspace */}
      <div className="grid items-start gap-8 lg:grid-cols-[1.68fr_0.92fr]">
        {/* Left Main Column */}
        <div className="min-w-0 space-y-6">
          {/* Identity Hero Floating Over KL Dither Backdrop */}
          <section className="space-y-3.5 pt-2">
            <div className="flex items-start gap-4">
              <LaunchTokenLogo
                symbol={item.symbol}
                address={item.token}
                image={item.meta.image}
                size={64}
              />
              <div className="min-w-0 pt-0.5">
                <h1 className="truncate text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
                  {item.name}
                </h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-fgSecondary">
                  <span className="font-medium text-fg">{item.symbol}</span>
                  <span className="text-fgMuted">/</span>
                  <span className="inline-flex items-center gap-1 font-medium text-accentText">
                    {quoteSym}
                  </span>
                  <span className="text-fgMuted">·</span>
                  <span>Pays its creator (70% {quoteSym})</span>
                  {item.complianceGated && (
                    <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-fgSecondary">
                      SSDID
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="text-xs text-fgMuted">
              On-chain V2.8 launch · {fmtAge(item.createdAt)} ·{" "}
              <a
                href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${item.token}`}
                target="_blank"
                rel="noreferrer"
                className="text-fgSecondary underline-offset-2 hover:text-fg hover:underline"
              >
                Verified on Blockscout
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fgSecondary">
              <button
                type="button"
                onClick={() => copyValue("token", item.token)}
                className="inline-flex items-center gap-1.5 rounded-md bg-surface/80 px-2 py-1 text-[11px] backdrop-blur-sm transition hover:bg-elevated hover:text-fg tabular-nums"
              >
                {shortAddr(item.token)}
                {copiedKey === "token" ? (
                  <Check className="h-3 w-3 text-successText" />
                ) : (
                  <Copy className="h-3 w-3 text-fgMuted" />
                )}
              </button>

              <span>Launched {fmtAge(item.createdAt)}</span>

              <button
                type="button"
                onClick={() => copyValue("creator", item.creator)}
                className="inline-flex items-center gap-1 text-fgSecondary transition hover:text-fg tabular-nums"
              >
                by {shortAddr(item.creator)}
                {copiedKey === "creator" ? (
                  <Check className="h-3 w-3 text-successText" />
                ) : (
                  <Copy className="h-3 w-3 text-fgMuted" />
                )}
              </button>

              {(() => {
                const safeWebsite = safeExternalUrl(item.meta.website);
                if (!safeWebsite) return null;
                return (
                  <a
                    href={safeWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition hover:text-fg"
                  >
                    <Globe className="h-3 w-3 text-fgMuted" />
                    <span>{safeWebsite.replace(/^https?:\/\//, "").replace(/\/$/, "")}</span>
                  </a>
                );
              })()}

              <a
                href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${item.graduated ? item.graduatedPool : item.token}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 transition hover:text-fg"
              >
                Explorer <ExternalLink className="h-3 w-3 text-fgMuted" />
              </a>
            </div>

            {item.meta.description && (
              <p className="max-w-2xl text-[14px] leading-relaxed text-fg">
                {item.meta.description}
              </p>
            )}

            <p className="max-w-2xl text-xs leading-relaxed text-fgMuted">
              Plain ERC-20: no owner, no mint, no pause, no transfer fee. The launch liquidity is
              locked for good at <span className="text-fgSecondary">0xdead</span> with 0.00%
              graduation price drop. The fee recipient can hand its fees on; nobody can raise the fee.
            </p>
          </section>

          {/* Montra Open Borderless 4x2 KPI Summary Grid */}
          <section className="grid grid-cols-2 gap-x-6 gap-y-5 pt-2 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-fgMuted">Price</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                ${spotPriceUsd < 0.01 ? spotPriceUsd.toFixed(5) : spotPriceUsd.toFixed(4)}
              </div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                {spotPriceMyrc.toFixed(5)} {quoteSym}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">24h</div>
              <div
                className={`mt-1 text-lg font-semibold tabular-nums ${
                  changePct >= 0 ? "text-successText" : "text-dangerText"
                }`}
              >
                {changePct >= 0 ? "+" : ""}
                {changePct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-fgMuted">
                {item.graduated ? "Graduated · 0xdead" : `${item.progressPct.toFixed(1)}% curve`}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Market cap</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                {fmtCompactUsd(mcapUsd)}
              </div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                {fmtNum(mcapMyrc, 0)} {quoteSym}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Vol. all time</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                {fmtCompactUsd(item.volumeQuote * myrcUsd)}
              </div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                {totalTrades} trades indexed
              </div>
            </div>

            <div>
              <div className="text-[11px] text-fgMuted">Holders</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                {analytics ? analytics.holderSummary.totalHolders : "—"}
              </div>
              <div className="text-[11px] text-fgMuted">Unique wallets</div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Supply</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">1M</div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                {burnedTokens > 0 ? `${fmtNum(burnedTokens, 0)} burned` : "0 burned"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Fee</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                {(item.activeBuyFeeBps / 100).toFixed(item.activeBuyFeeBps > 100 ? 1 : 0)}%
              </div>
              <div className="text-[11px] text-fgMuted">to its creator (70%)</div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Fees paid</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">
                {fmtNum(totalFeesMyrc, 2)} {quoteSym}
              </div>
              <div className="text-[11px] text-fgMuted tabular-nums">
                {fmtNum(creatorEarnedMyrc, 2)} to creator
              </div>
            </div>
          </section>

          {/* HiDPI Interactive Canvas Trading Chart (Candles + Line, Pons/TradingView style) */}
          <section className="rounded-2xl bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-0.5 rounded-lg bg-inset p-1">
                  {(
                    [
                      { id: "mcap", label: "Market cap" },
                      { id: "price", label: "Price" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setChartMetric(m.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        chartMetric === m.id ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <span className="text-2xl font-semibold tracking-tight text-fg tabular-nums">
                  {chartMetric === "mcap"
                    ? fmtCompactUsd(mcapUsd)
                    : `$${spotPriceUsd < 0.01 ? spotPriceUsd.toFixed(5) : spotPriceUsd.toFixed(4)}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 rounded-lg bg-inset p-1">
                  {(
                    [
                      { id: "candles", label: "Candles" },
                      { id: "line", label: "Line" },
                    ] as const
                  ).map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => setChartType(ct.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        chartType === ct.id ? "bg-accentSoft text-accentText" : "text-fgMuted hover:text-fg"
                      }`}
                    >
                      {ct.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-0.5 rounded-lg bg-inset p-1">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                        timeframe === tf ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-4">
              <TokenTradingChart
                candles={chartData.candles}
                metric={chartMetric}
                chartType={chartType}
                timeframe={timeframe}
                currentValue={chartMetric === "mcap" ? mcapUsd : spotPriceUsd}
                symbol={item.symbol}
              />
            </div>

            <p className="mt-2.5 text-[11px] text-fgMuted">
              {chartData.isLiveTrades
                ? "Scroll to zoom · drag to pan · double-click to reset · live from TEIZA NEXA trades."
                : "Launch baseline · Awaiting first trade"}
            </p>
          </section>

          {/* Montra Activity Tabs: Trades | Holders | Fee activity */}
          <section className="rounded-2xl bg-surface p-5">
            <div className="flex items-center gap-6 pb-3">
              {(
                [
                  { id: "trades", label: "Trades" },
                  { id: "holders", label: "Holders" },
                  { id: "fees", label: "Fee activity" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActivityTab(t.id)}
                  className={`relative pb-2 text-[13px] font-semibold transition ${
                    activityTab === t.id ? "text-fg" : "text-fgMuted hover:text-fgSecondary"
                  }`}
                >
                  {t.label}
                  {activityTab === t.id && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-fg" />
                  )}
                </button>
              ))}
            </div>

            {activityTab === "trades" && (
              <div className="mt-2 overflow-x-auto">
                {!analytics || analytics.trades.length === 0 ? (
                  <div className="rounded-xl bg-inset px-4 py-8 text-center text-xs text-fgMuted">
                    No trades indexed on-chain yet for {item.symbol}. Execute the first buy on the
                    right to populate the live tape.
                  </div>
                ) : (
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead>
                      <tr className="text-[11px] text-fgMuted">
                        <th className="py-2 pr-3 font-medium">Side</th>
                        <th className="px-3 py-2 font-medium text-right">{quoteSym}</th>
                        <th className="px-3 py-2 font-medium text-right">Dollars</th>
                        <th className="px-3 py-2 font-medium text-right">{item.symbol}</th>
                        <th className="px-3 py-2 font-medium text-right">Price</th>
                        <th className="px-3 py-2 font-medium">Trader</th>
                        <th className="py-2 pl-3 font-medium text-right">When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.trades.map((tr) => (
                        <tr key={`${tr.txHash}-${tr.side}`} className="transition hover:bg-rowHover">
                          <td
                            className={`rounded-l-lg py-2.5 pr-3 font-semibold ${
                              tr.side === "Buy" ? "text-successText" : "text-dangerText"
                            }`}
                          >
                            {tr.side}
                          </td>
                          <td className="px-3 py-2.5 text-right text-fg tabular-nums">
                            {fmtNum(tr.myrcAmount, 2)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-fgSecondary tabular-nums">
                            ${fmtNum(tr.usdAmount, 2)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-fg tabular-nums">
                            {fmtNum(tr.tokenAmount, 1)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-fgMuted tabular-nums">
                            {tr.priceMyrc.toFixed(5)}
                          </td>
                          <td className="px-3 py-2.5">
                            <a
                              href={txExplorerUrl(tr.txHash)}
                              target="_blank"
                              rel="noreferrer"
                              className="text-fgSecondary transition hover:text-accentText tabular-nums"
                            >
                              {shortAddr(tr.trader)}
                            </a>
                          </td>
                          <td className="rounded-r-lg py-2.5 pl-3 text-right text-fgMuted tabular-nums">
                            {fmtAge(tr.timestamp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activityTab === "holders" && (
              <div className="mt-2 space-y-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fgMuted tabular-nums">
                  <span className="font-medium text-fg">
                    {analytics?.holderSummary.totalHolders ?? 0} wallets
                  </span>
                  <span>
                    top 10 hold{" "}
                    <span className="text-fg">{(analytics?.holderSummary.top10Pct ?? 0).toFixed(1)}%</span>
                  </span>
                  <span>
                    pool/curve holds{" "}
                    <span className="text-fg">{(analytics?.holderSummary.poolPct ?? 0).toFixed(1)}%</span>
                  </span>
                  <span>
                    creator holds{" "}
                    <span className="text-fg">{(analytics?.holderSummary.creatorPct ?? 0).toFixed(1)}%</span>
                  </span>
                </div>

                {!analytics || analytics.holders.length === 0 ? (
                  <div className="rounded-xl bg-inset px-4 py-8 text-center text-xs text-fgMuted">
                    Scanning live ERC-20 holder balances on TEIZA NEXA…
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[11px] text-fgMuted">
                        <th className="w-8 py-2 pr-2 font-medium">#</th>
                        <th className="px-2 py-2 font-medium">Wallet</th>
                        <th className="px-2 py-2 font-medium text-right">Balance</th>
                        <th className="py-2 pl-2 font-medium text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.holders.map((h, i) => (
                        <tr key={h.address} className="transition hover:bg-rowHover">
                          <td className="rounded-l-lg py-2.5 pr-2 text-fgMuted tabular-nums">
                            {i + 1}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => copyValue(h.address, h.address)}
                                className="inline-flex items-center gap-1 text-fg transition hover:text-accentText tabular-nums"
                              >
                                {shortAddr(h.address)}
                                {copiedKey === h.address ? (
                                  <Check className="h-3 w-3 text-successText" />
                                ) : (
                                  <Copy className="h-2.5 w-2.5 text-fgMuted" />
                                )}
                              </button>
                              {h.tag && (
                                <span className="rounded bg-elevated px-1.5 py-0.5 text-[9px] font-medium text-fgSecondary">
                                  {h.tag}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-right text-fg tabular-nums">
                            {fmtNum(h.balance, 0)} {item.symbol}
                          </td>
                          <td className="rounded-r-lg py-2.5 pl-2">
                            <div className="flex items-center justify-end gap-2.5">
                              <span className="w-12 text-right font-medium text-fg tabular-nums">
                                {h.sharePct.toFixed(2)}%
                              </span>
                              <div className="hidden h-1 w-24 overflow-hidden rounded-full bg-inset sm:block">
                                <div
                                  className="h-full rounded-full bg-fg"
                                  style={{ width: `${Math.min(100, Math.max(2, h.sharePct))}%` }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {activityTab === "fees" && (
              <div className="mt-2 space-y-2">
                {!analytics || analytics.feeEvents.length === 0 ? (
                  <div className="rounded-xl bg-inset px-4 py-8 text-center text-xs text-fgMuted">
                    No fee sweeps or claims recorded yet for {item.symbol}.
                  </div>
                ) : (
                  analytics.feeEvents.map((ev, idx) => (
                    <div
                      key={`${ev.txHash}-${idx}`}
                      className="flex items-center justify-between rounded-xl bg-inset px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-fg">{ev.kind}</span>
                        <span className="ml-2 text-fgMuted tabular-nums">
                          {shortAddr(ev.actor)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-medium text-accentText">
                          {fmtNum(ev.myrcAmount, 2)} {quoteSym}
                        </span>
                        <a
                          href={txExplorerUrl(ev.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-fgMuted transition hover:text-fg"
                        >
                          {fmtAge(ev.timestamp)} ↗
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          {/* Lower 2-Column Fees So Far, Liquidity & Split Breakdown Sub-Grid */}
          <section className="grid gap-4 md:grid-cols-2">
            <div className="space-y-4">
              <div className="rounded-2xl bg-surface p-5">
                <div className="flex items-center justify-between pb-3">
                  <h3 className="text-[14px] font-semibold text-fg">Fees so far</h3>
                  <span className="text-[11px] text-fgMuted tabular-nums">{totalTrades} trades</span>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Total paid</span>
                    <span className="font-semibold text-fg tabular-nums">
                      {fmtNum(totalFeesMyrc, 3)} {quoteSym}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">The creator&apos;s share (70%)</span>
                    <span className="font-semibold text-accentText tabular-nums">
                      {fmtNum(creatorEarnedMyrc, 3)} {quoteSym}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">To ProcureX (30%)</span>
                    <span className="font-semibold text-fg tabular-nums">
                      {fmtNum(protocolFeesMyrc, 3)} {quoteSym}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Protocol flywheel</span>
                    <span className="text-fgSecondary">
                      {quoteSym === "MYRC"
                        ? "50% Treasury · 30% Prize · 20% Burn"
                        : "70% Treasury · 30% Prize"}
                    </span>
                  </div>
                </div>
                <p className="mt-4 text-[11px] leading-relaxed text-fgMuted">
                  Counted strictly in {quoteSym}. Creator fees never dump the project token into its own
                  pool.
                </p>
              </div>

              <div className="rounded-2xl bg-surface p-5">
                <h3 className="text-[14px] font-semibold text-fg">Liquidity</h3>
                <p className="mt-2 text-xs leading-relaxed text-fgMuted">
                  100% of initial graduation liquidity is locked permanently at{" "}
                  <span className="text-fgSecondary">0xdead</span>. After graduation, anyone may add
                  or withdraw proportional community LP without touching the locked base.
                </p>
                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Current raised {quoteSym}</span>
                    <span className="font-semibold text-fg tabular-nums">
                      {item.graduated
                        ? `${fmtNum(item.graduationTarget, item.graduationTarget < 10 ? 2 : 0)} ${quoteSym} (Graduated)`
                        : `${fmtNum(item.realQuote, item.realQuote < 10 ? 3 : 0)} ${quoteSym}`}
                    </span>
                  </div>
                  {item.graduated && gradLp && (
                    <>
                      <div className="flex justify-between">
                        <span className="text-fgMuted">Pool reserves</span>
                        <span className="font-medium text-fg tabular-nums">
                          {fmtNum(gradLp.reserveMyrc, gradLp.reserveMyrc < 10 ? 3 : 1)} {quoteSym} / {fmtNum(gradLp.reserveToken, 0)} {item.symbol}
                        </span>
                      </div>
                      {address && (
                        <div className="flex justify-between">
                          <span className="text-fgMuted">Your community LP</span>
                          <span className="font-medium text-fg tabular-nums">
                            {gradLp.userShares > 0n
                              ? `${gradLp.userSharePct.toFixed(2)}% (${fmtNum(gradLp.userMyrcAmount, 1)} ${quoteSym})`
                              : "0%"}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between">
                    <span className="text-fgMuted">Launch LP status</span>
                    <span className="font-semibold text-accentText">Locked permanently</span>
                  </div>
                </div>

                {item.graduated && item.graduatedPool !== ZERO_ADDR && (
                  <div className="mt-4 space-y-3 rounded-xl bg-inset p-3.5">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1">
                      {(["add", "remove"] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setLpTab(t)}
                          className={`h-7 rounded-md text-[11px] font-semibold transition ${
                            lpTab === t ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                          }`}
                        >
                          {t === "add" ? "Add LP" : "Remove LP"}
                        </button>
                      ))}
                    </div>

                    {lpTab === "add" ? (
                      <div className="space-y-2.5">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-fgMuted">
                            <span>{quoteSym} to add</span>
                            <button
                              type="button"
                              onClick={() => setLpMyrcStr(floorAmountString(quoteBalance, 6))}
                              className="text-fgSecondary transition hover:text-fg tabular-nums"
                            >
                              Bal: {fmtNum(quoteBalance, 2)}
                            </button>
                          </div>
                          <input
                            type="number"
                            value={lpMyrcStr}
                            onChange={(e) => setLpMyrcStr(e.target.value)}
                            placeholder="0"
                            className="mt-1 h-9 w-full rounded-lg bg-surface px-3 text-xs text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-fgMuted">Paired {item.symbol}</span>
                          <span className="font-medium text-fgSecondary tabular-nums">
                            {requiredLpTokens > 0 ? fmtNum(requiredLpTokens, 2) : "—"} (Bal:{" "}
                            {fmtNum(tokenBal, 2)})
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={
                            pending ||
                            (Boolean(address) && !isWatchOnly && (parsedLpMyrc <= 0 || insufficientLp))
                          }
                          onClick={() => {
                            if (!address || isWatchOnly) openModal();
                            else handleAddGradLp();
                          }}
                          className={`flex h-9 w-full items-center justify-center rounded-lg text-xs font-semibold transition ${
                            !address || isWatchOnly
                              ? "bg-cta text-ctaFg hover:bg-ctaHover"
                              : insufficientLp
                                ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                                : pending || parsedLpMyrc <= 0
                                  ? "cursor-not-allowed bg-elevated text-fgMuted"
                                  : "bg-elevated text-fg hover:bg-rowHover"
                          }`}
                        >
                          {!address || isWatchOnly
                            ? "Connect wallet"
                            : insufficientLp
                              ? "Insufficient LP balance"
                              : pending
                                ? "Confirming…"
                                : "Add Community LP"}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] text-fgMuted">
                          <span>Withdrawable position</span>
                          <span className="font-medium text-fg tabular-nums">
                            {gradLp && gradLp.userShares > 0n
                              ? `${fmtNum(gradLp.userMyrcAmount, 2)} ${quoteSym} + ${fmtNum(gradLp.userTokenAmount, 2)} ${item.symbol}`
                              : "No community LP"}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[25, 50, 100].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              disabled={pending || !gradLp || gradLp.userShares === 0n}
                              onClick={() => handleRemoveGradLp(pct)}
                              className="h-9 rounded-lg bg-elevated text-xs font-semibold text-fg transition hover:bg-rowHover disabled:cursor-not-allowed disabled:opacity-40 tabular-nums"
                            >
                              {pct === 100 ? "MAX" : `${pct}%`}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-surface p-5">
              <div className="flex items-center justify-between pb-3">
                <h3 className="text-[14px] font-semibold text-fg">Fee 1% per trade</h3>
                <span className="text-[11px] text-fgMuted">Pays its creator</span>
              </div>

              {/* Proportional Split Bar */}
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-inset">
                <div className="h-full bg-fg" style={{ width: "70%" }} />
                <div className="h-full bg-accent" style={{ width: quoteSym === "MYRC" ? "15%" : "21%" }} />
                <div className="h-full bg-accentText" style={{ width: "9%" }} />
                {quoteSym === "MYRC" && <div className="h-full bg-fgMuted" style={{ width: "6%" }} />}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] text-fgMuted tabular-nums">
                <span>Creator 0.70%</span>
                <span>Treasury {quoteSym === "MYRC" ? "0.15%" : "0.21%"}</span>
                <span>Prize 0.09%</span>
                {quoteSym === "MYRC" && <span>Burn 0.06%</span>}
              </div>

              <div className="mt-5 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Graduation</span>
                  <span className="font-medium text-fg">
                    {item.graduated
                      ? "Graduated for good"
                      : `Auto at ${fmtNum(item.graduationTarget, item.graduationTarget < 10 ? 2 : 0)} ${quoteSym}`}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Price continuity</span>
                  <span className="font-medium text-accentText">0.00% drop on migration</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Anti-snipe decay</span>
                  <span className="font-medium text-fg">5% → 1% over 60s</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Opening max wallet</span>
                  <span className="font-medium text-fg">50,000 tokens (5%)</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Protocol share</span>
                  <span className="font-medium text-fg tabular-nums">0.30%</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Effective all-in</span>
                  <span className="font-medium text-fg tabular-nums">1.00%</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-fgMuted">Fees go to</span>
                  <button
                    type="button"
                    onClick={() => copyValue("rec", item.creatorFeeRecipient)}
                    className="inline-flex items-center gap-1 font-medium text-fg hover:text-accentText tabular-nums"
                  >
                    {shortAddr(item.creatorFeeRecipient)}
                    <Copy className="h-3 w-3 text-fgMuted" />
                  </button>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-fgMuted">Launch terms</span>
                  <span className="font-medium text-fg">
                    {item.v3Instant ? "V3 Instant Locked" : "V2.8 Bonding Curve"}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right Sticky Rail (Montra $UNSEEN Trade + Creator Fees) */}
        <aside className="space-y-4 lg:sticky lg:top-32">
          <div className="rounded-2xl bg-surface p-5">
            <div className="flex items-center gap-5 pb-3">
              {(["BUY", "SELL"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setAmountStr("");
                  }}
                  className={`relative pb-2 text-[13px] font-semibold transition ${
                    mode === m
                      ? m === "BUY"
                        ? "text-successText"
                        : "text-dangerText"
                      : "text-fgMuted hover:text-fgSecondary"
                  }`}
                >
                  {m === "BUY" ? "Buy" : "Sell"}
                  {mode === m && (
                    <span
                      className={`absolute inset-x-0 bottom-0 h-[2px] rounded-full ${
                        m === "BUY" ? "bg-success" : "bg-danger"
                      }`}
                    />
                  )}
                </button>
              ))}
            </div>

            <div className="mt-1 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-[11px] text-fgMuted">
                <span>{mode === "BUY" ? "You pay" : "You sell"}</span>
                <span className="tabular-nums">
                  Bal:{" "}
                  {fmtNum(
                    mode === "BUY" ? (payAsset === "ZAP" ? zapBalance : quoteBalance) : tokenBal,
                    availableBalance < 10 ? 4 : 2
                  )}
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <input
                  type="number"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full min-w-0 bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
                />
                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-surface p-1">
                  {([
                    { key: "QUOTE" as const, label: quoteSym },
                    { key: "ZAP" as const, label: zapSym },
                  ]).map(({ key, label }) => {
                    const active = mode === "BUY" ? payAsset === key : receiveAsset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => (mode === "BUY" ? setPayAsset(key) : setReceiveAsset(key))}
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                          active ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-4 gap-1.5">
              {mode === "BUY"
                ? ["100", "500", "1000", "5000"].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setAmountStr(v)}
                      className="rounded-lg bg-inset py-1.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg tabular-nums"
                    >
                      {v}
                    </button>
                  ))
                : [25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() =>
                        setAmountStr(
                          tokenBal > 0 ? floorAmountString((tokenBal * pct) / 100, 6) : "0"
                        )
                      }
                      className="rounded-lg bg-inset py-1.5 text-[11px] font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg tabular-nums"
                    >
                      {pct === 100 ? "MAX" : `${pct}%`}
                    </button>
                  ))}
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">You receive</span>
                <span className="font-semibold text-fg tabular-nums">
                  {quoteOut !== null
                    ? `${fmtNum(quoteOut, quoteOut < 1 ? 4 : 2)} ${mode === "BUY" ? item.symbol : activeReceiveSym}`
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Min after slippage</span>
                <span className="font-medium text-fgSecondary tabular-nums">
                  {minAfterSlippage !== null
                    ? `${fmtNum(minAfterSlippage, minAfterSlippage < 1 ? 4 : 2)} ${mode === "BUY" ? item.symbol : activeReceiveSym}`
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Fee ({quoteSym}-only)</span>
                <span className="font-medium text-accentText tabular-nums">
                  {(item.activeBuyFeeBps / 100).toFixed(2)}%
                </span>
              </div>
              {item.complianceGated && (
                <div className="rounded-lg bg-inset px-3 py-2 text-[11px] text-fgSecondary">
                  ERC-3643 / SSDID verified wallets only ({quoteSym}-paired RWA/equity market).
                </div>
              )}
            </div>

            {/* Slippage Control Row (Montra Style) */}
            <div className="mt-4 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-fgMuted">Slippage</span>
                <div className="flex items-center gap-1 rounded-lg bg-inset p-1">
                  {[0.5, 1, 3].map((pct) => {
                    const active = customSlipStr.trim() === "" && slippagePct === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          setSlippagePct(pct);
                          setCustomSlipStr("");
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition tabular-nums ${
                          active ? "bg-elevated text-fg" : "text-fgMuted hover:text-fg"
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              </div>
              <input
                type="number"
                value={customSlipStr}
                onChange={(e) => setCustomSlipStr(e.target.value)}
                placeholder="Custom %"
                className="h-9 w-28 rounded-lg bg-inset px-3 text-xs text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
              />
            </div>

            <button
              type="button"
              disabled={
                pending ||
                (Boolean(address) && !isWatchOnly && (parsedAmt <= 0 || insufficientBalance))
              }
              onClick={() => {
                if (!address || isWatchOnly) openModal();
                else handleTrade();
              }}
              className={`mt-4 flex h-12 w-full items-center justify-center rounded-xl text-[13px] font-semibold transition ${
                !address || isWatchOnly
                  ? "bg-cta text-ctaFg hover:bg-ctaHover"
                  : insufficientBalance
                    ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                    : pending || parsedAmt <= 0
                      ? "cursor-not-allowed bg-elevated text-fgMuted"
                      : mode === "BUY"
                        ? "bg-success text-[#09090b] hover:opacity-90"
                        : "bg-danger text-white hover:opacity-90"
              }`}
            >
              {!address || isWatchOnly
                ? "Connect wallet"
                : insufficientBalance
                  ? `Insufficient ${mode === "BUY" ? activePaySym : item.symbol} balance`
                  : pending
                    ? "Confirming on TEIZA NEXA…"
                    : mode === "BUY" && payAsset === "ZAP"
                      ? `Zap ${zapSym} → ${item.symbol}`
                      : mode === "SELL" && receiveAsset === "ZAP"
                        ? `Zap ${item.symbol} → ${zapSym}`
                        : `${mode === "BUY" ? "Buy" : "Sell"} ${item.symbol}`}
            </button>

            <div className="mt-3 break-all text-[10px] leading-relaxed text-fgMuted tabular-nums">
              {item.token}
            </div>
          </div>

          {/* Creator Fees Card */}
          <div className="rounded-2xl bg-surface p-5">
            <div className="flex items-center justify-between pb-3">
              <h3 className="text-[14px] font-semibold text-fg">Creator fees</h3>
              <span className="text-[11px] font-medium text-accentText">70% {quoteSym}</span>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Paid to</span>
                <button
                  type="button"
                  onClick={() => copyValue("feesTo", item.creatorFeeRecipient)}
                  className="inline-flex items-center gap-1 font-medium text-fg hover:text-accentText tabular-nums"
                >
                  {shortAddr(item.creatorFeeRecipient)}
                  {copiedKey === "feesTo" ? (
                    <Check className="h-3 w-3 text-successText" />
                  ) : (
                    <Copy className="h-3 w-3 text-fgMuted" />
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Earned so far</span>
                <span className="font-semibold text-fg tabular-nums">
                  {fmtNum(creatorEarnedMyrc, 3)} {quoteSym}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Pool claimable</span>
                <span className="font-semibold text-fg tabular-nums">
                  {fmtNum(item.poolCreatorFeesMyrc, 3)} {quoteSym}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Curve claimable (you)</span>
                <span className="font-semibold text-accentText tabular-nums">
                  {fmtNum(curveClaimable, 3)} {quoteSym}
                </span>
              </div>
            </div>

            {(item.graduated && item.poolCreatorFeesMyrc > 0) || curveClaimable > 0 ? (
              <div className="mt-4 space-y-2">
                {item.graduated && item.poolCreatorFeesMyrc > 0 && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleClaim(item.graduatedPool)}
                    className="flex h-10 w-full items-center justify-center rounded-xl bg-accentSoft text-xs font-semibold text-accentText transition hover:bg-elevated"
                  >
                    Claim Pool {quoteSym} ({fmtNum(item.poolCreatorFeesMyrc, 2)})
                  </button>
                )}
                {curveClaimable > 0 && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleClaim()}
                    className="flex h-10 w-full items-center justify-center rounded-xl bg-elevated text-xs font-semibold text-fg transition hover:bg-rowHover"
                  >
                    Claim Curve {quoteSym} ({fmtNum(curveClaimable, 2)})
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-3 text-[11px] text-fgMuted">
                The recipient wallet can claim accrued {quoteSym} fees and rotate its recipient address anytime.
              </p>
            )}

            {isFeeRecipient && (
              <div className="mt-4 space-y-2 rounded-xl bg-inset p-3.5">
                <button
                  type="button"
                  onClick={() => setShowRotate((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-medium text-fgSecondary transition hover:text-fg"
                >
                  <span>Rotate fee recipient</span>
                  <span className="text-[11px] text-fgMuted">{showRotate ? "Hide" : "Edit"}</span>
                </button>
                {showRotate && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={newRecipient}
                      onChange={(e) => setNewRecipient(e.target.value)}
                      placeholder="0x… new recipient / multisig"
                      className="h-9 w-full rounded-lg bg-surface px-3 text-xs text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={pending || !newRecipient.trim()}
                      onClick={handleRotateRecipient}
                      className="flex h-9 w-full items-center justify-center rounded-lg bg-elevated text-xs font-semibold text-fg transition hover:bg-rowHover disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {pending ? "Confirming…" : "Update recipient"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
