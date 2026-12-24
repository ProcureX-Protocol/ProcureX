"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock, ExternalLink, Flame, RefreshCw, ShieldCheck } from "lucide-react";
import { fmtNum, shortAddr } from "@/lib/format";
import {
  fetchBuybackMetrics,
  ONCHAIN_ADDRESSES,
  type BuybackSnapshot,
} from "@/lib/onchain";
import { TEIZA_NEXA_DEVNET } from "@/lib/teiza";

export function BuybackTab() {
  const [metrics, setMetrics] = useState<BuybackSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const snap = await fetchBuybackMetrics();
    if (snap) setMetrics(snap);
    setLoading(false);
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    const tickId = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 5_000);
    const pollId = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load(true);
    }, 20_000);
    return () => {
      clearInterval(tickId);
      clearInterval(pollId);
    };
  }, [load]);

  const cooldownLeft = metrics
    ? Math.max(0, metrics.lastBuybackAt + metrics.minInterval - nowSec)
    : 0;

  return (
    <div className="space-y-8">
      {/* Editorial Header */}
      <section className="relative px-1 py-6 sm:py-9">
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-tight text-fg sm:text-5xl">
              The <span className="font-normal italic text-accentText">buyback</span>
            </h1>
            <p className="mt-3 text-[14px] leading-relaxed text-fgSecondary">
              Live burn stats from the ProcureX revenue splitter: 50% Treasury, 30% Weekly No Loss
              Prize Pool, and 20% automated MEV protected TEIZA buyback and burn.
            </p>
          </div>
          <button
            type="button"
            onClick={() => load(false)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-elevated px-3.5 text-xs font-medium text-fg transition hover:bg-rowHover sm:h-9 sm:rounded-lg"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </section>

      {/* Hero Burn Counter */}
      <section className="grid items-center gap-6 rounded-2xl bg-surface p-6 sm:grid-cols-[1fr_220px] sm:p-10">
        <div>
          <div className="text-xs font-medium text-fgMuted">TEIZA · ALL TIME BURNED TO 0xdead</div>
          <div className="mt-2 text-4xl font-semibold tracking-tight text-fg tabular-nums sm:text-6xl">
            {metrics ? fmtNum(metrics.totalTokensBurned, 2) : "0.00"}
          </div>
          <div className="mt-1 text-lg italic text-accentText">burned</div>

          <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-3 sm:gap-6">
            <div>
              <div className="text-[11px] text-fgMuted">MYRC spent</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums sm:text-lg">
                {metrics ? `${fmtNum(metrics.totalMyrcSpent, 2)} MYRC` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fgMuted">Queued in buyback vault</div>
              <div className="mt-1 text-base font-semibold text-fg tabular-nums sm:text-lg">
                {metrics ? `${fmtNum(metrics.myrcBalanceInBuyback, 2)} MYRC` : "—"}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <div className="text-[11px] text-fgMuted">Pending auto split</div>
              <div className="mt-1 text-base font-semibold text-accentText tabular-nums sm:text-lg">
                {metrics ? `${fmtNum(metrics.pendingDistributeMyrc, 2)} MYRC` : "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Monochrome Geometric Flame Emblem */}
        <div className="hidden h-48 items-center justify-center rounded-2xl bg-inset sm:flex">
          <svg viewBox="0 0 120 140" className="h-36 w-36" aria-hidden="true">
            <path
              d="M60 18 C72 38, 88 52, 82 76 C78 90, 68 96, 60 96 C52 96, 42 90, 38 76 C32 52, 48 38, 60 18 Z"
              fill="var(--accent-soft)"
              stroke="var(--accent-text)"
              strokeWidth="2"
            />
            <path
              d="M60 44 C66 56, 73 64, 70 76 C68 83, 64 86, 60 86 C56 86, 52 83, 50 76 C47 64, 54 56, 60 44 Z"
              fill="var(--accent)"
            />
            <rect x="28" y="100" width="64" height="5" rx="2.5" fill="var(--fg-secondary)" />
            <rect x="44" y="108" width="32" height="14" rx="2" fill="var(--fg-muted)" />
            <rect x="34" y="124" width="52" height="5" rx="2.5" fill="var(--fg-secondary)" />
          </svg>
        </div>
      </section>

      {/* Automated Buyback Telemetry (Stats Only) */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-surface p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-fgMuted">
            <Clock className="h-3.5 w-3.5" />
            <span>TWAP Cadence</span>
          </div>
          <div className="mt-2 text-2xl font-semibold text-fg tabular-nums">
            {metrics ? `${Math.round(metrics.minInterval / 60)} min` : "60 min"}
          </div>
          <div
            className={`mt-1 text-xs font-medium ${
              cooldownLeft === 0 ? "text-successText" : "text-fgSecondary"
            }`}
          >
            {cooldownLeft === 0
              ? "Ready for next keeper window"
              : `Next window in ${Math.ceil(cooldownLeft / 60)}m`}
          </div>
        </div>

        <div className="rounded-2xl bg-surface p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-fgMuted">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Per Execution MEV Cap</span>
          </div>
          <div className="mt-2 text-2xl font-semibold text-fg tabular-nums">
            {metrics ? `${fmtNum(metrics.maxMyrcPerBuyback, 0)} MYRC` : "10,000 MYRC"}
          </div>
          <div className="mt-1 text-xs text-fgSecondary">
            Swapped via ProcureXRouter with slippage guard
          </div>
        </div>

        <div className="rounded-2xl bg-surface p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-fgMuted">
            <Flame className="h-3.5 w-3.5" />
            <span>Burn Destination</span>
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-fg">0x0000…dead</div>
          <div className="mt-1 text-xs text-fgSecondary">
            Permanent supply burn with zero admin withdrawal
          </div>
        </div>
      </section>

      {/* 3-Way Live Revenue Split */}
      <section className="grid gap-4 md:grid-cols-3">
        {[
          {
            pct: metrics ? `${(metrics.treasurySplitBps / 100).toFixed(0)}%` : "50%",
            title: "Protocol Treasury",
            desc: "Sustains development, audits, RPC infrastructure, and ecosystem grants.",
            stat: metrics ? `${fmtNum(metrics.totalTreasuryMyrc, 2)} MYRC paid` : "—",
          },
          {
            pct: metrics ? `${(metrics.prizeSplitBps / 100).toFixed(0)}%` : "30%",
            title: "Weekly No Loss Prize Pool",
            desc: "Shariah compatible reward pool for MYRC, SUKUK, and XAUm vault depositors.",
            stat: metrics ? `${fmtNum(metrics.weeklyPrizeMyrc, 2)} MYRC reserved` : "—",
          },
          {
            pct: metrics ? `${(metrics.buybackSplitBps / 100).toFixed(0)}%` : "20%",
            title: "Automated Buyback & Burn",
            desc: "Continuously buys TEIZA on-chain and burns permanently to 0xdead.",
            stat: metrics ? `${fmtNum(metrics.totalBuybackFundedMyrc, 2)} MYRC funded` : "—",
          },
        ].map((card) => (
          <div key={card.title} className="rounded-2xl bg-surface p-6">
            <div className="text-3xl font-semibold tracking-tight text-accentText tabular-nums">
              {card.pct}
            </div>
            <div className="mt-2 text-[15px] font-semibold text-fg">{card.title}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-fgSecondary">{card.desc}</p>
            <div className="mt-4 rounded-xl bg-inset px-3 py-2 text-xs font-medium text-fg tabular-nums">
              {card.stat}
            </div>
          </div>
        ))}
      </section>

      {/* Live Contract Links */}
      <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface px-5 py-4 text-xs text-fgSecondary">
        <span className="font-medium text-fgMuted">Verified on-chain contracts:</span>
        {ONCHAIN_ADDRESSES.treasuryPrize && (
          <a
            href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${ONCHAIN_ADDRESSES.treasuryPrize}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-inset px-2.5 py-1 font-medium text-fg hover:bg-elevated tabular-nums"
          >
            TreasuryPrize {shortAddr(ONCHAIN_ADDRESSES.treasuryPrize)}
            <ExternalLink className="h-3 w-3 text-fgMuted" />
          </a>
        )}
        {ONCHAIN_ADDRESSES.buyback && (
          <a
            href={`${TEIZA_NEXA_DEVNET.explorerUrl}/address/${ONCHAIN_ADDRESSES.buyback}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-inset px-2.5 py-1 font-medium text-fg hover:bg-elevated tabular-nums"
          >
            Buyback {shortAddr(ONCHAIN_ADDRESSES.buyback)}
            <ExternalLink className="h-3 w-3 text-fgMuted" />
          </a>
        )}
      </section>
    </div>
  );
}
