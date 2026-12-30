"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  ChevronDown,
  Droplets,
  ExternalLink,
  Search,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { floorAmountString, fmtCompactUsd, fmtNum, fmtUsd, shortAddr } from "@/lib/format";
import {
  addrExplorerUrl,
  fetchOnChainQuote,
  getLiveTokenPriceUsd,
  ONCHAIN_ADDRESSES,
  txExplorerUrl,
  type LiveProtocolMetrics,
  type OnChainQuoteResult,
} from "@/lib/onchain";
import type { ActivityRecord } from "@/lib/store";
import {
  computeSwapQuote,
  findDirectPool,
  TEIZA_NEXA_DEVNET,
  TEIZA_TOKENS,
  TOKEN_LIST,
  type TokenSymbol,
} from "@/lib/teiza";
import { BottomSheet } from "./BottomSheet";
import { TokenAvatar } from "./TokenAvatar";
import { useWallet } from "./WalletContext";

interface TradeTabProps {
  tokenIn: TokenSymbol;
  tokenOut: TokenSymbol;
  onChangeTokenIn: (s: TokenSymbol) => void;
  onChangeTokenOut: (s: TokenSymbol) => void;
  balances: Record<TokenSymbol, number>;
  recentSwaps: ActivityRecord[];
  onExecuteSwap: (args: {
    tokenIn: TokenSymbol;
    tokenOut: TokenSymbol;
    amountIn: number;
    amountOut: number;
    usdValue: number;
    pointsEarned: number;
    slippageBps: number;
  }) => void;
  onClaimFaucet: () => void;
  faucetClaimed: boolean;
  liveOnChain?: boolean;
  liveMetrics?: LiveProtocolMetrics | null;
  txPending?: boolean;
}

