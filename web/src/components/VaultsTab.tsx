"use client";

import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { fmtCompactUsd, fmtCountdown, fmtNum, fmtUsd } from "@/lib/format";
import type { LiveProtocolMetrics } from "@/lib/onchain";
import type { VaultPosition } from "@/lib/store";
import {
  TEIZA_TOKENS,
  YIELD_VAULTS,
  type YieldVault,
} from "@/lib/teiza";
import { BottomSheet } from "./BottomSheet";
import { DottedAreaChart } from "./DottedAreaChart";
import { TokenAvatar } from "./TokenAvatar";

interface VaultsTabProps {
  vaultPositions: Record<string, VaultPosition>;
  selectedVaultId: string | null;
  onSelectVault: (id: string | null) => void;
  onDepositVault: (vault: YieldVault, assetAmount: number) => void;
  onWithdrawVault: (vault: YieldVault, assetAmount: number) => void;
  liveMetrics?: LiveProtocolMetrics | null;
}

export function VaultsTab({
  vaultPositions,
  selectedVaultId,
  onSelectVault,
  onDepositVault,
  onWithdrawVault,
  liveMetrics = null,
}: VaultsTabProps) {
  const [countdown, setCountdown] = useState("4d 18h 22m");
  const [mode, setMode] = useState<"DEPOSIT" | "WITHDRAW">("DEPOSIT");
  const [amountStr, setAmountStr] = useState("1000");

  useEffect(() => {
    // Next Sunday UTC draw target
    const target = Date.UTC(2026, 11, 27, 16, 0, 0);
    const update = () => setCountdown(fmtCountdown(target));
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, []);

  const totalUserDepositsUsd = useMemo(
    () => Object.values(vaultPositions).reduce((acc, v) => acc + v.usdValue, 0),
    [vaultPositions]
  );

  const totalUserTickets = useMemo(
    () => Object.values(vaultPositions).reduce((acc, v) => acc + v.prizeTickets, 0),
    [vaultPositions]
  );

  const activeVault = useMemo(
    () => YIELD_VAULTS.find((v) => v.id === selectedVaultId) ?? null,
    [selectedVaultId]
  );

  const assetPrice = activeVault ? TEIZA_TOKENS[activeVault.asset].priceUsd : 1;
  const parsedAssetAmt = Number.parseFloat(amountStr) || 0;
  const parsedUsd = parsedAssetAmt * assetPrice;
  const activePos = activeVault ? vaultPositions[activeVault.id] : undefined;

  return (
    <div className="space-y-6">
      {/* Weekly No-Loss Prize Pool Hero Banner */}
      <div className="rounded-2xl bg-surface p-6 sm:p-8">
        <div className="grid items-center gap-6 md:grid-cols-[1.3fr_0.7fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-accentSoft px-3 py-1 text-xs font-medium text-accentText">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Shariah-Aligned · No-Loss Prize Savings</span>
            </div>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-fg sm:text-4xl tabular-nums">
              {fmtUsd(liveMetrics?.weeklyPrizeFundedUsd ?? 0, 2)}{" "}
              <span className="text-fgMuted">weekly prize pool</span>
            </h1>
            <p className="mt-2.5 max-w-xl text-[13px] leading-relaxed text-fgSecondary">
              Deposit MYRC, Tokenized Sukuk, or XAUm into 100% principal-protected vaults. Zero Riba:
              real FX fee-share and sukuk profit distributions fund weekly prize draws. Withdraw anytime.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-inset p-4">
              <div className="text-[11px] text-fgMuted">Next Draw</div>
              <div className="mt-1 text-lg font-semibold text-fg tabular-nums">{countdown}</div>
            </div>
            <div className="rounded-xl bg-inset p-4">
              <div className="text-[11px] text-fgMuted">Your Tickets</div>
              <div className="mt-1 text-lg font-semibold text-accentText tabular-nums">
                {totalUserTickets.toLocaleString()}
              </div>
            </div>
            <div className="col-span-2 rounded-xl bg-inset p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-fgMuted">Your Protected Principal</span>
                <span className="font-semibold text-fg tabular-nums">
                  {fmtUsd(totalUserDepositsUsd)}
                </span>
              </div>
              {liveMetrics && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-fgMuted">On-Chain Funded (Epoch #{liveMetrics.prizeEpoch})</span>
                  <span className="font-medium text-accentText tabular-nums">
                    {fmtUsd(liveMetrics.weeklyPrizeFundedUsd)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Vault Grid */}
      <div className="grid gap-4 md:grid-cols-3">
        {YIELD_VAULTS.map((vault) => {
          const pos = vaultPositions[vault.id];
          const liveVaultTvl = liveMetrics?.vaults?.[vault.id]?.tvlUsd ?? (pos?.usdValue ?? 0);
          return (
            <div key={vault.id} className="flex flex-col rounded-2xl bg-surface p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <TokenAvatar symbol={vault.asset} size={36} />
                  <div>
                    <h2 className="text-[15px] font-semibold tracking-tight text-fg">
                      {vault.name}
                    </h2>
                    <div className="mt-0.5 text-xs text-fgMuted">{vault.strategyType}</div>
                  </div>
                </div>
                <span className="rounded-full bg-inset px-2.5 py-1 text-[11px] font-semibold text-fg tabular-nums">
                  {vault.prizeMultiplier.toFixed(1)}× Tickets
                </span>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">Real Profit APR</div>
                  <div className="mt-1 text-xl font-semibold text-successText tabular-nums">
                    {vault.realAprPct.toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-xl bg-inset p-3.5">
                  <div className="text-[11px] text-fgMuted">TVL</div>
                  <div className="mt-1 text-xl font-semibold text-fg tabular-nums">
                    {fmtCompactUsd(liveVaultTvl)}
                  </div>
                </div>
              </div>

              <p className="mt-4 flex-1 text-xs leading-relaxed text-fgSecondary">{vault.summary}</p>

              <div className="mt-4 space-y-2 rounded-xl bg-inset p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Structure</span>
                  <span className="font-medium text-fg">{vault.shariahStructure}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Liquidity</span>
                  <span className="font-medium text-fg">{vault.liquidityLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-fgMuted">Your Deposit</span>
                  <span className="font-semibold text-fg tabular-nums">
                    {pos ? fmtUsd(pos.usdValue) : "$0.00"}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMode("DEPOSIT");
                  setAmountStr(vault.asset === "XAUm" ? "1" : vault.asset === "SUKUK" ? "10" : "5000");
                  onSelectVault(vault.id);
                }}
                className="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-accent text-[13px] font-semibold text-accentFg transition hover:bg-accentHover"
              >
                {pos ? "Manage Vault" : `Deposit ${vault.asset}`}
              </button>
            </div>
          );
        })}
      </div>

      {/* Vault Detail / Deposit Bottom Sheet */}
      <BottomSheet
        open={Boolean(activeVault)}
        onClose={() => onSelectVault(null)}
        title={activeVault?.name}
        subtitle={
          activeVault ? `${activeVault.symbol} · ${activeVault.complianceMode}` : undefined
        }
        maxWidth="lg"
      >
        {activeVault && (
          <div>
            <div>
              <DottedAreaChart
                points={activeVault.series}
                tone="accent"
                heightClass="h-36"
                headerLabel={`${activeVault.symbol} share index`}
                formatValue={(v) => v.toFixed(4)}
                footerMode="dates"
              />
            </div>

            {/* Allocation Breakdown Bars */}
            <div className="mt-5 space-y-2 rounded-xl bg-inset p-4">
              <div className="text-[11px] font-medium text-fgMuted">Capital Allocation</div>
              {activeVault.allocationBreakdown.map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-fgSecondary">{row.label}</span>
                    <span className="font-medium text-fg tabular-nums">{row.pct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-inset p-1">
              {(["DEPOSIT", "WITHDRAW"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setAmountStr(
                      m === "WITHDRAW"
                        ? String(activePos?.amountAsset ?? 0)
                        : activeVault.asset === "XAUm"
                          ? "1"
                          : activeVault.asset === "SUKUK"
                            ? "10"
                            : "5000"
                    );
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition ${
                    mode === m ? "bg-surface text-fg" : "text-fgMuted hover:text-fg"
                  }`}
                >
                  {m === "DEPOSIT" ? "Deposit" : "Withdraw"}
                </button>
              ))}
            </div>

            <div className="mt-3 rounded-xl bg-inset p-4">
              <div className="flex items-center justify-between text-xs text-fgMuted">
                <span>Amount ({activeVault.asset})</span>
                <span className="tabular-nums">
                  Vault balance: {fmtNum(activePos?.amountAsset ?? 0, 4)} {activeVault.asset}
                </span>
              </div>
              <input
                type="number"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0"
                className="mt-2 w-full bg-transparent text-3xl font-medium tracking-tight text-fg placeholder:text-fgMuted focus:outline-none tabular-nums"
              />
              <div className="mt-1.5 flex items-center justify-between text-xs text-fgMuted tabular-nums">
                <span>{fmtUsd(parsedUsd)}</span>
                {mode === "DEPOSIT" && parsedUsd > 0 && (
                  <span className="font-medium text-accentText">
                    +{Math.max(1, Math.round((parsedUsd / 10) * activeVault.prizeMultiplier)).toLocaleString()} prize tickets
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={
                parsedAssetAmt <= 0 ||
                (mode === "WITHDRAW" && parsedAssetAmt > (activePos?.amountAsset ?? 0))
              }
              onClick={() => {
                if (parsedAssetAmt <= 0) return;
                if (mode === "DEPOSIT") {
                  onDepositVault(activeVault, parsedAssetAmt);
                } else {
                  onWithdrawVault(activeVault, parsedAssetAmt);
                }
                onSelectVault(null);
              }}
              className={`mt-4 flex h-12 w-full items-center justify-center rounded-xl text-[13px] font-semibold transition ${
                parsedAssetAmt > 0 &&
                (mode === "DEPOSIT" || parsedAssetAmt <= (activePos?.amountAsset ?? 0))
                  ? "bg-accent text-accentFg hover:bg-accentHover"
                  : "cursor-not-allowed bg-elevated text-fgMuted"
              }`}
            >
              {mode === "DEPOSIT"
                ? `Deposit ${activeVault.asset} (Principal Protected)`
                : `Withdraw ${activeVault.asset} Instantly`}
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