export function TradeTab({
  tokenIn,
  tokenOut,
  onChangeTokenIn,
  onChangeTokenOut,
  balances,
  recentSwaps,
  onExecuteSwap,
  onClaimFaucet,
  faucetClaimed,
  liveOnChain = false,
  liveMetrics = null,
  txPending = false,
}: TradeTabProps) {
  const { network } = useWallet();
  const [amountStr, setAmountStr] = useState("1000");
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pickerSide, setPickerSide] = useState<"in" | "out" | null>(null);
  const [tokenQuery, setTokenQuery] = useState("");
  const [liveQuote, setLiveQuote] = useState<OnChainQuoteResult | null>(null);

  const amountIn = Number.parseFloat(amountStr) || 0;
  const inBalance = balances[tokenIn] ?? 0;
  const outBalance = balances[tokenOut] ?? 0;
  const directPool = useMemo(() => findDirectPool(tokenIn, tokenOut), [tokenIn, tokenOut]);
  const liveDirectPool = directPool ? liveMetrics?.pools[directPool.id] ?? null : null;

  const baseQuote = useMemo(
    () => computeSwapQuote(tokenIn, tokenOut, amountIn, slippageBps, liveDirectPool?.tvlUsd),
    [tokenIn, tokenOut, amountIn, slippageBps, liveDirectPool?.tvlUsd]
  );

  useEffect(() => {
    if (!liveOnChain || amountIn <= 0 || tokenIn === tokenOut) {
      setLiveQuote(null);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      fetchOnChainQuote(tokenIn, tokenOut, amountIn).then((res) => {
        if (!cancelled) setLiveQuote(res);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [liveOnChain, tokenIn, tokenOut, amountIn]);

  const quote = useMemo(() => {
    if (!baseQuote) return null;
    if (!liveQuote) return baseQuote;
    const rate = liveQuote.amountOut / Math.max(amountIn, 1e-12);
    return {
      ...baseQuote,
      amountOut: liveQuote.amountOut,
      rate,
      inverseRate: amountIn / Math.max(liveQuote.amountOut, 1e-12),
      feeBps: liveQuote.totalFeeBps,
      feeUsd: (baseQuote.usdValue * liveQuote.totalFeeBps) / 10_000,
      routeLabel: liveQuote.path.join(" → "),
    };
  }, [baseQuote, liveQuote, amountIn]);

  const insufficient = amountIn > 0 && amountIn > inBalance;

  function flipTokens() {
    onChangeTokenIn(tokenOut);
    onChangeTokenOut(tokenIn);
  }

  function setPercent(pct: number) {
    if (inBalance <= 0) return;
    const spendable = tokenIn === "TTT" && pct === 1 ? Math.max(0, inBalance - 0.05) : inBalance * pct;
    setAmountStr(floorAmountString(spendable, spendable >= 100 ? 4 : 6));
  }

  function handleSelectToken(symbol: TokenSymbol) {
    if (pickerSide === "in") {
      if (symbol === tokenOut) onChangeTokenOut(tokenIn);
      onChangeTokenIn(symbol);
    } else if (pickerSide === "out") {
      if (symbol === tokenIn) onChangeTokenIn(tokenOut);
      onChangeTokenOut(symbol);
    }
    setPickerSide(null);
  }

  function handleSubmit() {
    if (!quote || insufficient) return;
    onExecuteSwap({
      tokenIn: quote.tokenIn,
      tokenOut: quote.tokenOut,
      amountIn: quote.amountIn,
      amountOut: quote.amountOut,
      usdValue: quote.usdValue,
      pointsEarned: quote.pointsEarned,
      slippageBps,
    });
    setAmountStr("");
  }

  const pairSpotRate = liveQuote
    ? liveQuote.amountOut / Math.max(amountIn, 1e-12)
    : directPool && liveDirectPool && liveDirectPool.reserveA > 0 && liveDirectPool.reserveB > 0
      ? directPool.tokenA === tokenIn
        ? liveDirectPool.reserveB / liveDirectPool.reserveA
        : liveDirectPool.reserveA / liveDirectPool.reserveB
      : getLiveTokenPriceUsd(tokenIn) / getLiveTokenPriceUsd(tokenOut);

  const outTokenInfo = TEIZA_TOKENS[tokenOut];
  const outTokenAddr = ONCHAIN_ADDRESSES.tokens[tokenOut];
  const gasLabel =
    network?.gasPriceGwei !== null && network?.gasPriceGwei !== undefined
      ? `${network.gasPriceGwei} Gwei (TTT)`
      : "Paid in TTT";

  // Reserve split calculation for direct pool live depth bar
  const reserveAUsd =
    directPool && liveDirectPool
      ? liveDirectPool.reserveA * getLiveTokenPriceUsd(directPool.tokenA)
      : 0;
  const reserveBUsd =
    directPool && liveDirectPool
      ? liveDirectPool.reserveB * getLiveTokenPriceUsd(directPool.tokenB)
      : 0;
  const totalDepthUsd = reserveAUsd + reserveBUsd;
  const reserveAPct = totalDepthUsd > 0 ? (reserveAUsd / totalDepthUsd) * 100 : 50;

  return (
    <div className="space-y-6">
      <section className="relative px-1 py-6 sm:py-8">
        <div className="relative max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-5xl">
            <span className="font-normal italic text-accentText">Swap</span>
          </h1>
          <p className="mt-2.5 text-[14px] leading-relaxed text-fgSecondary">
            Trade sovereign FX (<span className="text-fg">MYRC/USDC A=50</span>) and ERC-3643 RWAs
            straight to your wallet with live on-chain quotes and zero custody.
          </p>
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[440px_1fr]">
        {/* Swap Execution Card */}
        <div className="rounded-2xl bg-surface p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-fg">Swap</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  liveOnChain ? "bg-accentSoft text-accentText" : "bg-inset text-fgMuted"
                }`}
              >
                {liveOnChain ? "Live On-Chain" : "Offline"}
              </span>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => setSettingsOpen((prev) => !prev)}
                aria-label="Swap settings"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                  settingsOpen ? "bg-elevated text-fg" : "bg-inset text-fgSecondary hover:text-fg"
                }`}
              >
                <Settings2 className="h-4 w-4" />
              </button>

              {settingsOpen && (
                <div className="absolute right-0 top-10 z-20 w-64 rounded-2xl bg-elevated p-4 shadow-2xl shadow-black/40">
                  <div className="text-xs font-semibold text-fg">Execution Settings</div>
                  <div className="mt-3">
                    <div className="text-[11px] text-fgMuted">Max slippage</div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {[
                        { label: "0.1%", bps: 10 },
                        { label: "0.5%", bps: 50 },
                        { label: "1.0%", bps: 100 },
                      ].map((opt) => (
                        <button
                          key={opt.bps}
                          type="button"
                          onClick={() => setSlippageBps(opt.bps)}
                          className={`h-8 rounded-lg text-xs font-medium transition ${
                            slippageBps === opt.bps
                              ? "bg-cta text-ctaFg"
                              : "bg-surface text-fgSecondary hover:text-fg"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl bg-surface px-3 py-2 text-[11px]">
                    <div className="text-fgMuted">Network gas (TTT)</div>
                    <div className="mt-0.5 font-medium text-fg tabular-nums">{gasLabel}</div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Sell Inset Panel */}
          <div className="mt-4 rounded-xl bg-inset p-4">
            <div className="flex items-center justify-between text-xs text-fgMuted">
              <span>Sell</span>
              <div className="flex items-center gap-1.5">
                <span className="tabular-nums">Balance: {fmtNum(inBalance, 4)}</span>
                {inBalance > 0 && (
                  <div className="flex items-center gap-1">
                    {[
                      { l: "25%", v: 0.25 },
                      { l: "50%", v: 0.5 },
                      { l: "MAX", v: 1 },
                    ].map((b) => (
                      <button
                        key={b.l}
                        type="button"
                        onClick={() => setPercent(b.v)}
                        className="rounded-md bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-fgSecondary transition hover:text-fg"
                      >
                        {b.l}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <input
                type="number"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="w-full min-w-0 bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
              />
              <button
                type="button"
                onClick={() => setPickerSide("in")}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-elevated px-3 py-2 text-[13px] font-semibold text-fg transition hover:bg-rowHover"
              >
                <TokenAvatar symbol={tokenIn} size={22} />
                <span>{tokenIn}</span>
                <ChevronDown className="h-3.5 w-3.5 text-fgMuted" />
              </button>
            </div>

            <div className="mt-2 text-xs text-fgMuted tabular-nums">
              {quote ? fmtUsd(quote.usdValue) : "$0.00"}
            </div>
          </div>

          {/* Flip Button */}
          <div className="relative z-10 -my-3 flex justify-center">
            <button
              type="button"
              onClick={flipTokens}
              aria-label="Flip tokens"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-elevated text-fgSecondary transition hover:text-fg"
            >
              <ArrowDownUp className="h-4 w-4" />
            </button>
          </div>

          {/* Buy Inset Panel */}
          <div className="rounded-xl bg-inset p-4">
            <div className="flex items-center justify-between text-xs text-fgMuted">
              <span>Buy</span>
              <span className="tabular-nums">Balance: {fmtNum(outBalance, 4)}</span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1 truncate text-3xl font-medium tracking-tight text-fg tabular-nums">
                {quote ? fmtNum(quote.amountOut, 4) : "0"}
              </div>
              <button
                type="button"
                onClick={() => setPickerSide("out")}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-elevated px-3 py-2 text-[13px] font-semibold text-fg transition hover:bg-rowHover"
              >
                <TokenAvatar symbol={tokenOut} size={22} />
                <span>{tokenOut}</span>
                <ChevronDown className="h-3.5 w-3.5 text-fgMuted" />
              </button>
            </div>

            <div className="mt-2 flex items-center justify-between text-xs text-fgMuted tabular-nums">
              <span>
                {quote ? fmtUsd(quote.amountOut * getLiveTokenPriceUsd(tokenOut)) : "$0.00"}
              </span>
              {quote && quote.priceImpactBps > 0 && (
                <span
                  className={
                    quote.priceImpactBps >= 100 ? "text-dangerText" : "text-successText"
                  }
                >
                  Impact {(quote.priceImpactBps / 100).toFixed(2)}%
                </span>
              )}
            </div>
          </div>

          {/* Route & Breakdown */}
          {quote && (
            <div className="mt-3 space-y-2 rounded-xl bg-inset p-3.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Rate</span>
                <span className="font-medium text-fg tabular-nums">
                  1 {tokenIn} = {fmtNum(quote.rate, 5)} {tokenOut}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Route</span>
                <span className="font-medium text-fg">{quote.routeLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Protocol fee ({(quote.feeBps / 100).toFixed(2)}%)</span>
                <span className="font-medium text-fg tabular-nums">{fmtUsd(quote.feeUsd)}</span>
              </div>
              {quote.bankFxSavingsUsd > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Savings vs bank FX (2.6%)</span>
                  <span className="font-semibold text-successText tabular-nums">
                    {fmtUsd(quote.bankFxSavingsUsd)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Network gas</span>
                <span className="font-medium text-fg tabular-nums">{gasLabel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-fgMuted">Pioneer points (25/hop · cap 500/day)</span>
                <span className="font-semibold text-accentText tabular-nums">
                  +{quote.pointsEarned.toLocaleString()} PTS
                </span>
              </div>
              {quote.complianceRequired && (
                <div className="flex items-center gap-2 rounded-lg bg-accentSoft px-2.5 py-1.5 text-[11px] font-medium text-accentText">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>ERC-3643 / SSDID compliance enforced on-chain</span>
                </div>
              )}
            </div>
          )}

          {/* Primary Action CTA */}
          <button
            type="button"
            onClick={insufficient && !faucetClaimed ? onClaimFaucet : handleSubmit}
            disabled={txPending || !quote || (insufficient && faucetClaimed)}
            className={`mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition ${
              insufficient && faucetClaimed
                ? "cursor-not-allowed bg-dangerSoft text-dangerText"
                : txPending || !quote
                  ? "cursor-not-allowed bg-elevated text-fgMuted"
                  : "bg-accent text-accentFg hover:bg-accentHover"
            }`}
          >
            {txPending
              ? "Confirming on TEIZA NEXA…"
              : !quote
                ? "Enter an amount"
                : insufficient
                  ? faucetClaimed
                    ? `Insufficient ${tokenIn} balance`
                    : `Claim Test Tokens to Swap ${tokenIn}`
                  : `Swap ${tokenIn} for ${tokenOut}`}
          </button>

          {/* Faucet Strip */}
          <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              disabled={txPending}
              onClick={onClaimFaucet}
              className="flex h-10 items-center justify-center gap-2 rounded-xl bg-inset px-3 text-xs font-medium text-fgSecondary transition hover:bg-elevated hover:text-fg"
            >
              <Droplets className="h-3.5 w-3.5 text-accentText" />
              <span>{faucetClaimed ? "Claim Test Pack Again" : "Claim Test Pack"}</span>
            </button>
            <a
              href={TEIZA_NEXA_DEVNET.faucetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-inset px-3.5 text-xs font-medium text-accentText transition hover:bg-elevated"
            >
              <span>Get TTT Gas</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {/* Right Companion Panel: Live On-Chain Pool Depth & Spot Rate */}
        <div className="space-y-4">
          <div className="rounded-2xl bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center">
                    <TokenAvatar symbol={tokenIn} size={26} className="z-10" />
                    <TokenAvatar symbol={tokenOut} size={26} className="-ml-2" />
                  </div>
                  <span className="text-lg font-semibold tracking-tight text-fg">
                    {tokenIn} / {tokenOut}
                  </span>
                  <span className="rounded-full bg-inset px-2.5 py-0.5 text-[11px] font-medium text-fgMuted">
                    {quote?.complianceRequired ? "ERC-3643 / SSDID" : "Permissionless"}
                  </span>
                </div>
                <div className="mt-2.5 text-2xl font-semibold tracking-tight text-fg tabular-nums sm:text-3xl">
                  1 {tokenIn} = {fmtNum(pairSpotRate, 5)} {tokenOut}
                </div>
                <div className="mt-1 text-xs text-fgMuted">
                  {liveQuote
                    ? `Live quote via SwiezRouter (${liveQuote.path.join(" → ")})`
                    : directPool && liveDirectPool
                      ? "Spot ratio from live pool reserves"
                      : "Reference rate · Enter amount for live router quote"}
                </div>
              </div>

              <span className="rounded-xl bg-inset px-3 py-1.5 text-[11px] font-medium text-fgSecondary">
                {directPool
                  ? directPool.stableCurve || liveDirectPool?.isStableFX
                    ? `StableSwap A=${liveDirectPool?.ampA || 50}`
                    : "Constant Product (x * y = k)"
                  : "Multi-hop Route"}
              </span>
            </div>

            {/* Live Reserve Depth Breakdown */}
            <div className="mt-6 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-fgSecondary">Live On-Chain Pool Depth</span>
                <span className="font-semibold text-fg tabular-nums">
                  {directPool && liveDirectPool
                    ? fmtCompactUsd(liveDirectPool.tvlUsd)
                    : "Routed via MYRC"}
                </span>
              </div>

              {directPool && liveDirectPool ? (
                <>
                  <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full bg-fg transition-all duration-300"
                      style={{ width: `${Math.max(5, Math.min(95, reserveAPct))}%` }}
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-surface p-3">
                      <div className="text-[11px] text-fgMuted">{directPool.tokenA} Reserve</div>
                      <div className="mt-0.5 text-sm font-semibold text-fg tabular-nums">
                        {fmtNum(liveDirectPool.reserveA, 2)}
                      </div>
                      <div className="text-[10px] text-fgMuted tabular-nums">
                        {fmtCompactUsd(reserveAUsd)} ({reserveAPct.toFixed(1)}%)
                      </div>
                    </div>
                    <div className="rounded-lg bg-surface p-3">
                      <div className="text-[11px] text-fgMuted">{directPool.tokenB} Reserve</div>
                      <div className="mt-0.5 text-sm font-semibold text-fg tabular-nums">
                        {fmtNum(liveDirectPool.reserveB, 2)}
                      </div>
                      <div className="text-[10px] text-fgMuted tabular-nums">
                        {fmtCompactUsd(reserveBUsd)} ({(100 - reserveAPct).toFixed(1)}%)
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <p className="mt-2 text-xs text-fgMuted">
                  {directPool
                    ? "Loading live pool reserves from TEIZA NEXA RPC…"
                    : `No direct pool between ${tokenIn} and ${tokenOut}. SwiezRouter atomically routes through MYRC pools in one transaction.`}
                </p>
              )}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-inset p-3.5">
                <div className="text-[11px] text-fgMuted">Settlement Finality</div>
                <div className="mt-1 text-sm font-semibold text-fg">
                  {TEIZA_NEXA_DEVNET.finalityLabel}
                </div>
              </div>
              <div className="rounded-xl bg-inset p-3.5">
                <div className="text-[11px] text-fgMuted">Pool Fee Tier</div>
                <div className="mt-1 text-sm font-semibold text-fg tabular-nums">
                  {quote ? `${(quote.feeBps / 100).toFixed(2)}%` : directPool ? `${(directPool.feeBps / 100).toFixed(2)}%` : "0.05%"}
                </div>
              </div>
              <div className="rounded-xl bg-inset p-3.5">
                <div className="text-[11px] text-fgMuted">Accrued Protocol Fees</div>
                <div className="mt-1 text-sm font-semibold text-fg tabular-nums">
                  {liveDirectPool ? fmtUsd(liveDirectPool.accruedFeesUsd) : "—"}
                </div>
              </div>
            </div>
          </div>

          {/* Context Cards: About TokenOut + Your Balances */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-surface p-5">
              <div className="text-xs font-medium text-fgMuted">About {outTokenInfo.symbol}</div>
              <div className="mt-3 flex items-center gap-3">
                <TokenAvatar symbol={outTokenInfo.symbol} size={32} />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-fg">{outTokenInfo.name}</span>
                    <span className="rounded bg-accentSoft px-1.5 py-0.5 text-[9px] font-semibold text-accentText">
                      {outTokenInfo.standard === "ERC-3643" ? "ERC-3643" : "ERC-20"}
                    </span>
                  </div>
                  <div className="text-[11px] text-fgMuted">
                    {outTokenInfo.decimals} decimals · {outTokenInfo.complianceTier}
                  </div>
                </div>
              </div>
              {outTokenAddr && (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-inset px-3 py-2 text-[11px] text-fgSecondary">
                  <span className="tabular-nums">{shortAddr(outTokenAddr)}</span>
                  <a
                    href={addrExplorerUrl(outTokenAddr)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-accentText hover:underline"
                  >
                    Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-surface p-5">
              <div className="text-xs font-medium text-fgMuted">Your balances</div>
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                {TOKEN_LIST.slice(0, 6).map((t) => (
                  <button
                    key={`bal-${t.symbol}`}
                    type="button"
                    onClick={() => {
                      if (t.symbol === tokenOut) flipTokens();
                      else onChangeTokenIn(t.symbol);
                    }}
                    className="flex items-center justify-between rounded-xl bg-inset px-2.5 py-2 text-left text-[11px] transition hover:bg-elevated"
                  >
                    <span className="font-semibold text-fg">{t.symbol}</span>
                    <span className="text-fgSecondary tabular-nums">
                      {fmtNum(balances[t.symbol] ?? 0, 1)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Recent Swaps Feed */}
          <div className="rounded-2xl bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-fg">Recent Activity</h2>
              <span className="text-[11px] text-fgMuted tabular-nums">
                {recentSwaps.length} records
              </span>
            </div>

            {recentSwaps.length === 0 ? (
              <div className="mt-3 rounded-xl bg-inset px-4 py-6 text-center text-xs text-fgMuted">
                No transactions in this wallet session yet. Connect your wallet and execute an on-chain swap on TEIZA NEXA.
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                {recentSwaps.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl bg-row px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-medium text-fg">{item.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-fgMuted">
                        <span>{item.detail}</span>
                        {item.txHash && (
                          <a
                            href={txExplorerUrl(item.txHash)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-accentText hover:underline"
                          >
                            Explorer
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      {item.pointsDelta > 0 && (
                        <div className="font-semibold text-accentText">
                          +{item.pointsDelta.toLocaleString()} PTS
                        </div>
                      )}
                      <div className="mt-0.5 text-[10px] text-fgMuted">
                        {new Date(item.timestamp).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Token Selector Bottom Sheet */}
        <BottomSheet
          open={Boolean(pickerSide)}
          onClose={() => {
            setPickerSide(null);
            setTokenQuery("");
          }}
          title="Select Token"
        >
          <div className="space-y-4">
            <div className="flex h-11 items-center gap-2.5 rounded-xl bg-inset px-3.5">
              <Search className="h-4 w-4 shrink-0 text-fgMuted" />
              <input
                type="text"
                value={tokenQuery}
                onChange={(e) => setTokenQuery(e.target.value)}
                placeholder="Search name, symbol, or ERC-3643…"
                className="w-full bg-transparent text-sm text-fg placeholder:text-fgMuted focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(["MYRC", "USDC", "USDT", "TTT"] as TokenSymbol[]).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    handleSelectToken(sym);
                    setTokenQuery("");
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-inset px-3 text-xs font-medium text-fg transition hover:bg-elevated"
                >
                  <TokenAvatar symbol={sym} size={18} />
                  <span>{sym}</span>
                </button>
              ))}
            </div>

            <div className="space-y-1">
              {TOKEN_LIST.filter((t) => {
                const q = tokenQuery.trim().toLowerCase();
                if (!q) return true;
                return (
                  t.symbol.toLowerCase().includes(q) ||
                  t.name.toLowerCase().includes(q) ||
                  t.standard.toLowerCase().includes(q)
                );
              }).map((t) => (
                <button
                  key={t.symbol}
                  type="button"
                  onClick={() => {
                    handleSelectToken(t.symbol);
                    setTokenQuery("");
                  }}
                  className="flex min-h-[56px] w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-rowHover"
                >
                  <span className="flex items-center gap-3">
                    <TokenAvatar symbol={t.symbol} size={34} />
                    <span>
                      <span className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-fg">{t.symbol}</span>
                        {t.standard === "ERC-3643" && (
                          <span className="rounded-full bg-accentSoft px-2 py-0.5 text-[10px] font-medium text-accentText">
                            ERC-3643
                          </span>
                        )}
                      </span>
                      <span className="block text-[11px] text-fgMuted">
                        {t.name} · {t.issuer}
                      </span>
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block text-[13px] font-medium text-fg">
                      {fmtNum(balances[t.symbol] ?? 0, 4)}
                    </span>
                    <span className="block text-[11px] text-fgMuted">{fmtUsd(t.priceUsd)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </BottomSheet>
      </div>
    </div>
  );
}
